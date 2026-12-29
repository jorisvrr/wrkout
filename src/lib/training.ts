import { addDays, startOfWeek, type Day } from './dates'

/** Consecutive weeks (Monday to Sunday) with at least one session. A current week without a session yet does not break the streak. */
export function weeklyStreak(days: Iterable<Day>, now: Day): number {
  const weeks = new Set([...days].filter((d) => d <= now).map(startOfWeek))
  let week = startOfWeek(now)
  if (!weeks.has(week)) week = addDays(week, -7)
  let n = 0
  while (weeks.has(week)) { n++; week = addDays(week, -7) }
  return n
}

export function longestWeeklyStreak(days: Iterable<Day>): number {
  const weeks = [...new Set([...days].map(startOfWeek))].sort()
  let best = 0, run = 0
  weeks.forEach((w, i) => { run = i > 0 && weeks[i - 1] === addDays(w, -7) ? run + 1 : 1; best = Math.max(best, run) })
  return best
}

/** Epley estimate. A single is the weight itself. Not used above 12 reps, where the formula stops being meaningful. */
export const estimatedOneRepMax = (weightKg: number, reps: number) =>
  reps < 1 || reps > 12 ? null : reps === 1 ? weightKg : weightKg * (1 + reps / 30)

export type PerformedSet = { exerciseId: string; exercise: string; workoutId: string; localDate: Day; reps: number; weightKg: number | null; warmup: boolean }
export type RecordKind = 'weight' | 'e1rm' | 'reps'
export type PersonalRecord = { exerciseId: string; exercise: string; kind: RecordKind; value: number; reps: number; weightKg: number | null; workoutId: string; localDate: Day }

/**
 * Walks sets in chronological order and returns every moment a record was broken.
 * The first session of an exercise sets the starting mark; it becomes the current best but is not a "broken" record.
 * Always derived from the logged sets, so editing or deleting a workout can never leave a stale record behind.
 */
export function personalRecords(sets: PerformedSet[]) {
  const best = new Map<string, PersonalRecord>()
  const firstWorkout = new Map<string, string>()
  const broken = new Map<string, PersonalRecord>()
  for (const s of sets) {
    // 0 kg is a placeholder: the weight was not entered, so there is nothing to compare. Bodyweight is null.
    if (s.warmup || s.weightKg === 0) continue
    if (!firstWorkout.has(s.exerciseId)) firstWorkout.set(s.exerciseId, s.workoutId)
    const e1 = s.weightKg ? estimatedOneRepMax(s.weightKg, s.reps) : null
    const candidates: [RecordKind, number | null][] = s.weightKg ? [['weight', s.weightKg], ['e1rm', e1]] : [['reps', s.reps]]
    for (const [kind, value] of candidates) {
      if (value === null) continue
      const key = `${s.exerciseId}:${kind}`
      const prev = best.get(key)
      if (prev && value <= prev.value + 1e-9) continue
      const record: PersonalRecord = { exerciseId: s.exerciseId, exercise: s.exercise, kind, value, reps: s.reps, weightKg: s.weightKg, workoutId: s.workoutId, localDate: s.localDate }
      best.set(key, record)
      if (firstWorkout.get(s.exerciseId) !== s.workoutId) broken.set(`${s.workoutId}:${key}`, record)
    }
  }
  return { best: [...best.values()], broken: [...broken.values()] }
}
