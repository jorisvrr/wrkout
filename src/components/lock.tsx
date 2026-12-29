'use client'
import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { api } from '@/lib/api'
import { lockStore, markOpen, wasOpen } from '@/lib/lock'
import { canUseFaceId, faceName, passkeySignIn } from '@/lib/passkey'
import { Bars } from './icons'
import { Field, Overlay } from './ui'

/**
 * Stands between the owner's session and the screens. While locked the server gives out no data at all, so this is the
 * friendly side of a real lock and not a curtain. The iPhone widgets have their own key and keep working.
 */
export function LockGate({ locked, after, children }: { locked: boolean; after: number | null; children: ReactNode }) {
  const [start] = useState(() => { const s = { locked, after }; lockStore.start(s); return s }), first = start.locked
  const now = useSyncExternalStore(lockStore.subscribe, lockStore.get, () => start)
  // Nothing is drawn, and so nothing is loaded, until it is certain that this start may open.
  const [ready, setReady] = useState(!first && start.after !== 0)
  const qc = useQueryClient()
  useLayoutEffect(() => {
    if (first) return
    if (after === 0 && !wasOpen()) { lockStore.lock(); void api('/auth/lock', { method: 'POST' }).catch(() => undefined); return }
    markOpen(); setReady(true)
  }, [first, after])
  useEffect(() => {
    if (now.after === null) return
    const change = () => {
      if (document.visibilityState !== 'hidden' || lockStore.get().after !== 0 || lockStore.get().locked) return
      // Drawn at once, so the picture iOS takes for the app switcher already shows the closed door.
      flushSync(() => lockStore.lock())
      void fetch('/api/v1/auth/lock', { method: 'POST', keepalive: true }).catch(() => undefined)
    }
    const beat = setInterval(() => { if (document.visibilityState === 'visible' && !lockStore.get().locked) void api('/auth/touch', { method: 'POST' }).catch(() => undefined) }, 45_000)
    document.addEventListener('visibilitychange', change)
    return () => { clearInterval(beat); document.removeEventListener('visibilitychange', change) }
  }, [now.after])
  const opened = useCallback(() => { setReady(true); lockStore.open(); void qc.invalidateQueries() }, [qc])
  return <>{ready && <div style={{ display: 'contents' }} inert={now.locked}>{children}</div>}{now.locked && <Overlay><Locked onOpen={opened} /></Overlay>}</>
}

function Locked({ onOpen }: { onOpen: () => void }) {
  const [password, setPassword] = useState(false), [face, setFace] = useState<boolean | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState('')
  const running = useRef(false)
  const scan = useCallback(async () => {
    if (running.current) return
    running.current = true; setBusy(true); setError('')
    try { if (await passkeySignIn()) onOpen() } catch (e) { setError((e as Error).message) } finally { running.current = false; setBusy(false) }
  }, [onOpen])
  useEffect(() => {
    let asked = false
    // Once by itself each time the app comes to the front. When iOS wants a tap first, the button is there.
    const go = () => { if (document.visibilityState === 'hidden') { asked = false; return } if (!asked) { asked = true; void canUseFaceId().then((ok) => { setFace(ok); if (ok) void scan(); else setPassword(true) }) } }
    go(); document.addEventListener('visibilitychange', go)
    return () => document.removeEventListener('visibilitychange', go)
  }, [scan])
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); setBusy(true); setError('')
    try { await api('/auth/unlock', { method: 'POST', body: { password: String(new FormData(e.currentTarget).get('password')) } }); onOpen() } catch (x) { setError((x as Error).message) } finally { setBusy(false) }
  }
  return (
    <main className="auth locked" role="dialog" aria-modal aria-label="WRKOUT is locked">
      <div className="brand"><Bars size={64} /><h1>WRKOUT</h1><p className="muted">Locked</p></div>
      <form onSubmit={submit}>
        {password && <><input type="text" name="username" autoComplete="username" defaultValue="owner" hidden readOnly /><div className="card list"><Field label="Password" stacked><input className="input" type="password" name="password" required autoComplete="current-password" enterKeyHint="go" /></Field></div></>}
        {error && <p className="error" role="alert">{error}</p>}
        {password ? <button className="btn primary" disabled={busy}>Unlock</button> : face && <button type="button" className="btn primary" disabled={busy} onClick={() => void scan()}>Unlock with {faceName()}</button>}
        {face && <button type="button" className="btn plain" onClick={() => { setError(''); setPassword(!password) }}>{password ? `Use ${faceName()}` : 'Use password'}</button>}
      </form>
    </main>
  )
}
