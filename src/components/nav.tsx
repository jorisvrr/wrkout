'use client'
import { motionValue, type MotionValue } from 'motion/react'
import { createContext, use, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type AnchorHTMLAttributes, type ReactNode } from 'react'
import { attachDrag, project, reduced, spring } from '@/lib/motion'

/**
 * Navigation the way iOS does it. Each tab keeps its own stack of pushed screens and stays mounted, so returning to a
 * tab finds it exactly as it was. Long editing opens as a full-screen modal ("cover") above everything.
 * The address bar follows along through the History API, which Next.js supports, so links and reloads keep working.
 */
export type TabId = 'today' | 'calendar' | 'training' | 'settings'
export type Route = { key: string; path: string }
export type Nav = { tab: TabId; stacks: Record<TabId, Route[]>; cover: Route | null; /** Passing states that never reach the address bar. */ choose: { date: string | null } | null; saved?: string | null; plan?: string | null }
export const TAB_PATH: Record<TabId, string> = { today: '/', calendar: '/calendar', training: '/train', settings: '/settings' }

let count = 0
const route = (path: string): Route => ({ key: `${path.split('?')[0]}#${++count}-${Date.now().toString(36)}`, path })
const EMPTY: Record<TabId, Route[]> = { today: [], calendar: [], training: [], settings: [] }

type Target = { kind: 'tab'; tab: TabId } | { kind: 'cover' } | { kind: 'choose'; date: string | null } | { kind: 'push'; home: TabId; under: string[] }
function classify(path: string): Target {
  const [name = '', query = ''] = path.split('?')
  const tab = (Object.keys(TAB_PATH) as TabId[]).find((t) => TAB_PATH[t] === name)
  if (tab) return { kind: 'tab', tab }
  if (name === '/log') { const q = new URLSearchParams(query); return q.get('template') || q.get('category') || q.get('plan') || q.get('resume') ? { kind: 'cover' } : { kind: 'choose', date: q.get('date') } }
  if (/^\/templates\/[^/]+$/.test(name) || /^\/workouts\/[^/]+\/edit$/.test(name)) return { kind: 'cover' }
  if (/^\/workouts\/[^/]+$/.test(name)) return { kind: 'push', home: 'training', under: [] }
  if (name === '/settings/health/setup') return { kind: 'push', home: 'settings', under: ['/settings/health'] }
  if (/^\/settings\/(categories|health|schedule|scores|water|access)$/.test(name)) return { kind: 'push', home: 'settings', under: [] }
  return { kind: 'tab', tab: 'today' }
}
export function parse(path: string): Nav {
  const t = classify(path), base: Nav = { tab: 'today', stacks: EMPTY, cover: null, choose: null }
  if (t.kind === 'tab') return { ...base, tab: t.tab }
  if (t.kind === 'choose') return { ...base, choose: { date: t.date } }
  if (t.kind === 'push') return { ...base, tab: t.home, stacks: { ...EMPTY, [t.home]: [...t.under, path].map(route) } }
  const name = path.split('?')[0]!
  if (name.endsWith('/edit')) return { ...base, tab: 'training', stacks: { ...EMPTY, training: [route(name.slice(0, -5))] }, cover: route(path) }
  return { ...base, tab: name === '/log' ? 'today' : 'training', cover: route(path) }
}
const urlOf = (n: Nav) => n.cover?.path ?? n.stacks[n.tab].at(-1)?.path ?? TAB_PATH[n.tab]

/* ── Store ── */
let state: Nav = parse('/')
let depth = 0, pendingBacks = 0
const snaps: string[] = []
const listeners = new Set<() => void>()
/** Tells a leaving screen how it should go: with the finger's speed, or not at all when Safari already animated it. */
export const leaving = { velocity: undefined as number | undefined, instant: false }
const same = (n: Nav) => JSON.stringify([n.tab, n.stacks, n.cover])
function commit(next: Nav, how: 'push' | 'replace' | 'none', keep: object = {}) {
  state = next
  if (how !== 'none') {
    if (how === 'push') depth++
    snaps[depth] = same(next); snaps.length = depth + 1
    history[how === 'push' ? 'pushState' : 'replaceState']({ ...keep, wrkout: { ...next, choose: null, saved: null, plan: null }, depth }, '', urlOf(next))
  }
  for (const l of listeners) l()
}
/** Goes back through real history when the previous entry is where we want to be, so the browser and the app agree. */
function retreat(next: Nav) {
  if (depth > 0 && snaps[depth - 1] === same(next)) { depth--; pendingBacks++; commit(next, 'none'); history.back() }
  else commit(next, 'replace')
}
const resets: Record<TabId, Set<() => void>> = { today: new Set(), calendar: new Set(), training: new Set(), settings: new Set() }
export const nav = {
  go(path: string) {
    const t = classify(path)
    if (t.kind === 'tab') return nav.tab(t.tab)
    if (t.kind === 'choose') return commit({ ...state, choose: { date: t.date } }, 'none')
    // The chooser stays until the cover has slid over it; the shell removes it then.
    if (t.kind === 'cover') return commit({ ...state, cover: route(path) }, state.cover ? 'replace' : 'push')
    commit({ ...state, cover: null, choose: null, stacks: { ...state.stacks, [state.tab]: [...state.stacks[state.tab], route(path)] } }, state.cover ? 'replace' : 'push')
  },
  /** Tapping the current tab again returns to its first screen, then to its top. */
  tab(tab: TabId) {
    if (tab !== state.tab) return commit({ ...state, tab }, 'replace')
    if (state.stacks[tab].length) commit({ ...state, stacks: { ...state.stacks, [tab]: [] } }, 'replace')
    else for (const f of resets[tab]) f()
  },
  back() {
    if (state.cover) return retreat({ ...state, cover: null })
    const s = state.stacks[state.tab]
    if (s.length) retreat({ ...state, stacks: { ...state.stacks, [state.tab]: s.slice(0, -1) } })
  },
  /** A workout with new records was saved: the modal leaves and the records are shown. */
  celebrate(id: string) { nav.back(); commit({ ...state, saved: id }, 'none') },
  closeSaved: () => { if (state.saved) commit({ ...state, saved: null }, 'none') },
  /** Shows a planned workout, from wherever it was tapped. */
  plan: (id: string) => commit({ ...state, plan: id }, 'none'),
  closePlan: () => { if (state.plan) commit({ ...state, plan: null }, 'none') },
  choose: (date: string | null = null) => commit({ ...state, choose: { date } }, 'none'),
  closeChooser: () => { if (state.choose) commit({ ...state, choose: null }, 'none') },
}
const subscribe = (f: () => void) => { listeners.add(f); return () => listeners.delete(f) }
const InitialNav = createContext<Nav>(state)
export function useNav() { const initial = use(InitialNav); return useSyncExternalStore(subscribe, () => state, () => initial) }

export function NavProvider({ path, children }: { path: string; children: ReactNode }) {
  // The first client render must match the server's, so the store is filled from the same path before anything reads it.
  const [initial] = useState(() => { const n = parse(path); if (typeof window !== 'undefined') state = n; return n })
  useEffect(() => {
    const saved = history.state as { wrkout?: Nav; depth?: number } | null
    // This runs before Next.js wraps the History API, so its own fields have to be carried over by hand. Without them,
    // going back to this entry would make Next.js reload the page.
    const own = history.state ?? {}
    if (saved?.wrkout) {
      depth = saved.depth ?? 0
      // After a reload the same screens keep their identity, and the rest appears in place instead of sliding in.
      const known = Object.values(state.stacks).flat(), again = (r: Route) => known.find((k) => k.path === r.path) ?? r
      const stacks = Object.fromEntries(Object.entries(saved.wrkout.stacks).map(([t, list]) => [t, list.map(again)])) as Nav['stacks']
      leaving.instant = true
      commit({ ...saved.wrkout, stacks, cover: saved.wrkout.cover && state.cover?.path === saved.wrkout.cover.path ? state.cover : saved.wrkout.cover, choose: state.choose }, 'replace', own)
      queueMicrotask(() => { leaving.instant = false })
    } else commit(state, 'replace', own)
    const pop = (e: PopStateEvent) => {
      if (pendingBacks > 0) { pendingBacks--; return }
      const s = e.state as { wrkout?: Nav; depth?: number } | null
      if (!s?.wrkout) return
      depth = s.depth ?? 0
      leaving.instant = Boolean((e as PopStateEvent & { hasUAVisualTransition?: boolean }).hasUAVisualTransition)
      commit(s.wrkout, 'none')
      queueMicrotask(() => { leaving.instant = false })
    }
    addEventListener('popstate', pop)
    return () => removeEventListener('popstate', pop)
  }, [])
  return <InitialNav value={initial}>{children}</InitialNav>
}

/** A real link, so it can be read out and long-pressed, that moves inside the app when tapped. */
export function A({ href, onClick, ...p }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  return <a href={href} draggable={false} {...p} onClick={(e) => { onClick?.(e); if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); nav.go(href) }} />
}

/** Runs when the current tab is tapped again. */
export function useTabReset(f: () => void) {
  const tab = use(TabContext), ref = useRef(f)
  useEffect(() => { ref.current = f })
  useEffect(() => { if (!tab) return; const g = () => ref.current(); resets[tab].add(g); return () => { resets[tab].delete(g) } }, [tab])
}
const TabContext = createContext<TabId | null>(null)

/* ── One tab: its root and everything pushed on top ── */
export function TabStack({ tab, active, root, render }: { tab: TabId; active: boolean; root: ReactNode; render: (path: string) => ReactNode }) {
  const routes = useNav().stacks[tab]
  const [prev, setPrev] = useState(routes)
  const [gone, setGone] = useState<Route[]>([])
  // 0 is in place, 1 is off to the right. Shared by a screen and the one below it, so they always move together.
  const [positions] = useState(() => new Map<string, MotionValue<number>>(routes.map((r) => [r.key, motionValue(0)])))
  if (prev !== routes) {
    setPrev(routes)
    const left = prev.filter((r) => !routes.some((x) => x.key === r.key))
    if (left.length) setGone((g) => [...g.filter((r) => !routes.some((x) => x.key === r.key)), ...left])
  }
  const at = (key: string) => { let v = positions.get(key); if (!v) positions.set(key, (v = motionValue(leaving.instant ? 0 : 1))); return v }
  const list = [...routes, ...gone.filter((r) => !routes.some((x) => x.key === r.key))]
  const top = routes.at(-1)?.key
  return (
    <TabContext value={tab}>
      <div className="tab-stack" data-active={active} inert={!active}>
        <Layer over={list[0] && at(list[0].key)} current={!top}>{root}</Layer>
        {list.map((r, i) => {
          const live = routes.includes(r)
          return <Layer key={r.key} p={at(r.key)} over={list[i + 1] && at(list[i + 1]!.key)} current={r.key === top} live={live} onGone={() => { positions.delete(r.key); setGone((g) => g.filter((x) => x.key !== r.key)) }}>{render(r.path)}</Layer>
        })}
      </div>
    </TabContext>
  )
}

function Layer({ p, over, current, live = true, onGone, children }: { p?: MotionValue<number>; over?: MotionValue<number>; current: boolean; live?: boolean; onGone?: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null), dim = useRef<HTMLDivElement>(null), goneRef = useRef(onGone)
  useEffect(() => { goneRef.current = onGone })
  useLayoutEffect(() => {
    const el = ref.current!, fade = reduced()
    const draw = () => {
      const x = p?.get() ?? 0, above = over ? 1 - over.get() : 0
      if (fade) el.style.opacity = String(1 - x)
      // The layer below trails at a quarter of the distance, as in UIKit.
      else el.style.transform = x || above ? `translate3d(${x * 100 - above * 24}%,0,0)` : ''
      dim.current!.style.opacity = String(fade ? 0 : above * 0.45)
      el.style.visibility = above >= 1 || x >= 1 ? 'hidden' : ''
    }
    const off = [p?.on('change', draw), over?.on('change', draw)]
    draw()
    return () => { for (const f of off) f?.() }
  }, [p, over])
  useEffect(() => {
    if (!p) return
    if (live) { if (p.get() !== 0) spring(p, 0); return }
    if (leaving.instant) { p.set(1); goneRef.current?.(); return }
    const v = leaving.velocity; leaving.velocity = undefined
    let on = true
    void spring(p, 1, v).then(() => { if (on) goneRef.current?.() })
    return () => { on = false }
  }, [p, live])
  // Swipe back from anywhere, following the finger. Controls that slide sideways claim the gesture first.
  useEffect(() => {
    if (!p || !current) return
    const el = ref.current!
    let from = 0
    return attachDrag(el, {
      axis: 'x', blockEdge: true, claim: ({ dx }, t) => dx > 0 && !t.closest('[data-noswipe]'), onStart: () => { p.stop(); from = p.get() },
      onMove: ({ dx }) => p.set(Math.max(0, from + dx / el.offsetWidth)),
      onEnd: ({ vx }) => {
        const w = el.offsetWidth
        if (vx > -50 && p.get() * w + project(vx) > w / 2) { leaving.velocity = vx / w; nav.back() } else spring(p, 0, vx / w)
      },
    })
  }, [p, current])
  return <div ref={ref} className={`layer${p ? ' pushed' : ''}`} inert={!current}>{children}<div ref={dim} className="layer-dim" /></div>
}
