import 'server-only'
import { and, asc, eq, gte, isNull, lte } from 'drizzle-orm'
import { healthConnection, healthDaily, healthHeartDay, healthHourly, sleepSessions, waterEntries } from '@/db/schema'
import { dataMode, type Db } from '@/db/client'
import { addDays, addMonths, endOfMonth, range, startOfMonth, today, type Day } from '@/lib/dates'
import { baseline, unusual } from '@/lib/baseline'
import { maxHeartRate, recoveryScore, sleepingAndWaking, sleepNeed, sleepScore, strainScore, type Estimate } from '@/lib/scores'
import { estimatedOneRepMax, type PerformedSet } from '@/lib/training'
import { listPlans } from './plans'
import { calendar, clock, getSettings, listCategories, listWorkouts, performedSets, streaks, waterOn, type Settings } from './training'

/** Imported daily metrics. The names are ours; docs/GOOGLE_HEALTH.md maps each to its API field. */
export const METRICS = {
  steps: { label: 'Steps', unit: '', digits: 0, accumulating: true },
  total_calories: { label: 'Calories burned', unit: 'kcal', digits: 0, accumulating: true },
  active_zone_minutes: { label: 'Active zone minutes', unit: 'min', digits: 0, accumulating: true },
  resting_heart_rate: { label: 'Resting heart rate', unit: 'bpm', digits: 0, accumulating: false },
  hrv_ms: { label: 'HRV', unit: 'ms', digits: 0, accumulating: false },
  respiratory_rate: { label: 'Respiratory rate', unit: '/min', digits: 1, accumulating: false },
  spo2: { label: 'Blood oxygen', unit: '%', digits: 1, accumulating: false },
} as const
export type Metric = keyof typeof METRICS | 'temperature_delta' | 'temperature_sd'

const HISTORY_DAYS = 42

type HealthHistory = {
  daily: Map<string, Map<Day, number>>
  nights: Map<Day, typeof sleepSessions.$inferSelect>
  hearts: Map<Day, typeof healthHeartDay.$inferSelect>
}

async function loadHealth(db: Db, day: Day): Promise<HealthHistory> {
  const from = addDays(day, -HISTORY_DAYS)
  const [daily, nights, hearts] = await Promise.all([
    db.select().from(healthDaily).where(and(gte(healthDaily.localDate, from), lte(healthDaily.localDate, day))),
    db.select().from(sleepSessions).where(and(gte(sleepSessions.localDate, from), lte(sleepSessions.localDate, day), eq(sleepSessions.isMain, true))).orderBy(asc(sleepSessions.minutesAsleep)),
    db.select().from(healthHeartDay).where(and(gte(healthHeartDay.localDate, addDays(day, -1)), lte(healthHeartDay.localDate, day))),
  ])
  const byMetric = new Map<string, Map<Day, number>>()
  for (const r of daily) { if (!byMetric.has(r.metric)) byMetric.set(r.metric, new Map()); byMetric.get(r.metric)!.set(r.localDate, r.value) }
  return { daily: byMetric, nights: new Map(nights.map((n) => [n.localDate, n])), hearts: new Map(hearts.map((h) => [h.localDate, h])) }
}

function strengthSets(all: PerformedSet[], day: Day) {
  const best = new Map<string, number>()
  for (const s of all) {
    const e = s.weightKg && !s.warmup && s.localDate <= day ? estimatedOneRepMax(s.weightKg, s.reps) : null
    if (e) best.set(s.exerciseId, Math.max(best.get(s.exerciseId) ?? 0, e))
  }
  return all.filter((s) => s.localDate === day).map((s) => ({ ...s, bestE1rm: best.get(s.exerciseId) ?? null }))
}

/** Strain, recovery and sleep for one day, derived on request from stored measurements. Nothing derived is ever saved as if it were measured. */
export function computeScores(day: Day, s: Settings, h: HealthHistory, sets: PerformedSet[]): { strain: Estimate; recovery: Estimate; sleep: Estimate; needMinutes: number } {
  const get = (m: Metric, d: Day) => h.daily.get(m)?.get(d) ?? null
  const history = (m: Metric) => [...(h.daily.get(m) ?? [])].filter(([d]) => d < day).map(([, v]) => v)
  const age = s.birthYear ? Number(day.slice(0, 4)) - s.birthYear : null
  const hrMax = s.maxHeartRate ?? (age === null ? null : maxHeartRate(age))
  const strainOn = (d: Day) => strainScore({ bpm: h.hearts.get(d)?.bpm ?? null, hrMax, steps: get('steps', d), sets: strengthSets(sets, d) })

  const yesterday = strainOn(addDays(day, -1))
  const previousNights = Array.from({ length: 7 }, (_, i) => h.nights.get(addDays(day, -1 - i))?.minutesAsleep ?? null)
  const need = sleepNeed(s.sleepGoalMin, previousNights, yesterday.status === 'ok' ? yesterday.score.value : null)

  const night = h.nights.get(day)
  // The night starts before midnight, so join yesterday's and today's minutes into one line before cutting out the sleep.
  let heart = { sleepingHr: null as number | null, wakingHr: null as number | null }
  const y = h.hearts.get(addDays(day, -1)), t = h.hearts.get(day)
  if (night && y && t) {
    const at = (d: Date) => Math.round((d.getTime() - y.dayStart.getTime()) / 60_000)
    heart = sleepingAndWaking([...y.bpm, ...t.bpm], [at(night.startAt), at(night.endAt)], hrMax)
  }
  const sleep = sleepScore(night ? { asleep: night.minutesAsleep, period: night.minutesInPeriod, deep: night.minutesDeep, rem: night.minutesRem, longAwakenings: night.longAwakenings, ...heart } : null, need, age, s.sex)
  const recovery = recoveryScore(
    { hrv: get('hrv_ms', day), rhr: get('resting_heart_rate', day), temperatureDelta: get('temperature_delta', day), temperatureSd: get('temperature_sd', day), respiratory: get('respiratory_rate', day), spo2: get('spo2', day) },
    { hrv: history('hrv_ms'), rhr: history('resting_heart_rate'), respiratory: history('respiratory_rate') }, sleep)
  return { strain: strainOn(day), recovery, sleep, needMinutes: need.minutes }
}

function findUnusual(day: Day, h: HealthHistory) {
  const out: { metric: string; label: string; unit: string; digits: number; day: Day; value: number; usual: number; low: number; high: number; direction: 'high' | 'low' }[] = []
  for (const [metric, m] of Object.entries(METRICS)) {
    const values = h.daily.get(metric)
    if (!values) continue
    // Accumulating metrics are judged on today when already high, and otherwise on yesterday, the last complete day.
    for (const d of m.accumulating ? [day, addDays(day, -1)] : [day]) {
      const value = values.get(d)
      if (value === undefined) continue
      const base = baseline([...values].filter(([x]) => x < d && x >= addDays(d, -28)).map(([, v]) => v))
      const direction = unusual(value, base, m.accumulating && d === day)
      if (direction) { out.push({ metric, label: m.label, unit: m.unit, digits: m.digits, day: d, value, usual: base!.mid, low: base!.low, high: base!.high, direction }); break }
    }
  }
  const nights = [...h.nights.values()]
  const last = h.nights.get(day)
  const base = baseline(nights.filter((n) => n.localDate < day && n.localDate >= addDays(day, -28)).map((n) => n.minutesAsleep))
  const direction = last ? unusual(last.minutesAsleep, base) : null
  if (last && direction) out.push({ metric: 'sleep', label: 'Time asleep', unit: 'duration', digits: 0, day, value: last.minutesAsleep, usual: base!.mid, low: base!.low, high: base!.high, direction })
  return out
}

export async function healthStatus(db: Db) {
  const [c] = await db.select({ status: healthConnection.status, lastSyncAt: healthConnection.lastSyncAt, lastError: healthConnection.lastError, connectedAt: healthConnection.connectedAt, scopes: healthConnection.scopes })
    .from(healthConnection).where(eq(healthConnection.provider, 'google_health'))
  return {
    configured: dataMode() === 'personal' && Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.HEALTH_TOKEN_KEY),
    status: c?.status ?? ('disconnected' as const), lastSyncAt: c?.lastSyncAt ?? null, lastError: c?.lastError ?? null, connectedAt: c?.connectedAt ?? null, scopes: c?.scopes ?? [],
  }
}

export async function todayView(db: Db) {
  const s = await getSettings(db)
  const day = today(s.timezone)
  const month = { from: startOfMonth(day), to: endOfMonth(day) }
  const [health, h, hourly, water, recent, entries, plans, streak, categories, sets] = await Promise.all([
    healthStatus(db), loadHealth(db, day),
    db.select({ hour: healthHourly.hour, value: healthHourly.value }).from(healthHourly).where(and(eq(healthHourly.metric, 'steps'), eq(healthHourly.localDate, day))),
    waterOn(db, day), listWorkouts(db, { limit: 3 }), calendar(db, month.from, month.to), listPlans(db, month), streaks(db, day), listCategories(db), performedSets(db, day),
  ])
  const value = (m: Metric) => h.daily.get(m)?.get(day) ?? null
  const hours = hourly.length ? Array<number>(24).fill(0) : null
  if (hours) for (const x of hourly) hours[x.hour]! += x.value
  const night = h.nights.get(day)
  const { needMinutes, ...scores } = computeScores(day, s, h, sets)
  return {
    date: day, timezone: s.timezone, mode: dataMode(), health,
    steps: { value: value('steps'), hourly: hours },
    calories: value('total_calories'),
    sleep: night ? { asleep: night.minutesAsleep, awake: night.minutesAwake, deep: night.minutesDeep, rem: night.minutesRem, light: night.minutesLight, startAt: night.startAt, endAt: night.endAt, needMinutes } : null,
    vitals: { restingHeartRate: value('resting_heart_rate'), hrv: value('hrv_ms'), activeZoneMinutes: value('active_zone_minutes') },
    scores, unusual: findUnusual(day, h),
    water: { ...water, quickAdd: s.waterQuickAdd },
    recent, month: { ...month, entries, plans }, streak, categories,
  }
}
/** What the browser receives: the same shape after JSON turns dates into strings. */
type Json<T> = T extends Date ? string : T extends (infer U)[] ? Json<U>[] : T extends object ? { [K in keyof T]: Json<T[K]> } : T
export type TodayView = Json<Awaited<ReturnType<typeof todayView>>>

export const HISTORY_METRICS = ['steps', 'energy', 'sleep', 'water'] as const
/** One value per day for the last `days` days. A day without a measurement or without logged water is null, never zero. */
export async function metricHistory(db: Db, metric: (typeof HISTORY_METRICS)[number], days: number) {
  const now = today((await getSettings(db)).timezone), from = addDays(now, 1 - days)
  const values = new Map<Day, number>()
  if (metric === 'water') {
    const rows = await db.select({ day: waterEntries.localDate, ml: waterEntries.amountMl }).from(waterEntries).where(and(gte(waterEntries.localDate, from), lte(waterEntries.localDate, now), isNull(waterEntries.deletedAt)))
    for (const r of rows) values.set(r.day, (values.get(r.day) ?? 0) + r.ml)
  } else if (metric === 'sleep') {
    const rows = await db.select({ day: sleepSessions.localDate, v: sleepSessions.minutesAsleep }).from(sleepSessions).where(and(gte(sleepSessions.localDate, from), lte(sleepSessions.localDate, now), eq(sleepSessions.isMain, true)))
    for (const r of rows) values.set(r.day, r.v)
  } else {
    const rows = await db.select({ day: healthDaily.localDate, v: healthDaily.value }).from(healthDaily).where(and(eq(healthDaily.metric, metric === 'steps' ? 'steps' : 'total_calories'), gte(healthDaily.localDate, from), lte(healthDaily.localDate, now)))
    for (const r of rows) values.set(r.day, r.v)
  }
  const list = range(from, now).map((day) => ({ day, value: values.get(day) ?? null }))
  // Today is still being counted, except for last night's sleep, so it stays out of the average.
  const whole = list.filter((x) => x.value !== null && (metric === 'sleep' || x.day < now)).map((x) => x.value!)
  return { metric, today: now, days: list, average: whole.length ? whole.reduce((a, b) => a + b, 0) / whole.length : null, counted: whole.length }
}
export type MetricHistory = Awaited<ReturnType<typeof metricHistory>>

/** A small, stable contract for the iOS app and widgets. Fields are only ever added. */
export async function widgetSnapshot(db: Db) {
  const generatedAt = await clock(db), v = await todayView(db)
  // Planned workouts run on into next month, so a phone that is offline when the month changes still shows them.
  const later = await listPlans(db, { from: addMonths(v.date, 1), to: endOfMonth(addMonths(v.date, 1)) })
  const mark = (planned: boolean) => (e: { id: string; localDate: Day; categoryId: string; title: string; at: string; planId?: string | null }) => ({ id: e.id, planId: planned ? e.id : (e.planId ?? null), date: e.localDate, categoryId: e.categoryId, title: e.title, planned, at: e.at })
  const score = (e: Estimate) => (e.status === 'ok' ? { value: e.score.value, reason: null } : { value: null, reason: e.reason })
  return {
    schema: 1, fixtures: dataMode() === 'fixtures', generatedAt, date: v.date, timezone: v.timezone, lastHealthSyncAt: v.health.lastSyncAt,
    steps: v.steps, water: { totalMl: v.water.totalMl, quickAdd: v.water.quickAdd, entries: v.water.entries },
    scores: { strain: score(v.scores.strain), recovery: score(v.scores.recovery), sleep: score(v.scores.sleep), isEstimate: true },
    month: { from: v.month.from, to: v.month.to, sessions: v.month.entries.length, days: Object.entries(Object.groupBy(v.month.entries, (e) => e.localDate)).map(([date, list]) => ({ date, categoryIds: list!.map((e) => e.categoryId) })) },
    /** Every workout of this month and every open plan up to the end of the next, in the order they are drawn. */
    marks: [...v.month.entries.map(mark(false)), ...[...v.month.plans, ...later].map(mark(true))].sort((a, b) => a.date.localeCompare(b.date) || a.at.localeCompare(b.at)),
    streak: v.streak,
    /** Straight from Fitbit, to show next to the estimates. */
    measured: { sleepMinutes: v.sleep?.asleep ?? null, restingHeartRate: v.vitals.restingHeartRate, hrvMs: v.vitals.hrv },
    categories: v.categories.map(({ id, name, color }) => ({ id, name, color })),
  }
}
