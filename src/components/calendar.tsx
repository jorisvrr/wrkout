'use client'
import { memo, useMemo } from 'react'
import { km, minutes } from '@/lib/api'
import { addDays, endOfMonth, formatDay, formatMonthName, range, startOfWeek, weekday, type Day } from '@/lib/dates'
import type { Plan } from '@/server/plans'
import type { CalendarEntry, Category } from '@/server/training'
import { Dumbbell, Stopwatch } from './icons'
import { Tile } from './ui'

/** One mark in the calendar. A plan and the workout that completes it share a key, so the mark stays and only its colour fills in. */
export type Mark = { key: string; localDate: Day; categoryId: string; title: string; planned: boolean; at: string; /** Planned distance or duration. */ detail?: string }
export type ByDay = Map<Day, Mark[]>
export function useByDay(entries: CalendarEntry[], plans: Plan[]): ByDay {
  return useMemo(() => {
    const m: ByDay = new Map()
    const marks: Mark[] = [...entries.map((e) => ({ ...e, key: e.planId ?? e.id, planned: false })), ...plans.map((p) => ({ ...p, key: p.id, planned: true, detail: p.distanceM ? km(p.distanceM) : p.durationMin ? minutes(p.durationMin) : undefined }))]
    for (const e of marks.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))) m.set(e.localDate, [...(m.get(e.localDate) ?? []), e])
    return m
  }, [entries, plans])
}
export const useColors = (categories: Category[]) => useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories])
export type Cats = Map<string, Category>

/** Black or white, whichever reads better on a colour the owner picked. */
export function inkOn(hex: string) {
  const l = [1, 3, 5].map((i) => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 })
  const lum = 0.2126 * l[0]! + 0.7152 * l[1]! + 0.0722 * l[2]!
  return (lum + 0.05) / 0.056 > 1.05 / (lum + 0.05) ? '#111211' : '#ffffff'
}
export function CategoryTile({ cat, big }: { cat?: Category; big?: boolean }) {
  const Icon = cat?.mode === 'sets' ? Dumbbell : Stopwatch
  return <span className={big ? 'tile big' : 'tile'} style={cat && ({ '--c': cat.color, background: cat.color, color: inkOn(cat.color) } as React.CSSProperties)}><Icon size={big ? 25 : 19} /></span>
}
export { Tile }

export function describe(day: Day, list: Mark[] | undefined, today: Day, cats: Cats) {
  const names = (planned: boolean) => list?.filter((e) => e.planned === planned).map((e) => cats.get(e.categoryId)?.name ?? 'Activity').join(', ')
  const done = names(false), planned = names(true)
  const parts = [formatDay(day), day === today && 'today', done, planned && `planned: ${planned}`, !done && !planned && (day > today ? 'nothing planned' : 'nothing logged')]
  return parts.filter(Boolean).join(', ')
}

/** One mark per workout, so nothing on a busy day is hidden. Completed is the full colour, planned a quarter of it. */
export const Marks = ({ list, cats }: { list?: Mark[]; cats: Cats }) => <span className="marks">{list?.map((e) => <i key={e.key} className={e.planned ? 'mark plan' : 'mark'} style={{ background: cats.get(e.categoryId)?.color }} />)}</span>

/** The faint surface behind a day: a trace of the activity's colour, running from the first into the last on a busy day. */
function wash(list: Mark[] | undefined, cats: Cats) {
  if (!list?.length) return undefined
  const tint = (e: Mark, share: number) => `color-mix(in srgb, ${cats.get(e.categoryId)?.color ?? '#8a93a0'} ${e.planned ? share / 4 : share}%, transparent)`
  return { '--w1': tint(list[0]!, 22), '--w2': tint(list.at(-1)!, list.length > 1 ? 22 : 11) }
}

const LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S']
export const monthRows = (from: Day, to: Day) => Math.ceil((weekday(from) + range(from, to).length) / 7)
export function MonthGrid({ from, to, byDay, today, cats, onSelect }: { from: Day; to: Day; byDay: ByDay; today: Day; cats: Cats; onSelect: (d: Day) => void }) {
  return (
    <div>
      <div className="weekdays" aria-hidden>{LETTERS.map((l, i) => <span key={i}>{l}</span>)}</div>
      <div className="month">
        {range(from, to).map((d, i) => {
          const list = byDay.get(d)
          return (
            <button type="button" key={d} className={`day${list?.length ? ' busy' : ''}${d === today ? ' today' : d > today ? ' later' : ''}`} style={{ ...wash(list, cats), ...(i === 0 ? { gridColumnStart: weekday(d) + 1 } : {}) } as React.CSSProperties} aria-label={describe(d, list, today, cats)} aria-current={d === today ? 'date' : undefined} onClick={() => onSelect(d)}>
              <span className="date num">{Number(d.slice(8))}</span><Marks list={list} cats={cats} />
            </button>
          )
        })}
      </div>
    </div>
  )
}

/** Twelve small months. A rest day is a pinpoint, a training day a disc shared by its activities; a tap opens the month. */
export const YearGrid = memo(function YearGrid({ year, byDay, today, cats, onOpen }: { year: number; byDay: ByDay; today: Day; cats: Cats; onOpen: (month: Day) => void }) {
  return (
    <div className="year">
      {Array.from({ length: 12 }, (_, i): Day => `${year}-${String(i + 1).padStart(2, '0')}-01`).map((from) => {
        const days = range(from, endOfMonth(from)), marks = days.flatMap((d) => byDay.get(d) ?? [])
        const done = marks.filter((e) => !e.planned).length, planned = marks.length - done
        const now = today.slice(0, 7) === from.slice(0, 7)
        return (
          <button type="button" key={from} className={`mini${now ? ' now' : ''}`} aria-label={`${formatMonthName(from)}: ${done} ${done === 1 ? 'workout' : 'workouts'}${planned ? `, ${planned} planned` : ''}. Open month`} onClick={() => onOpen(from)}>
            <span className="mini-head"><b>{formatMonthName(from).slice(0, 3)}</b>{done > 0 && <span className="num">{done}</span>}</span>
            <span className="mini-days">
              {days.map((d, i) => {
                const list = byDay.get(d)
                return <span key={d} className={`c${list?.length ? ' busy' : ''}${d > today ? ' later' : ''}${d === today ? ' today' : ''}`} style={i === 0 ? { gridColumnStart: weekday(d) + 1 } : undefined}><span>{list?.map((e) => <i key={e.key} className={e.planned ? 'mark plan' : 'mark'} style={{ background: cats.get(e.categoryId)?.color }} />)}</span></span>
              })}
            </span>
          </button>
        )
      })}
    </div>
  )
})
export const weekOf = (d: Day) => range(startOfWeek(d), addDays(startOfWeek(d), 6))
