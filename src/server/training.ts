import 'server-only'
import { and, asc, count, desc, eq, gte, inArray, isNull, lte, max, ne, sql, type SQL } from 'drizzle-orm'
import { z } from 'zod'
import { categories, exercises, plannedWorkouts, scheduleItems, settings, templateExercises, templates, waterEntries, workoutExercises, workouts, workoutSets } from '@/db/schema'
import type { Db } from '@/db/client'
import { addDays, isDay, startOfWeek, today, type Day } from '@/lib/dates'
import { longestWeeklyStreak, personalRecords, weeklyStreak, type PerformedSet } from '@/lib/training'
import { HttpError, notFound } from './http'

export type Tx = Db | Parameters<Parameters<Db['transaction']>[0]>[0]

export const zDay = z.string().refine(isDay, 'Enter a valid date')
const zName = (max = 60) => z.string().trim().min(1, 'Enter a name').max(max, `Use at most ${max} characters`)

/* ── Settings ───────────────────────────────────────────────────── */

export async function getSettings(db: Tx) {
  const [s] = await db.select().from(settings)
  return s!
}
export type Settings = Awaited<ReturnType<typeof getSettings>>

/* ── Categories ─────────────────────────────────────────────────── */

export const zCategory = z.object({
  name: zName(24),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Choose a colour').transform((c) => c.toUpperCase()),
  mode: z.enum(['sets', 'session']),
})

/** Includes deleted categories: history keeps its name and colour. The client filters on `deleted`. */
export async function listCategories(db: Tx) {
  const rows = await db.select({ id: categories.id, name: categories.name, color: categories.color, mode: categories.mode, deletedAt: categories.deletedAt, sessions: count(workouts.id) })
    .from(categories).leftJoin(workouts, and(eq(workouts.categoryId, categories.id), isNull(workouts.deletedAt)))
    .groupBy(categories.id).orderBy(asc(categories.position), asc(categories.createdAt))
  return rows.map(({ deletedAt, ...c }) => ({ ...c, deleted: deletedAt !== null }))
}
export type Category = Awaited<ReturnType<typeof listCategories>>[number]

async function assertFreeCategoryName(db: Tx, name: string, except?: string) {
  const [clash] = await db.select({ id: categories.id }).from(categories)
    .where(and(isNull(categories.deletedAt), sql`lower(${categories.name}) = lower(${name})`, except ? ne(categories.id, except) : undefined))
  if (clash) throw new HttpError(409, 'name_taken', `There is already a category called ${name}`)
}

export async function createCategory(db: Db, input: z.infer<typeof zCategory>) {
  await assertFreeCategoryName(db, input.name)
  const [last] = await db.select({ p: max(categories.position) }).from(categories)
  const [row] = await db.insert(categories).values({ ...input, position: (last?.p ?? -1) + 1 }).returning({ id: categories.id })
  return row!
}

export async function updateCategory(db: Db, id: string, input: z.infer<typeof zCategory>) {
  await assertFreeCategoryName(db, input.name, id)
  const [row] = await db.update(categories).set({ ...input, updatedAt: new Date() }).where(and(eq(categories.id, id), isNull(categories.deletedAt))).returning({ id: categories.id })
  if (!row) throw notFound('Category')
  return row
}

/** Never removes workouts. They keep the deleted category's name and colour, or move to another category when one is given. */
export async function deleteCategory(db: Db, id: string, moveTo: string | null) {
  await db.transaction(async (tx) => {
    const live = await tx.select({ id: categories.id }).from(categories).where(isNull(categories.deletedAt))
    if (!live.some((c) => c.id === id)) throw notFound('Category')
    if (live.length === 1) throw new HttpError(409, 'last_category', 'Keep at least one category')
    if (moveTo) {
      if (moveTo === id || !live.some((c) => c.id === moveTo)) throw notFound('Category to move to')
      await tx.update(workouts).set({ categoryId: moveTo, updatedAt: new Date(), version: sql`${workouts.version} + 1` }).where(eq(workouts.categoryId, id))
      await tx.update(templates).set({ categoryId: moveTo, updatedAt: new Date() }).where(eq(templates.categoryId, id))
      await tx.update(plannedWorkouts).set({ categoryId: moveTo, updatedAt: new Date() }).where(eq(plannedWorkouts.categoryId, id))
      await tx.update(scheduleItems).set({ categoryId: moveTo, updatedAt: new Date() }).where(eq(scheduleItems.categoryId, id))
    } else {
      await tx.update(templates).set({ deletedAt: new Date() }).where(and(eq(templates.categoryId, id), isNull(templates.deletedAt)))
      await tx.update(plannedWorkouts).set({ deletedAt: new Date() }).where(and(eq(plannedWorkouts.categoryId, id), isNull(plannedWorkouts.deletedAt)))
      await tx.delete(scheduleItems).where(eq(scheduleItems.categoryId, id))
    }
    await tx.update(categories).set({ deletedAt: new Date() }).where(eq(categories.id, id))
  })
}

/* ── Exercises & templates ──────────────────────────────────────── */

export async function listExercises(db: Tx) {
  return db.select({ id: exercises.id, name: exercises.name }).from(exercises).orderBy(asc(sql`lower(${exercises.name})`))
}

/** Finds exercises by name, ignoring case, and creates the ones that do not exist yet. */
async function resolveExercises(tx: Tx, names: string[]) {
  const byKey = new Map(names.map((n) => [n.toLowerCase(), n]))
  if (byKey.size === 0) return new Map<string, string>()
  await tx.insert(exercises).values([...byKey.values()].map((name) => ({ name }))).onConflictDoNothing()
  const rows = await tx.select().from(exercises).where(inArray(sql`lower(${exercises.name})`, [...byKey.keys()]))
  return new Map(rows.map((r) => [r.name.toLowerCase(), r.id]))
}

export const zTemplate = z.object({
  name: zName(40),
  categoryId: z.uuid(),
  exercises: z.array(z.object({
    name: zName(), sets: z.int().min(1).max(20),
    repsMin: z.int().min(1).max(100).nullable().default(null), repsMax: z.int().min(1).max(100).nullable().default(null), perSide: z.boolean().default(false),
  }).refine((e) => (e.repsMin === null) === (e.repsMax === null) && (e.repsMin ?? 0) <= (e.repsMax ?? 0), 'Check the reps to aim for')).max(40),
})

export async function listTemplates(db: Tx) {
  const [rows, items, used] = await Promise.all([
    db.select({ id: templates.id, name: templates.name, categoryId: templates.categoryId }).from(templates).where(isNull(templates.deletedAt)).orderBy(asc(templates.position), asc(templates.createdAt)),
    db.select({ templateId: templateExercises.templateId, exerciseId: templateExercises.exerciseId, name: exercises.name, sets: templateExercises.sets, repsMin: templateExercises.repsMin, repsMax: templateExercises.repsMax, perSide: templateExercises.perSide })
      .from(templateExercises).innerJoin(exercises, eq(exercises.id, templateExercises.exerciseId)).orderBy(asc(templateExercises.position)),
    db.select({ templateId: workouts.templateId, last: max(workouts.localDate) }).from(workouts).where(isNull(workouts.deletedAt)).groupBy(workouts.templateId),
  ])
  return rows.map((t) => ({
    ...t,
    lastUsed: used.find((u) => u.templateId === t.id)?.last ?? null,
    exercises: items.filter((i) => i.templateId === t.id).map(({ templateId: _, ...e }) => e),
  }))
}
export type Template = Awaited<ReturnType<typeof listTemplates>>[number]

export const saveTemplate = (db: Db, id: string | null, input: z.infer<typeof zTemplate>) => db.transaction((tx) => writeTemplate(tx, id, input))
export async function writeTemplate(tx: Tx, id: string | null, input: z.infer<typeof zTemplate>) {
  let templateId = id
  if (templateId) {
    const [old] = await tx.select({ name: templates.name }).from(templates).where(and(eq(templates.id, templateId), isNull(templates.deletedAt))).for('update')
    if (!old) throw notFound('Template')
    await tx.update(templates).set({ name: input.name, categoryId: input.categoryId, updatedAt: new Date() }).where(eq(templates.id, templateId))
    // What is planned with this template follows its name, unless it was given a name of its own.
    const now = today((await getSettings(tx)).timezone), changes = { title: input.name, updatedAt: new Date() }
    await tx.update(scheduleItems).set(changes).where(and(eq(scheduleItems.templateId, templateId), eq(scheduleItems.title, old.name)))
    await tx.update(plannedWorkouts).set(changes).where(and(eq(plannedWorkouts.templateId, templateId), eq(plannedWorkouts.title, old.name), gte(plannedWorkouts.localDate, now)))
    await tx.delete(templateExercises).where(eq(templateExercises.templateId, templateId))
  } else {
    const [last] = await tx.select({ p: max(templates.position) }).from(templates)
    const [row] = await tx.insert(templates).values({ name: input.name, categoryId: input.categoryId, position: (last?.p ?? -1) + 1 }).returning({ id: templates.id })
    templateId = row!.id
  }
  const ids = await resolveExercises(tx, input.exercises.map((e) => e.name))
  if (input.exercises.length) await tx.insert(templateExercises).values(input.exercises.map(({ name, ...e }, position) => ({ ...e, templateId: templateId!, exerciseId: ids.get(name.toLowerCase())!, position })))
  return { id: templateId }
}

export async function deleteTemplate(db: Db, id: string) {
  const [row] = await db.update(templates).set({ deletedAt: new Date() }).where(and(eq(templates.id, id), isNull(templates.deletedAt))).returning({ id: templates.id })
  if (!row) throw notFound('Template')
  await db.update(scheduleItems).set({ templateId: null }).where(eq(scheduleItems.templateId, id))
}

/* ── Workouts ───────────────────────────────────────────────────── */

export const zWorkout = z.object({
  id: z.uuid(),
  categoryId: z.uuid(),
  templateId: z.uuid().nullable().default(null),
  /** The plan this workout completes. Only read when the workout is created. */
  planId: z.uuid().nullable().default(null),
  title: zName(60),
  localDate: zDay,
  durationMin: z.int().min(1, 'Duration must be at least 1 minute').max(1440, 'Duration cannot exceed 24 hours').nullable().default(null),
  distanceM: z.int().min(1).max(1_000_000).nullable().default(null),
  notes: z.string().trim().max(4000).nullable().default(null).transform((n) => n || null),
  exercises: z.array(z.object({
    name: zName(),
    sets: z.array(z.object({
      reps: z.int('Reps must be a whole number').min(1).max(1000),
      weightKg: z.number().min(0).max(1000).nullable(),
      warmup: z.boolean().default(false),
    })).min(1).max(50),
  })).max(40).default([]),
})
export type WorkoutInput = z.input<typeof zWorkout>

async function hydrate(db: Tx, rows: (typeof workouts.$inferSelect)[]) {
  if (rows.length === 0) return []
  const sets = await db.select({
    workoutId: workoutExercises.workoutId, weId: workoutExercises.id, exerciseId: workoutExercises.exerciseId, name: exercises.name,
    reps: workoutSets.reps, weightKg: workoutSets.weightKg, warmup: workoutSets.warmup,
  }).from(workoutExercises).innerJoin(exercises, eq(exercises.id, workoutExercises.exerciseId)).innerJoin(workoutSets, eq(workoutSets.workoutExerciseId, workoutExercises.id))
    .where(inArray(workoutExercises.workoutId, rows.map((r) => r.id))).orderBy(asc(workoutExercises.position), asc(workoutSets.position))
  return rows.map((w) => {
    const byExercise = new Map<string, { id: string; exerciseId: string; name: string; sets: { reps: number; weightKg: number | null; warmup: boolean }[] }>()
    for (const s of sets) {
      if (s.workoutId !== w.id) continue
      if (!byExercise.has(s.weId)) byExercise.set(s.weId, { id: s.weId, exerciseId: s.exerciseId, name: s.name, sets: [] })
      byExercise.get(s.weId)!.sets.push({ reps: s.reps, weightKg: s.weightKg, warmup: s.warmup })
    }
    return {
      id: w.id, categoryId: w.categoryId, templateId: w.templateId, planId: w.planId, title: w.title, localDate: w.localDate, durationMin: w.durationMin,
      distanceM: w.distanceM, notes: w.notes, source: w.source, version: w.version, exercises: [...byExercise.values()],
    }
  })
}
export type Workout = Awaited<ReturnType<typeof hydrate>>[number]

const live = isNull(workouts.deletedAt)
/** Sortable moment as text, equal in every driver. */
export const stamp = (at: SQL) => sql<string>`to_char(${at} at time zone 'utc', 'YYYYMMDDHH24MISSUS')`

export async function listWorkouts(db: Tx, opts: { from?: Day; to?: Day; limit?: number; offset?: number } = {}) {
  const rows = await db.select().from(workouts).where(and(live, opts.from ? gte(workouts.localDate, opts.from) : undefined, opts.to ? lte(workouts.localDate, opts.to) : undefined))
    .orderBy(desc(workouts.localDate), desc(workouts.createdAt)).limit(opts.limit ?? 50).offset(opts.offset ?? 0)
  return hydrate(db, rows)
}

export async function getWorkout(db: Tx, id: string) {
  const [row] = await db.select().from(workouts).where(and(eq(workouts.id, id), live))
  if (!row) throw notFound('Workout')
  const [workout] = await hydrate(db, [row])
  const { broken } = await records(db)
  return { ...workout!, records: broken.filter((r) => r.workoutId === id) }
}

/** Where a plan stands in its day: at its time of day, or else at the moment it was made. */
const PLAN_AT = sql`case when ${plannedWorkouts.part} is null then null else to_char(${plannedWorkouts.localDate}, 'YYYYMMDD') || case ${plannedWorkouts.part} when 'morning' then '07' when 'afternoon' then '14' else '19' end || lpad(${plannedWorkouts.position}::text, 10, '0') end`
export const planStamp = sql<string>`coalesce(${PLAN_AT}, ${stamp(sql`${plannedWorkouts.createdAt}`)})`
const workoutStamp = sql<string>`coalesce(${PLAN_AT}, ${stamp(sql`coalesce(${plannedWorkouts.createdAt}, ${workouts.createdAt})`)})`

/** Completed workouts only. A workout that came from a plan keeps the plan's place in the day, so its segment does not jump when it is completed. */
export async function calendar(db: Tx, from: Day, to: Day) {
  return db.select({ id: workouts.id, localDate: workouts.localDate, categoryId: workouts.categoryId, title: workouts.title, planId: workouts.planId, at: workoutStamp })
    .from(workouts).leftJoin(plannedWorkouts, eq(plannedWorkouts.id, workouts.planId)).where(and(live, gte(workouts.localDate, from), lte(workouts.localDate, to))).orderBy(asc(workouts.localDate), asc(workoutStamp))
}
export type CalendarEntry = Awaited<ReturnType<typeof calendar>>[number]

async function assertLoggable(tx: Tx, input: z.infer<typeof zWorkout>, existingCategory?: string) {
  const { timezone } = await getSettings(tx)
  if (input.localDate > today(timezone)) throw new HttpError(400, 'future_date', 'Only completed activities can be logged, so the date cannot be in the future')
  const [cat] = await tx.select({ deletedAt: categories.deletedAt }).from(categories).where(eq(categories.id, input.categoryId))
  if (!cat || (cat.deletedAt && input.categoryId !== existingCategory)) throw notFound('Category')
}

/** One workout per plan. When another device completed it first, this workout is still saved, only without the link. */
export async function claimPlan(tx: Tx, planId: string | null) {
  if (!planId) return null
  const [plan] = await tx.select({ id: plannedWorkouts.id }).from(plannedWorkouts).where(eq(plannedWorkouts.id, planId)).for('update')
  if (!plan) return null
  const [taken] = await tx.select({ id: workouts.id }).from(workouts).where(and(eq(workouts.planId, planId), live))
  return taken ? null : planId
}

async function writeExercises(tx: Tx, workoutId: string, list: z.infer<typeof zWorkout>['exercises']) {
  if (list.length === 0) return
  const ids = await resolveExercises(tx, list.map((e) => e.name))
  const rows = await tx.insert(workoutExercises).values(list.map((e, position) => ({ workoutId, exerciseId: ids.get(e.name.toLowerCase())!, position }))).returning({ id: workoutExercises.id, position: workoutExercises.position })
  const idAt = new Map(rows.map((r) => [r.position, r.id]))
  await tx.insert(workoutSets).values(list.flatMap((e, i) => e.sets.map((s, position) => ({ ...s, position, workoutExerciseId: idAt.get(i)! }))))
}

/** The client chooses the id, so a retried save on a bad gym connection returns the same workout instead of a second one. */
export async function createWorkout(db: Db, input: z.infer<typeof zWorkout>) {
  await db.transaction(async (tx) => {
    await assertLoggable(tx, input)
    const { exercises: list, ...fields } = input
    const created = await tx.insert(workouts).values({ ...fields, planId: await claimPlan(tx, input.planId) }).onConflictDoNothing({ target: workouts.id }).returning({ id: workouts.id })
    if (created.length) await writeExercises(tx, input.id, list)
  })
  return getWorkout(db, input.id)
}

export async function updateWorkout(db: Db, id: string, version: number, input: z.infer<typeof zWorkout>) {
  await db.transaction(async (tx) => {
    const [current] = await tx.select().from(workouts).where(and(eq(workouts.id, id), live)).for('update')
    if (!current) throw notFound('Workout')
    if (current.version !== version) throw new HttpError(409, 'version_conflict', 'This workout was changed somewhere else. Reload it before saving.')
    await assertLoggable(tx, input, current.categoryId)
    const { exercises: list, id: _, planId: __, ...fields } = input
    await tx.update(workouts).set({ ...fields, version: version + 1, updatedAt: new Date() }).where(eq(workouts.id, id))
    await tx.delete(workoutExercises).where(eq(workoutExercises.workoutId, id))
    await writeExercises(tx, id, list)
  })
  return getWorkout(db, id)
}

export async function setWorkoutDeleted(db: Db, id: string, deleted: boolean) {
  await db.transaction(async (tx) => {
    const [row] = await tx.select({ planId: workouts.planId, deletedAt: workouts.deletedAt }).from(workouts).where(eq(workouts.id, id)).for('update')
    if (!row) throw notFound('Workout')
    if ((row.deletedAt !== null) === deleted) return
    await tx.update(workouts).set({ deletedAt: deleted ? new Date() : null, updatedAt: new Date(), ...(deleted ? {} : { planId: await claimPlan(tx, row.planId) }) }).where(eq(workouts.id, id))
  })
}

/** The sets from the most recent session of every exercise, used to prefill a new workout. */
export async function lastPerformances(db: Tx) {
  const rows = await db.select({
    exerciseId: workoutExercises.exerciseId, name: exercises.name, weId: workoutExercises.id, localDate: workouts.localDate,
    reps: workoutSets.reps, weightKg: workoutSets.weightKg, warmup: workoutSets.warmup,
  }).from(workoutSets).innerJoin(workoutExercises, eq(workoutExercises.id, workoutSets.workoutExerciseId)).innerJoin(workouts, eq(workouts.id, workoutExercises.workoutId))
    .innerJoin(exercises, eq(exercises.id, workoutExercises.exerciseId))
    .where(and(live, sql`${workoutExercises.id} in (
      select distinct on (we.exercise_id) we.id from wrkout.workout_exercises we join wrkout.workouts w on w.id = we.workout_id
      where w.deleted_at is null order by we.exercise_id, w.local_date desc, w.created_at desc, we.position)`))
    .orderBy(asc(workoutSets.position))
  const out: Record<string, { localDate: Day; sets: { reps: number; weightKg: number | null; warmup: boolean }[] }> = {}
  for (const r of rows) (out[r.name.toLowerCase()] ??= { localDate: r.localDate, sets: [] }).sets.push({ reps: r.reps, weightKg: r.weightKg, warmup: r.warmup })
  return out
}
export type LastPerformances = Awaited<ReturnType<typeof lastPerformances>>

export async function performedSets(db: Tx, upTo?: Day): Promise<PerformedSet[]> {
  return db.select({
    exerciseId: workoutExercises.exerciseId, exercise: exercises.name, workoutId: workouts.id, localDate: workouts.localDate,
    reps: workoutSets.reps, weightKg: workoutSets.weightKg, warmup: workoutSets.warmup,
  }).from(workoutSets).innerJoin(workoutExercises, eq(workoutExercises.id, workoutSets.workoutExerciseId)).innerJoin(workouts, eq(workouts.id, workoutExercises.workoutId))
    .innerJoin(exercises, eq(exercises.id, workoutExercises.exerciseId))
    .where(and(live, upTo ? lte(workouts.localDate, upTo) : undefined))
    .orderBy(asc(workouts.localDate), asc(workouts.createdAt), asc(workoutExercises.position), asc(workoutSets.position))
}
export const records = async (db: Tx) => personalRecords(await performedSets(db))

export async function streaks(db: Tx, now: Day) {
  const days = (await db.selectDistinct({ d: workouts.localDate }).from(workouts).where(live)).map((r) => r.d)
  const current = weeklyStreak(days, now), week = startOfWeek(now)
  // The last day on which `current` still holds without another workout. A widget that is offline over the weekend needs it.
  const until = addDays(week, days.some((d) => d >= week && d <= now) ? 13 : 6)
  return { current, longest: longestWeeklyStreak(days), until }
}

/* ── Water ──────────────────────────────────────────────────────── */

export const zWater = z.object({ id: z.uuid(), amountMl: z.int().min(1).max(5000, 'Add at most 5 litres at once'), localDate: zDay.optional(), /** When it was drunk, for water that was logged offline and arrives later. */ loggedAt: z.iso.datetime({ offset: true }).transform((v) => new Date(v)).optional(), source: z.enum(['web', 'widget', 'ios']).default('web') })

/** The database's clock. Read before the data it belongs to, everything confirmed earlier is in the answer; clients use it to drop an older answer that arrives late. */
export async function clock(db: Tx) {
  const [row] = await db.select({ at: sql<string>`to_char(clock_timestamp() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')` }).from(sql`(select 1) as one`)
  return row!.at
}

export async function waterOn(db: Tx, day: Day) {
  const asOf = await clock(db)
  const entries = await db.select({ id: waterEntries.id, amountMl: waterEntries.amountMl, loggedAt: waterEntries.loggedAt }).from(waterEntries)
    .where(and(eq(waterEntries.localDate, day), isNull(waterEntries.deletedAt))).orderBy(desc(waterEntries.loggedAt))
  return { day, asOf, totalMl: entries.reduce((a, e) => a + e.amountMl, 0), entries }
}

export async function addWater(db: Db, input: z.infer<typeof zWater>) {
  const now = today((await getSettings(db)).timezone)
  const localDate = input.localDate ?? now
  if (localDate > now) throw new HttpError(400, 'future_date', 'The date cannot be in the future')
  // A phone clock that runs a little ahead must not put a glass in the future.
  const loggedAt = input.loggedAt && input.loggedAt.getTime() < Date.now() ? input.loggedAt : undefined
  await db.insert(waterEntries).values({ ...input, localDate, loggedAt }).onConflictDoNothing({ target: waterEntries.id })
  return waterOn(db, localDate)
}

export async function removeWater(db: Db, id: string) {
  const [row] = await db.update(waterEntries).set({ deletedAt: new Date() }).where(eq(waterEntries.id, id)).returning({ d: waterEntries.localDate })
  if (!row) throw notFound('Water entry')
  return waterOn(db, row.d)
}
