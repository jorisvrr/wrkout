/**
 * Development fixtures only: invented data for a database that is empty. The first thing it does is mark that database as
 * invented, and from then on the app refuses to open it as personal data.
 * The numbers are generated from a fixed seed, so screenshots are comparable between runs.
 */
import { randomUUID } from 'node:crypto'
import type { Db } from '../src/db/client'
import * as s from '../src/db/schema'
import { addDays, range, startOfDayInstant, today, weekday } from '../src/lib/dates'
import { hashPassword } from '../src/server/auth'
import { JOBS } from '../src/server/health/sync'
import { createPlan } from '../src/server/plans'
import { createWorkout, listCategories, listTemplates, zWorkout } from '../src/server/training'

export async function fill(db: Db) {
  if ((await db.select().from(s.owner)).length || (await db.select().from(s.workouts).limit(1)).length) throw new Error('Fixtures are only written to an empty database')
  let seed = 7
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }
  const between = (a: number, b: number) => a + rnd() * (b - a)
  const int = (a: number, b: number) => Math.round(between(a, b))

  const tz = 'Europe/Amsterdam', now = today(tz)
  await db.insert(s.owner).values({ id: 1, passwordHash: await hashPassword('fixtures-only') })
  await db.update(s.settings).set({ birthYear: 2000, sex: null, fixtures: true })
  const [gym, run, tennis] = await listCategories(db)
  const templates = await listTemplates(db)
  const start: Record<string, number> = { 'Bench Press': 60, 'Overhead Press': 35, 'Incline Dumbbell Press': 22, 'Lateral Raise': 8, 'Triceps Pushdown': 25, 'Pull-Up': 0, 'Barbell Row': 50, 'Lat Pulldown': 50, 'Face Pull': 20, 'Biceps Curl': 12, Squat: 80, 'Romanian Deadlift': 70, 'Leg Press': 120, 'Leg Curl': 35, 'Calf Raise': 60 }

  let gymDay = 0
  for (const d of range(addDays(now, -330), now)) {
    const w = weekday(d), progress = 1 + (gymDay / 150) * 0.35
    const away = d >= addDays(now, -52) && d < addDays(now, -42) // a gap, so the streak has a clear start
    if (away) continue
    if ([0, 1, 3].includes(w) && rnd() < 0.86) {
      const t = templates[gymDay++ % 3]!
      await createWorkout(db, zWorkout.parse({
        id: randomUUID(), categoryId: gym!.id, templateId: t.id, title: t.name, localDate: d, durationMin: int(52, 78),
        exercises: t.exercises.map((e) => { const kg = Math.round((start[e.name]! * progress) / 2.5) * 2.5; return { name: e.name, sets: Array.from({ length: 3 }, (_, i) => ({ reps: int(6, 10) - (i === 2 ? 1 : 0), weightKg: kg || null })) } }),
      }))
    }
    if ((w === 5 && rnd() < 0.7) || (w === 1 && rnd() < 0.35)) { const km = between(4.2, 9.5); await createWorkout(db, zWorkout.parse({ id: randomUUID(), categoryId: run!.id, title: 'Run', localDate: d, durationMin: Math.round(km * between(5.2, 5.9)), distanceM: Math.round(km * 100) * 10 })) }
    if (w === 3 && rnd() < 0.55) await createWorkout(db, zWorkout.parse({ id: randomUUID(), categoryId: tennis!.id, title: 'Tennis', localDate: d, durationMin: 90 }))
  }

  // Planned workouts: today, the days after it, one day with two, and next month.
  for (const [n, categoryId, title] of [[0, tennis!.id, 'Tennis'], [1, gym!.id, 'Pull'], [2, run!.id, 'Easy run'], [2, gym!.id, 'Legs'], [5, tennis!.id, 'Tennis'], [7, gym!.id, 'Push'], [9, run!.id, 'Long run']] as const)
    await createPlan(db, { id: randomUUID(), categoryId, title, templateId: templates.find((t) => t.name === title)?.id ?? null, localDate: addDays(now, n) })

  const shape = [0, 0, 0, 0, 0, 0, 0.2, 0.9, 1.4, 0.7, 0.5, 0.6, 1.2, 0.8, 0.5, 0.6, 0.9, 1.5, 1.1, 0.9, 0.5, 0.3, 0.1, 0]
  const hourNow = Number(process.env.FIXTURE_HOUR ?? 21)
  for (const d of range(addDays(now, -59), now)) {
    const isToday = d === now, m0 = startOfDayInstant(d, tz)
    const hourly = shape.map((x, h) => (isToday && h > hourNow ? 0 : Math.round(x * between(450, 850))))
    const steps = hourly.reduce((a, b) => a + b, 0)
    const metric = (name: string, value: number) => ({ metric: name, localDate: d, value })
    await db.insert(s.healthDaily).values([
      metric('steps', steps), metric('total_calories', int(2050, 2700)), metric('active_zone_minutes', int(8, 55)), metric('resting_heart_rate', isToday ? 60 : int(52, 55)),
      metric('hrv_ms', between(48, 62)), metric('respiratory_rate', between(13.8, 14.6)), metric('spo2', between(95.5, 97.5)), metric('temperature_delta', between(-0.25, 0.25)), metric('temperature_sd', 0.25),
    ])
    if (d >= addDays(now, -2)) await db.insert(s.healthHourly).values(hourly.flatMap((value, hour) => (isToday && hour > hourNow ? [] : [{ metric: 'steps', localDate: d, hour, value, bucketStart: new Date(m0.getTime() + hour * 36e5) }])))
    const asleep = int(395, 480), awake = int(18, 45), endMin = int(415, 450), deep = int(48, 78), rem = int(75, 110)
    const at = (min: number) => new Date(m0.getTime() + min * 6e4)
    await db.insert(s.sleepSessions).values({ externalId: `fixture:${d}`, localDate: d, startAt: at(endMin - asleep - awake), endAt: at(endMin), isMain: true, minutesInPeriod: asleep + awake, minutesAsleep: asleep, minutesAwake: awake, minutesDeep: deep, minutesRem: rem, minutesLight: asleep - deep - rem, longAwakenings: int(0, 2), raw: { fixture: true } })
    const bpm = Array.from({ length: 1440 }, (_, i) => (isToday && i > hourNow * 60 ? 0 : i < endMin ? int(48, 56) : i > 1050 && i < 1105 ? int(112, 158) : int(62, 82)))
    if (d >= addDays(now, -8)) await db.insert(s.healthHeartDay).values({ localDate: d, dayStart: m0, bpm })
  }
  await db.insert(s.waterEntries).values([500, 250, 500].map((amountMl) => ({ id: randomUUID(), amountMl, localDate: now, source: 'web' as const })))
  await db.insert(s.healthConnection).values({ provider: 'google_health', status: 'disconnected', lastSyncAt: new Date() })
  // Where a real import would name the tracker, the fixtures say what they are.
  await db.insert(s.healthSyncState).values(JOBS.map((j) => ({ dataType: j.type, syncedFrom: addDays(now, -59), syncedThrough: now, lastSuccessAt: new Date(), source: 'Fixture data' })))
}
