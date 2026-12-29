import { animate, type MotionValue } from 'motion/react'

/** Critically damped by default. A little bounce only where a flick gave the thing momentum. */
export const SPRING = { type: 'spring', bounce: 0, duration: 0.42 } as const
export const FLICK = { type: 'spring', bounce: 0.14, duration: 0.42 } as const
const FADE = { duration: 0.18, ease: 'easeOut' } as const

export const reduced = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches
export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
/** Where a flick would come to rest: the projection from Apple's "Designing Fluid Interfaces". */
export const project = (velocity: number, d = 0.99) => ((velocity / 1000) * d) / (1 - d)
/** Past an edge the content follows less and less, instead of stopping dead. */
export const rubber = (over: number, size: number) => (over * size * 0.55) / (size + 0.55 * Math.abs(over))

/** Moves a value with a spring from wherever it is now. `velocity` is in units of the value per second. */
export function spring(v: MotionValue<number>, to: number, velocity?: number) {
  if (reduced()) return animate(v, to, FADE)
  return animate(v, to, velocity === undefined ? SPRING : { ...FLICK, velocity })
}

type Point = { x: number; y: number; t: number }
export type Drag = { dx: number; dy: number; vx: number; vy: number }
type Options = {
  axis: 'x' | 'y'
  /** Called once the finger has picked a direction. Return false to leave the gesture to scrolling or to a parent. */
  claim?: (d: { dx: number; dy: number }, target: Element) => boolean
  onDown?: (target: Element) => void
  onStart?: () => void
  onMove: (d: Drag) => void
  onEnd: (d: Drag) => void
  /** The finger left without a drag, for example after a tap that caught something mid-flight. */
  onTap?: () => void
  /** Stops iOS from starting its own back swipe at the edge of the screen. */
  blockEdge?: boolean
}
const SLOP = 8
// The innermost element that claims a gesture owns it, so a sheet and a row inside it never both move.
let owner: object | null = null

/** 1:1 dragging for touch and mouse. Touch events rather than pointer events, because only a cancelled touchmove can take a gesture back from iOS scrolling. */
export function attachDrag(el: HTMLElement, o: Options) {
  const me = {}
  let start: Point | null = null, origin: Point | null = null, target: Element = el, samples: Point[] = []
  const info = (): Drag => {
    const last = samples.at(-1)!, first = samples.find((s) => last.t - s.t < 90) ?? last, dt = Math.max(1, last.t - first.t)
    const still = performance.now() - last.t > 80 // a finger that paused before lifting has no velocity
    return { dx: last.x - origin!.x, dy: last.y - origin!.y, vx: still ? 0 : ((last.x - first.x) / dt) * 1000, vy: still ? 0 : ((last.y - first.y) / dt) * 1000 }
  }
  const down = (x: number, y: number, at: EventTarget | null) => { owner = null; origin = null; target = at instanceof Element ? at : el; start = { x, y, t: performance.now() }; samples = [start]; o.onDown?.(target) }
  const move = (x: number, y: number, e: Event) => {
    if (!start) return
    const now = { x, y, t: performance.now() }
    if (!origin) {
      if (owner) { start = null; return }
      const dx = x - start.x, dy = y - start.y
      if (Math.max(Math.abs(dx), Math.abs(dy)) < SLOP) return
      const mine = o.axis === 'x' ? Math.abs(dx) > Math.abs(dy) : Math.abs(dy) >= Math.abs(dx)
      if (!mine || (o.claim && !o.claim({ dx, dy }, target)) || (e.type === 'touchmove' && !e.cancelable)) { start = null; o.onTap?.(); return }
      owner = me; origin = now; samples = [now]; o.onStart?.()
    }
    if (e.cancelable) e.preventDefault()
    samples.push(now); if (samples.length > 12) samples.shift()
    o.onMove(info())
  }
  const up = () => { if (!start) return; start = null; if (origin) { const d = info(); origin = null; o.onEnd(d) } else o.onTap?.() }

  let touched = 0 // iOS repeats a tap as mouse events; those are ignored
  const ts = (e: TouchEvent) => {
    touched = performance.now()
    if (e.touches.length !== 1) return up()
    const t = e.touches[0]!
    if (o.blockEdge && t.clientX < 24 && e.cancelable && !(e.target as Element).closest('a, button, input')) e.preventDefault()
    down(t.clientX, t.clientY, e.target)
  }
  const tm = (e: TouchEvent) => { const t = e.touches[0]!; move(t.clientX, t.clientY, e) }
  const mm = (e: MouseEvent) => move(e.clientX, e.clientY, e)
  const mu = () => {
    removeEventListener('mousemove', mm); removeEventListener('mouseup', mu)
    if (origin) { const stop = (e: Event) => { e.preventDefault(); e.stopPropagation() }; addEventListener('click', stop, { capture: true, once: true }); setTimeout(() => removeEventListener('click', stop, { capture: true }), 0) }
    up()
  }
  const md = (e: MouseEvent) => { if (e.button !== 0 || (touched && performance.now() - touched < 1000)) return; down(e.clientX, e.clientY, e.target); addEventListener('mousemove', mm); addEventListener('mouseup', mu) }
  el.addEventListener('touchstart', ts, { passive: !o.blockEdge }); el.addEventListener('touchmove', tm, { passive: false }); el.addEventListener('touchend', up); el.addEventListener('touchcancel', up); el.addEventListener('mousedown', md)
  return () => { el.removeEventListener('touchstart', ts); el.removeEventListener('touchmove', tm); el.removeEventListener('touchend', up); el.removeEventListener('touchcancel', up); el.removeEventListener('mousedown', md); mu() }
}
