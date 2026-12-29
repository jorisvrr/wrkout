import 'server-only'
import { and, asc, eq, gte, isNull, lte, notExists, sql } from 'drizzle-orm'
import { z } from 'zod'
import { categories, exercises, plannedWorkouts, templateExercises, templates, workouts } from '@/db/schema'
import type { Db } from '@/db/client'
import { today, type Day } from '@/lib/dates'
import { HttpError, notFound } from './http'
import { claimPlan, clock, getSettings, stamp, zDay, type Tx } from './training'

const zTitle = z.string().trim().min(1, 'Enter a name').max(60, 'Use at most 60 characters')
export const zPlan = z.object({ id: z.uuid(), categoryId: z.uuid(), templateId: z.uuid().nullable().default(null), title: zTitle, localDate: zDay })
export const zPlanChange = z.object({ categoryId: z.uuid(), templateId: z.uuid().nullable(), title: zTitle, localDate: zDay, deleted: z.boolean() }).partial()

/** Open: not cancelled, and not completed by a workout that still exists. */
const open = (db: Tx) => and(isNull(plannedWorkouts.deletedAt), notExists(db.select({ one: sql`1` }).from(workouts).where(and(eq(workouts.planId, plannedWorkouts.id), isNull(workouts.deletedAt)))))

export async function listPlans(db: Tx, range: { from?: Day; to?: Day } = {}) {
  return db.select({ id: plannedWorkouts.id, localDate: plannedWorkouts.localDate, categoryId: plannedWorkouts.categoryId, templateId: plannedWorkouts.templateId, title: plannedWorkouts.title, at: stamp(sql`${plannedWorkouts.createdAt}`) })
    .from(plannedWorkouts).where(and(open(db), range.from ? gte(plannedWorkouts.localDate, range.from) : undefined, range.to ? lte(plannedWorkouts.localDate, range.to) : undefined))
    .orderBy(asc(plannedWorkouts.localDate), asc(plannedWorkouts.createdAt))
}
export type Plan = Awaited<ReturnType<typeof listPlans>>[number]

export async function getPlan(db: Tx, id: string) {
  const [plan] = await db.select({ id: plannedWorkouts.id, localDate: plannedWorkouts.localDate, categoryId: plannedWorkouts.categoryId, templateId: plannedWorkouts.templateId, title: plannedWorkouts.title, deletedAt: plannedWorkouts.deletedAt }).from(plannedWorkouts).where(eq(plannedWorkouts.id, id))
  if (!plan) throw notFound('Planned workout')
  const [done] = await db.select({ id: workouts.id }).from(workouts).where(and(eq(workouts.planId, id), isNull(workouts.deletedAt)))
  const list = plan.templateId ? await db.select({ name: exercises.name, sets: templateExercises.sets }).from(templateExercises).innerJoin(exercises, eq(exercises.id, templateExercises.exerciseId)).innerJoin(templates, eq(templates.id, templateExercises.templateId))
    .where(and(eq(templateExercises.templateId, plan.templateId), isNull(templates.deletedAt))).orderBy(asc(templateExercises.position)) : []
  const { deletedAt, ...rest } = plan
  return { ...rest, state: done ? ('completed' as const) : deletedAt ? ('cancelled' as const) : ('open' as const), workoutId: done?.id ?? null, exercises: list }
}
export type PlanDetail = Awaited<ReturnType<typeof getPlan>>

async function assertPlannable(tx: Tx, p: { localDate?: Day; categoryId?: string; templateId?: string | null }) {
  if (p.localDate && p.localDate < today((await getSettings(tx)).timezone)) throw new HttpError(400, 'past_date', 'Choose today or a later day. Something you already did can be logged instead.')
  if (p.categoryId) {
    const [c] = await tx.select({ id: categories.id }).from(categories).where(and(eq(categories.id, p.categoryId), isNull(categories.deletedAt)))
    if (!c) throw notFound('Category')
  }
  if (p.templateId) {
    const [t] = await tx.select({ id: templates.id }).from(templates).where(and(eq(templates.id, p.templateId), isNull(templates.deletedAt)))
    if (!t) throw notFound('Template')
  }
}

/** The client chooses the id, so a retried request plans it once. */
export async function createPlan(db: Db, input: z.infer<typeof zPlan>) {
  await db.transaction(async (tx) => {
    await assertPlannable(tx, input)
    await tx.insert(plannedWorkouts).values(input).onConflictDoNothing({ target: plannedWorkouts.id })
  })
  return getPlan(db, input.id)
}

export async function changePlan(db: Db, id: string, { deleted, ...fields }: z.infer<typeof zPlanChange>) {
  await db.transaction(async (tx) => {
    const [row] = await tx.select().from(plannedWorkouts).where(eq(plannedWorkouts.id, id)).for('update')
    if (!row) throw notFound('Planned workout')
    if ((await getPlan(tx, id)).state === 'completed') throw new HttpError(409, 'plan_completed', 'This workout is already completed. Change the workout itself instead.')
    // A plan that was missed keeps its date until it gets a new one.
    await assertPlannable(tx, { ...fields, localDate: fields.localDate === row.localDate ? undefined : fields.localDate })
    await tx.update(plannedWorkouts).set({ ...fields, ...(deleted === undefined ? {} : { deletedAt: deleted ? new Date() : null }), updatedAt: new Date() }).where(eq(plannedWorkouts.id, id))
  })
  return getPlan(db, id)
}

/**
 * Turns a plan into a completed workout without sets; those can be added later, and are never invented.
 * Safe to repeat: a second tap, or one that arrives late from the widget, finds the workout that already exists.
 */
export async function completePlan(db: Db, id: string, workoutId: string) {
  await db.transaction(async (tx) => {
    const now = today((await getSettings(tx)).timezone)
    const [plan] = await tx.select().from(plannedWorkouts).where(eq(plannedWorkouts.id, id)).for('update')
    if (!plan) throw notFound('Planned workout')
    if (!(await claimPlan(tx, id))) return
    await tx.insert(workouts).values({ id: workoutId, categoryId: plan.categoryId, templateId: plan.templateId, planId: id, title: plan.title, localDate: plan.localDate > now ? now : plan.localDate }).onConflictDoNothing({ target: workouts.id })
  })
  // Tells a widget from which moment on an answer has to contain this workout.
  return { ...(await getPlan(db, id)), asOf: await clock(db) }
}
