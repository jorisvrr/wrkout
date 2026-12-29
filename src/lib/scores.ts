/**
 * WRKOUT estimates for strain, recovery and sleep, modelled on how Bevel documents its scores.
 * Bevel publishes the inputs, several targets and the behaviour of each score, but not its weights.
 * Lines marked [Bevel] follow its documentation; lines marked [WRKOUT] are this app's own choices.
 * docs/SCORES.md holds the sources and the full explanation. These are never Fitbit or Google scores.
 */
import { mean, sd } from './baseline'

export type Contributor = { key: string; label: string; detail: string; score: number | null; weight: number }
export type Score = { value: number; partial: boolean; contributors: Contributor[] }
export type Estimate = { status: 'ok'; score: Score } | { status: 'unavailable'; reason: string }

const clamp = (x: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x))
const ramp = (x: number, zero: number, one: number) => clamp((x - zero) / (one - zero))
const no = (reason: string): Estimate => ({ status: 'unavailable', reason })
const hm = (min: number) => { const m = Math.round(min); return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m` }
export { hm as formatMinutes }

/** Weighted mean of the available contributors (0–100). Missing ones are left out and reported, never guessed. */
function combine(contributors: Contributor[]): { value: number; partial: boolean } {
  const have = contributors.filter((c) => c.score !== null)
  const weight = have.reduce((a, c) => a + c.weight, 0)
  return { value: have.reduce((a, c) => a + c.score! * c.weight, 0) / weight, partial: have.length < contributors.length }
}

/* ── Sleep Needed ───────────────────────────────────────────────── */

export type SleepNeed = { minutes: number; goal: number; strain: number; debt: number }

/**
 * [Bevel] goal + recent strain + sleep debt, where debt is a weighted sum over the past 7 days, recent nights heavier, repaid over 4 days.
 * [WRKOUT] linear weights 7/7 … 1/7; strain adds 0.3 min per point up to 30 min; repayment is capped at 90 min.
 * `previousNights` runs from last night backwards; null marks a night without data, which adds no debt.
 */
export function sleepNeed(goalMin: number, previousNights: (number | null)[], yesterdayStrain: number | null): SleepNeed {
  const debtTotal = previousNights.slice(0, 7).reduce<number>((a, asleep, i) => a + (asleep === null ? 0 : Math.max(0, goalMin - asleep) * ((7 - i) / 7)), 0)
  const debt = Math.min(90, debtTotal / 4)
  const strain = yesterdayStrain === null ? 0 : Math.min(30, yesterdayStrain * 0.3)
  return { minutes: Math.round(goalMin + strain + debt), goal: goalMin, strain: Math.round(strain), debt: Math.round(debt) }
}

/** [Bevel] Share of Sleep Needed: 13% → 9% (male) and 14% → 10% (female) from age 30 to 70+, or 12.5% when age or sex is unknown. */
export function deepTarget(age: number | null, sex: 'male' | 'female' | null) {
  if (age === null || sex === null) return 0.125
  const t = clamp((age - 30) / 40)
  return (sex === 'male' ? 0.13 : 0.14) - 0.04 * t
}

/* ── Sleep score ────────────────────────────────────────────────── */

export type Night = {
  asleep: number; period: number; deep: number | null; rem: number | null; longAwakenings: number | null
  sleepingHr: number | null; wakingHr: number | null
}

/** [Bevel] Six contributors: time asleep, deep, REM, heart rate dip, efficiency, continuity. [WRKOUT] the weights and ramps. */
export function sleepScore(night: Night | null, need: SleepNeed, age: number | null, sex: 'male' | 'female' | null): Estimate {
  if (!night || night.period <= 0) return no('No sleep recorded')
  const deepGoal = need.minutes * deepTarget(age, sex)
  const remGoal = need.minutes * 0.2 // [WRKOUT] lower end of the 20–25% Bevel cites for adults
  const efficiency = night.asleep / night.period
  const dip = night.sleepingHr && night.wakingHr ? 1 - night.sleepingHr / night.wakingHr : null
  const pct = (x: number) => `${Math.round(x * 100)}%`
  const contributors: Contributor[] = [
    { key: 'time', label: 'Time asleep', detail: `${hm(night.asleep)} of ${hm(need.minutes)} needed`, weight: 35, score: 100 * clamp(night.asleep / need.minutes) },
    { key: 'deep', label: 'Deep sleep', detail: night.deep === null ? 'No stages recorded' : `${hm(night.deep)} of ${hm(deepGoal)}`, weight: 15, score: night.deep === null ? null : 100 * clamp(night.deep / deepGoal) },
    { key: 'rem', label: 'REM sleep', detail: night.rem === null ? 'No stages recorded' : `${hm(night.rem)} of ${hm(remGoal)}`, weight: 15, score: night.rem === null ? null : 100 * clamp(night.rem / remGoal) },
    { key: 'efficiency', label: 'Efficiency', detail: `${pct(efficiency)} of time in bed asleep`, weight: 15, score: 100 * ramp(efficiency, 0.65, 0.92) },
    { key: 'continuity', label: 'Continuity', detail: night.longAwakenings === null ? 'No stages recorded' : `${night.longAwakenings} awakening${night.longAwakenings === 1 ? '' : 's'} over 5 min`, weight: 10, score: night.longAwakenings === null ? null : 100 * clamp(1 - night.longAwakenings * 0.2) },
    // [Bevel] a healthy dip is 10–30%.
    { key: 'dip', label: 'Heart rate dip', detail: dip === null ? 'Not enough heart rate data' : `${pct(dip)} below waking`, weight: 10, score: dip === null ? null : 100 * (dip < 0.1 ? 0.7 * clamp(dip / 0.1) : 0.7 + 0.3 * ramp(dip, 0.1, 0.2)) },
  ]
  const { value, partial } = combine(contributors)
  return { status: 'ok', score: { value: Math.round(value), partial, contributors } }
}

/* ── Recovery ───────────────────────────────────────────────────── */

export type Morning = { hrv: number | null; rhr: number | null; temperatureDelta: number | null; temperatureSd: number | null; respiratory: number | null; spo2: number | null }
export const RECOVERY_MIN_NIGHTS = 7

/**
 * [Bevel] Sleep Score, HRV during sleep, resting heart rate, temperature, respiratory rate and SpO2, on a 1–100 scale. Needs sleep, HRV and RHR.
 * [WRKOUT] HRV and RHR are scored against your own previous 42 days: exactly on baseline gives 65, and each standard deviation moves it by 25.
 */
export function recoveryScore(morning: Morning, history: { hrv: number[]; rhr: number[]; respiratory: number[] }, sleep: Estimate): Estimate {
  if (sleep.status !== 'ok') return no('Needs last night’s sleep')
  if (morning.hrv === null || morning.rhr === null) return no(`Needs ${morning.hrv === null ? 'HRV' : 'resting heart rate'} from last night`)
  const nights = Math.min(history.hrv.length, history.rhr.length)
  if (nights < RECOVERY_MIN_NIGHTS) return no(`Calibrating, ${nights} of ${RECOVERY_MIN_NIGHTS} nights`)

  const logs = history.hrv.map(Math.log)
  const zHrv = (Math.log(morning.hrv) - mean(logs)) / Math.max(sd(logs), 0.08)
  const zRhr = (morning.rhr - mean(history.rhr)) / Math.max(sd(history.rhr), 2)
  const zResp = morning.respiratory === null || history.respiratory.length < RECOVERY_MIN_NIGHTS ? null
    : (morning.respiratory - mean(history.respiratory)) / Math.max(sd(history.respiratory), 0.3)
  const zTemp = morning.temperatureDelta === null ? null : Math.abs(morning.temperatureDelta) / Math.max(morning.temperatureSd ?? 0, 0.2)
  const onBaseline = (z: number) => clamp(65 + 25 * z, 0, 100)
  const contributors: Contributor[] = [
    { key: 'hrv', label: 'HRV', detail: `${Math.round(morning.hrv)} ms, usually ${Math.round(Math.exp(mean(logs)))}`, weight: 35, score: onBaseline(zHrv) },
    { key: 'sleep', label: 'Sleep score', detail: `${sleep.score.value}`, weight: 25, score: sleep.score.value },
    { key: 'rhr', label: 'Resting heart rate', detail: `${Math.round(morning.rhr)} bpm, usually ${Math.round(mean(history.rhr))}`, weight: 20, score: onBaseline(-zRhr) },
    { key: 'temperature', label: 'Skin temperature', detail: morning.temperatureDelta === null ? 'Not available' : `${morning.temperatureDelta >= 0 ? '+' : '−'}${Math.abs(morning.temperatureDelta).toFixed(1)} °C from baseline`, weight: 7.5, score: zTemp === null ? null : 100 * (1 - ramp(zTemp, 1, 3)) },
    { key: 'respiratory', label: 'Respiratory rate', detail: morning.respiratory === null ? 'Not available' : `${morning.respiratory.toFixed(1)} per min`, weight: 7.5, score: zResp === null ? null : 100 * (1 - ramp(zResp, 1, 3)) },
    { key: 'spo2', label: 'Blood oxygen', detail: morning.spo2 === null ? 'Not available' : `${Math.round(morning.spo2)}%`, weight: 5, score: morning.spo2 === null ? null : 100 * ramp(morning.spo2, 90, 95) },
  ]
  const { value, partial } = combine(contributors)
  return { status: 'ok', score: { value: Math.max(1, Math.round(value)), partial, contributors } }
}

/* ── Strain ─────────────────────────────────────────────────────── */

/** [WRKOUT] Tanaka estimate, used only when no measured maximum is set. */
export const maxHeartRate = (age: number) => Math.round(208 - 0.7 * age)

/** [Bevel] Five zones from 50% of maximum heart rate, in steps of 10%. Index 0 is zone 1. */
export function zoneMinutes(bpm: number[], hrMax: number): [number, number, number, number, number] {
  const z: [number, number, number, number, number] = [0, 0, 0, 0, 0]
  for (const b of bpm) {
    const i = Math.min(4, Math.floor((b / hrMax) * 10 + 1e-9) - 5)
    if (b > 0 && i >= 0) z[i as 0]++
  }
  return z
}

export type StrengthSet = { exerciseId: string; reps: number; weightKg: number | null; warmup: boolean; bestE1rm: number | null }

/** [Bevel] Muscular strain uses logged sets, reps and weight. [WRKOUT] 3 units per working set, scaled by effort relative to your best. */
export const muscularLoad = (sets: StrengthSet[]) => sets.filter((s) => !s.warmup).reduce((a, s) => {
  const relative = s.weightKg && s.bestE1rm ? clamp((s.weightKg * (1 + s.reps / 30)) / s.bestE1rm, 0.5, 1) : 0.8
  return a + 3 * relative
}, 0)

const LOAD_AT_100 = 240 // [WRKOUT] one hour in zone 4
const LOAD_CURVE = 60
/** [Bevel] Logarithmic, so each point is harder to earn than the last, and not capped at 100. */
export const strainFromLoad = (load: number) => 100 * Math.log1p(load / LOAD_CURVE) / Math.log1p(LOAD_AT_100 / LOAD_CURVE)

export const STRAIN_MIN_MINUTES = 60

/**
 * [Bevel] Active plus passive strain: time in each heart rate zone across the whole day, everyday movement, and muscular load from logged sets.
 * [WRKOUT] Zone minutes count 1–5 units by zone (Edwards TRIMP); movement adds 1.5 units per 1,000 steps.
 */
export function strainScore(input: { bpm: number[] | null; hrMax: number | null; steps: number | null; sets: StrengthSet[] }): Estimate {
  if (input.hrMax === null) return no('Add your birth year in Settings')
  const minutes = input.bpm?.filter((b) => b > 0).length ?? 0
  if (!input.bpm || minutes < STRAIN_MIN_MINUTES) return no('Not enough heart rate data')
  const zones = zoneMinutes(input.bpm, input.hrMax)
  const cardio = zones.reduce((a, m, i) => a + m * (i + 1), 0)
  const movement = ((input.steps ?? 0) / 1000) * 1.5
  const muscular = muscularLoad(input.sets)
  const load = cardio + movement + muscular
  const share = (x: number) => (load > 0 ? (100 * x) / load : 0)
  const hard = zones[2] + zones[3] + zones[4]
  const contributors: Contributor[] = [
    { key: 'cardio', label: 'Heart rate zones', detail: `${zones[0] + zones[1]} min easy, ${hard} min in zone 3 or higher`, weight: cardio, score: share(cardio) },
    { key: 'muscular', label: 'Strength sets', detail: `${input.sets.filter((s) => !s.warmup).length} working sets`, weight: muscular, score: share(muscular) },
    { key: 'movement', label: 'Everyday movement', detail: input.steps === null ? 'No steps recorded' : `${input.steps.toLocaleString('en-GB')} steps`, weight: movement, score: input.steps === null ? null : share(movement) },
  ]
  return { status: 'ok', score: { value: Math.round(strainFromLoad(load)), partial: input.steps === null, contributors } }
}

/** Average heart rate asleep and awake. [Bevel] Waking excludes exercise; [WRKOUT] minutes at 60% of maximum or higher count as exercise. */
export function sleepingAndWaking(bpm: number[] | null, sleepRange: [number, number] | null, hrMax: number | null) {
  if (!bpm || !sleepRange) return { sleepingHr: null, wakingHr: null }
  const asleep: number[] = [], awake: number[] = []
  bpm.forEach((b, i) => {
    if (b <= 0) return
    if (i >= sleepRange[0] && i < sleepRange[1]) asleep.push(b)
    else if (hrMax === null || b < hrMax * 0.6) awake.push(b)
  })
  return { sleepingHr: asleep.length >= 60 ? mean(asleep) : null, wakingHr: awake.length >= 60 ? mean(awake) : null }
}
