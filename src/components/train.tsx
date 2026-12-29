'use client'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { api, kg } from '@/lib/api'
import { formatFull, formatMonth, relativeDay } from '@/lib/dates'
import type { PersonalRecord } from '@/lib/training'
import type { Plan } from '@/server/plans'
import type { LastPerformances, Category, Template, Workout } from '@/server/training'
import { CategoryTile, useColors } from './calendar'
import { Clock, More, Pencil, Plus, Trophy } from './icons'
import { A, nav } from './nav'
import { Empty, Group, Loaded, Menu, Row, Screen, Segmented, Tile } from './ui'
import { WorkoutRow } from './workout'

export type Prefill = { today: string; last: LastPerformances; categories: Category[]; exercises: { id: string; name: string }[]; templates: Template[]; plans: Plan[] }
export const usePrefill = () => useQuery({ queryKey: ['prefill'], queryFn: () => api<Prefill>('/workouts/prefill') })

export function Train() {
  const [tab, setTab] = useState<'templates' | 'history' | 'records'>('templates')
  const query = usePrefill()
  return (
    <Screen title="Training" large>
      <Segmented label="Show" value={tab} onChange={setTab} options={[{ value: 'templates', label: 'Templates' }, { value: 'history', label: 'History' }, { value: 'records', label: 'Records' }]} />
      <Loaded query={query}>{(d) => (tab === 'templates' ? <Templates d={d} /> : tab === 'history' ? <History d={d} /> : <Records d={d} />)}</Loaded>
    </Screen>
  )
}

function Templates({ d }: { d: Prefill }) {
  const cats = useColors(d.categories)
  if (d.templates.length === 0) return <Empty icon={<CategoryTile big />} title="No templates yet" text="A template opens a workout with its exercises and your last weights already filled in."><A className="btn primary fit" href="/templates/new">New template</A></Empty>
  return (
    <div className="cards">
      {d.templates.map((t) => (
        <article key={t.id} className="card module">
          <A href={`/log?template=${t.id}`} aria-label={`Log ${t.name}`}>
            <CategoryTile cat={cats.get(t.categoryId)} big />
            <span className="row-main">
              <span className="between"><h2 className="name">{t.name}</h2><span className="foot">{t.lastUsed ? relativeDay(t.lastUsed, d.today) : 'New'}</span></span>
              <span className="clamp">{t.exercises.map((e) => e.name).join(', ') || 'No exercises yet'}</span>
            </span>
          </A>
          <Menu label={`${t.name} options`} items={[{ label: 'Log workout', icon: <Plus size={19} />, onClick: () => nav.go(`/log?template=${t.id}`) }, { label: 'Edit template', icon: <Pencil size={19} />, onClick: () => nav.go(`/templates/${t.id}`) }]}><More size={20} /></Menu>
        </article>
      ))}
      <div className="card list"><Row href="/templates/new" accent chevron={false} icon={<Tile><Plus size={19} /></Tile>} title="New template" /></div>
    </div>
  )
}

const PAGE = 30
function History({ d }: { d: Prefill }) {
  const cats = useColors(d.categories)
  const q = useInfiniteQuery({ queryKey: ['workout-list'], initialPageParam: 0, queryFn: ({ pageParam }) => api<Workout[]>(`/workouts?limit=${PAGE}&offset=${pageParam}`), getNextPageParam: (last, all) => (last.length < PAGE ? undefined : all.length * PAGE) })
  const rows = q.data?.pages.flat() ?? []
  const months = Object.entries(Object.groupBy(rows, (w) => w.localDate.slice(0, 7)))
  if (q.isError) return <p className="error">{q.error.message}</p>
  if (!q.data) return <div className="loading" role="status"><span className="sr">Loading</span><i /></div>
  if (rows.length === 0) return <Empty icon={<Clock size={30} />} title="No workouts yet" text="Everything you log is kept here, month by month."><button type="button" className="btn primary fit" onClick={() => nav.choose()}>Log your first workout</button></Empty>
  return (
    <>
      {months.map(([m, list]) => <Group key={m} title={formatMonth(`${m}-01`)}>{list!.map((w) => <WorkoutRow key={w.id} w={w} cat={cats.get(w.categoryId)} today={d.today} />)}</Group>)}
      {q.hasNextPage && <button type="button" className="btn" style={{ marginTop: 20 }} disabled={q.isFetchingNextPage} onClick={() => q.fetchNextPage()}>{q.isFetchingNextPage ? 'Loading' : 'Show older workouts'}</button>}
    </>
  )
}

function Records({ d }: { d: Prefill }) {
  const q = useQuery({ queryKey: ['records'], queryFn: () => api<PersonalRecord[]>('/records') })
  return (
    <Loaded query={q}>{(list) => {
      if (list.length === 0) return <Empty icon={<Trophy size={32} />} title="No records yet" text="Log a workout with sets and weights. Your best set for each exercise appears here."><button type="button" className="btn primary fit" onClick={() => nav.choose()}>Log a workout</button></Empty>
      const groups = Object.entries(Object.groupBy(list, (r) => r.exercise)).sort(([a], [b]) => a.localeCompare(b))
      return (
        <Group label="Records" footer="Best working set per exercise. The one-rep maximum is an estimate from that weight and its reps.">
          {groups.map(([name, rs]) => {
            const main = rs!.find((r) => r.kind === 'weight') ?? rs!.find((r) => r.kind === 'reps')!
            const e1 = rs!.find((r) => r.kind === 'e1rm')
            return <Row tall key={name} href={`/workouts/${main.workoutId}`} title={name} sub={`${relativeDay(main.localDate, d.today) === 'Today' ? 'Today' : formatFull(main.localDate)}${e1 && main.kind === 'weight' ? ` · 1RM about ${Math.round(e1.value)} kg` : ''}`} value={<strong>{main.kind === 'weight' ? `${kg(main.value)} kg × ${main.reps}` : `${main.value} reps`}</strong>} />
          })}
        </Group>
      )
    }}</Loaded>
  )
}
