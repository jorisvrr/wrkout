'use client'
import { useState, type CSSProperties } from 'react'

function niceMax(v: number) {
  const p = 10 ** Math.floor(Math.log10(Math.max(1, v)))
  return [1, 1.5, 2, 3, 4, 5, 6, 8, 10].map((x) => x * p).find((x) => x >= v)!
}
const short = (v: number) => (v >= 1000 ? `${+(v / 1000).toFixed(1)}k` : `${+v.toFixed(1)}`)
type Props = { values: (number | null)[]; x: (i: number) => string | null; label: string; describe: (i: number) => string; picked: number | null; onPick: (i: number | null) => void; high?: (v: number, i: number) => boolean; usual?: number | null; axis?: (v: number) => string; height?: number; max?: number }

/** Rounded bars on two quiet gridlines. A tap or a sideways drag picks a bar; the parent shows its value. */
export function BarChart({ values, x, label, describe, picked, onPick, high, usual, axis = short, height = 116, max }: Props) {
  const top = max ?? niceMax(Math.max(1, usual ?? 0, ...values.map((v) => v ?? 0)))
  const [active, setActive] = useState(false)
  const choose = (e: React.PointerEvent<HTMLElement>) => {
    const r = e.currentTarget.querySelector('.plot')!.getBoundingClientRect()
    onPick(Math.min(values.length - 1, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * values.length))))
  }
  const step = (d: number) => onPick(Math.min(values.length - 1, Math.max(0, (picked ?? values.length - 1) + d)))
  return (
    <div className={`chart${picked === null ? '' : ' picking'}`} style={{ '--h': `${height}px` } as CSSProperties} data-noswipe
      role="slider" tabIndex={0} aria-label={label} aria-valuemin={0} aria-valuemax={values.length - 1} aria-valuenow={picked ?? values.length - 1} aria-valuetext={picked === null ? label : describe(picked)}
      onPointerDown={(e) => { setActive(true); choose(e) }} onPointerMove={(e) => { if (active) choose(e) }} onPointerUp={() => setActive(false)} onPointerCancel={() => setActive(false)} onPointerLeave={() => setActive(false)}
      onKeyDown={(e) => { if (e.key === 'ArrowRight') step(1); else if (e.key === 'ArrowLeft') step(-1); else if (e.key === 'Escape' && picked !== null) { e.stopPropagation(); onPick(null) } }} onBlur={() => onPick(null)}>
      <div className="grid" aria-hidden>{[1, 0.5].map((f) => <span key={f}><i style={{ top: `${(1 - f) * 100}%` }} /><b style={{ top: `${(1 - f) * 100}%` }}>{axis(top * f)}</b></span>)}</div>
      <div className="plot" aria-hidden>
        {values.map((v, i) => <span className="slot" key={i}><i className={`bar${v === null || v === 0 ? ' none' : high?.(v, i) ? ' high' : ''}${i === picked ? ' picked' : ''}`} style={{ height: `${((v ?? 0) / top) * 100}%`, '--i': i } as CSSProperties} /></span>)}
        {usual != null && <span className="usual" style={{ bottom: `${(usual / top) * 100}%`, right: 0 }} />}
      </div>
      <div className="x" aria-hidden>{values.map((_, i) => <span key={i}>{x(i)}</span>)}</div>
    </div>
  )
}
