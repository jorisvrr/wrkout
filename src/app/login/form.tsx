'use client'
import { useEffect, useState } from 'react'
import { Bars } from '@/components/icons'
import { Field } from '@/components/ui'
import { api } from '@/lib/api'
import { markOpen } from '@/lib/lock'
import { canUseFaceId, faceName, passkeySignIn } from '@/lib/passkey'

export function AuthForm({ setup, needsCode, face }: { setup: boolean; needsCode: boolean; face: boolean }) {
  const [error, setError] = useState(''), [busy, setBusy] = useState(false), [canFace, setCanFace] = useState(false)
  useEffect(() => { if (face) void canUseFaceId().then(setCanFace) }, [face])
  const enter = () => { markOpen(); location.replace('/') }
  async function scan() {
    setBusy(true); setError('')
    try { if (await passkeySignIn()) return enter() } catch (x) { setError((x as Error).message) }
    setBusy(false)
  }
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget), password = String(f.get('password'))
    if (setup && password !== f.get('repeat')) return setError('The two passwords are not the same')
    setBusy(true); setError('')
    try {
      await api(setup ? '/auth/setup' : '/auth/login', { method: 'POST', body: setup ? { password, ...(needsCode ? { setupToken: String(f.get('code')) } : {}) } : { password } })
      enter()
    } catch (x) { setError((x as Error).message); setBusy(false) }
  }
  return (
    <main className="auth">
      <div className="brand"><Bars size={64} /><h1>WRKOUT</h1><p className="muted">Personal performance.</p></div>
      <form onSubmit={submit}>
        <input type="text" name="username" autoComplete="username" defaultValue="owner" hidden readOnly />
        {setup && <p className="muted">Choose the password that protects your data. There is no reset by email, so keep it in your password manager.</p>}
        <div className="card list">
          {setup && needsCode && <Field label="Setup code" stacked><input className="input" name="code" required autoComplete="off" autoCapitalize="none" /></Field>}
          <Field label="Password" stacked><input className="input" type="password" name="password" required minLength={setup ? 10 : 1} autoComplete={setup ? 'new-password' : 'current-password'} enterKeyHint={setup ? 'next' : 'go'} /></Field>
          {setup && <Field label="Repeat password" stacked><input className="input" type="password" name="repeat" required autoComplete="new-password" enterKeyHint="go" /></Field>}
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn primary" disabled={busy}>{busy ? 'One moment' : setup ? 'Create password' : 'Sign in'}</button>
        {canFace && <button type="button" className="btn" disabled={busy} onClick={() => void scan()}>Sign in with {faceName()}</button>}
      </form>
      <p className="foot legal"><a href="/about">About WRKOUT</a><a href="/privacy">Privacy</a></p>
    </main>
  )
}
