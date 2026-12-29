import { addDays, diffDays, startOfWeek, type Day } from './dates'

export const PARTS = ['morning', 'afternoon', 'evening'] as const
export type Part = (typeof PARTS)[number]
export const PART_LABEL: Record<Part, string> = { morning: 'Morning', afternoon: 'Afternoon', evening: 'Evening' }
/** Monday first, as in `weekday()`. */
export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const


/** One version of a weekly rule. A series is its versions, first one first. */
export type Version = { weekday: number; startsOn: Day; endsOn: Day | null }
/** The version that governs the week of this Monday: the last one that starts in or before it. */
export const governing = <T extends Version>(series: T[], week: Day) => series.findLast((v) => startOfWeek(v.startsOn) <= week) ?? null
/** The one session of a series in the week of this Monday, if it has any. */
export function sessionIn<T extends Version>(series: T[], week: Day) {
  const version = governing(series, week)
  if (!version) return null
  const day = addDays(week, version.weekday)
  return day < series[0]!.startsOn || (version.endsOn && day > version.endsOn) ? null : { version, day }
}
/** Every session from `from` up to and including `to`. */
export const sessions = <T extends Version>(series: T[], from: Day, to: Day) => Array.from({ length: Math.max(0, Math.floor(diffDays(startOfWeek(from), to) / 7) + 1) }, (_, i) => sessionIn(series, addDays(startOfWeek(from), i * 7)))
  .filter((s) => s !== null && s.day >= from && s.day <= to) as { version: T; day: Day }[]

export type Target = { sets: number; repsMin: number | null; repsMax: number | null; perSide: boolean }
/** "3 × 8–12", "2 × 12", "3 × 8 per side", or "3 sets" without a target. */
export function targetText({ sets, repsMin, repsMax, perSide }: Target) {
  const reps = repsText({ repsMin, repsMax })
  return reps ? `${sets} × ${reps}${perSide ? ' per side' : ''}` : `${sets} ${sets === 1 ? 'set' : 'sets'}${perSide ? ' per side' : ''}`
}
export const repsText = ({ repsMin, repsMax }: Pick<Target, 'repsMin' | 'repsMax'>) => (repsMin === null || repsMax === null ? '' : repsMin === repsMax ? `${repsMin}` : `${repsMin}–${repsMax}`)
