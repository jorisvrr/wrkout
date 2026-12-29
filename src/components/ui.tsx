'use client'
import { motionValue } from 'motion/react'
import { createContext, use, useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import type { UseQueryResult } from '@tanstack/react-query'
import { attachDrag, clamp, project, reduced, rubber, spring } from '@/lib/motion'
import { Back, Check, Close, Next } from './icons'
import { A, nav, useTabReset } from './nav'

export const FixtureMode = createContext(false)

/* ── Screen: a scroll area under a glass toolbar, with an iOS large title that collapses into it ── */
type ScreenProps = { title: string; children: ReactNode; large?: boolean; sub?: ReactNode; leading?: ReactNode; trailing?: ReactNode; back?: string; heading?: ReactNode; tabbed?: boolean; className?: string }
export function Screen({ title, children, large, sub, leading, trailing, back, heading, tabbed = true, className = '' }: ScreenProps) {
  const scroll = useRef<HTMLDivElement>(null), big = useRef<HTMLHeadingElement>(null), small = useRef<HTMLDivElement>(null), edge = useRef<HTMLDivElement>(null)
  const fixtures = use(FixtureMode)
  useTabReset(() => scroll.current?.scrollTo({ top: 0, behavior: reduced() ? 'auto' : 'smooth' }))
  useEffect(() => {
    const el = scroll.current!
    let frame = 0
    const draw = () => {
      frame = 0
      const y = el.scrollTop
      edge.current!.style.opacity = String(clamp(y / 18, 0, 1))
      if (!big.current) return
      const h = big.current.offsetHeight
      small.current!.style.opacity = String(clamp((y - h * 0.55) / (h * 0.35), 0, 1))
      big.current.style.opacity = String(1 - clamp((y - h * 0.4) / (h * 0.45), 0, 1))
      big.current.style.transform = y < 0 ? `scale(${1 + Math.min(0.08, -y / 900)})` : '' // pulled down, the title grows a little
    }
    const on = () => { frame ||= requestAnimationFrame(draw) }
    draw()
    el.addEventListener('scroll', on, { passive: true })
    return () => { el.removeEventListener('scroll', on); cancelAnimationFrame(frame) }
  }, [large])
  const start = leading ?? (back !== undefined ? <GlassButton label={back ? `Back to ${back}` : 'Back'} onClick={() => nav.back()}><Back size={22} /></GlassButton> : large && fixtures ? <span className="fixture-tag">Fixture data</span> : null)
  return (
    <div className={`screen ${className}`}>
      <div className={`scroll${tabbed ? ' tabbed' : ''}${large ? '' : ' plain'}`} ref={scroll} tabIndex={large ? undefined : 0}>
        <main>
          {large && <header className="large"><h1 ref={big}>{title}</h1>{sub && <p>{sub}</p>}</header>}
          {children}
        </main>
      </div>
      <div className="edge" ref={edge} aria-hidden />
      <div className="toolbar">
        <div>{start}</div>
        <div className="toolbar-title" ref={small} aria-hidden={large || undefined}>{heading ?? (large ? title : <h1>{title}</h1>)}</div>
        <div>{trailing}</div>
      </div>
    </div>
  )
}

/* ── Glass controls ── */
type ButtonProps = { children: ReactNode; onClick?: () => void; label?: string; prominent?: boolean; disabled?: boolean; busy?: boolean; type?: 'button' | 'submit'; form?: string; className?: string }
export function GlassButton({ children, onClick, label, prominent, disabled, busy, type = 'button', form, className = '' }: ButtonProps) {
  return <button type={type} form={form} className={`glass-btn${prominent ? ' prominent' : ' glass'} ${className}`} aria-label={label} aria-busy={busy || undefined} disabled={disabled || busy} onClick={onClick}>{busy ? <Spinner /> : children}</button>
}
export const Spinner = () => <span className="spinner" aria-hidden />

/** The sliding selection of the tab bar and of segmented controls. It can be tapped, or picked up and dragged. */
export function useLens(count: number, index: number, pick: (i: number) => void): [RefObject<HTMLDivElement | null>, RefObject<HTMLSpanElement | null>] {
  const box = useRef<HTMLDivElement>(null), lens = useRef<HTMLSpanElement>(null)
  const [x] = useState(() => motionValue(index))
  const latest = useRef({ index, pick })
  useEffect(() => { latest.current = { index, pick } })
  useEffect(() => { if (x.get() !== index) spring(x, index) }, [index, x])
  useLayoutEffect(() => {
    const draw = (v: number) => { lens.current!.style.transform = `translateX(${v * 100}%) scaleX(${1 + (reduced() ? 0 : Math.min(0.14, Math.abs(x.getVelocity()) * 0.012))})` }
    draw(x.get())
    return x.on('change', draw)
  }, [x])
  useEffect(() => {
    const el = box.current!, item = () => el.clientWidth / count
    let from = 0, mine = false
    return attachDrag(el, {
      axis: 'x',
      onDown: (t) => { mine = [...el.querySelectorAll('[data-seg]')].indexOf(t.closest('[data-seg]')!) === latest.current.index; if (mine) el.dataset.held = '' },
      claim: () => mine || (delete el.dataset.held, false),
      onStart: () => { from = x.get() },
      onMove: ({ dx }) => { const v = from + dx / item(), end = count - 1; x.set(v < 0 ? rubber(v, 1) : v > end ? end + rubber(v - end, 1) : v) },
      onEnd: ({ vx }) => {
        delete el.dataset.held
        const to = clamp(Math.round(x.get() + project(vx) / item()), 0, count - 1)
        spring(x, to, vx / item())
        if (to !== latest.current.index) latest.current.pick(to)
      },
      onTap: () => { delete el.dataset.held },
    })
  }, [count, x])
  return [box, lens]
}
export function Segmented<T extends string>({ options, value, onChange, label }: { options: readonly { value: T; label: string }[]; value: T; onChange: (v: T) => void; label: string }) {
  const [box, lens] = useLens(options.length, options.findIndex((o) => o.value === value), (i) => onChange(options[i]!.value))
  return (
    <div className="segmented" role="group" aria-label={label} data-noswipe>
      <div className="segments" ref={box}>
        <span className="lens" ref={lens} style={{ width: `${100 / options.length}%` }} aria-hidden><i /></span>
        {options.map((o) => <button type="button" data-seg key={o.value} aria-pressed={o.value === value} onClick={() => onChange(o.value)}>{o.label}</button>)}
      </div>
    </div>
  )
}

/* ── Layers above the app: only the top one can be reached ── */
const layers: { el: HTMLElement; born: number }[] = []
let births = 0
function syncLayers() {
  const shell = document.getElementById('shell')
  if (shell) shell.inert = layers.length > 0
  layers.forEach(({ el }, i) => { el.inert = i < layers.length - 1; el.style.zIndex = String(30 + i) })
}
function useLayer(ref: RefObject<HTMLElement | null>, onEscape: () => void) {
  const escape = useRef(onEscape)
  // Counted while rendering: a parent renders before its child, but its effects run after. So a question that opens
  // together with the screen around it still ends up on top.
  const [born] = useState(() => ++births)
  useEffect(() => { escape.current = onEscape })
  useLayoutEffect(() => {
    const el = ref.current!, before = document.activeElement as HTMLElement | null
    layers.push({ el, born }); layers.sort((a, b) => a.born - b.born); syncLayers()
    const first = el.querySelector<HTMLElement>('[data-autofocus]') ?? el.querySelector<HTMLElement>('[tabindex="-1"]')
    if (layers.at(-1)!.el === el) first?.focus({ preventScroll: true })
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && layers.at(-1)?.el === el) { e.stopPropagation(); escape.current() } }
    addEventListener('keydown', key)
    return () => {
      const wasTop = layers.at(-1)?.el === el
      removeEventListener('keydown', key); layers.splice(layers.findIndex((l) => l.el === el), 1); syncLayers()
      if (wasTop && before && before.isConnected && !before.matches('input, textarea, select')) before.focus({ preventScroll: true })
    }
  }, [ref, born])
}
const never = () => () => undefined
/** Portals have no server version, so overlays appear once the page is running. */
export const Overlay = ({ children }: { children: ReactNode }) => (useSyncExternalStore(never, () => true, () => false) ? createPortal(children, document.body) : null)

/* ── Sheet ── */
type Detent = 'medium' | 'large'
type SheetProps = { title: string; onClose: () => void; children: ReactNode; detents?: Detent[]; leading?: ReactNode; trailing?: ReactNode; bare?: boolean; dirty?: boolean; discard?: { title: string; text?: string; action: string } }
const SheetContext = createContext<(after?: () => void) => void>((after) => after?.())
/** Closes the surrounding sheet with its animation, then runs `after`. */
export const useCloseSheet = () => use(SheetContext)

/**
 * A bottom sheet on one spring value: 0 is fully open, `height` is off-screen. The dimming and the shape follow that value,
 * so they stay right while a finger holds it. Without detents it is as tall as its content.
 */
export function Sheet(props: SheetProps) { return <Overlay><SheetBody {...props} /></Overlay> }
function SheetBody({ title, onClose, children, detents, leading, trailing, bare, dirty, discard }: SheetProps) {
  const root = useRef<HTMLDivElement>(null), panel = useRef<HTMLDivElement>(null), body = useRef<HTMLDivElement>(null), scrim = useRef<HTMLDivElement>(null)
  const [y] = useState(() => motionValue(9999))
  const [asking, setAsking] = useState(false), [detent, setDetent] = useState<Detent | null>(detents?.[0] ?? null)
  const s = useRef({ dirty, onClose, height: 0, at: 0, closing: false, after: undefined as (() => void) | undefined })
  useEffect(() => { s.current.dirty = dirty; s.current.onClose = onClose })
  const has = detents?.join() ?? ''

  const point = useCallback((d: Detent | null) => (d === 'medium' ? Math.max(0, s.current.height - root.current!.clientHeight * 0.58) : 0), [])
  const rest = useCallback((d: Detent | null, v?: number) => { s.current.closing = false; s.current.at = point(d); setDetent(d); spring(y, s.current.at, v) }, [point, y])
  const close = useCallback((after?: () => void, v?: number) => {
    s.current.closing = true; s.current.after = after ?? s.current.after
    void spring(y, s.current.height + 24, v).then(() => { if (s.current.closing && y.get() >= s.current.height) { s.current.onClose(); s.current.after?.() } })
  }, [y])
  const dismiss = useCallback((v?: number) => { if (s.current.dirty) { rest(detents?.at(-1) ?? null, v); setAsking(true) } else close(undefined, v) }, [close, rest, has]) // eslint-disable-line

  useLayer(root, () => dismiss())
  useLayoutEffect(() => {
    const el = panel.current!, floating = !has
    const draw = () => {
      const v = y.get(), h = s.current.height, mid = has.includes('medium') ? Math.max(0, h - root.current!.clientHeight * 0.58) : 0
      const open = 1 - clamp((v - mid) / Math.max(1, h - mid), 0, 1)
      // m: 1 is a floating sheet with a margin around it, 0 is attached to the edges at full height.
      const m = floating ? 1 : mid ? clamp(v / mid, 0, 1) : 0
      scrim.current!.style.opacity = String(open)
      if (reduced()) { el.style.opacity = String(open); el.style.transform = `translate3d(0,${Math.min(v, mid)}px,0)` } else el.style.transform = `translate3d(0,${v}px,0)`
      el.style.clipPath = `inset(0 ${8 * m}px ${Math.min(v, mid) + 8 * m}px ${8 * m}px round var(--r-sheet) var(--r-sheet) ${34 * m}px ${34 * m}px)`
    }
    const measure = () => {
      const before = s.current.height
      s.current.height = el.offsetHeight
      const to = point(has.split(',')[0] as Detent || null)
      if (!before) { y.jump(s.current.height); s.current.at = to; spring(y, to) }
      else if (!s.current.closing && !y.isAnimating() && !el.dataset.held && has) { s.current.at = s.current.at ? to : 0; y.set(s.current.at) }
      draw()
    }
    measure()
    const off = y.on('change', draw), ro = new ResizeObserver(measure)
    ro.observe(el); ro.observe(root.current!)
    const state = s.current
    return () => { off(); ro.disconnect(); y.stop(); state.height = 0 }
  }, [y, has, point])
  // At the medium detent the end of the content would sit below the screen, so the scroll area gets shorter.
  useEffect(() => { body.current!.style.marginBottom = detent === 'medium' ? `${s.current.at}px` : '' }, [detent])

  useEffect(() => {
    const el = panel.current!
    let from = 0
    return attachDrag(el, {
      axis: 'y',
      onDown: () => { if (y.isAnimating()) { y.stop(); el.dataset.held = '' } },
      claim: ({ dy }, t) => {
        if (t.closest('textarea') && document.activeElement === t) return false
        if (!body.current!.contains(t)) return true
        const top = body.current!.scrollTop <= 0
        return (dy > 0 && top) || (dy < 0 && has.includes('large') && s.current.at > 0)
      },
      onStart: () => { from = y.get(); el.dataset.held = ''; (document.activeElement as HTMLElement | null)?.blur?.() },
      onMove: ({ dy }) => { const v = from + dy; y.set(v < 0 ? (has ? 0 : rubber(v, 220)) : v) },
      onEnd: ({ vy }) => {
        delete el.dataset.held
        const h = s.current.height, list = (has ? (has.split(',') as Detent[]) : [null]).map((d) => ({ d, y: point(d) }))
        const end = y.get() + project(vy, 0.994)
        const near = list.reduce((a, b) => (Math.abs(b.y - end) < Math.abs(a.y - end) ? b : a))
        const lowest = Math.max(...list.map((p) => p.y))
        if (vy >= 0 && end > lowest + (h - lowest) * 0.45) dismiss(vy); else rest(near.d, vy)
      },
      onTap: () => { if (el.dataset.held !== undefined) { delete el.dataset.held; const d = s.current.at ? 'medium' : has ? 'large' : null; rest(has ? (d as Detent) : null) } },
    })
  }, [y, has, point, rest, dismiss])

  const cycle = () => { if (!detents || detents.length < 2) return dismiss(); rest(detent === 'medium' ? 'large' : 'medium') }
  return (
    <SheetContext value={close}>
      <div className="overlay" ref={root}>
        <div className="scrim" ref={scrim} onClick={() => dismiss()} />
        <div ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} className={`sheet${has ? ' detents' : ''}${bare ? ' bare' : ''}`} onFocusCapture={(e) => { if (has && s.current.at > 0 && (e.target as Element).matches('input, textarea')) rest('large') }}>
          {!bare && (
            <div className="sheet-head">
              <button type="button" className="grabber" aria-label={detents && detents.length > 1 ? (detent === 'medium' ? 'Expand' : 'Make smaller') : 'Close'} onClick={cycle} />
              <div className="toolbar"><div>{leading ?? <GlassButton label="Close" onClick={() => dismiss()}><Close size={20} /></GlassButton>}</div><div className="toolbar-title"><h2>{title}</h2></div><div>{trailing}</div></div>
            </div>
          )}
          <div className="sheet-body" ref={body}>{children}</div>
        </div>
      </div>
      {asking && <Confirm title={discard?.title ?? 'Discard your changes?'} text={discard?.text} action={discard?.action ?? 'Discard changes'} cancel="Keep editing" afterClosing onCancel={() => setAsking(false)} onConfirm={() => { setAsking(false); s.current.dirty = false; close() }} />}
    </SheetContext>
  )
}

/** Asks before something is lost. The destructive choice is red and never the default. */
export function Confirm({ title, text, action, onConfirm, onCancel, cancel = 'Cancel', extra, onDismiss, afterClosing, calm }: { /** For a choice in which nothing is lost. */ calm?: boolean; title: string; text?: string; action: string; /** Runs at once, so the choice counts even if the app is closed during the animation. */ onConfirm: () => void; /** For a choice that takes away the screen this question belongs to: it runs when the question has left. */ afterClosing?: boolean; onCancel: () => void; cancel?: string; extra?: { label: string; onClick: () => void }; /** Runs when neither choice was made. */ onDismiss?: () => void }) {
  const chosen = useRef(false)
  return <Sheet bare title={title} onClose={() => { onCancel(); if (!chosen.current) onDismiss?.() }}><ConfirmBody {...{ title, text, action, onConfirm, cancel, extra, afterClosing, calm }} onChoose={() => { chosen.current = true }} /></Sheet>
}
function ConfirmBody({ title, text, action, onConfirm, cancel, extra, onChoose, afterClosing, calm }: { calm?: boolean; onChoose: () => void; afterClosing?: boolean; title: string; text?: string; action: string; onConfirm: () => void; cancel: string; extra?: { label: string; onClick: () => void } }) {
  const close = useCloseSheet()
  return (
    <div className="confirm">
      <h2>{title}</h2>{text && <p>{text}</p>}
      {extra && <button type="button" className="btn primary" onClick={() => { onChoose(); close(extra.onClick) }}>{extra.label}</button>}
      <button type="button" className={calm ? 'btn' : 'btn danger'} onClick={() => { onChoose(); if (afterClosing) close(onConfirm); else { onConfirm(); close() } }}>{action}</button>
      <button type="button" className="btn" onClick={() => close()}>{cancel}</button>
    </div>
  )
}

/** A link inside a sheet: the next screen opens while the sheet leaves. */
export function SheetLink({ href, className, children, label }: { href: string; className: string; children: ReactNode; label?: string }) {
  const close = useCloseSheet()
  return <A href={href} className={className} aria-label={label} onClick={() => close()}>{children}</A>
}

/* ── Full-screen modal for long editing: slides over everything and only leaves through Cancel or Save ── */
export function Cover({ open, onGone, children, label }: { open: boolean; onGone: () => void; children: ReactNode; label: string }) {
  const ref = useRef<HTMLDivElement>(null), gone = useRef(onGone)
  const [y] = useState(() => motionValue(1))
  useEffect(() => { gone.current = onGone })
  useLayer(ref, () => ref.current?.querySelector<HTMLElement>('.toolbar button')?.click())
  useLayoutEffect(() => {
    const draw = (v: number) => { const el = ref.current!; if (reduced()) el.style.opacity = String(1 - v); else el.style.transform = v ? `translate3d(0,${v * 100}%,0)` : '' }
    draw(y.get())
    return y.on('change', draw)
  }, [y])
  useEffect(() => { let on = true; const a = spring(y, open ? 0 : 1); if (!open) void a.then(() => { if (on) gone.current() }); return () => { on = false } }, [open, y])
  return <div ref={ref} className="cover" role="dialog" aria-modal="true" aria-label={label}><div tabIndex={-1} style={{ display: 'contents' }} />{children}</div>
}

/* ── Menu: grows out of the button that opened it ── */
export type MenuItem = { label: string; icon?: ReactNode; onClick: () => void; danger?: boolean; checked?: boolean; disabled?: boolean } | 'divider'
export function Menu({ label, items, children, className = 'icon-btn', style }: { label: string; items: MenuItem[]; children: ReactNode; className?: string; style?: React.CSSProperties }) {
  const [rect, setRect] = useState<DOMRect | null>(null)
  return (
    <>
      <button type="button" className={className} style={style} aria-label={label} aria-haspopup="menu" aria-expanded={rect !== null} onClick={(e) => setRect(e.currentTarget.getBoundingClientRect())}>{children}</button>
      {rect && <Overlay><MenuPanel label={label} items={items} rect={rect} onClose={() => setRect(null)} /></Overlay>}
    </>
  )
}
function MenuPanel({ label, items, rect, onClose }: { label: string; items: MenuItem[]; rect: DOMRect; onClose: () => void }) {
  const root = useRef<HTMLDivElement>(null), ref = useRef<HTMLDivElement>(null)
  const [t] = useState(() => motionValue(0))
  const shut = useCallback((after?: () => void) => { void spring(t, 0).then(onClose); after?.() }, [t, onClose])
  useLayer(root, () => shut())
  useLayoutEffect(() => {
    const el = ref.current!, w = el.offsetWidth, h = el.offsetHeight
    const right = rect.left + rect.width / 2 > innerWidth / 2, up = rect.bottom + h + 16 > innerHeight
    const left = clamp(right ? rect.right - w : rect.left, 12, innerWidth - w - 12), top = up ? rect.top - h - 6 : rect.bottom + 6
    Object.assign(el.style, { left: `${left}px`, top: `${Math.max(12, top)}px`, transformOrigin: `${rect.left + rect.width / 2 - left}px ${up ? '100%' : '0'}` })
    const draw = (v: number) => { el.style.opacity = String(clamp(v * 1.6, 0, 1)); if (!reduced()) { el.style.transform = `scale(${0.35 + 0.65 * v})`; el.style.filter = v < 0.98 ? `blur(${(1 - v) * 6}px)` : '' } }
    draw(0)
    const off = t.on('change', draw)
    spring(t, 1)
    return off
  }, [rect, t])
  const arrows = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const all = [...ref.current!.querySelectorAll<HTMLElement>('button:not(:disabled)')], i = all.indexOf(document.activeElement as HTMLElement)
    all.at((i + (e.key === 'ArrowDown' ? 1 : -1)) % all.length)?.focus()
  }
  return (
    <div className="overlay" ref={root}>
      <div className="menu-catch" onPointerDown={() => shut()} />
      <div className="menu glass heavy" role="menu" aria-label={label} tabIndex={-1} ref={ref} onKeyDown={arrows}>
        {items.map((it, i) => (it === 'divider' ? <hr key={i} /> : (
          <button type="button" key={it.label} role={it.checked === undefined ? 'menuitem' : 'menuitemcheckbox'} aria-checked={it.checked} className={it.danger ? 'danger' : ''} disabled={it.disabled} onClick={() => shut(it.onClick)}>
            <span>{it.label}</span>{it.checked ? <Check size={18} /> : it.icon}
          </button>
        )))}
      </div>
    </div>
  )
}

/* ── Toast ── */
type ToastAction = { label: string; run: () => void }
type ToastState = { id: number; text: string; action?: ToastAction; kind: 'done' | 'error' }
type Show = (text: string, action?: ToastAction | (() => void), kind?: 'done' | 'error') => void
const ToastContext = createContext<Show>(() => undefined)
/** toast('Saved'), or with an undo: toast('Removed', () => putBack()) */
export const useToast = () => use(ToastContext)
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<ToastState | null>(null)
  const show = useCallback<Show>((text, action, kind = 'done') => setToast({ id: performance.now(), text, kind, action: typeof action === 'function' ? { label: 'Undo', run: action } : action }), [])
  return (
    <ToastContext value={show}>
      {children}
      <div aria-live="polite" className="toasts">{toast && <ToastPill key={toast.id} t={toast} onGone={() => setToast((x) => (x?.id === toast.id ? null : x))} />}</div>
    </ToastContext>
  )
}
function ToastPill({ t, onGone }: { t: ToastState; onGone: () => void }) {
  const ref = useRef<HTMLDivElement>(null), gone = useRef(onGone)
  const [v] = useState(() => motionValue(0))
  const hide = useCallback(() => { void spring(v, 0).then(() => gone.current()) }, [v])
  useLayoutEffect(() => {
    const draw = (x: number) => { const s = ref.current!.style; s.opacity = String(clamp(x * 1.4, 0, 1)); if (!reduced()) s.transform = `translateY(${(1 - x) * 26}px) scale(${0.9 + 0.1 * x})` }
    draw(0)
    const off = v.on('change', draw)
    spring(v, 1)
    const timer = setTimeout(hide, t.action ? 6000 : 2600)
    return () => { off(); clearTimeout(timer) }
  }, [v, hide, t.action])
  return (
    <div className="toast glass heavy" ref={ref} role={t.kind === 'error' ? 'alert' : undefined}>
      {t.kind === 'done' && <span className="tick"><Check size={16} strokeWidth={3} /></span>}<span>{t.text}</span>
      {t.action && <button type="button" onClick={() => { t.action!.run(); hide() }}>{t.action.label}</button>}
    </div>
  )
}

/* ── Grouped lists ── */
export function Group({ title, footer, children, action, label }: { title?: string; footer?: ReactNode; children: ReactNode; action?: ReactNode; label?: string }) {
  return (
    <section className="group" aria-label={label ?? title}>
      {(title || action) && <div className="group-head">{title && <h2>{title}</h2>}{action}</div>}
      <div className="card list">{children}</div>
      {footer && <p className="group-foot">{footer}</p>}
    </section>
  )
}
type RowProps = { icon?: ReactNode; title: ReactNode; sub?: ReactNode; value?: ReactNode; href?: string; onClick?: () => void; chevron?: boolean; danger?: boolean; accent?: boolean; label?: string; disabled?: boolean; tall?: boolean; children?: ReactNode }
export function Row({ icon, title, sub, value, href, onClick, chevron = Boolean(href), danger, accent, label, disabled, tall, children }: RowProps) {
  const inner = <>{icon}<span className="row-main"><span className="row-title">{title}</span>{sub && <span className="row-sub">{sub}</span>}{children}</span>{value !== undefined && <span className="row-value">{value}</span>}{chevron && <Next size={15} strokeWidth={2.8} />}</>
  const c = `row${danger ? ' danger' : ''}${accent ? ' accent' : ''}${tall ? ' tall' : ''}`
  if (href) return <A className={c} href={href} aria-label={label}>{inner}</A>
  return onClick ? <button type="button" className={c} onClick={onClick} aria-label={label} disabled={disabled}>{inner}</button> : <div className={c}>{inner}</div>
}
export const Tile = ({ children, color, ink }: { children: ReactNode; color?: string; ink?: string }) => <span className="tile" style={{ background: color, color: ink }}>{children}</span>

export function Field({ label, children, stacked, hint }: { label: string; children: ReactNode; stacked?: boolean; hint?: string }) {
  return <label className={`row field${stacked ? ' stacked' : ''}`}><span className="row-main"><span className="row-title">{label}</span>{hint && <span className="row-sub">{hint}</span>}</span>{children}</label>
}
export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return <button type="button" role="switch" aria-checked={checked} aria-label={label} className="switch" onClick={() => onChange(!checked)}><i /></button>
}
export function Stepper({ onStep, canLess, canMore, less, more }: { onStep: (d: 1 | -1) => void; canLess: boolean; canMore: boolean; less: string; more: string }) {
  return <span className="stepper"><button type="button" aria-label={less} disabled={!canLess} onClick={() => onStep(-1)}>−</button><i /><button type="button" aria-label={more} disabled={!canMore} onClick={() => onStep(1)}>+</button></span>
}
export function Empty({ icon, title, text, children }: { icon: ReactNode; title: string; text: string; children?: ReactNode }) {
  return <div className="empty"><span className="empty-icon">{icon}</span><h2>{title}</h2><p>{text}</p>{children}</div>
}

/* ── Numbers that roll to their new value, one digit at a time ── */
export function Num({ children, className = '' }: { children: string; className?: string }) {
  const chars = [...children]
  return (
    <span className={`num ${className}`}>
      <span className="sr">{children}</span>
      <span className="roll" aria-hidden>{chars.map((c, i) => (/\d/.test(c) ? <i key={chars.length - i} className="digit" style={{ '--d': c } as React.CSSProperties} /> : <b key={`s${chars.length - i}`} data-c={c} />))}</span>
    </span>
  )
}

/** Keeps sheets above the software keyboard. iOS shrinks only the visual viewport, so CSS alone cannot know its height. */
export function KeyboardInset() {
  useEffect(() => {
    const v = visualViewport
    if (!v) return
    const update = () => {
      const h = v.scale > 1.05 ? 0 : Math.max(0, innerHeight - v.height - v.offsetTop)
      document.documentElement.style.setProperty('--keyboard', `${h > 80 ? h : 0}px`)
      // iOS moves the page to reveal a field and does not always move it back.
      if (h <= 80 && scrollY) scrollTo(0, 0)
    }
    v.addEventListener('resize', update); v.addEventListener('scroll', update)
    return () => { v.removeEventListener('resize', update); v.removeEventListener('scroll', update) }
  }, [])
  return null
}

export function Loaded<T>({ query, children }: { query: UseQueryResult<T>; children: (data: T) => ReactNode }) {
  if (query.data !== undefined) return children(query.data)
  if (query.isError) return <Empty icon={<Sad />} title="This could not be loaded" text={query.error.message}><button type="button" className="btn fit" onClick={() => query.refetch()}>Try again</button></Empty>
  return <div className="loading" role="status"><span className="sr">Loading</span><i /><i /><i /></div>
}
const Sad = () => <Close size={26} />
