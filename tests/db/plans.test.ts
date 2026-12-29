import assert from 'node:assert/strict'
import test from 'node:test'
import { eq } from 'drizzle-orm'
import { plannedWorkouts } from '../../src/db/schema'
import { addDays, endOfMonth, startOfMonth, today } from '../../src/lib/dates'
import { exportAll, restoreAll } from '../../src/server/backup'
import * as p from '../../src/server/plans'
import { widgetSnapshot } from '../../src/server/today'
import * as t from '../../src/server/training'
import { freshDb, uuid } from './helpers'

const now = today('Europe/Amsterdam')
async function setup() {
  const db = await freshDb(), cats = await t.listCategories(db), templates = await t.listTemplates(db)
  const cat = (name: string) => cats.find((c) => c.name === name)!.id
  const plan = (over: Partial<Parameters<typeof p.createPlan>[1]> = {}) => p.createPlan(db, p.zPlan.parse({ id: uuid(), categoryId: cat('Tennis'), title: 'Tennis', localDate: now, ...over }))
  /** A plan from the past, which can only exist by waiting. */
  const missed = async (days: number) => { const x = await plan(); await db.update(plannedWorkouts).set({ localDate: addDays(now, -days) }).where(eq(plannedWorkouts.id, x.id)); return x.id }
  return { db, cat, push: templates.find((x) => x.name === 'Push')!, plan, missed }
}
const bench = (reps: number, weightKg: number) => [{ name: 'Bench Press', sets: [{ reps, weightKg, warmup: false }] }]

test('a plan never counts towards totals, streaks or records', async () => {
  const { db, cat, push, plan, missed } = await setup()
  await plan(); await plan({ categoryId: cat('Gym'), templateId: push.id, title: 'Push', localDate: addDays(now, 3) }); await missed(8)
  assert.equal((await t.listWorkouts(db)).length, 0)
  assert.equal((await t.calendar(db, addDays(now, -30), addDays(now, 30))).length, 0)
  const { current, longest } = await t.streaks(db, now)
  assert.deepEqual([current, longest], [0, 0])
  assert.deepEqual((await t.records(db)).best, [])
  assert.deepEqual(await t.lastPerformances(db), {})
  assert.ok((await t.listCategories(db)).every((c) => c.sessions === 0))
  const s = await widgetSnapshot(db)
  assert.equal(s.month.sessions, 0); assert.equal(s.month.days.length, 0); assert.equal(s.streak.current, 0)
  assert.ok(s.marks.length >= 1 && s.marks.every((m) => m.planned))
})

test('planning: retry, past dates, reschedule, rename, change activity, cancel and undo', async () => {
  const { db, cat, push, plan, missed } = await setup()
  const id = uuid(); await plan({ id }); await plan({ id })
  assert.equal((await p.listPlans(db)).length, 1, 'a retried request plans it once')
  await assert.rejects(plan({ localDate: addDays(now, -1) }), /today or a later day/)
  await assert.rejects(p.changePlan(db, id, { localDate: addDays(now, -1) }), /today or a later day/)
  const moved = await p.changePlan(db, id, { localDate: addDays(now, 4), title: 'Push', categoryId: cat('Gym'), templateId: push.id })
  assert.deepEqual([moved.localDate, moved.title, moved.exercises[0]!.name], [addDays(now, 4), 'Push', 'Bench Press'])
  await p.changePlan(db, id, { deleted: true })
  assert.equal((await p.listPlans(db)).length, 0)
  assert.equal((await p.changePlan(db, id, { deleted: false })).state, 'open')
  const late = await missed(2)
  assert.equal((await p.changePlan(db, late, { title: 'Tennis with Sam' })).localDate, addDays(now, -2), 'a missed plan can be renamed without moving it')
  assert.equal((await p.changePlan(db, late, { localDate: now })).localDate, now)
})

test('completing: once, on the right day, and undone by deleting the workout', async () => {
  const { db, plan, missed } = await setup()
  const { id } = await plan(), workoutId = uuid()
  const done = await p.completePlan(db, id, workoutId)
  assert.deepEqual([done.state, done.workoutId], ['completed', workoutId])
  await p.completePlan(db, id, workoutId); await p.completePlan(db, id, uuid()) // a repeated tap, and one from another device
  assert.equal((await t.listWorkouts(db)).length, 1)
  assert.equal((await p.listPlans(db)).length, 0)
  assert.equal((await t.streaks(db, now)).current, 1)
  await assert.rejects(p.changePlan(db, id, { title: 'x' }), /already completed/)

  await t.setWorkoutDeleted(db, workoutId, true)
  assert.deepEqual((await p.listPlans(db)).map((x) => x.id), [id], 'the plan is back')
  await p.completePlan(db, id, workoutId)
  assert.equal((await t.listWorkouts(db)).length, 0, 'an instruction that arrives late does not bring back what was undone')
  const again = uuid(); await p.completePlan(db, id, again)
  await t.setWorkoutDeleted(db, workoutId, false)
  assert.equal((await t.getWorkout(db, workoutId)).planId, null, 'one plan, one workout')
  await t.setWorkoutDeleted(db, workoutId, true)

  const early = await plan({ localDate: addDays(now, 5) }), late = await missed(3)
  const a = uuid(), b = uuid()
  await p.completePlan(db, early.id, a); await p.completePlan(db, late, b)
  assert.equal((await t.getWorkout(db, a)).localDate, now, 'done earlier than planned counts today')
  assert.equal((await t.getWorkout(db, b)).localDate, addDays(now, -3), 'a missed plan counts on its own day')
})

test('a planned gym session becomes a log with sets, and keeps its place in the day', async () => {
  const { db, cat, push, plan } = await setup()
  const gym = await plan({ categoryId: cat('Gym'), templateId: push.id, title: 'Push' }), tennis = await plan()
  const input = (over: Partial<t.WorkoutInput> = {}) => t.zWorkout.parse({ id: uuid(), categoryId: cat('Gym'), templateId: push.id, planId: gym.id, title: 'Push', localDate: now, exercises: bench(5, 80), ...over })
  await p.completePlan(db, tennis.id, uuid())
  const first = input(), saved = await t.createWorkout(db, first)
  assert.equal(saved.planId, gym.id); assert.equal((await p.listPlans(db)).length, 0)
  await t.createWorkout(db, first)
  assert.deepEqual((await t.calendar(db, now, now)).map((e) => e.title), ['Push', 'Tennis'], 'the order of planning, not of completing')
  // Another phone logs the same plan: nothing is lost and the plan is not completed twice.
  assert.equal((await t.createWorkout(db, input())).planId, null)
  // Editing the workout keeps the link.
  assert.equal((await t.updateWorkout(db, first.id, 1, input({ id: first.id, planId: null, exercises: bench(6, 80) }))).planId, gym.id)
})

test('plans follow their category, and are part of the backup', async () => {
  const { db, cat, plan } = await setup()
  const a = await plan(); await plan({ categoryId: cat('Running'), title: 'Run' })
  await p.completePlan(db, a.id, uuid())
  await t.deleteCategory(db, cat('Running'), cat('Gym'))
  assert.deepEqual((await p.listPlans(db)).map((x) => x.categoryId), [cat('Gym')])
  const dump = JSON.parse(JSON.stringify(await exportAll(db))), other = await freshDb()
  assert.equal((await restoreAll(other, dump)).plannedWorkouts, 2)
  assert.equal((await p.listPlans(other)).length, 1)
  delete dump.tables.plannedWorkouts; dump.tables.workouts.forEach((w: Record<string, unknown>) => delete w.planId)
  await restoreAll(await freshDb(), dump) // a backup from before plans existed
})

test('widget snapshot: completed and planned marks, next month’s plans, and how long the streak holds', async () => {
  const { db, plan } = await setup()
  const next = addDays(endOfMonth(now), 3)
  const done = await plan(); await plan({ localDate: next, title: 'Next month' })
  const workoutId = uuid(); await p.completePlan(db, done.id, workoutId)
  const s = await widgetSnapshot(db)
  assert.deepEqual(s.marks.map((m) => [m.id, m.planId, m.date, m.planned]), [[workoutId, done.id, now, false], [s.marks[1]!.id, s.marks[1]!.id, next, true]])
  assert.equal(s.month.sessions, 1); assert.equal(s.month.from, startOfMonth(now))
  assert.equal((await t.streaks(db, s.streak.until)).current, 1, 'it still holds on the last day given')
  assert.equal((await t.streaks(db, addDays(s.streak.until, 1))).current, 0, 'and ends the day after')
  assert.deepEqual(s.measured, { sleepMinutes: null, restingHeartRate: null, hrvMs: null })
})
