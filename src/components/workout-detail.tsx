'use client'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { api } from '@/lib/api'
import { formatDay } from '@/lib/dates'
import type { PersonalRecord } from '@/lib/training'
import type { Category, Workout } from '@/server/training'
import { CategoryTile } from './calendar'
import { recordKind, recordValue } from './editor'
import { More, Pencil, Trash } from './icons'
import { A, nav } from './nav'
import { Confirm, Group, Loaded, Menu, Screen, useToast } from './ui'
import { setText, summary } from './workout'

export function WorkoutDetail({ id }: { id: string }) {
  const q = useQuery({ queryKey: ['workout', id], queryFn: () => api<Workout & { records: PersonalRecord[] }>(`/workouts/${id}`) })
  const cats = useQuery({ queryKey: ['categories'], queryFn: () => api<Category[]>('/categories') })
  const [asking, setAsking] = useState(false)
  const toast = useToast()
  const restore = useMutation({ mutationFn: () => api(`/workouts/${id}`, { method: 'PATCH', body: { deleted: false } }), onError: (e) => toast(e.message, undefined, 'error') })
  const remove = useMutation({ mutationFn: () => api(`/workouts/${id}`, { method: 'DELETE' }), onSuccess: () => { nav.back(); toast('Workout deleted', () => restore.mutate()) }, onError: (e) => toast(e.message, undefined, 'error') })
  const menu = q.data && <Menu label="Workout options" className="glass-btn glass" items={[{ label: 'Edit workout', icon: <Pencil size={19} />, onClick: () => nav.go(`/workouts/${id}/edit`) }, 'divider', { label: 'Delete workout', icon: <Trash size={19} />, danger: true, onClick: () => setAsking(true) }]}><More size={22} /></Menu>
  return (
    <Screen title="Workout" back="" trailing={menu}>
      <Loaded query={q}>{(w) => {
        const cat = cats.data?.find((c) => c.id === w.categoryId)
        return (
          <>
            <header className="between" style={{ justifyContent: 'flex-start', gap: 14, padding: '2px 4px 20px' }}>
              <CategoryTile cat={cat} big /><div style={{ minWidth: 0 }}><h2 style={{ font: 'var(--t-title1)', letterSpacing: '-0.02em' }}>{w.title}</h2><p className="muted" style={{ font: 'var(--t-sub)' }}>{[formatDay(w.localDate), summary(w)].filter(Boolean).join(' · ')}</p></div>
            </header>
            {w.records.length > 0 && <Group title="Personal records">{w.records.map((r) => <div className="row tall" key={r.exerciseId + r.kind}><span className="row-main"><span className="row-title">{r.exercise}</span><span className="row-sub">{recordKind(r)}</span></span><b className="num accent" style={{ fontWeight: 600 }}>{recordValue(r)}</b></div>)}</Group>}
            {w.exercises.map((e) => {
              let n = 0
              return <Group key={e.id} title={e.name}>{e.sets.map((s, i) => <div className="row num" key={i} style={{ minHeight: 44 }}><span className="row-main muted">{s.warmup ? 'Warm-up' : `Set ${++n}`}</span><span>{setText(s)}</span></div>)}</Group>
            })}
            {w.notes && <Group title="Notes"><p style={{ whiteSpace: 'pre-wrap', padding: 'var(--pad)' }}>{w.notes}</p></Group>}
            {w.exercises.length === 0 && cat?.mode === 'sets' && <A className="btn primary" href={`/workouts/${id}/edit?sets=1`}>Add sets and weights</A>}
            {w.exercises.length === 0 && !w.notes && cat?.mode !== 'sets' && <p className="muted" style={{ padding: '0 4px' }}>No sets or notes were logged.</p>}
          </>
        )
      }}</Loaded>
      {asking && <Confirm title="Delete this workout?" text={q.data?.planId ? 'It no longer counts. The plan it came from is back on your calendar.' : 'It disappears from your calendar, records and streak.'} action="Delete workout" onConfirm={() => remove.mutate()} onCancel={() => setAsking(false)} />}
    </Screen>
  )
}
