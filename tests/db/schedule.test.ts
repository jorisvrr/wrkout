import assert from 'node:assert/strict'
import test from 'node:test'
import { and, eq, isNull } from 'drizzle-orm'
import type { Db } from '../../src/db/client'
import { plannedWorkouts, scheduleItems, workouts } from '../../src/db/schema'
import { addDays, startOfWeek, weekday } from '../../src/lib/dates'
import { sessions, type Part } from '../../src/lib/schedule'
import { exportAll, restoreAll } from '../../src/server/backup'
import * as p from '../../src/server/plans'
import * as s from '../../src/server/schedule'
import { widgetSnapshot } from '../../src/server/today'
import * as t from '../../src/server/training'
import { freshDb, uuid } from './helpers'

/** Moves the clock and lets it run on: the embedded database keeps its own timers, which a clock that stands still would break. */
const Real = Date
let shift = 0
globalThis.Date = class extends Real { constructor(...a: unknown[]) { super(...((a.length ? a : [Real.now() + shift]) as [number])) } static override now() { return Real.now() + shift } } as DateConstructor
/** Noon, so the day is the same in every time zone that matters here. */
const on = (day: string) => { shift = Real.parse(`${day}T11:00:00Z`) - Real.now() }
const [MON, TUE, WED, THU, FRI, SUN] = [0, 1, 2, 3, 4, 6] as const

async function setup(day = '2026-12-29') {
  on(day)
  const db = await freshDb(), cats = await t.listCategories(db), cat = (n: string) => cats.find((c) => c.name === n)!.id
  const add = async (day: number, over: Partial<Parameters<typeof s.addActivity>[1]> = {}) => {
    const id = uuid()
    await s.addActivity(db, { id, kind: 'training', weekday: day, part: 'morning', categoryId: cat('Running'), templateId: null, title: 'Run', durationMin: null, distanceM: 5000, startsOn: '2027-01-18', ...over })
    return id
  }
  const dates = async (from: string, to: string) => (await p.listPlans(db, { from, to })).map((x) => x.localDate)
  return { db, cat, add, dates }
}
/** Never two of the same activity in a week, whatever was done to it. */
async function assertNoDuplicates(db: Db, after = '') {
  const rows = (await db.select().from(plannedWorkouts).where(isNull(plannedWorkouts.deletedAt))).filter((r) => r.seriesId && !r.edited)
  const key = (r: (typeof rows)[number]) => `${r.seriesId} ${startOfWeek(r.localDate)}`, keys = rows.map(key)
  assert.deepEqual(rows.filter((r) => keys.indexOf(key(r)) !== keys.lastIndexOf(key(r))).map((r) => [r.localDate, r.week]), [], after)
}

/** From next week on, the plans are exactly what the rules say, apart from sessions that were changed or done by themselves. */
async function assertInStep(db: Db, day: string, after = '') {
  const from = addDays(startOfWeek(day), 7), rules = await db.select().from(scheduleItems).orderBy(scheduleItems.startsOn), done = new Set((await db.select({ id: workouts.planId }).from(workouts)).map((w) => w.id))
  const rows = await db.select().from(plannedWorkouts), slot = new Map(rows.filter((r) => r.seriesId).map((r) => [`${r.seriesId} ${r.week}`, r]))
  let expected = 0
  for (const [id, series] of Map.groupBy(rules, (r) => r.seriesId)) for (const { version, day } of sessions(series, from, '2028-12-31')) {
    const row = slot.get(`${id} ${startOfWeek(day)}`); expected++
    assert.ok(row, `${after}: nothing planned for ${day}`)
    if (!row.edited && !done.has(row.id)) assert.deepEqual([row.localDate, row.title, row.distanceM], [day, version.title, version.distanceM], after)
  }
  assert.equal(rows.filter((r) => r.seriesId && r.week! >= from && r.localDate >= day && !done.has(r.id)).length <= expected, true, `${after}: more planned than the schedule holds`)
}

test('a rule fills the calendar from its first day to the end of next year, and never counts as done', async () => {
  const { db, add } = await setup()
  await add(SUN, { distanceM: 10_000 }); await add(TUE, { part: 'evening' }); await add(TUE, { title: 'Legs' })
  const plans = await p.listPlans(db)
  assert.deepEqual(plans.slice(0, 4).map((x) => [x.localDate, x.title]), [['2027-01-19', 'Legs'], ['2027-01-19', 'Run'], ['2027-01-24', 'Run'], ['2027-01-26', 'Legs']], 'nothing before the start, and morning before evening')
  assert.equal(plans.at(-1)!.localDate, '2027-12-28')
  assert.equal(plans.length, 49 + 50 + 50)
  assert.equal((await t.listWorkouts(db)).length, 0); assert.equal((await t.streaks(db, '2027-01-24')).longest, 0); assert.deepEqual((await t.records(db)).best, [])
  // In a new year another year is written out by itself, once.
  on('2028-01-01')
  const [a, b] = await Promise.all([p.listPlans(db), p.listPlans(db)])
  assert.equal(a.at(-1)!.localDate, '2029-12-30'); assert.equal(a.length, b.length)
  await assertNoDuplicates(db)
  // The widget gets this month and the next.
  on('2027-01-20')
  const marks = (await widgetSnapshot(db)).marks
  assert.ok(marks.every((m) => m.planned) && marks.some((m) => m.date === '2027-02-28') && !marks.some((m) => m.date > '2027-02-28'))
})

test('this session only: move, change, cancel and undo leave the schedule alone', async () => {
  const { db, add, dates } = await setup('2027-01-18')
  const id = await add(TUE)
  const [first, second, third] = await p.listPlans(db)
  const one = await p.changePlan(db, first!.id, { localDate: '2027-01-21', distanceM: 6000, scope: 'this' })
  assert.deepEqual([one.localDate, one.distanceM, one.recurring], ['2027-01-21', 6000, true])
  await p.changePlan(db, second!.id, { deleted: true })
  await s.changeActivity(db, id, { title: 'Easy run' })
  const plans = await p.listPlans(db, { to: '2027-02-09' })
  assert.deepEqual(plans.map((x) => [x.localDate, x.title, x.distanceM]), [['2027-01-21', 'Run', 6000], ['2027-02-02', 'Easy run', 5000], ['2027-02-09', 'Easy run', 5000]], 'the changed session keeps its change, the cancelled one stays away')
  assert.equal(plans[1]!.id, third!.id, 'ids stay the same')
  await p.changePlan(db, second!.id, { deleted: false })
  assert.deepEqual(await dates('2027-01-18', '2027-01-31'), ['2027-01-21', '2027-01-26'])
  await assertNoDuplicates(db)
})

test('this and future sessions: from that session on, with everything before it untouched', async () => {
  const { db, add } = await setup('2027-01-18')
  await add(TUE)
  const plans = await p.listPlans(db), fourth = plans[3]!
  await p.completePlan(db, plans[0]!.id, uuid())
  const now = await p.changePlan(db, fourth.id, { localDate: '2027-02-11', distanceM: 7000, part: 'evening', scope: 'future' })
  assert.deepEqual([now.id, now.localDate, now.distanceM, now.part], [fourth.id, '2027-02-11', 7000, 'evening'])
  const after = await p.listPlans(db, { to: '2027-02-28' })
  assert.deepEqual(after.map((x) => [x.localDate, x.distanceM]), [['2027-01-26', 5000], ['2027-02-02', 5000], ['2027-02-11', 7000], ['2027-02-18', 7000], ['2027-02-25', 7000]])
  assert.equal(after[3]!.id, plans[4]!.id)
  assert.deepEqual((await s.getSchedule(db)).items.map((i) => [i.weekday, i.from, i.until]), [[TUE, null, '2027-02-07'], [THU, '2027-02-11', null]])
  assert.equal((await t.listWorkouts(db))[0]!.localDate, '2027-01-18')
  // A change from an earlier session reaches what was already set for later.
  await p.changePlan(db, after[1]!.id, { title: 'Tempo', scope: 'future' })
  assert.deepEqual((await p.listPlans(db, { to: '2027-02-18' })).map((x) => [x.localDate, x.title]), [['2027-01-26', 'Run'], ['2027-02-02', 'Tempo'], ['2027-02-09', 'Tempo'], ['2027-02-16', 'Tempo']])
  // Stop altogether.
  await p.changePlan(db, after[1]!.id, { deleted: true, scope: 'future' })
  assert.deepEqual((await p.listPlans(db)).map((x) => x.localDate), ['2027-01-26'])
  assert.equal((await t.listWorkouts(db)).length, 1)
  await assertNoDuplicates(db)
})

test('moving to another week, before the start, and from the very first session', async () => {
  const { db, add, dates } = await setup('2027-01-04')
  await add(TUE)
  const [first] = await p.listPlans(db)
  await p.changePlan(db, first!.id, { localDate: '2027-01-29', scope: 'future' })
  assert.deepEqual(await dates('2027-01-01', '2027-02-12'), ['2027-01-29', '2027-02-05', '2027-02-12'], 'the weeks in between fall away')
  assert.equal((await s.getSchedule(db)).items.length, 1, 'no empty rule stays behind')
  const [again] = await p.listPlans(db)
  await p.changePlan(db, again!.id, { localDate: '2027-01-13', scope: 'future' })
  assert.deepEqual(await dates('2027-01-01', '2027-02-05'), ['2027-01-13', '2027-01-20', '2027-01-27', '2027-02-03'], 'and an earlier start fills up')
  await assertNoDuplicates(db)
})

test('changing a rule in Settings: today, half-way through a week, and from a later day', async () => {
  const { db, add, dates } = await setup('2027-01-18')
  const id = await add(THU)
  on('2027-01-20') // a Wednesday
  await s.changeActivity(db, id, { weekday: MON })
  assert.deepEqual(await dates('2027-01-18', '2027-02-01'), ['2027-01-21', '2027-01-25', '2027-02-01'], 'this week keeps its Thursday, because Monday has passed')
  await s.changeActivity(db, id, { weekday: FRI, from: '2027-02-10' })
  assert.deepEqual(await dates('2027-02-01', '2027-02-20'), ['2027-02-01', '2027-02-08', '2027-02-19'], 'one session in the week of the change')
  const later = (await s.getSchedule(db)).items.find((i) => i.weekday === FRI)!
  assert.equal(later.startsOn, '2027-02-15')
  await s.changeActivity(db, later.id, { startsOn: '2027-03-01' })
  assert.deepEqual(await dates('2027-02-09', '2027-03-06'), ['2027-02-15', '2027-02-22', '2027-03-05'], 'until the later start, the old day goes on')
  await assert.rejects(s.changeActivity(db, id, { startsOn: '2027-03-01' }), /already started/)
  await assert.rejects(s.changeActivity(db, id, { title: 'x', from: '2027-01-19' }), /today or a later day/)
  await s.removeActivity(db, id, '2027-02-01')
  assert.deepEqual(await dates('2027-01-18', '2027-12-31'), ['2027-01-21', '2027-01-25'], 'removing includes what was set for later')
  await assertNoDuplicates(db)
})

test('what was completed or missed is never changed or added again', async () => {
  const { db, add } = await setup('2027-01-18')
  const id = await add(MON), mine = async () => (await p.listPlans(db)).slice(0, 3).map((x) => [x.localDate, x.title])
  const today = (await p.listPlans(db))[0]!, w = uuid()
  await p.completePlan(db, today.id, w)
  await s.changeActivity(db, id, { title: 'Tempo', weekday: WED })
  assert.deepEqual(await mine(), [['2027-01-27', 'Tempo'], ['2027-02-03', 'Tempo'], ['2027-02-10', 'Tempo']], 'this week is done')
  assert.deepEqual([(await t.getWorkout(db, w)).title, (await t.getWorkout(db, w)).localDate], ['Run', '2027-01-18'])
  on('2027-01-29') // the 27th was missed
  await s.changeActivity(db, id, { title: 'Intervals' })
  assert.deepEqual((await mine())[0], ['2027-01-27', 'Tempo'])
  assert.equal((await p.getPlan(db, (await p.listPlans(db))[0]!.id)).recurring, false, 'a missed session only offers itself')
  // Removed while a phone still shows today's session: the tap arrives and counts.
  on('2027-02-03')
  const shown = (await p.listPlans(db, { from: '2027-02-03' }))[0]!
  await s.removeActivity(db, id, null)
  assert.equal((await p.listPlans(db, { from: '2027-02-03' })).length, 0)
  await p.completePlan(db, shown.id, uuid())
  assert.equal((await t.listWorkouts(db)).length, 2)
  // Undoing a workout whose rule is gone brings back that one session and nothing else.
  await t.setWorkoutDeleted(db, w, true)
  assert.deepEqual((await p.listPlans(db)).map((x) => x.localDate), ['2027-01-18', '2027-01-27'])
})

test('pausing one activity or everything, for good or until a day', async () => {
  const { db, add, dates } = await setup('2027-01-18')
  const run = await add(TUE); await add(FRI, { title: 'Long run' }); await add(WED, { kind: 'note', title: 'Work', categoryId: null })
  const before = await p.listPlans(db)
  await p.changePlan(db, before[2]!.id, { title: 'With Sam' })
  await s.changeActivity(db, run, { paused: true, resumeOn: '2027-02-02' })
  assert.deepEqual(await dates('2027-01-18', '2027-02-05'), ['2027-01-22', '2027-01-29', '2027-02-02', '2027-02-05'])
  await s.pauseSchedule(db, { paused: true, resumeOn: null })
  assert.equal((await p.listPlans(db)).length, 0); assert.equal((await widgetSnapshot(db)).marks.length, 0)
  assert.deepEqual(await s.dayNotes(db, '2027-01-18', '2027-01-24', '2027-01-18'), [])
  on('2027-01-24')
  assert.equal((await p.listPlans(db)).length, 0, 'days on pause are not missed')
  await s.pauseSchedule(db, { paused: false, resumeOn: null }); await s.changeActivity(db, run, { paused: false })
  const after = await p.listPlans(db)
  assert.deepEqual(after.slice(0, 2).map((x) => [x.localDate, x.title, x.id]), [['2027-01-26', 'With Sam', before[2]!.id], ['2027-01-29', 'Long run', before[3]!.id]], 'the same sessions come back, with their own changes')
  assert.deepEqual(await s.dayNotes(db, '2027-01-18', '2027-01-31', '2027-01-24'), [{ localDate: '2027-01-27', part: 'morning', title: 'Work' }])
})

test('order within a day, templates, categories and the backup', async () => {
  const { db, cat, add } = await setup('2027-01-18')
  const { id: templateId } = await t.saveTemplate(db, null, t.zTemplate.parse({ name: 'Chest', categoryId: cat('Gym'), exercises: [{ name: 'Incline dumbbell press', sets: 3, repsMin: 8, repsMax: 12 }, { name: 'Split squat', sets: 3, repsMin: 8, repsMax: 8, perSide: true }] }))
  const a = await add(MON, { title: 'Chest', categoryId: cat('Gym'), templateId, durationMin: 45, distanceM: null }), b = await add(MON), c = await add(TUE, { title: 'Legs', categoryId: cat('Gym'), templateId })
  const monday = async () => (await p.listPlans(db, { from: '2027-01-25', to: '2027-01-25' })).map((x) => x.title)
  assert.deepEqual(await monday(), ['Chest', 'Run'])
  await s.orderActivities(db, [b, a]); assert.deepEqual(await monday(), ['Run', 'Chest'])
  const [run, chest] = await p.listPlans(db, { from: '2027-01-18', to: '2027-01-18' })
  assert.deepEqual((await p.getPlan(db, chest!.id)).exercises, [{ name: 'Incline Dumbbell Press', sets: 3, repsMin: 8, repsMax: 12, perSide: false }, { name: 'Split squat', sets: 3, repsMin: 8, repsMax: 8, perSide: true }])
  await p.completePlan(db, chest!.id, uuid()); await p.completePlan(db, run!.id, uuid())
  assert.deepEqual((await t.calendar(db, '2027-01-18', '2027-01-18')).map((e) => e.title), ['Run', 'Chest'], 'completing keeps the order')
  await t.saveTemplate(db, templateId, t.zTemplate.parse({ name: 'Chest & back', categoryId: cat('Gym'), exercises: [] }))
  assert.deepEqual(await monday(), ['Run', 'Chest & back'])
  assert.equal((await s.getSchedule(db)).items.find((i) => i.id === c)!.title, 'Legs', 'a name of its own stays')

  const dump = JSON.parse(JSON.stringify(await exportAll(db))), other = await freshDb()
  await restoreAll(other, dump)
  assert.deepEqual((await p.listPlans(other)).map((x) => x.id), (await p.listPlans(db)).map((x) => x.id))
  await assert.rejects(restoreAll(other, dump), /empty database/)

  await t.deleteTemplate(db, templateId)
  await s.changeActivity(db, a, { durationMin: 50 })
  await t.deleteCategory(db, cat('Running'), null)
  assert.deepEqual((await s.getSchedule(db)).items.map((i) => i.title), ['Chest & back', 'Legs'])
  assert.ok((await p.listPlans(db)).every((x) => x.categoryId === cat('Gym')))
  await t.deleteCategory(db, cat('Gym'), cat('Tennis'))
  await s.changeActivity(db, c, { distanceM: 1000 })
  assert.ok((await p.listPlans(db)).every((x) => x.categoryId === cat('Tennis')))
})

test('a schedule file is added once, and again only what was removed', async () => {
  const { db, cat } = await setup()
  const T = uuid(), act = (day: string, title: string, over: object = {}) => ({ id: uuid(), weekday: day, part: 'morning' as Part, title, ...over })
  const file = s.zScheduleFile.parse({
    app: 'wrkout', kind: 'schedule', startsOn: '2027-01-18', categories: [{ name: 'gym', mode: 'sets', color: '#708ed4' }, { name: 'Climbing', mode: 'session', color: '#8c74c4' }],
    templates: [{ id: T, name: 'Full body', category: 'Gym', exercises: [{ name: 'Leg press', sets: 3, repsMin: 8, repsMax: 12 }] }],
    activities: [act('Friday', 'Full body', { category: 'Gym', template: T, durationMin: 45 }), act('Sunday', 'Boulder', { category: 'Climbing' }), act('Saturday', 'Rest')],
  })
  assert.deepEqual(await s.importSchedule(db, file), { templates: 1, activities: 3 })
  assert.deepEqual(await s.importSchedule(db, file), { templates: 0, activities: 0 })
  const first = (await p.listPlans(db)).slice(0, 2)
  assert.deepEqual(first.map((x) => [x.localDate, x.title, x.durationMin]), [['2027-01-22', 'Full body', 45], ['2027-01-24', 'Boulder', null]])
  assert.equal(first[0]!.categoryId, cat('Gym'))
  assert.ok((await p.listPlans(db)).every((x) => x.title !== 'Rest'), 'rest is never planned as training')
  const { items } = await s.getSchedule(db)
  await s.changeActivity(db, items[0]!.id, { weekday: THU, from: '2027-03-01' })
  assert.deepEqual(await s.importSchedule(db, file), { templates: 0, activities: 0 }, 'also after a change')
  await s.removeActivity(db, items.find((i) => i.title === 'Boulder')!.id, null)
  assert.deepEqual(await s.importSchedule(db, file), { templates: 0, activities: 1 })
  assert.ok(!s.zScheduleFile.safeParse({ app: 'wrkout', tables: {} }).success)
  await assertNoDuplicates(db)
})

test('0 kg is a placeholder: kept for next time, never a record', async () => {
  const { db, cat } = await setup('2027-01-18')
  const log = (localDate: string, weightKg: number | null, reps: number) => t.createWorkout(db, t.zWorkout.parse({ id: uuid(), categoryId: cat('Gym'), title: 'x', localDate, exercises: [{ name: 'Leg press', sets: [{ reps, weightKg }] }] }))
  await log('2027-01-11', 0, 12)
  assert.deepEqual((await t.records(db)).best, []); assert.equal((await t.lastPerformances(db))['leg press']!.sets[0]!.weightKg, 0)
  await log('2027-01-12', 40, 10)
  assert.deepEqual((await t.records(db)).broken, [], 'the first real weight is the starting mark')
  await log('2027-01-13', 0, 30); await log('2027-01-14', 42.5, 10)
  assert.deepEqual((await t.records(db)).broken.map((r) => [r.kind, r.reps, r.weightKg]), [['weight', 10, 42.5], ['e1rm', 10, 42.5]])
})

/** Random days in and out: every series has at most one session a week, none before today are touched, none outside its rule. */
for (const first of process.env.SEED ? [Number(process.env.SEED)] : [11, 16069, 182137]) test(`a long run of random changes never makes duplicates or touches the past (${first})`, async () => {
  let seed = first
  const rnd = (n: number) => { seed = (seed * 16807) % 2147483647; return seed % n }
  const { db, add } = await setup('2027-01-18')
  await add(MON); await add(WED); await add(SUN)
  let day = '2027-01-18', past = ''
  const history = async () => JSON.stringify(await db.select({ id: plannedWorkouts.id, d: plannedWorkouts.localDate, t: plannedWorkouts.title, k: plannedWorkouts.distanceM }).from(plannedWorkouts).where(and(isNull(plannedWorkouts.deletedAt), eq(plannedWorkouts.suspended, false))).orderBy(plannedWorkouts.localDate, plannedWorkouts.id).then((r) => r.filter((x) => x.d < day)))
  for (let i = 0; i < 90; i++) {
    past = await history()
    const { items } = await s.getSchedule(db), item = items[rnd(items.length)]!, plans = await p.listPlans(db, { from: day, to: addDays(day, 40) }), plan = plans[rnd(plans.length)]
    const what = rnd(7), before = JSON.stringify([day, what, item.weekday, plan && [plan.localDate]])
    if (process.env.TRACE) console.log(`#${i}`, before, items.map((x) => `${x.seriesId.slice(0, 3)} d${x.weekday} ${x.from ?? ''}..${x.until ?? ''}`).join(' | '), 'plan', plan && [plan.localDate, plan.seriesId?.slice(0, 3)].join(' '), 'seed', seed)
    if (what === 0) await s.changeActivity(db, item.id, { weekday: rnd(7), from: addDays(day, rnd(30)) })
    else if (what === 1) await s.changeActivity(db, item.id, { distanceM: 1000 + i })
    else if (what === 2 && plan) {
      const to = addDays(day, rnd(35)), look = async () => JSON.stringify([(await db.select().from(scheduleItems).where(eq(scheduleItems.seriesId, plan.seriesId!)).orderBy(scheduleItems.startsOn)).map((v) => [v.weekday, v.startsOn, v.endsOn]), (await db.select().from(plannedWorkouts).where(eq(plannedWorkouts.seriesId, plan.seriesId!)).orderBy(plannedWorkouts.week)).slice(0, 14).map((r) => `${r.id === plan.id ? '*' : ''}${r.week}:${r.localDate}${r.edited ? 'e' : ''}${r.deletedAt ? 'x' : ''}`)])
      const was = process.env.TRACE && await look()
      try { assert.equal((await p.changePlan(db, plan.id, { localDate: to, scope: 'future' })).localDate, to) } catch (e) { console.log(`#! to ${to}\n# ${was}\n# ${await look()}`); throw e }
    }
    else if (what === 3 && plan) await p.changePlan(db, plan.id, { localDate: addDays(day, rnd(14)), scope: 'this' })
    else if (what === 4) await s.changeActivity(db, item.id, { paused: rnd(2) === 0, resumeOn: addDays(day, 1 + rnd(20)) })
    else if (what === 5 && plan) await p.completePlan(db, plan.id, uuid())
    else if (plan) await p.changePlan(db, plan.id, { title: `Run ${i}`, scope: rnd(2) ? 'future' : 'this' })
    await assertNoDuplicates(db, `step ${i} ${before}`)
    await assertInStep(db, day, `step ${i} ${before}`)
    assert.equal(await history(), past, `step ${i}`)
    day = addDays(day, rnd(3)); on(day)
  }
  assert.ok((await s.getSchedule(db)).items.every((i) => i.weekday >= 0 && weekday(i.startsOn) >= 0))
})
