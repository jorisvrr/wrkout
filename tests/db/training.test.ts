import assert from 'node:assert/strict'
import test from 'node:test'
import { eq } from 'drizzle-orm'
import { workouts } from '../../src/db/schema'
import { addDays, today } from '../../src/lib/dates'
import { ensureDefaults } from '../../src/db/defaults'
import { exportAll, restoreAll } from '../../src/server/backup'
import * as t from '../../src/server/training'
import { freshDb, uuid } from './helpers'

const now = today('Europe/Amsterdam')
const gymOf = async (db: Awaited<ReturnType<typeof freshDb>>) => (await t.listCategories(db)).find((c) => c.name === 'Gym')!
const input = (categoryId: string, over: Partial<t.WorkoutInput> = {}) => t.zWorkout.parse({
  id: uuid(), categoryId, title: 'Push', localDate: now, exercises: [{ name: 'Bench Press', sets: [{ reps: 8, weightKg: 80 }, { reps: 6, weightKg: 82.5 }] }], ...over,
})

test('defaults: three categories and Push, Pull, Legs, created once', async () => {
  const db = await freshDb()
  assert.deepEqual((await t.listCategories(db)).map((c) => c.name), ['Gym', 'Running', 'Tennis'])
  const templates = await t.listTemplates(db)
  assert.deepEqual(templates.map((x) => x.name), ['Push', 'Pull', 'Legs'])
  for (const x of templates) await t.deleteTemplate(db, x.id)
  await ensureDefaults(db)
  assert.equal((await t.listTemplates(db)).length, 0, 'deleted defaults stay deleted')
})

test('workouts: create, retry, edit, conflict, delete and undo', async () => {
  const db = await freshDb(), gym = await gymOf(db)
  const a = input(gym.id)
  const saved = await t.createWorkout(db, a)
  await t.createWorkout(db, a)
  assert.equal((await t.listWorkouts(db)).length, 1, 'a retried save does not duplicate')
  assert.deepEqual(saved.exercises[0]!.sets.map((s) => s.weightKg), [80, 82.5])

  const edited = await t.updateWorkout(db, a.id, 1, { ...a, title: 'Push heavy', exercises: [{ name: 'bench press', sets: [{ reps: 5, weightKg: 90, warmup: false }] }] })
  assert.equal(edited.title, 'Push heavy')
  assert.equal(edited.exercises[0]!.name, 'Bench Press', 'exercise names match without regard to case')
  await assert.rejects(t.updateWorkout(db, a.id, 1, a), /changed somewhere else/)

  await t.setWorkoutDeleted(db, a.id, true)
  assert.equal((await t.listWorkouts(db)).length, 0)
  await assert.rejects(t.getWorkout(db, a.id), /not found/)
  await t.setWorkoutDeleted(db, a.id, false)
  assert.equal((await t.getWorkout(db, a.id)).exercises.length, 1)
})

test('only completed activities: a future date is refused', async () => {
  const db = await freshDb(), gym = await gymOf(db)
  await assert.rejects(t.createWorkout(db, input(gym.id, { localDate: addDays(now, 1) })), /cannot be in the future/)
})

test('prefill uses the latest session of each exercise, and ignores deleted ones', async () => {
  const db = await freshDb(), gym = await gymOf(db)
  const older = input(gym.id, { localDate: addDays(now, -7) }), newer = input(gym.id, { exercises: [{ name: 'Bench Press', sets: [{ reps: 5, weightKg: 85 }] }] })
  await t.createWorkout(db, newer); await t.createWorkout(db, older)
  assert.deepEqual((await t.lastPerformances(db))['bench press']!.sets, [{ reps: 5, weightKg: 85, warmup: false }])
  await t.setWorkoutDeleted(db, newer.id, true)
  assert.equal((await t.lastPerformances(db))['bench press']!.sets.length, 2)
})

test('records follow edits and deletes', async () => {
  const db = await freshDb(), gym = await gymOf(db)
  await t.createWorkout(db, input(gym.id, { localDate: addDays(now, -7) }))
  const pr = input(gym.id, { exercises: [{ name: 'Bench Press', sets: [{ reps: 5, weightKg: 100 }] }] })
  const saved = await t.createWorkout(db, pr)
  assert.deepEqual(saved.records.map((r) => r.kind).sort(), ['e1rm', 'weight'])
  await t.setWorkoutDeleted(db, pr.id, true)
  assert.equal((await t.records(db)).best.find((r) => r.kind === 'weight')!.value, 82.5)
})

test('categories: deleting keeps history, or moves it when asked', async () => {
  const db = await freshDb()
  const [gym, run, tennis] = await t.listCategories(db)
  await t.createWorkout(db, input(run!.id, { title: 'Easy run', exercises: [], distanceM: 5000, durationMin: 28 }))
  await t.deleteCategory(db, run!.id, null)
  const after = (await t.listCategories(db)).find((c) => c.id === run!.id)!
  assert.equal(after.deleted, true); assert.equal(after.sessions, 1); assert.equal(after.color, '#2B8560')
  await assert.rejects(t.createWorkout(db, input(run!.id)), /not found/)
  await t.createCategory(db, { name: 'Running', color: '#2B8560', mode: 'session' })
  await assert.rejects(t.createCategory(db, { name: 'running', color: '#FFFFFF', mode: 'session' }), /already a category/)

  await t.createWorkout(db, input(gym!.id))
  await t.deleteCategory(db, gym!.id, tennis!.id)
  assert.equal((await t.listWorkouts(db)).filter((w) => w.categoryId === tennis!.id).length, 1)
})

test('several activities on one day are all kept', async () => {
  const db = await freshDb(), [gym, run] = await t.listCategories(db)
  await t.createWorkout(db, input(gym!.id)); await t.createWorkout(db, input(run!.id, { exercises: [] })); await t.createWorkout(db, input(gym!.id))
  assert.equal((await t.calendar(db, now, now)).length, 3)
})

test('water: retries are harmless and undo works', async () => {
  const db = await freshDb(), id = uuid()
  await t.addWater(db, { id, amountMl: 250, source: 'web' })
  assert.equal((await t.addWater(db, { id, amountMl: 250, source: 'web' })).totalMl, 250)
  assert.equal((await t.addWater(db, { id: uuid(), amountMl: 500, source: 'widget' })).totalMl, 750)
  assert.equal((await t.removeWater(db, id)).totalMl, 500)
})

test('backup restores into an empty database and refuses a used one', async () => {
  const db = await freshDb(), gym = await gymOf(db)
  await t.createWorkout(db, input(gym.id, { notes: 'Felt strong' }))
  await t.addWater(db, { id: uuid(), amountMl: 500, source: 'web' })
  const dump = JSON.parse(JSON.stringify(await exportAll(db)))
  assert.equal(JSON.stringify(dump).includes('scrypt'), false)
  await assert.rejects(restoreAll(db, dump), /empty database/)
  const other = await freshDb()
  await restoreAll(other, dump)
  const strip = (d: { exportedAt?: string }) => ({ ...d, exportedAt: null })
  assert.deepEqual(strip(JSON.parse(JSON.stringify(await exportAll(other)))), strip(dump))
  assert.equal((await other.select().from(workouts).where(eq(workouts.notes, 'Felt strong'))).length, 1)
})

test('water logged offline keeps the time of the tap, on the day it was drunk', async () => {
  const db = await freshDb(), yesterday = addDays(now, -1), id = uuid()
  const entry = t.zWater.parse({ id, amountMl: 500, localDate: yesterday, loggedAt: `${yesterday}T19:30:00.250Z`, source: 'widget' })
  await t.addWater(db, entry)
  const day = await t.addWater(db, entry)
  assert.equal(day.day, yesterday); assert.equal(day.entries.length, 1)
  assert.equal(day.entries[0]!.loggedAt.toISOString(), `${yesterday}T19:30:00.250Z`)
  assert.equal((await t.waterOn(db, now)).totalMl, 0, 'a new day starts at zero')
  const ahead = await t.addWater(db, t.zWater.parse({ id: uuid(), amountMl: 250, loggedAt: new Date(Date.now() + 9e5).toISOString() }))
  assert.ok(ahead.entries[0]!.loggedAt.getTime() <= Date.now() + 1000, 'a clock that runs ahead does not log in the future')
  assert.ok(ahead.asOf > day.asOf, 'later answers have a later clock')
})
