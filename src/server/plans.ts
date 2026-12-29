import 'server-only'
import { and, asc, between, eq, gte, isNull, lte, or } from 'drizzle-orm'
import { z } from 'zod'
import { exercises, plannedWorkouts, scheduleItems, templateExercises, templates, workouts } from '@/db/schema'
import type { Db } from '@/db/client'
import { today, type Day } from '@/lib/dates'
import { HttpError, notFound } from './http'
import { assertChoice, cancelFollowing, changeFollowing, keepPlanned, notCompleted, openSchedule, zDetails } from './schedule'
import { claimPlan, clock, getSettings, planStamp, zDay, type Tx } from './training'

const zTitle = z.string().trim().min(1, 'Enter a name').max(60, 'Use at most 60 characters')
const zExtra = z.object({ part: zDetails.shape.part.nullable(), durationMin: zDetails.shape.durationMin, distanceM: zDetails.shape.distanceM }).partial()
export const zPlan = z.object({ id: z.uuid(), categoryId: z.uuid(), templateId: z.uuid().nullable().default(null), title: zTitle, localDate: zDay }).extend(zExtra.shape)
/** For a session that comes from the training schedule, `scope: 'future'` changes the schedule from this session on. */
export const zPlanChange = z.object({ categoryId: z.uuid(), templateId: z.uuid().nullable(), title: zTitle, localDate: zDay, deleted: z.boolean(), scope: z.enum(['this', 'future']) }).partial().extend(zExtra.shape)

/** Open: not cancelled, not on pause, and not completed by a workout that still exists. */
const open = (db: Tx) => and(isNull(plannedWorkouts.deletedAt), eq(plannedWorkouts.suspended, false), notCompleted(db))
const shown = {
  id: plannedWorkouts.id, localDate: plannedWorkouts.localDate, categoryId: plannedWorkouts.categoryId, templateId: plannedWorkouts.templateId, title: plannedWorkouts.title,
  part: plannedWorkouts.part, durationMin: plannedWorkouts.durationMin, distanceM: plannedWorkouts.distanceM, seriesId: plannedWorkouts.seriesId,
}

export async function listPlans(db: Tx, range: { from?: Day; to?: Day; /** The training schedule repeats without end, so a list can take only this part of it. */ recurring?: [Day, Day] } = {}) {
  await keepPlanned(db)
  return db.select({ ...shown, at: planStamp })
    .from(plannedWorkouts).where(and(open(db), range.from ? gte(plannedWorkouts.localDate, range.from) : undefined, range.to ? lte(plannedWorkouts.localDate, range.to) : undefined,
      range.recurring ? or(isNull(plannedWorkouts.seriesId), between(plannedWorkouts.localDate, ...range.recurring)) : undefined))
    .orderBy(asc(plannedWorkouts.localDate), asc(planStamp))
}
export type Plan = Awaited<ReturnType<typeof listPlans>>[number]

export async function getPlan(db: Tx, id: string) {
  const [plan] = await db.select({ ...shown, deletedAt: plannedWorkouts.deletedAt, suspended: plannedWorkouts.suspended }).from(plannedWorkouts).where(eq(plannedWorkouts.id, id))
  if (!plan) throw notFound('Planned workout')
  const [done] = await db.select({ id: workouts.id }).from(workouts).where(and(eq(workouts.planId, id), isNull(workouts.deletedAt)))
  const list = plan.templateId ? await db.select({ name: exercises.name, sets: templateExercises.sets, repsMin: templateExercises.repsMin, repsMax: templateExercises.repsMax, perSide: templateExercises.perSide }).from(templateExercises).innerJoin(exercises, eq(exercises.id, templateExercises.exerciseId)).innerJoin(templates, eq(templates.id, templateExercises.templateId))
    .where(and(eq(templateExercises.templateId, plan.templateId), isNull(templates.deletedAt))).orderBy(asc(templateExercises.position)) : []
  const { deletedAt, suspended, ...rest } = plan
  // A session that was missed is only about itself: the schedule cannot be changed from a day in the past.
  const recurring = plan.seriesId !== null && plan.localDate >= today((await getSettings(db)).timezone) && (await db.select({ id: scheduleItems.id }).from(scheduleItems).where(eq(scheduleItems.seriesId, plan.seriesId)).limit(1)).length > 0
  return { ...rest, recurring, state: done ? ('completed' as const) : deletedAt || suspended ? ('cancelled' as const) : ('open' as const), workoutId: done?.id ?? null, exercises: list }
}
export type PlanDetail = Awaited<ReturnType<typeof getPlan>>

async function assertPlannable(tx: Tx, p: { localDate?: Day; categoryId?: string; templateId?: string | null }) {
  if (p.localDate && p.localDate < today((await getSettings(tx)).timezone)) throw new HttpError(400, 'past_date', 'Choose today or a later day. Something you already did can be logged instead.')
  await assertChoice(tx, p)
}

/** The client chooses the id, so a retried request plans it once. */
export async function createPlan(db: Db, input: z.infer<typeof zPlan>) {
  await db.transaction(async (tx) => {
    await assertPlannable(tx, input)
    await tx.insert(plannedWorkouts).values(input).onConflictDoNothing({ target: plannedWorkouts.id })
  })
  return getPlan(db, input.id)
}

export async function changePlan(db: Db, id: string, { deleted, scope, ...fields }: z.infer<typeof zPlanChange>): Promise<PlanDetail> {
  const ended = await db.transaction(async (tx) => {
    // Always the schedule before a plan, so two requests never wait for each other.
    if (scope === 'future') await openSchedule(tx)
    const [row] = await tx.select().from(plannedWorkouts).where(eq(plannedWorkouts.id, id)).for('update')
    if (!row) throw notFound('Planned workout')
    const plan = await getPlan(tx, id)
    if (plan.state === 'completed') throw new HttpError(409, 'plan_completed', 'This workout is already completed. Change the workout itself instead.')
    // A plan that was missed keeps its date until it gets a new one.
    await assertPlannable(tx, { ...fields, localDate: fields.localDate === row.localDate ? undefined : fields.localDate })
    if (scope === 'future' && plan.recurring) {
      if (deleted) { await cancelFollowing(tx, row); return { ...plan, recurring: false, state: 'cancelled' as const } }
      const { categoryId, templateId, title, durationMin, distanceM, localDate, part } = { ...row, ...fields }
      await changeFollowing(tx, row, { categoryId, templateId, title, durationMin, distanceM, localDate, part: part ?? undefined })
      return null
    }
    const edited = row.seriesId !== null && Object.keys(fields).length > 0
    await tx.update(plannedWorkouts).set({ ...fields, ...(edited ? { edited } : {}), ...(deleted === undefined ? {} : { deletedAt: deleted ? new Date() : null }), updatedAt: new Date() }).where(eq(plannedWorkouts.id, id))
    return null
  })
  return ended ?? getPlan(db, id)
}

/**
 * Turns a plan into a completed workout without sets; those can be added later, and are never invented. "5 km" is what was
 * planned and is now said to be done, so the distance comes along. How long it took is not known, so the duration does not.
 * Safe to repeat: a second tap, or one that arrives late from the widget, finds the workout that already exists.
 */
export async function completePlan(db: Db, id: string, workoutId: string) {
  await db.transaction(async (tx) => {
    const now = today((await getSettings(tx)).timezone)
    const [plan] = await tx.select().from(plannedWorkouts).where(eq(plannedWorkouts.id, id)).for('update')
    if (!plan) throw notFound('Planned workout')
    if (!(await claimPlan(tx, id))) return
    await tx.insert(workouts).values({ id: workoutId, categoryId: plan.categoryId, templateId: plan.templateId, planId: id, title: plan.title, distanceM: plan.distanceM, localDate: plan.localDate > now ? now : plan.localDate }).onConflictDoNothing({ target: workouts.id })
  })
  // Tells a widget from which moment on an answer has to contain this workout.
  return { ...(await getPlan(db, id)), asOf: await clock(db) }
}
