'use client'
import { useMutation, useQuery, useQueryClient, type UseMutationResult } from '@tanstack/react-query'
import { useState } from 'react'
import { api, kg, km, minutes, newId } from '@/lib/api'
import { diffDays, formatDay, formatShort, weekday, type Day } from '@/lib/dates'
import { PART_LABEL, PARTS, targetText, WEEKDAYS } from '@/lib/schedule'
import type { Plan, PlanDetail } from '@/server/plans'
import type { CalendarEntry, Category } from '@/server/training'
import type { TodayView } from '@/server/today'
import { CategoryTile, useColors } from './calendar'
import { Check, Next, Repeat } from './icons'
import { nav } from './nav'
import { usePrefill, type Prefill } from './train'
import { Confirm, Field, GlassButton, Group, Loaded, Menu, Row, Sheet, Tile, useCloseSheet, useToast } from './ui'

const near = (d: Day, today: Day) => ({ 0: 'Today', 1: 'Tomorrow' })[diffDays(today, d)]
/** "Today", "Tomorrow", "Fri 2 Jan". */
const dayName = (d: Day, today: Day) => near(d, today) ?? formatShort(d)
/** The same inside a sentence: "today", "tomorrow", "on Fri 2 Jan". */
const onDay = (d: Day, today: Day) => near(d, today)?.toLowerCase() ?? `on ${formatShort(d)}`

/** "Morning · 45 min", "Evening · 5 km". */
export const details = (p: Pick<Plan, 'part' | 'durationMin' | 'distanceM'>) => [p.part && PART_LABEL[p.part], p.distanceM && km(p.distanceM), p.durationMin && minutes(p.durationMin)].filter(Boolean).join(' · ')

type Marks = { entries: CalendarEntry[]; plans: Plan[] }
/** Marks a plan as completed. The segment fills in at once; the server's answer follows. */
export function useComplete() {
  const qc = useQueryClient(), toast = useToast()
  const undo = useMutation({ mutationFn: (workoutId: string) => api(`/workouts/${workoutId}`, { method: 'DELETE' }), onError: (e) => toast(e.message, undefined, 'error') })
  return useMutation({
    mutationFn: ({ p, workoutId }: { p: Pick<Plan, 'id' | 'title' | 'localDate'>; workoutId: string; today: Day }) => api<PlanDetail>(`/plans/${p.id}/complete`, { method: 'POST', body: { workoutId } }),
    onMutate: ({ p, workoutId, today }) => {
      const fill = <T extends Marks>(m: T): T => {
        const plan = m.plans.find((x) => x.id === p.id)
        if (!plan) return m
        const { templateId: _, ...rest } = plan
        return { ...m, plans: m.plans.filter((x) => x !== plan), entries: [...m.entries, { ...rest, id: workoutId, planId: p.id, localDate: plan.localDate > today ? today : plan.localDate }] }
      }
      qc.setQueryData<TodayView>(['today'], (v) => v && { ...v, month: fill(v.month) })
      qc.setQueriesData<Marks>({ queryKey: ['calendar'] }, (v) => v && fill(v))
    },
    onSuccess: (d, { p }) => toast(`${p.title} completed`, d.workoutId ? () => undo.mutate(d.workoutId!) : undefined),
    onError: (e) => { void qc.invalidateQueries(); toast(e.message, undefined, 'error') },
  })
}

/** A planned workout in a list. The tile has the planned colour strength; the circle completes it in one tap. */
export function PlanRow({ p, cat, today, dated = true }: { p: Plan; cat?: Category; today: Day; dated?: boolean }) {
  const complete = useComplete(), close = useCloseSheet()
  const late = p.localDate < today, when = late ? `${formatShort(p.localDate)}, not done` : dayName(p.localDate, today)
  return (
    <div className="row tall plan-row">
      <button type="button" className="plan-open" aria-label={`${p.title}, planned ${dated ? onDay(p.localDate, today) : ''}`.trim()} onClick={() => close(() => nav.plan(p.id))}>
        <span className="plan-tile"><CategoryTile cat={cat} /></span>
        <span className="row-main"><span className="row-title">{p.title}</span>{(dated || details(p) || cat?.name !== p.title) && <span className="row-sub num">{dated ? [when, details(p)].filter(Boolean).join(' · ') : details(p) || cat?.name}</span>}</span>
      </button>
      {p.localDate <= today && <button type="button" className="tick-btn" style={{ '--c': cat?.color } as React.CSSProperties} aria-label={`Mark ${p.title} as completed`} disabled={complete.isPending} onClick={() => complete.mutate({ p, workoutId: newId(), today })}><i><Check size={17} strokeWidth={3} /></i></button>}
    </div>
  )
}

/* ── Choosing what to plan: one tap on a template or activity plans it ── */
export function PlanChoices({ d, date: first }: { d: Prefill; date: Day }) {
  const cats = useColors(d.categories), toast = useToast(), close = useCloseSheet()
  const [date, setDate] = useState(first)
  const cancel = useMutation({ mutationFn: (id: string) => api(`/plans/${id}`, { method: 'PATCH', body: { deleted: true } }), onError: (e) => toast(e.message, undefined, 'error') })
  const plan = useMutation({
    mutationFn: (x: { id: string; categoryId: string; templateId: string | null; title: string; localDate: Day }) => api<PlanDetail>('/plans', { method: 'POST', body: x }),
    onSuccess: (p) => { close(); toast(`${p.title} planned ${onDay(p.localDate, d.today)}`, () => cancel.mutate(p.id)) }, onError: (e) => toast(e.message, undefined, 'error'),
  })
  const item = (key: string, categoryId: string, templateId: string | null, title: string, sub: string) => (
    <button type="button" key={key} className="row tall" disabled={plan.isPending} aria-label={`Plan ${title}`} onClick={() => plan.mutate({ id: newId(), categoryId, templateId, title, localDate: date })}><CategoryTile cat={cats.get(categoryId)} /><span className="row-main"><span className="row-title">{title}</span><span className="row-sub">{sub}</span></span></button>
  )
  return (
    <>
      <div className="card list"><DateRow label="Day" value={date} today={d.today} onChange={setDate} /></div>
      {d.templates.length > 0 && <Group title="Templates">{d.templates.map((t) => item(t.id, t.categoryId, t.id, t.name, `${t.exercises.length} exercises`))}</Group>}
      <Group title="Activities">{d.categories.filter((c) => !c.deleted).map((c) => item(c.id, c.id, null, c.name, c.mode === 'sets' ? 'Without a template' : 'Duration and distance'))}</Group>
    </>
  )
}
export function DateRow({ label, value, today, onChange, min = today, none }: { label: string; value: Day | null; today: Day; onChange: (d: Day) => void; min?: Day; /** Shown while no day is chosen. */ none?: string }) {
  return <label className="row"><span className="row-main">{label}</span><span className="pill">{value ? dayName(value, today) : none}<input type="date" aria-label={label} value={value ?? ''} min={value && value < min ? value : min} onChange={(e) => e.target.value && onChange(e.target.value)} /></span></label>
}

/** Chooses one of a few values in a row of a list. */
export function PickRow<T>({ label, value, options, onChange }: { label: string; value: T; options: ({ value: T; label: string } | 'divider')[]; onChange: (v: T) => void }) {
  const name = options.find((o) => o !== 'divider' && o.value === value) as { label: string } | undefined
  return (
    <div className="row"><span className="row-main">{label}</span>
      <Menu className="pill" label={`${label}, ${name?.label ?? 'none'}. Change`} items={options.map((o) => (o === 'divider' ? o : { label: o.label, checked: o.value === value, onClick: () => onChange(o.value) }))}>{name?.label ?? 'Choose'}<span style={{ display: 'grid', rotate: '90deg', marginLeft: 5 }}><Next size={13} strokeWidth={3} /></span></Menu>
    </div>
  )
}
/** Duration and distance as they are typed. Null is empty, undefined is not a number yet. */
export const readMinutes = (t: string) => { const n = Number(t); return !t.trim() ? null : Number.isInteger(n) && n >= 1 && n <= 1440 ? n : undefined }
export const readKm = (t: string) => { const n = Number(t.trim().replace(',', '.')); return !t.trim() ? null : Number.isFinite(n) && n > 0 && n <= 1000 ? Math.round(n * 1000) : undefined }
export const kmText = (m: number | null) => (m ? kg(m / 1000) : '')
export function AmountFields({ duration, distance, onDuration, onDistance, onDone }: { duration: string; distance: string | null; onDuration: (t: string) => void; onDistance: (t: string) => void; onDone?: () => void }) {
  const keys = { onBlur: onDone, onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => { if (e.key === 'Enter') e.currentTarget.blur() }, enterKeyHint: 'done' as const, placeholder: 'Optional' }
  return (
    <>
      {distance !== null && <Field label="Distance (km)"><input className="input num" inputMode="decimal" value={distance} onChange={(e) => onDistance(e.target.value.replace(/[^\d.,]/g, '').slice(0, 6))} {...keys} /></Field>}
      <Field label="Duration (min)"><input className="input num" inputMode="numeric" value={duration} onChange={(e) => onDuration(e.target.value.replace(/\D/g, '').slice(0, 4))} {...keys} /></Field>
    </>
  )
}

/* ── One planned workout ── */
type Change = Partial<Pick<Plan, 'categoryId' | 'templateId' | 'title' | 'localDate' | 'part' | 'durationMin' | 'distanceM'>>
type Send = Change & { deleted?: boolean; scope?: 'this' | 'future' }
/** A session that comes back every week is changed first and saved once, because then the question is: only this one, or from now on. */
export function PlanSheet({ id }: { id: string }) {
  const q = useQuery({ queryKey: ['plan', id], queryFn: () => api<PlanDetail>(`/plans/${id}`) }), pre = usePrefill()
  const [draft, setDraft] = useState<Change>({}), [asking, setAsking] = useState<'save' | 'cancel' | null>(null), [bad, setBad] = useState(false)
  const dirty = Object.keys(draft).length > 0
  return (
    <Sheet title="Planned workout" onClose={nav.closePlan} detents={['medium', 'large']} dirty={dirty} trailing={dirty && <GlassButton prominent disabled={bad} onClick={() => setAsking('save')}>Save</GlassButton>}>
      <Loaded query={q}>{(p) => pre.data ? <PlanBody saved={p} d={pre.data} {...{ draft, setDraft, asking, setAsking, setBad }} /> : null}</Loaded>
    </Sheet>
  )
}
type BodyProps = { saved: PlanDetail; d: Prefill; draft: Change; setDraft: (f: (c: Change) => Change) => void; asking: 'save' | 'cancel' | null; setAsking: (a: 'save' | 'cancel' | null) => void; setBad: (b: boolean) => void }
function PlanBody({ saved, d, draft, setDraft, asking, setAsking, setBad }: BodyProps) {
  const qc = useQueryClient(), toast = useToast(), close = useCloseSheet(), complete = useComplete()
  const p = { ...saved, ...draft }, recurring = saved.recurring, dirty = Object.keys(draft).length > 0
  const [title, setTitle] = useState(p.title), [duration, setDuration] = useState(p.durationMin ? String(p.durationMin) : ''), [distance, setDistance] = useState(kmText(p.distanceM))
  const cat = d.categories.find((c) => c.id === p.categoryId), sets = cat?.mode === 'sets', key = ['plan', p.id]
  const send: UseMutationResult<PlanDetail, Error, Send> = useMutation({
    mutationFn: (body: Send) => api<PlanDetail>(`/plans/${p.id}`, { method: 'PATCH', body }),
    onMutate: ({ deleted: _, scope, ...c }) => { if (!scope) qc.setQueryData<PlanDetail>(key, (v) => v && { ...v, ...c }) },
    onSuccess: (v, { deleted, scope }) => {
      if (scope !== 'future' || !deleted) qc.setQueryData(key, v)
      if (scope && deleted) return close(() => (scope === 'future' ? toast(`${v.title} no longer repeats`) : toast(`${v.title} cancelled`, () => send.mutate({ deleted: false }))))
      if (scope) return close(() => toast(scope === 'future' ? `Every ${WEEKDAYS[weekday(v.localDate)]} from ${formatShort(v.localDate).slice(4)}` : 'Only this session changed'))
      if (deleted) toast(`${v.title} cancelled`, () => send.mutate({ deleted: false }))
    },
    onError: (e) => { void qc.invalidateQueries({ queryKey: key }); toast(e.message, undefined, 'error') },
  })
  if (saved.state !== 'open') return <p className="muted">{saved.state === 'completed' ? 'This workout is completed.' : 'This workout was cancelled.'}</p>
  /** Without a schedule behind it a change is saved at once. */
  const change = (c: Change) => {
    if (!recurring) return send.mutate(c)
    setDraft((x) => Object.fromEntries(Object.entries({ ...x, ...c }).filter(([k, v]) => v !== saved[k as keyof Change])) as Change)
  }
  const rename = () => { const t = title.trim(); if (!t) setTitle(p.title); else if (t !== p.title) change({ title: t }) }
  const amounts = (min: string, km: string) => {
    const durationMin = readMinutes(min), distanceM = sets ? p.distanceM : readKm(km)
    setBad(durationMin === undefined || distanceM === undefined)
    return durationMin === undefined || distanceM === undefined ? null : { durationMin, distanceM }
  }
  const amountsDone = () => { const a = amounts(duration, distance); if (!a) { setDuration(p.durationMin ? String(p.durationMin) : ''); setDistance(kmText(p.distanceM)); setBad(false) } else if (a.durationMin !== p.durationMin || a.distanceM !== p.distanceM) change(a) }
  const typed = (min: string, km: string) => { setDuration(min); setDistance(km); if (recurring) { const a = amounts(min, km); if (a) change(a) } }
  // The name follows the choice, unless it was changed by hand.
  const standard = [cat?.name, ...d.templates.map((t) => t.name)].includes(p.title)
  const choose = (v: string) => {
    const t = d.templates.find((x) => x.id === v), c = d.categories.find((x) => x.id === (t?.categoryId ?? v))!, name = t?.name ?? c.name
    if (standard) setTitle(name)
    change({ categoryId: c.id, templateId: t?.id ?? null, ...(standard ? { title: name } : {}), ...(c.mode === 'sets' && p.distanceM ? { distanceM: null } : {}) })
  }
  const template = d.templates.find((t) => t.id === p.templateId), exercises = template?.exercises ?? (p.templateId === saved.templateId ? saved.exercises : [])
  const done = () => close(() => complete.mutate({ p: saved, workoutId: newId(), today: d.today }))
  const log = () => close(() => nav.go(`/log?plan=${p.id}`))
  const early = saved.localDate > d.today, day = WEEKDAYS[weekday(p.localDate)]
  return (
    <>
      <header className="between" style={{ justifyContent: 'flex-start', gap: 14, padding: '0 4px' }}>
        <span className="plan-tile"><CategoryTile cat={cat} big /></span><div style={{ minWidth: 0 }}><h3 style={{ font: 'var(--t-title2)', letterSpacing: '-0.015em' }}>{p.title}</h3><p className="muted num" style={{ font: 'var(--t-sub)' }}>{[`${formatDay(p.localDate)}${p.localDate < d.today ? ', not done' : ''}`, details(p)].filter(Boolean).join(' · ')}</p></div>
      </header>
      <div style={{ display: 'grid', gap: 10 }}>
        <button type="button" className="btn primary" disabled={dirty} onClick={sets ? log : done}>{sets ? 'Log sets and weights' : 'Mark as completed'}</button>
        <button type="button" className="btn" disabled={dirty} onClick={sets ? done : log}>{sets ? 'Mark as completed' : 'Log time and distance'}</button>
        {early && <p className="foot" style={{ padding: '0 4px' }}>{dirty ? 'Save or discard your changes first.' : 'Completing it now counts for today.'}</p>}
      </div>
      <Group label="Plan" footer={exercises.length ? exercises.map((e) => `${e.name} ${targetText(e)}`).join(', ') : undefined}>
        <DateRow label="Day" value={p.localDate} today={d.today} onChange={(localDate) => change({ localDate })} />
        <PickRow label="Time of day" value={p.part} options={[...(recurring ? [] : [{ value: null, label: 'Any time' }]), ...PARTS.map((x) => ({ value: x, label: PART_LABEL[x] }))]} onChange={(part) => change({ part })} />
        <PickRow label="Workout" value={p.templateId && template ? p.templateId : p.categoryId} options={[...d.templates.map((t) => ({ value: t.id, label: t.name })), 'divider', ...d.categories.filter((c) => !c.deleted).map((c) => ({ value: c.id, label: c.name }))]} onChange={choose} />
        <Field label="Name"><input className="input" value={title} maxLength={60} enterKeyHint="done" autoCapitalize="words" onChange={(e) => { setTitle(e.target.value); if (recurring && e.target.value.trim()) change({ title: e.target.value.trim() }) }} onBlur={rename} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} /></Field>
        <AmountFields duration={duration} distance={sets ? null : distance} onDuration={(t) => typed(t, distance)} onDistance={(t) => typed(duration, t)} onDone={amountsDone} />
      </Group>
      {recurring && <Group label="Repeats"><Row icon={<Tile><Repeat size={19} /></Tile>} title="Repeats every week" chevron onClick={() => close(() => nav.go('/settings/schedule'))} /></Group>}
      <button type="button" className="btn danger" onClick={() => (recurring ? setAsking('cancel') : close(() => send.mutate({ deleted: true })))}>Cancel this workout</button>
      {asking === 'save' && <Confirm calm title="Change which sessions?" text={`Future sessions would be every ${day}, from ${formatDay(p.localDate).replace(/^\w+ /, '')}. Completed workouts stay as they are.`} extra={{ label: 'This session only', onClick: () => send.mutate({ ...draft, scope: 'this' }) }} action="This and future sessions" onConfirm={() => send.mutate({ ...draft, scope: 'future' })} onCancel={() => setAsking(null)} />}
      {asking === 'cancel' && <Confirm title={`Cancel ${saved.title}?`} text="Completed workouts stay in your history." extra={{ label: 'This session only', onClick: () => send.mutate({ deleted: true, scope: 'this' }) }} action="This and future sessions" onConfirm={() => send.mutate({ deleted: true, scope: 'future' })} onCancel={() => setAsking(null)} />}
    </>
  )
}
