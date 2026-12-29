'use client'
import { useState } from 'react'
import { relativeDay } from '@/lib/dates'
import type { LastPerformances } from '@/server/training'
import { Plus, Search } from './icons'
import { Sheet, Tile, useCloseSheet } from './ui'
import { setText } from './workout'

type Props = { exercises: string[]; taken: string[]; last: LastPerformances; today: string; onPick: (name: string) => void; onClose: () => void }
export function ExercisePicker(p: Props) { return <Sheet title="Add exercise" onClose={p.onClose} detents={['large']}><Body {...p} /></Sheet> }

/** Search on top, so the keyboard never covers the results. A name that does not exist yet is created with the same tap. */
function Body({ exercises, taken, last, today, onPick }: Props) {
  const [q, setQ] = useState(''), close = useCloseSheet()
  const name = q.trim(), lower = name.toLowerCase()
  const used = new Set(taken.map((t) => t.toLowerCase()))
  const list = exercises.filter((e) => e.toLowerCase().includes(lower) && !used.has(e.toLowerCase()))
    // Names that start with what was typed come first, then whatever was done most recently.
    .sort((a, b) => Number(b.toLowerCase().startsWith(lower)) - Number(a.toLowerCase().startsWith(lower)) || (last[b.toLowerCase()]?.localDate ?? '').localeCompare(last[a.toLowerCase()]?.localDate ?? '') || a.localeCompare(b))
  const known = exercises.some((e) => e.toLowerCase() === lower) || used.has(lower)
  const pick = (n: string) => { onPick(n); close() }
  const submit = () => { if (name && !used.has(lower)) pick(exercises.find((e) => e.toLowerCase() === lower) ?? name) }
  return (
    <>
      <form className="search" style={{ position: 'sticky', top: 0, zIndex: 1, background: 'var(--raised)' }} onSubmit={(e) => { e.preventDefault(); submit() }}>
        <Search size={18} /><input className="input" data-autofocus placeholder="Search or name a new one" aria-label="Name of the exercise" maxLength={60} autoCapitalize="words" autoCorrect="off" autoComplete="off" enterKeyHint="done" value={q} onChange={(e) => setQ(e.target.value)} />
      </form>
      {used.has(lower) && <p className="muted">{name} is already in this workout.</p>}
      {((name && !known) || list.length > 0) && (
        <div className="card list">
          {name && !known && <button type="button" className="row accent" onClick={submit}><Tile><Plus size={19} /></Tile><span className="row-main"><span className="row-title">Create “{name}”</span></span></button>}
          {list.map((e) => {
            const l = last[e.toLowerCase()], best = l?.sets.filter((s) => !s.warmup).at(0)
            return <button type="button" className="row" key={e} aria-label={e} onClick={() => pick(e)}><span className="row-main"><span className="row-title">{e}</span>{l && <span className="row-sub num">{relativeDay(l.localDate, today)}{best ? `, ${setText(best)}` : ''}</span>}</span><span className="muted"><Plus size={18} /></span></button>
          })}
        </div>
      )}
    </>
  )
}
