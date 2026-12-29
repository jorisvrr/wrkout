import 'server-only'
import { and, eq, isNull, lt, max, or, sql } from 'drizzle-orm'
import { healthConnection, healthDaily, healthHeartDay, healthHourly, healthSyncState, sleepSessions } from '@/db/schema'
import type { Db } from '@/db/client'
import { addDays, localParts, range, startOfDayInstant, today, type Day } from '@/lib/dates'
import { getSettings } from '../training'
import { healthStatus, type Metric } from '../today'
import { accessToken, DEVICE_SCOPE, GoogleApiError, healthClient, PROVIDER, redirectUri, SCOPES, type DataSource, type HealthClient } from './google'

/* API shapes, limited to the fields used here. Source: the v4 discovery document. int64 values arrive as strings. */
type GDate = { year: number; month: number; day: number }
type Daily = { civilStartTime: { date: GDate }; steps?: { countSum?: string }; totalCalories?: { kcalSum?: number }; activeZoneMinutes?: { sumInFatBurnHeartZone?: string; sumInCardioHeartZone?: string; sumInPeakHeartZone?: string } }
type Roll = { startTime: string; steps?: { countSum?: string }; heartRate?: { beatsPerMinuteAvg?: number } }
type Stage = { type: string; startTime: string; endTime: string }
export type SleepPoint = { dataPointName?: string; sleep: { interval: { startTime: string; endTime: string; endUtcOffset?: string }; stages?: Stage[]; metadata?: { mainSleep?: boolean; nap?: boolean; processed?: boolean }; summary?: { minutesInSleepPeriod?: string; minutesAsleep?: string; minutesAwake?: string; stagesSummary?: { type: string; minutes?: string }[] } } }

const day = (d: GDate): Day => `${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`
const civil = (d: Day) => { const [year, month, dd] = d.split('-').map(Number); return { date: { year, month, day: dd }, time: { hours: 0, minutes: 0, seconds: 0, nanos: 0 } } }
const num = (v: string | number | undefined) => (v === undefined || v === '' || Number.isNaN(Number(v)) ? null : Number(v))

/** An omitted value means the device was not worn. It is skipped, never stored as zero. */
export const mapDaily = {
  steps: (p: Daily) => num(p.steps?.countSum),
  total_calories: (p: Daily) => num(p.totalCalories?.kcalSum),
  // Google already counts cardio and peak minutes double.
  active_zone_minutes: (p: Daily) => {
    const z = p.activeZoneMinutes
    return z ? (num(z.sumInFatBurnHeartZone) ?? 0) + (num(z.sumInCardioHeartZone) ?? 0) + (num(z.sumInPeakHeartZone) ?? 0) : null
  },
}

export function mapSleep(p: SleepPoint): typeof sleepSessions.$inferInsert | null {
  const { interval, summary, stages, metadata } = p.sleep
  const start = new Date(interval.startTime), end = new Date(interval.endTime)
  const period = num(summary?.minutesInSleepPeriod) ?? Math.round((end.getTime() - start.getTime()) / 60_000)
  const asleep = num(summary?.minutesAsleep)
  if (asleep === null || period <= 0) return null
  const stage = (type: string) => { const s = summary?.stagesSummary?.find((x) => x.type === type); return s ? num(s.minutes) : null }
  const staged = stage('DEEP') !== null || stage('REM') !== null
  const offset = (num(interval.endUtcOffset?.replace('s', '')) ?? 0) * 1000
  return {
    externalId: p.dataPointName || `sleep:${interval.startTime}`,
    localDate: new Date(end.getTime() + offset).toISOString().slice(0, 10),
    startAt: start, endAt: end, isMain: metadata?.mainSleep ?? !metadata?.nap,
    minutesInPeriod: period, minutesAsleep: asleep, minutesAwake: num(summary?.minutesAwake) ?? Math.max(0, period - asleep),
    minutesDeep: staged ? stage('DEEP') ?? 0 : null, minutesRem: staged ? stage('REM') ?? 0 : null, minutesLight: staged ? stage('LIGHT') ?? 0 : null,
    longAwakenings: staged && stages ? stages.filter((s) => s.type === 'AWAKE' && Date.parse(s.endTime) - Date.parse(s.startTime) >= 5 * 60_000).length : null,
    raw: p,
  }
}

async function saveDaily(db: Db, metric: Metric, rows: { localDate: Day; value: number | null }[]) {
  const values = [...new Map(rows.filter((r) => r.value !== null).map((r) => [r.localDate, { metric, localDate: r.localDate, value: r.value! }])).values()]
  if (values.length) await db.insert(healthDaily).values(values).onConflictDoUpdate({ target: [healthDaily.metric, healthDaily.localDate], set: { value: sql`excluded.value`, syncedAt: new Date() } })
}

function chunks(from: Day, to: Day, size: number) {
  const out: [Day, Day][] = []
  for (let a = from; a <= to; a = addDays(a, size)) out.push([a, addDays(a, size - 1) < to ? addDays(a, size - 1) : to])
  return out
}

/** `probe` finds the recent records of a type, to read which device made them. Totals that only exist as a sum have none. */
type Job = { type: string; scope: string; probe?: [type: string, filter: (since: Day) => string]; run: (db: Db, api: HealthClient, from: Day, to: Day, tz: string) => Promise<void> }

const dailyRoll = (type: string, metric: keyof typeof mapDaily, span: number, probe?: Job['probe']): Job => ({
  type, scope: SCOPES.activity, ...(probe ? { probe } : {}),
  run: async (db, api, from, to) => {
    for (const [a, b] of chunks(from, to, span)) {
      const points = await api.dailyRollUp<Daily>(type, civil(a), civil(addDays(b, 1)))
      await saveDaily(db, metric, points.map((p) => ({ localDate: day(p.civilStartTime.date), value: mapDaily[metric](p) })))
    }
  },
})

const dailyList = (type: string, field: string, values: Partial<Record<Metric, (v: Record<string, string | number | undefined>) => number | null>>): Job => ({
  type, scope: SCOPES.vitals, probe: [type, (since) => `${type.replaceAll('-', '_')}.date >= "${since}"`],
  run: async (db, api, from, to) => {
    const f = type.replaceAll('-', '_')
    const points = await api.reconcile<Record<string, { date: GDate } & Record<string, string | number>>>(type, `${f}.date >= "${from}" AND ${f}.date < "${addDays(to, 1)}"`)
    for (const [metric, read] of Object.entries(values)) {
      await saveDaily(db, metric as Metric, points.flatMap((p) => (p[field] ? [{ localDate: day(p[field].date), value: read(p[field]) }] : [])))
    }
  },
})

export const JOBS: Job[] = [
  dailyRoll('steps', 'steps', 90, ['steps', (since) => `steps.interval.civil_start_time >= "${since}"`]),
  dailyRoll('total-calories', 'total_calories', 14),
  dailyRoll('active-zone-minutes', 'active_zone_minutes', 90, ['active-zone-minutes', (since) => `active_zone_minutes.interval.civil_start_time >= "${since}"`]),
  dailyList('daily-resting-heart-rate', 'dailyRestingHeartRate', { resting_heart_rate: (v) => num(v.beatsPerMinute) }),
  dailyList('daily-heart-rate-variability', 'dailyHeartRateVariability', { hrv_ms: (v) => num(v.averageHeartRateVariabilityMilliseconds) }),
  dailyList('daily-respiratory-rate', 'dailyRespiratoryRate', { respiratory_rate: (v) => num(v.breathsPerMinute) }),
  dailyList('daily-oxygen-saturation', 'dailyOxygenSaturation', { spo2: (v) => num(v.averagePercentage) }),
  dailyList('daily-sleep-temperature-derivations', 'dailySleepTemperatureDerivations', {
    temperature_delta: (v) => { const n = num(v.nightlyTemperatureCelsius), b = num(v.baselineTemperatureCelsius); return n === null || b === null ? null : n - b },
    temperature_sd: (v) => num(v.relativeNightlyStddev30dCelsius),
  }),
  {
    type: 'sleep', scope: SCOPES.sleep, probe: ['sleep', (since) => `sleep.interval.civil_end_time >= "${since}"`],
    run: async (db, api, from, to) => {
      const points = await api.reconcile<SleepPoint>('sleep', `sleep.interval.civil_end_time >= "${from}" AND sleep.interval.civil_end_time < "${addDays(to, 1)}"`)
      for (const row of points.map(mapSleep)) {
        if (!row) continue
        const { externalId: _, ...set } = row
        await db.insert(sleepSessions).values(row).onConflictDoUpdate({ target: sleepSessions.externalId, set: { ...set, syncedAt: new Date() } })
      }
    },
  },
  {
    type: 'steps-hourly', scope: SCOPES.activity,
    run: async (db, api, from, to, tz) => {
      for (const [a, b] of chunks(from, to, 14)) {
        const points = await api.rollUp<Roll>('steps', startOfDayInstant(a, tz), startOfDayInstant(addDays(b, 1), tz), 3600)
        const rows = points.flatMap((p) => {
          const value = num(p.steps?.countSum)
          const at = new Date(p.startTime), local = localParts(at, tz)
          return value === null ? [] : [{ bucketStart: at, metric: 'steps', localDate: local.day, hour: local.hour, value }]
        })
        if (rows.length) await db.insert(healthHourly).values(rows).onConflictDoUpdate({ target: [healthHourly.metric, healthHourly.bucketStart], set: { value: sql`excluded.value` } })
      }
    },
  },
  {
    type: 'heart-rate', scope: SCOPES.vitals, probe: ['heart-rate', (since) => `heart_rate.sample_time.civil_time >= "${since}"`],
    run: async (db, api, from, to, tz) => {
      for (const d of range(from, to)) {
        const start = startOfDayInstant(d, tz), end = startOfDayInstant(addDays(d, 1), tz)
        const points = await api.rollUp<Roll>('heart-rate', start, end, 60)
        const bpm = Array<number>(Math.round((end.getTime() - start.getTime()) / 60_000)).fill(0)
        let seen = 0
        for (const p of points) {
          const v = num(p.heartRate?.beatsPerMinuteAvg), i = Math.floor((Date.parse(p.startTime) - start.getTime()) / 60_000)
          if (v !== null && i >= 0 && i < bpm.length) { bpm[i] = Math.round(v); seen++ }
        }
        if (seen) await db.insert(healthHeartDay).values({ localDate: d, dayStart: start, bpm }).onConflictDoUpdate({ target: healthHeartDay.localDate, set: { bpm, dayStart: start, syncedAt: new Date() } })
      }
    },
  },
]

const FIRST_IMPORT_DAYS = 42 // enough history for every baseline
const OVERLAP_DAYS = 3 // devices upload late and Google revises recent nights

export type SyncResult = { status: 'synced' | 'busy' | 'fresh'; failed: { type: string; message: string }[] }

export async function syncHealth(db: Db, opts: { ifOlderThanMin?: number; retryBaseMs?: number } = {}): Promise<SyncResult> {
  const now = new Date()
  const ago = (min: number) => new Date(now.getTime() - min * 60_000)
  // Taking the lock and checking freshness is one statement, so two devices opening at once start one sync.
  const claimed = await db.update(healthConnection).set({ syncStartedAt: now }).where(and(
    eq(healthConnection.provider, PROVIDER), eq(healthConnection.status, 'connected'),
    or(isNull(healthConnection.syncStartedAt), lt(healthConnection.syncStartedAt, ago(10))),
    opts.ifOlderThanMin ? or(isNull(healthConnection.lastSyncAt), lt(healthConnection.lastSyncAt, ago(opts.ifOlderThanMin))) : undefined,
  )).returning({ scopes: healthConnection.scopes })
  if (!claimed[0]) return { status: opts.ifOlderThanMin ? 'fresh' : 'busy', failed: [] }

  const failed: SyncResult['failed'] = []
  try {
    const { timezone } = await getSettings(db)
    const to = today(timezone, now)
    const api = healthClient(await accessToken(db), opts.retryBaseMs)
    const states = new Map((await db.select().from(healthSyncState)).map((s) => [s.dataType, s]))
    for (const job of JOBS) {
      const prev = states.get(job.type)
      const from = prev?.syncedThrough ? addDays(prev.syncedThrough, -OVERLAP_DAYS) : addDays(to, -FIRST_IMPORT_DAYS)
      try {
        if (!claimed[0].scopes.includes(job.scope)) throw new GoogleApiError(403, 'Permission not granted')
        await job.run(db, api, from, to, timezone)
        const ok = { syncedFrom: prev?.syncedFrom && prev.syncedFrom < from ? prev.syncedFrom : from, syncedThrough: to, lastSuccessAt: new Date(), lastError: null }
        await db.insert(healthSyncState).values({ dataType: job.type, ...ok }).onConflictDoUpdate({ target: healthSyncState.dataType, set: ok })
      } catch (error) {
        // One failing metric must not hold back the others; its position stays put so nothing is skipped next time.
        const message = error instanceof GoogleApiError ? error.message : 'Import failed'
        if (!(error instanceof GoogleApiError)) console.error(`health sync: ${job.type}`, error)
        failed.push({ type: job.type, message })
        await db.insert(healthSyncState).values({ dataType: job.type, lastError: message }).onConflictDoUpdate({ target: healthSyncState.dataType, set: { lastError: message } })
      }
    }
    await describeSources(db, api, claimed[0].scopes, to)
    const all = failed.length === JOBS.length
    await db.update(healthConnection).set({ ...(all ? {} : { lastSyncAt: new Date() }), lastError: failed.length ? `${failed.length} of ${JOBS.length} metrics could not be updated` : null }).where(eq(healthConnection.provider, PROVIDER))
  } finally {
    await db.update(healthConnection).set({ syncStartedAt: null }).where(eq(healthConnection.provider, PROVIDER))
  }
  return { status: 'synced', failed }
}

/** "Fitbit Air", or the app when no device is named. Several sources are all listed, because a phone counts steps too. */
export function sourceName(list: DataSource[]) {
  const names = list.map((s) => s.device?.displayName || [s.device?.manufacturer, s.device?.formFactor && FORMS[s.device.formFactor]].filter(Boolean).join(' ') || (s.recordingMethod === 'MANUAL' ? 'Entered by hand' : PLATFORMS[s.platform ?? ''] ?? ''))
  return [...new Set(names.filter(Boolean))].slice(0, 3).join(', ') || null
}
const FORMS: Record<string, string> = { FITNESS_BAND: 'band', WATCH: 'watch', PHONE: 'phone', RING: 'ring', CHEST_STRAP: 'chest strap', SCALE: 'scale' }
const PLATFORMS: Record<string, string> = { FITBIT: 'Fitbit', FITBIT_WEB_API: 'Fitbit', HEALTH_CONNECT: 'Health Connect', HEALTH_KIT: 'Apple Health', FIT: 'Google Fit' }

/** Extra information, never a reason for a sync to fail: which device recorded each metric (once a day) and how the tracker is doing. */
async function describeSources(db: Db, api: HealthClient, scopes: string[], now: Day) {
  const known = new Map((await db.select().from(healthSyncState)).map((s) => [s.dataType, s]))
  const due = JOBS.filter((j) => j.probe && scopes.includes(j.scope) && !known.get(j.type)?.lastError && Date.now() - (known.get(j.type)?.sourceCheckedAt?.getTime() ?? 0) > 20 * 36e5)
  const read = async (j: Job) => {
    const [type, filter] = j.probe!, source = sourceName(await api.sources(type, filter(addDays(now, -2))))
    await db.update(healthSyncState).set({ sourceCheckedAt: new Date(), ...(source ? { source } : {}) }).where(eq(healthSyncState.dataType, j.type))
  }
  const device = async () => {
    // MobileTrack is the phone counting steps by itself. It is listed as a tracker too, but it is not the one that is worn.
    const list = (await api.devices()).filter((x) => !/^mobile ?track$/i.test(x.deviceVersion ?? '')), d = list.find((x) => x.deviceType === 'TRACKER') ?? list[0]
    await db.update(healthConnection).set({ device: d ? { name: d.deviceVersion ?? 'Tracker', batteryLevel: d.batteryLevel ?? null, lastSyncTime: d.lastSyncTime ?? null } : null }).where(eq(healthConnection.provider, PROVIDER))
  }
  await Promise.allSettled([...due.map(read), ...(scopes.includes(DEVICE_SCOPE) ? [device()] : [])])
}

/* ── Older history ──────────────────────────────────────────────── */

/**
 * Works backwards from what is already here to the day the owner asked for, thirty days at a time, until the time is up.
 * Each finished piece is recorded, so a stopped import continues where it was: from the screen, or with the daily sync.
 */
export async function importHistory(db: Db, budgetMs: number, retryBaseMs?: number): Promise<{ done: boolean; reached: Day | null; failed: SyncResult['failed'] }> {
  const deadline = Date.now() + budgetMs
  const [c] = await db.select().from(healthConnection).where(eq(healthConnection.provider, PROVIDER))
  const target = c?.historyFrom, failed: SyncResult['failed'] = []
  if (!target || c.status !== 'connected') return { done: true, reached: null, failed }
  const { timezone } = await getSettings(db), api = healthClient(await accessToken(db), retryBaseMs)
  const states = await db.select().from(healthSyncState)
  const open = JOBS.flatMap((job) => { const s = states.find((x) => x.dataType === job.type); return s?.syncedFrom && s.syncedFrom > target && c.scopes.includes(job.scope) ? [{ job, from: s.syncedFrom as Day }] : [] })
  while (open.length && Date.now() < deadline) {
    // The metric that is furthest behind goes first, so they all move back through time together.
    open.sort((a, b) => (a.from < b.from ? 1 : -1))
    const next = open[0]!, to = addDays(next.from, -1), a = addDays(next.from, -30), from = a > target ? a : target
    try {
      await next.job.run(db, api, from, to, timezone)
      await db.update(healthSyncState).set({ syncedFrom: from }).where(eq(healthSyncState.dataType, next.job.type))
      next.from = from
      if (from <= target) open.shift()
    } catch (error) {
      failed.push({ type: next.job.type, message: error instanceof GoogleApiError ? error.message : 'Import failed' })
      if (!(error instanceof GoogleApiError)) console.error(`health history: ${next.job.type}`, error)
      open.shift()
    }
  }
  const done = open.length === 0
  // A metric Google refuses that far back would otherwise be asked for again every day.
  if (done) await db.update(healthConnection).set({ historyFrom: null }).where(eq(healthConnection.provider, PROVIDER))
  return { done, reached: open[0]?.from ?? target, failed }
}
export async function requestHistory(db: Db, days: number) {
  const { timezone } = await getSettings(db)
  await db.update(healthConnection).set({ historyFrom: addDays(today(timezone), -days) }).where(eq(healthConnection.provider, PROVIDER))
}

/* ── What the Google Health screen shows ────────────────────────── */

/** The last day each kind of data really holds a value for. A successful sync without new data is something else. */
async function latestDays(db: Db) {
  const [daily, hourly, heart, sleep] = await Promise.all([
    db.select({ metric: healthDaily.metric, day: max(healthDaily.localDate) }).from(healthDaily).groupBy(healthDaily.metric),
    db.select({ day: max(healthHourly.localDate) }).from(healthHourly), db.select({ day: max(healthHeartDay.localDate) }).from(healthHeartDay), db.select({ day: max(sleepSessions.localDate) }).from(sleepSessions),
  ])
  const m = new Map(daily.map((d) => [d.metric, d.day]))
  return new Map<string, Day | null>([
    ['steps', m.get('steps') ?? null], ['total-calories', m.get('total_calories') ?? null], ['active-zone-minutes', m.get('active_zone_minutes') ?? null],
    ['daily-resting-heart-rate', m.get('resting_heart_rate') ?? null], ['daily-heart-rate-variability', m.get('hrv_ms') ?? null], ['daily-respiratory-rate', m.get('respiratory_rate') ?? null],
    ['daily-oxygen-saturation', m.get('spo2') ?? null], ['daily-sleep-temperature-derivations', m.get('temperature_delta') ?? null],
    ['steps-hourly', hourly[0]?.day ?? null], ['heart-rate', heart[0]?.day ?? null], ['sleep', sleep[0]?.day ?? null],
  ])
}
export async function healthDetails(db: Db) {
  const [status, states, latest, [c]] = await Promise.all([healthStatus(db), db.select().from(healthSyncState), latestDays(db), db.select({ device: healthConnection.device, historyFrom: healthConnection.historyFrom, running: healthConnection.syncStartedAt }).from(healthConnection).where(eq(healthConnection.provider, PROVIDER))])
  return {
    ...status, device: c?.device ?? null, historyFrom: c?.historyFrom ?? null, deviceAllowed: status.scopes.includes(DEVICE_SCOPE), redirectUri: redirectUri(),
    syncing: Boolean(c?.running && Date.now() - c.running.getTime() < 10 * 60_000),
    types: JOBS.map((j) => {
      const s = states.find((x) => x.dataType === j.type)
      return { dataType: j.type, allowed: status.scopes.includes(j.scope), latest: latest.get(j.type) ?? null, from: s?.syncedFrom ?? null, source: s?.source ?? null, lastSuccessAt: s?.lastSuccessAt ?? null, lastError: s?.lastError ?? null }
    }),
  }
}
