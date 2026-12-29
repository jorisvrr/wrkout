import assert from 'node:assert/strict'
import test, { afterEach } from 'node:test'
import { eq } from 'drizzle-orm'
import { healthConnection, healthDaily, healthHeartDay, healthHourly, healthSyncState, settings, waterEntries, sleepSessions } from '../../src/db/schema'
import type { Db } from '../../src/db/client'
import { addDays, startOfDayInstant, today, type Day } from '../../src/lib/dates'
import * as callback from '../../src/app/api/v1/health/callback/route'
import { appUrl, authorizationUrl, completeAuthorization, deleteMeasurements, DEVICE_SCOPE, disconnect, SCOPES } from '../../src/server/health/google'
import { healthDetails, importHistory, mapSleep, requestHistory, sourceName, syncHealth } from '../../src/server/health/sync'
import { todayView } from '../../src/server/today'
import { freshDb, request } from './helpers'

const TZ = 'Europe/Amsterdam', now = today(TZ)
const realFetch = globalThis.fetch
afterEach(() => { globalThis.fetch = realFetch })
const gdate = (d: Day) => { const [year, month, day] = d.split('-').map(Number); return { year, month, day } }
const ok = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

/** Answers with the shapes in Google's v4 discovery document. */
function google(over: { steps?: number; scope?: string; refresh?: () => Response; flaky?: number; hrvFails?: boolean; days?: number } = {}) {
  const log: string[] = []
  let flaky = over.flaky ?? 0
  globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input)); log.push(url.pathname)
    if (url.host === 'oauth2.googleapis.com') {
      const grant = (init!.body as URLSearchParams).get('grant_type')
      if (url.pathname === '/revoke') return ok({})
      if (grant === 'refresh_token' && over.refresh) return over.refresh()
      return ok({ access_token: 'access-plain', expires_in: 3599, refresh_token: 'refresh-plain', scope: over.scope ?? [...Object.values(SCOPES), DEVICE_SCOPE].join(' ') })
    }
    if (flaky-- > 0) return ok({ error: { message: 'slow down' } }, 429)
    if (url.pathname.endsWith('/pairedDevices')) return ok({ pairedDevices: [{ deviceVersion: 'MobileTrack', deviceType: 'TRACKER', batteryLevel: 100 }, { deviceVersion: 'Fitbit Air', deviceType: 'TRACKER', batteryLevel: 76, lastSyncTime: '2026-12-29T10:00:00Z', macAddress: 'AA:BB' }] })
    if (url.pathname.endsWith('/dataPoints')) return ok({ dataPoints: [{ dataSource: { platform: 'FITBIT', device: { manufacturer: 'Fitbit', displayName: 'Fitbit Air', formFactor: 'FITNESS_BAND' } } }] })
    const type = url.pathname.split('/dataTypes/')[1]!.split('/')[0]!
    const body = init?.body ? JSON.parse(String(init.body)) : null
    const inRange = (d: Day) => { const f = url.searchParams.get('filter')!; const [a, b] = [...f.matchAll(/"(\d{4}-\d\d-\d\d)"/g)].map((m) => m[1]!); return d >= a! && d < b! }
    const days = Array.from({ length: over.days ?? 43 }, (_, i) => addDays(now, -i))
    const list = (field: string, make: (d: Day, i: number) => object) => ok({ dataPoints: days.filter(inRange).map((d, i) => ({ [field]: { date: gdate(d), ...make(d, i) } })) })
    if (url.pathname.endsWith(':dailyRollUp')) {
      const p = (n: unknown) => String(n).padStart(2, '0'), s = body.range.start.date, e = body.range.end.date
      const a = `${s.year}-${p(s.month)}-${p(s.day)}`, b = `${e.year}-${p(e.month)}-${p(e.day)}`
      const span = (Date.parse(b) - Date.parse(a)) / 864e5
      if (span > (type === 'total-calories' ? 14 : 90)) return ok({ error: { message: 'range too large' } }, 400)
      return ok({ rollupDataPoints: days.filter((d) => d >= a && d < b).map((d, i) => ({
        civilStartTime: { date: gdate(d) },
        ...(i === 5 ? {} : type === 'steps' ? { steps: { countSum: String(d === now ? over.steps ?? 8429 : 9000) } } : type === 'total-calories' ? { totalCalories: { kcalSum: 2140.4 } } : { activeZoneMinutes: { sumInFatBurnHeartZone: '10', sumInCardioHeartZone: '12' } }),
      })) })
    }
    if (type === 'steps') return ok({ rollupDataPoints: [8, 9].map((h) => ({ startTime: new Date(startOfDayInstant(now, TZ).getTime() + h * 36e5).toISOString(), steps: { countSum: '700' } })) })
    if (type === 'heart-rate') return ok({ rollupDataPoints: Array.from({ length: 600 }, (_, i) => ({ startTime: new Date(Date.parse(body.range.startTime) + i * 6e4).toISOString(), heartRate: { beatsPerMinuteAvg: i < 420 ? 50.2 : 70 } })) })
    if (type === 'daily-resting-heart-rate') return list('dailyRestingHeartRate', (_, i) => ({ beatsPerMinute: String(52 + (i % 3)) }))
    if (type === 'daily-heart-rate-variability') return over.hrvFails ? ok({ error: { message: 'backend' } }, 500) : list('dailyHeartRateVariability', (_, i) => ({ averageHeartRateVariabilityMilliseconds: 50 + (i % 5) }))
    if (type === 'daily-respiratory-rate') return list('dailyRespiratoryRate', () => ({ breathsPerMinute: 14.1 }))
    if (type === 'daily-oxygen-saturation') return list('dailyOxygenSaturation', () => ({ averagePercentage: 96.5 }))
    if (type === 'daily-sleep-temperature-derivations') return list('dailySleepTemperatureDerivations', () => ({ nightlyTemperatureCelsius: 34.1, baselineTemperatureCelsius: 34, relativeNightlyStddev30dCelsius: 0.3 }))
    if (type === 'sleep') return ok({ dataPoints: days.filter(inRange).map((d) => night(d)) })
    throw new Error(`unexpected ${url}`)
  }) as typeof fetch
  return log
}
function night(d: Day) {
  const mid = startOfDayInstant(d, TZ).getTime(), at = (min: number) => new Date(mid + min * 6e4).toISOString()
  return { dataPointName: `users/1/dataTypes/sleep/dataPoints/${d}`, sleep: {
    interval: { startTime: at(-30), endTime: at(430), endUtcOffset: '3600s' }, metadata: { mainSleep: true, processed: true },
    stages: [{ type: 'AWAKE', startTime: at(100), endTime: at(108) }, { type: 'AWAKE', startTime: at(200), endTime: at(202) }],
    summary: { minutesInSleepPeriod: '460', minutesAsleep: '444', minutesAwake: '16', stagesSummary: [{ type: 'DEEP', minutes: '70' }, { type: 'REM', minutes: '95' }, { type: 'LIGHT', minutes: '279' }] },
  } }
}
async function connect(db: Db) {
  const state = new URL(await authorizationUrl(db)).searchParams.get('state')!
  await completeAuthorization(db, state, 'code')
  return state
}

test('connecting stores encrypted tokens, and a state works once', async () => {
  const db = await freshDb(); google()
  const url = new URL(await authorizationUrl(db))
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256')
  assert.equal(url.searchParams.get('access_type'), 'offline')
  const state = await connect(db)
  await assert.rejects(completeAuthorization(db, state, 'code'), /expired/)
  await assert.rejects(completeAuthorization(db, 'forged', 'code'), /expired/)
  const [c] = await db.select().from(healthConnection)
  assert.equal(JSON.stringify(c).includes('plain'), false)
})

test('a server with fixture data never connects to Google', async () => {
  const db = await freshDb(); google()
  process.env.APP_DATA = 'fixtures'
  try { await assert.rejects(authorizationUrl(db), /fixture data/); assert.equal((await healthDetails(db)).configured, false) } finally { delete process.env.APP_DATA }
})

test('a first import fills the dashboard, and importing again changes nothing', async () => {
  const db = await freshDb(); google()
  await connect(db)
  await db.update(settings).set({ birthYear: 1998 })
  assert.deepEqual(await syncHealth(db), { status: 'synced', failed: [] })
  const counts = async () => Promise.all([healthDaily, healthHourly, sleepSessions, healthHeartDay].map(async (t) => (await db.select().from(t)).length))
  const first = await counts()
  assert.equal(first[2], 43); assert.equal(first[3], 43)
  await syncHealth(db)
  assert.deepEqual(await counts(), first)

  const v = await todayView(db)
  assert.equal(v.steps.value, 8429); assert.equal(v.steps.hourly![8], 700); assert.equal(v.vitals.activeZoneMinutes, 22)
  assert.equal(v.sleep!.asleep, 444)
  for (const k of ['strain', 'recovery', 'sleep'] as const) assert.equal(v.scores[k].status, 'ok', k)
  const unworn = await db.select().from(healthDaily).where(eq(healthDaily.metric, 'steps'))
  assert.ok(unworn.length < 43 && unworn.every((r) => r.value > 0), 'a day without wearing the device is absent, not zero')
})

test('a later sync overwrites today with the newer total', async () => {
  const db = await freshDb(); google({ steps: 4000 }); await connect(db); await syncHealth(db)
  google({ steps: 8429 }); await syncHealth(db)
  assert.equal((await todayView(db)).steps.value, 8429)
  assert.equal((await syncHealth(db, { ifOlderThanMin: 15 })).status, 'fresh')
})

test('rate limits are retried; one failing metric does not stop the rest', async () => {
  const db = await freshDb(); google({ flaky: 2, hrvFails: true }); await connect(db)
  const r = await syncHealth(db, { retryBaseMs: 1 })
  assert.deepEqual(r.failed.map((f) => f.type), ['daily-heart-rate-variability'])
  const v = await todayView(db)
  assert.equal(v.steps.value, 8429); assert.equal(v.vitals.hrv, null); assert.equal(v.scores.recovery.status, 'unavailable')
})

test('a permission that was not granted is reported, the others still import', async () => {
  const db = await freshDb(); google({ scope: SCOPES.activity }); await connect(db)
  const r = await syncHealth(db)
  assert.ok(r.failed.some((f) => f.type === 'sleep' && f.message === 'Permission not granted'))
  assert.equal((await todayView(db)).steps.value, 8429)
})

test('an expired connection asks for reconnecting and keeps history', async () => {
  const db = await freshDb(); google(); await connect(db); await syncHealth(db)
  await db.update(healthConnection).set({ accessExpiresAt: new Date(0) })
  google({ refresh: () => ok({ error: 'invalid_grant' }, 400) })
  await assert.rejects(syncHealth(db), /Reconnect/)
  const [c] = await db.select().from(healthConnection)
  assert.equal(c!.status, 'needs_reconnect'); assert.equal(c!.syncStartedAt, null)
  await disconnect(db)
  assert.ok((await db.select().from(healthDaily)).length > 40)
})

test('sleep belongs to the day of waking up; no stages means null, not zero', () => {
  assert.equal(mapSleep(night('2026-12-29'))!.localDate, '2026-12-29')
  assert.equal(mapSleep(night('2026-12-29'))!.longAwakenings, 1)
  const p = night('2026-12-29'); p.sleep.summary.stagesSummary = []; p.sleep.stages = []
  assert.equal(mapSleep(p)!.minutesDeep, null)
})

test('the details say what was allowed, what recorded it, and how the tracker is doing', async () => {
  const db = await freshDb(); google(); await connect(db); await syncHealth(db)
  const d = await healthDetails(db), of = (t: string) => d.types.find((x) => x.dataType === t)!
  assert.deepEqual(d.device, { name: 'Fitbit Air', batteryLevel: 76, lastSyncTime: '2026-12-29T10:00:00Z' }, 'and nothing more than that is kept')
  assert.equal(of('sleep').source, 'Fitbit Air'); assert.equal(of('steps').latest, now); assert.equal(of('total-calories').source, null)
  assert.ok(d.types.every((t) => t.allowed)); assert.match(d.redirectUri, /\/api\/v1\/health\/callback$/)
  google({ scope: SCOPES.activity }); await connect(db)
  const less = await healthDetails(db)
  assert.deepEqual([less.deviceAllowed, less.types.find((t) => t.dataType === 'sleep')!.allowed, less.types.find((t) => t.dataType === 'steps')!.allowed], [false, false, true])
  assert.equal(sourceName([{ device: { displayName: 'Fitbit Air' } }, { device: { manufacturer: 'Apple', formFactor: 'PHONE' } }, { device: { displayName: 'Fitbit Air' } }, { recordingMethod: 'MANUAL' }]), 'Fitbit Air, Apple phone, Entered by hand')
  assert.equal(sourceName([]), null)
})

test('older history: in pieces, continues where it stopped, and never twice', async () => {
  const db = await freshDb(); google({ days: 120 }); await connect(db); await syncHealth(db)
  const oldest = async () => (await healthDetails(db)).types.find((t) => t.dataType === 'steps')!.from
  assert.equal(await oldest(), addDays(now, -42))
  assert.equal((await importHistory(db, 1000)).done, true, 'nothing was asked for')
  await requestHistory(db, 90)
  const first = await importHistory(db, 0)
  assert.equal(first.done, false); assert.equal((await healthDetails(db)).historyFrom, addDays(now, -90))
  while (!(await importHistory(db, 200)).done);
  assert.equal(await oldest(), addDays(now, -90)); assert.equal((await healthDetails(db)).historyFrom, null)
  assert.equal((await db.select().from(sleepSessions)).length, 91)
  const log = google({ days: 120 }); await requestHistory(db, 90); assert.equal((await importHistory(db, 1000)).done, true)
  assert.equal(log.filter((p) => p.includes('/dataTypes/')).length, 0, 'what is already here is not fetched again')
})

test('Google may answer in a browser that is not signed in: the one-time secret decides', async () => {
  const db = await freshDb(); google()
  const state = new URL(await authorizationUrl(db)).searchParams.get('state')!
  const back = async (q: string) => (await callback.GET(request('GET', `/api/v1/health/callback?${q}`))).headers.get('location')!
  assert.match(await back(`state=guess&code=x`), /result=invalid_state/)
  assert.match(await back(`state=${state}&code=x`), /result=connected/)
  assert.match(await back(`state=${state}&code=x`), /result=invalid_state/)
  assert.match(await back('error=access_denied'), /result=cancelled/)
})

test('deleting Google Health data removes every measurement and nothing else', async () => {
  const db = await freshDb(); google(); await connect(db); await syncHealth(db)
  await db.insert(waterEntries).values({ id: crypto.randomUUID(), amountMl: 250, localDate: today(TZ), loggedAt: new Date(), source: 'web' })
  await deleteMeasurements(db)
  for (const t of [healthDaily, healthHourly, healthHeartDay, sleepSessions, healthSyncState, healthConnection]) assert.equal((await db.select().from(t)).length, 0)
  assert.equal((await db.select().from(waterEntries)).length, 1)
  await connect(db); assert.equal((await syncHealth(db)).status, 'synced', 'connecting again imports everything afresh')
  assert.equal((await db.select().from(sleepSessions)).length, 43)
})

test('the address for Google is right, however APP_URL was typed', () => {
  const before = process.env.APP_URL
  try {
    for (const typed of ['https://w.example.app', 'https://w.example.app/', 'https://w.example.app/preview#/login', 'w.example.app', ' https://w.example.app/login ']) { process.env.APP_URL = typed; assert.equal(appUrl(), 'https://w.example.app', typed) }
    process.env.APP_URL = 'http://localhost:3200'; assert.equal(appUrl(), 'http://localhost:3200')
    delete process.env.APP_URL; process.env.VERCEL_PROJECT_PRODUCTION_URL = 'v.example.app'; assert.equal(appUrl(), 'https://v.example.app')
  } finally { delete process.env.VERCEL_PROJECT_PRODUCTION_URL; if (before === undefined) delete process.env.APP_URL; else process.env.APP_URL = before }
})
