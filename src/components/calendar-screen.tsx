'use client'
import { motionValue } from 'motion/react'
import { useQuery, type UseQueryResult } from '@tanstack/react-query'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { api } from '@/lib/api'
import { addDays, addMonths, diffDays, endOfMonth, formatDayMonth, formatMonth, formatShort, startOfMonth, startOfWeek, type Day } from '@/lib/dates'
import { attachDrag, clamp, project, reduced, rubber, spring } from '@/lib/motion'
import type { Plan } from '@/server/plans'
import type { DayNote } from '@/server/schedule'
import type { CalendarEntry, Category } from '@/server/training'
import { describe, MonthGrid, monthRows, useByDay, useColors, weekOf, YearGrid, type ByDay, type Cats } from './calendar'
import { Back, Flame, Next, Repeat } from './icons'
import { nav, useTabReset } from './nav'
import { PlanRow } from './plans'
import { usePrefill } from './train'
import { GlassButton, Group, Loaded, Num, Row, Screen, Segmented, Tile } from './ui'
import { DaySheet } from './workout'

type View = 'week' | 'month' | 'year'
type Data = { today: Day; entries: CalendarEntry[]; plans: Plan[]; notes: DayNote[]; categories: Category[]; streak: { current: number; longest: number } }
const span = (v: View, d: Day): [Day, Day] => (v === 'week' ? [startOfWeek(d), addDays(startOfWeek(d), 6)] : v === 'month' ? [startOfMonth(d), endOfMonth(d)] : [`${d.slice(0, 4)}-01-01`, `${d.slice(0, 4)}-12-31`])
/** Periods are counted from today: 0 is now, -1 the one before. Planning reaches half a year ahead. */
const AHEAD = { week: 26, month: 6, year: 1 }
const dayAt = (v: View, now: Day, i: number) => (v === 'week' ? addDays(now, 7 * i) : v === 'month' ? addMonths(now, i) : `${Number(now.slice(0, 4)) + i}-01-01`)
function indexOf(v: View, now: Day, d: Day) {
  if (v === 'week') return diffDays(startOfWeek(now), startOfWeek(d)) / 7
  const y = Number(d.slice(0, 4)) - Number(now.slice(0, 4))
  return v === 'year' ? y : y * 12 + Number(d.slice(5, 7)) - Number(now.slice(5, 7))
}
const useCalendar = (from: Day, to: Day) => useQuery({ queryKey: ['calendar', from, to], queryFn: () => api<Data>(`/calendar?from=${from}&to=${to}`) })

function deviceDay(): Day { const n = new Date(); return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}` }

export function CalendarScreen() {
  const [now, setNow] = useState(deviceDay)
  const [view, setView] = useState<View>('month'), [index, setIndex] = useState(0), [day, setDay] = useState<Day | null>(null)
  const [zoom, setZoom] = useState<'' | 'zoom' | 'zoom out'>('')
  const [from, to] = span(view, dayAt(view, now, index))
  const query = useCalendar(from, to)
  // The server knows the owner's time zone; the device date is only the first guess.
  if (query.data && query.data.today !== now) setNow(query.data.today)
  const change = (v: View) => {
    const order = ['week', 'month', 'year']
    // Looking at the current period, stay on now. Otherwise open the period that contains what was on screen.
    setZoom(order.indexOf(v) > order.indexOf(view) ? 'zoom out' : 'zoom'); setIndex(index === 0 ? 0 : Math.min(AHEAD[v], indexOf(v, now, dayAt(view, now, index)))); setView(v)
  }
  const openMonth = (d: Day) => { const i = indexOf('month', now, d); setZoom('zoom'); setIndex(Math.min(AHEAD.month, i)); setView('month') }
  useTabReset(() => setIndex(0))
  const cats = useColors(query.data?.categories ?? [])
  return (
    <Screen title="Calendar" large trailing={index !== 0 && <GlassButton className="text enter" onClick={() => setIndex(0)}>Today</GlassButton>}>
      <Segmented label="Period" value={view} onChange={change} options={[{ value: 'week', label: 'Week' }, { value: 'month', label: 'Month' }, { value: 'year', label: 'Year' }]} />
      <div className="period">
        <h2 aria-live="polite">{view === 'week' ? `${formatDayMonth(from)} to ${formatDayMonth(to)}` : view === 'month' ? formatMonth(from) : from.slice(0, 4)}</h2>
        <div style={{ display: 'flex' }}>
          <button type="button" className="icon-btn accent" aria-label={`Previous ${view}`} onClick={() => setIndex(index - 1)}><Back size={22} /></button>
          <button type="button" className="icon-btn accent" aria-label={`Next ${view}`} disabled={index >= AHEAD[view]} onClick={() => setIndex(index + 1)}><Next size={22} /></button>
        </div>
      </div>
      <Pager key={view} view={view} now={now} index={index} setIndex={setIndex} onSelect={setDay} onOpen={openMonth} zoom={zoom} />
      <Loaded query={query as UseQueryResult<Data>}>{(d) => <Totals d={d} view={view} />}</Loaded>
      <Upcoming now={now} cats={cats} />
      {day && query.data && <DaySheet day={day} today={now} cats={cats} onClose={() => setDay(null)} />}
    </Screen>
  )
}

/** Periods sit side by side on one long track that follows the finger. Only the visible one and its neighbours exist. */
function Pager({ view, now, index, setIndex, onSelect, onOpen, zoom }: { view: View; now: Day; index: number; setIndex: (i: number) => void; onSelect: (d: Day) => void; onOpen: (d: Day) => void; zoom: string }) {
  const box = useRef<HTMLDivElement>(null), track = useRef<HTMLDivElement>(null), end = AHEAD[view]
  const [x] = useState(() => motionValue(index)), [height, setHeight] = useState<number | undefined>(undefined)
  const latest = useRef({ index, setIndex })
  useEffect(() => { latest.current = { index, setIndex } })
  useLayoutEffect(() => { const draw = (v: number) => { track.current!.style.transform = `translate3d(${-v * 100}%,0,0)` }; draw(x.get()); return x.on('change', draw) }, [x])
  useEffect(() => { if (Math.abs(index - x.get()) > 1.6 || reduced()) x.jump(index); else if (x.get() !== index) spring(x, index) }, [index, x])
  useLayoutEffect(() => {
    const leaf = track.current!.querySelector<HTMLElement>(`[data-i="${index}"]`)!
    const measure = () => setHeight(leaf.offsetHeight)
    measure()
    const ro = new ResizeObserver(measure); ro.observe(leaf)
    return () => ro.disconnect()
  }, [index])
  useEffect(() => {
    const el = box.current!, w = () => el.clientWidth
    let from = 0
    return attachDrag(el, {
      axis: 'x', onDown: () => x.stop(), onStart: () => { from = x.get() },
      onMove: ({ dx }) => { const v = from - dx / w(); x.set(v > end ? end + rubber(v - end, 1) * 0.6 : v) },
      onEnd: ({ vx }) => {
        const i = latest.current.index, to = clamp(Math.round(x.get() - project(vx) / w()), i - 1, Math.min(end, i + 1))
        spring(x, to, -vx / w()); if (to !== i) latest.current.setIndex(to)
      },
      onTap: () => { if (x.get() !== latest.current.index) spring(x, latest.current.index) },
    })
  }, [x, end])
  return (
    <div className={`pager ${zoom}`} ref={box} style={{ height, transition: height === undefined ? 'none' : undefined }} data-noswipe>
      <div className="track" ref={track}>
        {[index - 1, index, index + 1].filter((i) => i <= end).map((i) => <div className="leaf" key={i} data-i={i} style={{ left: `${i * 100}%` }} inert={i !== index}><Leaf view={view} now={now} index={i} onSelect={onSelect} onOpen={onOpen} /></div>)}
      </div>
    </div>
  )
}
const NONE: CalendarEntry[] = [], NO_PLANS: Plan[] = [], NO_CATS: Category[] = [], NO_NOTES: DayNote[] = []
function Leaf({ view, now, index, onSelect, onOpen }: { view: View; now: Day; index: number; onSelect: (d: Day) => void; onOpen: (d: Day) => void }) {
  const [from, to] = span(view, dayAt(view, now, index))
  const q = useCalendar(from, to)
  const byDay = useByDay(q.data?.entries ?? NONE, q.data?.plans ?? NO_PLANS), cats = useColors(q.data?.categories ?? NO_CATS)
  if (view === 'month') return <div style={{ minHeight: 25 + monthRows(from, to) * 54 }}><MonthGrid from={from} to={to} byDay={byDay} today={now} cats={cats} onSelect={onSelect} /></div>
  if (view === 'year') return <YearGrid year={Number(from.slice(0, 4))} byDay={byDay} today={now} cats={cats} onOpen={onOpen} />
  return <Week from={from} now={now} byDay={byDay} notes={q.data?.notes ?? NO_NOTES} cats={cats} onSelect={onSelect} />
}
function Week({ from, now, byDay, notes, cats, onSelect }: { from: Day; now: Day; byDay: ByDay; notes: DayNote[]; cats: Cats; onSelect: (d: Day) => void }) {
  return (
    <div className="week-list list">{weekOf(from).map((day) => {
      const list = byDay.get(day), note = notes.filter((n) => n.localDate === day).map((n) => n.title).join(', ')
      return (
        <button type="button" key={day} className={`row week-day${day === now ? ' today' : day > now ? ' later' : ''}`} aria-label={[describe(day, list, now, cats), note].filter(Boolean).join(', ')} aria-current={day === now ? 'date' : undefined} onClick={() => onSelect(day)}>
          <span className="when"><span>{formatShort(day).slice(0, 3)}</span><span className="date num">{Number(day.slice(8))}</span></span>
          <span className="acts">
            {list?.map((e) => <span className="act" key={e.key}><i className={e.planned ? 'mark plan' : 'mark'} style={{ background: cats.get(e.categoryId)?.color }} /><span className="row-title">{e.title}</span>{e.planned && <span className="row-sub">{[day < now ? 'Not done' : 'Planned', e.detail].filter(Boolean).join(' · ')}</span>}</span>)}
            {note && <span className="row-title rest">{note}</span>}
            {!list && !note && <span className="row-title rest">{day > now ? 'Nothing planned' : day === now ? 'Nothing yet' : 'Nothing logged'}</span>}
          </span>
        </button>
      )
    })}</div>
  )
}

/** What is coming, plus what was planned in the past two weeks and never happened, so it can be moved or removed. */
function Upcoming({ now, cats }: { now: Day; cats: Cats }) {
  const q = usePrefill(), [all, setAll] = useState(false)
  // The schedule repeats without end: of its sessions the coming four weeks are enough, and a missed one only matters for a few days.
  const list = q.data?.plans.filter((p) => p.localDate >= addDays(now, p.seriesId ? -3 : -14)) ?? []
  if (!q.data) return null
  return (
    <Group title="Planned" action={<button type="button" onClick={() => nav.choose(addDays(now, 1))}>Plan a workout</button>}>
      {list.length === 0 ? <p className="muted" style={{ padding: 'var(--pad)' }}>Nothing planned yet.</p> : (all ? list : list.slice(0, 6)).map((p) => <PlanRow key={p.id} p={p} cat={cats.get(p.categoryId)} today={now} />)}
      {!all && list.length > 6 && <button type="button" className="row accent" onClick={() => setAll(true)}><span className="row-title">Show all {list.length}</span></button>}
      <Row href="/settings/schedule" icon={<Tile><Repeat size={19} /></Tile>} title="Training schedule" />
    </Group>
  )
}

function Totals({ d, view }: { d: Data; view: View }) {
  const counts = useMemo(() => { const m = new Map<string, number>(); for (const e of d.entries) m.set(e.categoryId, (m.get(e.categoryId) ?? 0) + 1); return m }, [d.entries])
  const shown = d.categories.filter((c) => !c.deleted || counts.has(c.id))
  const { current, longest } = d.streak
  return (
    <div className="cards" style={{ marginTop: 18 }}>
      <section className="card pad" aria-label="Training streak">
        <div className="streak">
          <span className="flame"><Flame size={30} /></span>
          {longest === 0 ? <div><p className="stat">No streak yet</p><p className="foot">It starts with your first workout and grows every week you train.</p></div>
            : <div><p className="stat"><Num>{`${current}`}</Num> {current === 1 ? 'week' : 'weeks'} in a row</p><p className="foot">{current === 0 ? 'One workout this week starts a streak' : 'At least one workout every week'}</p></div>}
        </div>
        {longest > 0 && <><div className="gauge" style={{ marginTop: 14 }} aria-hidden><i style={{ translate: `${(current / longest) * 100 - 100}% 0` }} /></div>
        <p className="foot" style={{ marginTop: 8 }}>{current > 0 && current === longest ? 'This is your longest streak' : `Your longest is ${longest} ${longest === 1 ? 'week' : 'weeks'}`}</p></>}
      </section>
      <section className="card pad tally" aria-label={`This ${view} by activity`}>
        <p className="stat"><Num>{`${d.entries.length}`}</Num> {d.entries.length === 1 ? 'workout' : 'workouts'} <span className="unit">completed</span></p>
        {d.entries.length > 0 && <div className="bar" aria-hidden>{shown.filter((c) => counts.get(c.id)).map((c) => <i key={c.id} style={{ flexGrow: counts.get(c.id), background: c.color }} />)}</div>}
        <div className="legend">{shown.map((c) => <span key={c.id} className={counts.get(c.id) ? '' : 'muted'}><i className="dot" style={{ background: c.color }} />{c.name} <b className="num">{counts.get(c.id) ?? 0}</b></span>)}</div>
        {d.entries.length + d.plans.length > 0 && <div className="legend quiet"><span><i className="dot" style={{ background: shown[0]?.color }} />Completed</span><span><i className="dot plan" style={{ background: shown[0]?.color }} />Planned{d.plans.length > 0 && <> <b className="num">{d.plans.length}</b></>}</span></div>}
      </section>
    </div>
  )
}
