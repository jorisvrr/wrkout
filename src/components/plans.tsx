'use client'
import { useMutation, useQuery, useQueryClient, type UseMutationResult } from '@tanstack/react-query'
import { useState } from 'react'
import { api, newId } from '@/lib/api'
import { diffDays, formatDay, formatShort, type Day } from '@/lib/dates'
import type { Plan, PlanDetail } from '@/server/plans'
import type { CalendarEntry, Category } from '@/server/training'
import type { TodayView } from '@/server/today'
import { CategoryTile, useColors } from './calendar'
import { Check, Next } from './icons'
import { nav } from './nav'
import { usePrefill, type Prefill } from './train'
import { Field, Group, Loaded, Menu, Sheet, useCloseSheet, useToast } from './ui'

const near = (d: Day, today: Day) => ({ 0: 'Today', 1: 'Tomorrow' })[diffDays(today, d)]
/** "Today", "Tomorrow", "Fri 2 Jan". */
const dayName = (d: Day, today: Day) => near(d, today) ?? formatShort(d)
/** The same inside a sentence: "today", "tomorrow", "on Fri 2 Jan". */
const onDay = (d: Day, today: Day) => near(d, today)?.toLowerCase() ?? `on ${formatShort(d)}`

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
        <span className="row-main"><span className="row-title">{p.title}</span>{(dated || cat?.name !== p.title) && <span className="row-sub">{dated ? when : cat?.name}</span>}</span>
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
function DateRow({ label, value, today, onChange }: { label: string; value: Day; today: Day; onChange: (d: Day) => void }) {
  return <label className="row"><span className="row-main">{label}</span><span className="pill">{dayName(value, today)}<input type="date" aria-label={label} value={value} min={value < today ? value : today} onChange={(e) => e.target.value && onChange(e.target.value)} /></span></label>
}

/* ── One planned workout ── */
export function PlanSheet({ id }: { id: string }) {
  const q = useQuery({ queryKey: ['plan', id], queryFn: () => api<PlanDetail>(`/plans/${id}`) }), pre = usePrefill()
  return <Sheet title="Planned workout" onClose={nav.closePlan} detents={['medium', 'large']}><Loaded query={q}>{(p) => pre.data ? <PlanBody p={p} d={pre.data} /> : null}</Loaded></Sheet>
}
type Change = Partial<Pick<Plan, 'categoryId' | 'templateId' | 'title' | 'localDate'>> & { deleted?: boolean }
function PlanBody({ p, d }: { p: PlanDetail; d: Prefill }) {
  const qc = useQueryClient(), toast = useToast(), close = useCloseSheet(), complete = useComplete()
  const [title, setTitle] = useState(p.title)
  const cat = d.categories.find((c) => c.id === p.categoryId), sets = cat?.mode === 'sets', key = ['plan', p.id]
  const change: UseMutationResult<PlanDetail, Error, Change> = useMutation({
    mutationFn: (body: Change) => api<PlanDetail>(`/plans/${p.id}`, { method: 'PATCH', body }),
    onMutate: ({ deleted: _, ...c }) => qc.setQueryData<PlanDetail>(key, (v) => v && { ...v, ...c }),
    onSuccess: (v, { deleted }) => { qc.setQueryData(key, v); if (deleted) toast(`${v.title} cancelled`, () => change.mutate({ deleted: false })) },
    onError: (e) => { void qc.invalidateQueries({ queryKey: key }); toast(e.message, undefined, 'error') },
  })
  if (p.state !== 'open') return <p className="muted">{p.state === 'completed' ? 'This workout is completed.' : 'This workout was cancelled.'}</p>
  const rename = () => { const t = title.trim(); if (!t) setTitle(p.title); else if (t !== p.title) change.mutate({ title: t }) }
  // The name follows the choice, unless it was changed by hand.
  const standard = [cat?.name, ...d.templates.map((t) => t.name)].includes(p.title)
  const choose = (categoryId: string, templateId: string | null, name: string) => { if (standard) setTitle(name); change.mutate({ categoryId, templateId, ...(standard ? { title: name } : {}) }) }
  const template = d.templates.find((t) => t.id === p.templateId)
  const done = () => close(() => complete.mutate({ p, workoutId: newId(), today: d.today }))
  const log = () => close(() => nav.go(`/log?plan=${p.id}`))
  const early = p.localDate > d.today
  return (
    <>
      <header className="between" style={{ justifyContent: 'flex-start', gap: 14, padding: '0 4px' }}>
        <span className="plan-tile"><CategoryTile cat={cat} big /></span><div style={{ minWidth: 0 }}><h3 style={{ font: 'var(--t-title2)', letterSpacing: '-0.015em' }}>{p.title}</h3><p className="muted" style={{ font: 'var(--t-sub)' }}>{formatDay(p.localDate)}{p.localDate < d.today ? ', not done' : ''}</p></div>
      </header>
      <div style={{ display: 'grid', gap: 10 }}>
        <button type="button" className="btn primary" onClick={sets ? log : done}>{sets ? 'Log sets and weights' : 'Mark as completed'}</button>
        <button type="button" className="btn" onClick={sets ? done : log}>{sets ? 'Mark as completed' : 'Log time and distance'}</button>
        {early && <p className="foot" style={{ padding: '0 4px' }}>Completing it now counts for today.</p>}
      </div>
      <Group label="Plan" footer={p.exercises.length ? p.exercises.map((e) => e.name).join(', ') : undefined}>
        <DateRow label="Day" value={p.localDate} today={d.today} onChange={(localDate) => change.mutate({ localDate })} />
        <div className="row"><span className="row-main">Workout</span>
          <Menu className="pill" label={`Workout, ${template?.name ?? cat?.name}. Change`} items={[...d.templates.map((t) => ({ label: t.name, checked: t.id === p.templateId, onClick: () => choose(t.categoryId, t.id, t.name) })), 'divider' as const, ...d.categories.filter((c) => !c.deleted).map((c) => ({ label: c.name, checked: !p.templateId && c.id === p.categoryId, onClick: () => choose(c.id, null, c.name) }))]}>{template?.name ?? cat?.name}<span style={{ display: 'grid', rotate: '90deg', marginLeft: 5 }}><Next size={13} strokeWidth={3} /></span></Menu>
        </div>
        <Field label="Name"><input className="input" value={title} maxLength={60} enterKeyHint="done" autoCapitalize="words" onChange={(e) => setTitle(e.target.value)} onBlur={rename} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} /></Field>
      </Group>
      <button type="button" className="btn danger" onClick={() => close(() => change.mutate({ deleted: true }))}>Cancel this workout</button>
    </>
  )
}
