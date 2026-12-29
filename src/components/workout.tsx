'use client'
import { useQuery } from '@tanstack/react-query'
import { api, kg, km, minutes } from '@/lib/api'
import { formatDay, relativeDay, type Day } from '@/lib/dates'
import { PART_LABEL } from '@/lib/schedule'
import type { Plan } from '@/server/plans'
import type { DayNote } from '@/server/schedule'
import type { Category, Workout } from '@/server/training'
import { CategoryTile, type Cats } from './calendar'
import { Next } from './icons'
import { PlanRow } from './plans'
import { Group, Row, Sheet, SheetLink } from './ui'

/** Null is bodyweight. 0 kg is a weight that was not filled in, and is shown as such. */
export const setText = (s: { reps: number; weightKg: number | null }) => (s.weightKg !== null ? `${kg(s.weightKg)}\u00a0kg\u00a0×\u00a0${s.reps}` : `${s.reps}\u00a0reps`)
export function summary(w: Pick<Workout, 'durationMin' | 'distanceM' | 'exercises'>) {
  const sets = w.exercises.reduce((a, e) => a + e.sets.length, 0)
  return [w.distanceM && km(w.distanceM), w.durationMin && minutes(w.durationMin), sets && `${sets} sets`].filter(Boolean).join(' · ')
}
export function WorkoutRow({ w, cat, today }: { w: Workout; cat?: Category; today: Day }) {
  return <Row tall href={`/workouts/${w.id}`} icon={<CategoryTile cat={cat} />} title={w.title} sub={summary(w) || cat?.name} value={<span className="foot">{relativeDay(w.localDate, today)}</span>} />
}

/** One day: what was done, what is planned, and a way to add to it. */
export function DaySheet({ day, today, cats, onClose }: { day: Day; today: Day; cats: Cats; onClose: () => void }) {
  const q = useQuery({ queryKey: ['workouts', day], queryFn: () => api<Workout[]>(`/workouts?from=${day}&to=${day}`), enabled: day <= today })
  const plans = useQuery({ queryKey: ['calendar', day, day], queryFn: () => api<{ plans: Plan[]; notes: DayNote[] }>(`/calendar?from=${day}&to=${day}`) })
  const error = q.error ?? plans.error, ready = plans.data && (day > today || q.data), planned = plans.data?.plans ?? [], notes = plans.data?.notes ?? []
  return (
    <Sheet title={formatDay(day)} onClose={onClose} detents={['medium', 'large']}>
      {error ? <p className="error">{error.message}</p> : ready && (
        <>
          {!q.data?.length && !planned.length && !notes.length && <p className="muted">{day > today ? 'Nothing planned yet.' : day === today ? 'Nothing logged or planned yet.' : 'Nothing logged.'}</p>}
          {q.data && q.data.length > 0 && (
            <div className="card list wrap">
              {q.data.map((w) => (
                <SheetLink key={w.id} href={`/workouts/${w.id}`} className="row tall">
                  <CategoryTile cat={cats.get(w.categoryId)} />
                  <span className="row-main"><span className="row-title">{w.title}</span><span className="row-sub">{summary(w) || cats.get(w.categoryId)?.name}</span>{w.exercises.map((e) => <span className="row-sub num" key={e.id}>{e.name}: {e.sets.map(setText).join(', ')}</span>)}</span><Next size={15} strokeWidth={2.8} />
                </SheetLink>
              ))}
            </div>
          )}
          {notes.length > 0 && <p className="muted" style={{ whiteSpace: 'pre-line' }}>{notes.map((n) => `${PART_LABEL[n.part]}: ${n.title}`).join('\n')}</p>}
          {planned.length > 0 && <Group title={day < today ? 'Planned, not done' : 'Planned'}>{planned.map((p) => <PlanRow key={p.id} p={p} cat={cats.get(p.categoryId)} today={today} dated={false} />)}</Group>}
          <SheetLink href={`/log?date=${day}`} className="btn">{day > today ? 'Plan a workout' : day === today ? 'Log or plan a workout' : 'Log a workout on this day'}</SheetLink>
        </>
      )}
    </Sheet>
  )
}
