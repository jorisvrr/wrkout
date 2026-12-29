import 'server-only'
import { randomUUID } from 'node:crypto'
import { and, asc, eq, exists, gt, gte, inArray, isNull, lt, max, ne, notExists, or, sql, type SQL } from 'drizzle-orm'
import { z } from 'zod'
import { categories, plannedWorkouts as plans, scheduleItems as items, settings, templates, workouts } from '@/db/schema'
import type { Db } from '@/db/client'
import { addDays, startOfWeek, today, weekday, type Day } from '@/lib/dates'
import { governing, PARTS, sessionIn, sessions, WEEKDAYS } from '@/lib/schedule'
import { HttpError, notFound } from './http'
import { getSettings, writeTemplate, zDay, zTemplate, type Settings, type Tx } from './training'

/*
 * The training schedule is a set of weekly activities. Each is a series with one session a week, and every session is written
 * out as an ordinary planned workout up to the end of next year, as far as the calendar goes. So the calendar, the widgets and
 * completing a workout need no knowledge of schedules. The database allows one plan per series and week, so nothing that is
 * tapped twice, or on two phones, can plan the same thing double. `sync` makes the plans match and can be repeated at any time:
 *  - a plan keeps its id when the schedule changes, so a tap that is still waiting on a phone arrives at the right workout;
 *  - it only touches plans from today on that are not completed. What was done, and what was missed, stays as it was;
 *  - a session that was changed or cancelled by itself keeps that change.
 */

const zTitle = z.string().trim().min(1, 'Enter a name').max(60, 'Use at most 60 characters')
export const zDetails = z.object({
  part: z.enum(PARTS),
  durationMin: z.int('Enter the duration in whole minutes').min(1).max(1440, 'Duration cannot exceed 24 hours').nullable(),
  distanceM: z.int().min(1, 'Check the distance').max(1_000_000, 'Check the distance').nullable(),
})
const zRule = zDetails.extend({ weekday: z.int().min(0).max(6), categoryId: z.uuid().nullable(), templateId: z.uuid().nullable(), title: zTitle, startsOn: zDay })
export const zActivity = zRule.extend({ id: z.uuid(), kind: z.enum(['training', 'note']) })
/** `from` is the first day the change counts for; without it, that is today. */
export const zActivityChange = zRule.extend({ paused: z.boolean(), resumeOn: zDay.nullable(), from: zDay }).partial()
export const zWholeSchedule = z.object({ paused: z.boolean(), resumeOn: zDay.nullable() })
export const zOrder = z.object({ ids: z.array(z.uuid()).min(1).max(100) })

type Item = typeof items.$inferSelect
type Fields = Partial<Pick<Item, 'weekday' | 'part' | 'categoryId' | 'templateId' | 'title' | 'durationMin' | 'distanceM'>>
type Pause = { paused: boolean; resumeOn: Day | null }
const wholePause = (s: Settings): Pause => ({ paused: s.schedulePaused, resumeOn: s.scheduleResumeOn })
const horizon = (now: Day) => `${Number(now.slice(0, 4)) + 1}-12-31`

/** No workout that still exists has completed it. */
export const notCompleted = (db: Tx) => notExists(db.select({ one: sql`1` }).from(workouts).where(and(eq(workouts.planId, plans.id), isNull(workouts.deletedAt))))

const versionsOf = (tx: Tx, seriesId: string) => tx.select().from(items).where(eq(items.seriesId, seriesId)).orderBy(asc(items.startsOn), asc(items.createdAt))
async function sync(tx: Tx, seriesId: string, now: Day, whole: Pause) {
  const series = await versionsOf(tx, seriesId)
  if (series[0]?.kind === 'note') return
  const ahead = and(eq(plans.seriesId, seriesId), gte(plans.localDate, now), notCompleted(tx))
  const remove = async (gone: SQL | undefined) => {
    // Today's plan may be tapped on a phone that has not heard of the change yet. It is let go instead of deleted, so that still works.
    await tx.update(plans).set({ seriesId: null, week: null, deletedAt: sql`coalesce(${plans.deletedAt}, now())` })
      .where(and(gone, or(eq(plans.localDate, now), exists(tx.select({ one: sql`1` }).from(workouts).where(eq(workouts.planId, plans.id))))))
    await tx.delete(plans).where(gone)
  }
  if (series.length === 0) return remove(ahead)
  const content = (v: Item) => ({ categoryId: v.categoryId!, templateId: v.templateId, title: v.title, part: v.part, position: v.position, durationMin: v.durationMin, distanceM: v.distanceM })
  for (const [i, v] of series.entries()) {
    const next = series[i + 1], rule = sql`(${plans.week} + ${v.weekday}::int)`
    const its = and(ahead, i > 0 ? gte(plans.week, startOfWeek(v.startsOn)) : undefined, next ? lt(plans.week, startOfWeek(next.startsOn)) : undefined)
    await remove(and(its, or(sql`${rule} < ${series[0]!.startsOn}::date`, v.endsOn ? sql`${rule} > ${v.endsOn}::date` : undefined)))
    // When the new weekday has already passed this week, this week's session stays on its day.
    await tx.update(plans).set({ ...content(v), localDate: sql`case when ${rule} >= ${now}::date then ${rule} else ${plans.localDate} end`, updatedAt: new Date() }).where(and(its, eq(plans.edited, false)))
    await tx.update(plans).set({ suspended: sql`${hidden(v)} or ${hidden(whole)}` }).where(its)
  }
  const isHidden = (p: Pause, day: Day) => p.paused && (!p.resumeOn || day < p.resumeOn)
  const rows = sessions(series, now, horizon(now)).map(({ version, day }) => ({ id: randomUUID(), ...content(version), localDate: day, seriesId, week: startOfWeek(day), suspended: isHidden(version, day) || isHidden(whole, day) }))
  if (rows.length) await tx.insert(plans).values(rows).onConflictDoNothing({ target: [plans.seriesId, plans.week] })
}
const hidden = ({ paused, resumeOn }: Pause): SQL => (!paused ? sql`false` : resumeOn ? sql`${plans.localDate} < ${resumeOn}::date` : sql`true`)

/** The settings row is the lock: two phones never change the schedule at the same moment. */
export async function openSchedule(tx: Tx) {
  await tx.select({ id: settings.id }).from(settings).for('update')
  const s = await getSettings(tx)
  return { now: today(s.timezone), whole: wholePause(s) }
}
const allSeries = async (tx: Tx) => (await tx.selectDistinct({ id: items.seriesId }).from(items)).map((r) => r.id)

/** Called before plans are read. Does nothing, except the first time in a new year: then there is another year to write out. */
export async function keepPlanned(db: Tx) {
  const s = await getSettings(db), now = today(s.timezone), through = horizon(now)
  if (s.scheduledThrough && s.scheduledThrough >= through) return
  await db.transaction(async (tx) => {
    const { whole } = await openSchedule(tx)
    for (const id of await allSeries(tx)) await sync(tx, id, now, whole)
    await tx.update(settings).set({ scheduledThrough: through })
  })
}

/* ── Reading ── */
const active = (p: Pause, now: Day) => p.paused && (!p.resumeOn || p.resumeOn > now)
async function readSeries(db: Tx) {
  const rows = await db.select().from(items).orderBy(asc(items.startsOn), asc(items.createdAt))
  return [...Map.groupBy(rows, (r) => r.seriesId).values()]
}
/** Every version that still has a session to come. `from` and `until` are only there when it does not simply go on. */
export async function getSchedule(db: Tx) {
  const s = await getSettings(db), now = today(s.timezone), whole = wholePause(s)
  const items = (await readSeries(db)).flatMap((series) => series.flatMap((v, i) => {
    const next = series[i + 1], until = [v.endsOn, next ? addDays(startOfWeek(next.startsOn), -1) : null].filter((d) => d !== null).sort()[0] ?? null
    if (!sessions(series, now, until ?? addDays([now, v.startsOn].sort()[1]!, 14)).some((x) => x.version === v)) return []
    const { createdAt: _, updatedAt: __, endsOn: ___, position, ...rest } = v, on = active(v, now)
    return [{ ...rest, position, paused: on, resumeOn: on ? v.resumeOn : null, from: v.startsOn > now ? v.startsOn : null, until }]
  }))
  return {
    today: now, paused: active(whole, now), resumeOn: active(whole, now) ? whole.resumeOn : null,
    items: items.sort((a, b) => a.weekday - b.weekday || PARTS.indexOf(a.part) - PARTS.indexOf(b.part) || a.position - b.position || a.startsOn.localeCompare(b.startsOn)),
  }
}
export type Schedule = Awaited<ReturnType<typeof getSchedule>>
export type Activity = Schedule['items'][number]

/** Work and other notes from today on. They are never training, so they are kept apart from every plan and workout. */
export async function dayNotes(db: Tx, from: Day, to: Day, now: Day) {
  const notes = (await readSeries(db)).filter((x) => x[0]!.kind === 'note'), whole = wholePause(await getSettings(db)), start = from > now ? from : now
  return notes.flatMap((series) => sessions(series, start, to)).filter(({ version: v, day }) => ![v, whole].some((p) => p.paused && (!p.resumeOn || day < p.resumeOn)))
    .sort((a, b) => a.day.localeCompare(b.day) || PARTS.indexOf(a.version.part) - PARTS.indexOf(b.version.part) || a.version.position - b.version.position)
    .map(({ version: v, day }) => ({ localDate: day, part: v.part, title: v.title }))
}
export type DayNote = Awaited<ReturnType<typeof dayNotes>>[number]

/* ── Changing ── */
export async function assertChoice(tx: Tx, p: { categoryId?: string | null; templateId?: string | null }) {
  if (p.categoryId) {
    const [c] = await tx.select({ id: categories.id }).from(categories).where(and(eq(categories.id, p.categoryId), isNull(categories.deletedAt)))
    if (!c) throw notFound('Category')
  }
  if (p.templateId) {
    const [t] = await tx.select({ id: templates.id }).from(templates).where(and(eq(templates.id, p.templateId), isNull(templates.deletedAt)))
    if (!t) throw notFound('Template')
  }
}
const assertAhead = (d: Day | null | undefined, now: Day) => { if (d && d < now) throw new HttpError(400, 'past_date', 'Choose today or a later day') }
async function lastPosition(tx: Tx, day: number) {
  const [row] = await tx.select({ p: max(items.position) }).from(items).where(eq(items.weekday, day))
  return (row?.p ?? -1) + 1
}
async function find(tx: Tx, id: string) {
  const [item] = await tx.select().from(items).where(eq(items.id, id))
  if (!item) throw notFound('Recurring activity')
  return item
}

/** The client chooses the id, so a retried request adds it once. */
export async function addActivity(db: Db, input: z.infer<typeof zActivity>) {
  await db.transaction(async (tx) => {
    const { now, whole } = await openSchedule(tx)
    const [there] = await tx.select({ id: items.id }).from(items).where(eq(items.id, input.id))
    if (there) return
    if (input.kind === 'training' && !input.categoryId) throw new HttpError(400, 'invalid', 'Choose an activity')
    assertAhead(input.startsOn, now); await assertChoice(tx, input)
    await insert(tx, input, now, whole)
  })
  return getSchedule(db)
}
async function insert(tx: Tx, input: z.infer<typeof zActivity>, now: Day, whole: Pause, seriesId = input.id) {
  const bare = input.kind === 'note' ? { categoryId: null, templateId: null, durationMin: null, distanceM: null } : {}
  await tx.insert(items).values({ ...input, ...bare, seriesId, position: await lastPosition(tx, input.weekday) })
  await sync(tx, seriesId, now, whole)
}

/**
 * Changes a series from a week on, and everything that was already set for later with it. Does not sync: the caller may have
 * more to change first.
 */
async function change(tx: Tx, seriesId: string, week: Day, startsOn: Day, fields: Fields, now: Day) {
  const series = await versionsOf(tx, seriesId), at = governing(series, week) ?? series[0]!
  const set = async (v: Item) => {
    const moves = (fields.weekday !== undefined && fields.weekday !== v.weekday) || (fields.part && fields.part !== v.part)
    return { ...fields, ...(moves ? { position: await lastPosition(tx, fields.weekday ?? v.weekday) } : {}), updatedAt: new Date() }
  }
  // Without a session left before the change, there is nothing the old version still has to be there for.
  const needed = startOfWeek(at.startsOn) < week && sessions(series, now, addDays(week, -1)).some((s) => s.version === at)
  if (needed) await tx.insert(items).values({ ...at, ...(await set(at)), id: randomUUID(), startsOn, createdAt: new Date() })
  else await tx.update(items).set(await set(at)).where(eq(items.id, at.id))
  for (const v of series) if (v.startsOn > at.startsOn && startOfWeek(v.startsOn) > week) await tx.update(items).set(await set(v)).where(eq(items.id, v.id))
}
/** The last session is on or before `last`. */
async function endAfter(tx: Tx, seriesId: string, last: Day, now: Day) {
  const series = await versionsOf(tx, seriesId), left = new Set(sessions(series, now, last).map((s) => s.version))
  if (left.size === 0) return void (await tx.delete(items).where(eq(items.seriesId, seriesId)))
  const keep = series.findLast((v) => left.has(v))!
  await tx.delete(items).where(and(eq(items.seriesId, seriesId), gt(items.startsOn, keep.startsOn)))
  if (!keep.endsOn || keep.endsOn > last) await tx.update(items).set({ endsOn: last, updatedAt: new Date() }).where(eq(items.id, keep.id))
}

export async function changeActivity(db: Db, id: string, { from, startsOn, paused, resumeOn, ...fields }: z.infer<typeof zActivityChange>) {
  await db.transaction(async (tx) => {
    const { now, whole } = await openSchedule(tx), item = await find(tx, id)
    assertAhead(from, now); await assertChoice(tx, fields)
    if (item.kind === 'training' && fields.categoryId === null) throw new HttpError(400, 'invalid', 'Choose an activity')
    let first = item.startsOn
    if (startsOn && startsOn !== first) {
      if (first <= now) throw new HttpError(409, 'already_started', 'This activity has already started. Choose from which day a change counts instead.')
      assertAhead(startsOn, now)
      const series = await versionsOf(tx, item.seriesId), i = series.findIndex((v) => v.id === id), week = startOfWeek(startsOn)
      if ((series[i - 1] && week <= startOfWeek(series[i - 1]!.startsOn)) || (series[i + 1] && week >= startOfWeek(series[i + 1]!.startsOn)) || (item.endsOn && startsOn > item.endsOn)) throw new HttpError(409, 'overlap', 'There is another change to this activity around that day. Choose a day closer to the old one.')
      await tx.update(items).set({ startsOn, updatedAt: new Date() }).where(eq(items.id, id)); first = startsOn
    }
    if (paused !== undefined) await tx.update(items).set({ paused, resumeOn: paused ? (resumeOn ?? null) : null, updatedAt: new Date() }).where(eq(items.seriesId, item.seriesId))
    if (Object.keys(fields).length) {
      // One session a week, also in the week of the change: it starts a week later when either the old or the new day is over by then.
      const start = from ?? now, week = startOfWeek(start), holds = (governing(await versionsOf(tx, item.seriesId), week) ?? item).weekday, days = [holds, fields.weekday ?? holds]
      if (start <= first) await change(tx, item.seriesId, startOfWeek(first), first, fields, now)
      else if (days.every((d) => addDays(week, d) >= start)) await change(tx, item.seriesId, week, start, fields, now)
      else await change(tx, item.seriesId, addDays(week, 7), addDays(week, 7), fields, now)
    }
    await sync(tx, item.seriesId, now, whole)
  })
  return getSchedule(db)
}

export async function removeActivity(db: Db, id: string, from: Day | null) {
  await db.transaction(async (tx) => {
    const { now, whole } = await openSchedule(tx), { seriesId } = await find(tx, id)
    await endAfter(tx, seriesId, addDays(from && from > now ? from : now, -1), now); await sync(tx, seriesId, now, whole)
  })
  return getSchedule(db)
}

export async function pauseSchedule(db: Db, { paused, resumeOn }: z.infer<typeof zWholeSchedule>) {
  await db.transaction(async (tx) => {
    const { now } = await openSchedule(tx), whole = { paused, resumeOn: paused ? resumeOn : null }
    await tx.update(settings).set({ schedulePaused: whole.paused, scheduleResumeOn: whole.resumeOn })
    for (const id of await allSeries(tx)) await sync(tx, id, now, whole)
  })
  return getSchedule(db)
}

export async function orderActivities(db: Db, ids: string[]) {
  await db.transaction(async (tx) => {
    const { now, whole } = await openSchedule(tx)
    for (const [position, id] of ids.entries()) {
      const [item] = await tx.update(items).set({ position }).where(and(eq(items.id, id), ne(items.position, position))).returning()
      if (item) await sync(tx, item.seriesId, now, whole)
    }
  })
  return getSchedule(db)
}

/* ── From one planned session ── */
type PlanRow = typeof plans.$inferSelect
/** "This and future sessions": the schedule becomes what this session now looks like, from this session on. */
export async function changeFollowing(tx: Tx, plan: PlanRow, next: Fields & { localDate: Day }) {
  const { now, whole } = await openSchedule(tx), seriesId = plan.seriesId!, { localDate, ...rest } = next, week = startOfWeek(localDate), was = plan.week!
  const before = await versionsOf(tx, seriesId), part = rest.part ?? governing(before, was)?.part ?? 'morning', holds = governing(before, week)
  // Moved to before the first day, or into a stretch without sessions: what comes after it starts earlier, or what ended goes on a little longer.
  const early = !holds || localDate < before[0]!.startsOn ? before[0]! : holds.endsOn && localDate > holds.endsOn ? before[before.indexOf(holds) + 1] : null
  if (early) await tx.update(items).set({ startsOn: localDate }).where(eq(items.id, early.id))
  else if (holds?.endsOn && localDate > holds.endsOn) await tx.update(items).set({ endsOn: localDate }).where(eq(items.id, holds.id))
  const series = await versionsOf(tx, seriesId)
  // In another week it trades places with the session that is there, so this one keeps its identity on its new day. One that
  // was already done or missed is history: it stays where it is, and only no longer belongs to the schedule.
  if (week !== was) {
    const [other] = await tx.select({ id: plans.id, localDate: plans.localDate, open: notCompleted(tx) }).from(plans).where(and(eq(plans.seriesId, seriesId), eq(plans.week, week)))
    await tx.update(plans).set({ week: null }).where(eq(plans.id, plan.id))
    if (other) await tx.update(plans).set(other.open && other.localDate >= now ? { week: was } : { seriesId: null, week: null }).where(eq(plans.id, other.id))
    await tx.update(plans).set({ week }).where(eq(plans.id, plan.id))
  }
  await tx.update(plans).set({ edited: false }).where(eq(plans.id, plan.id))
  // Moved to a later week, the weeks in between fall away.
  if (week > was) {
    const gap = sessions(series, now, addDays(was, -1)).at(-1)?.version, at = governing(series, week)!
    const over = series.filter((v) => v !== at && v !== gap && startOfWeek(v.startsOn) <= week && (!gap || startOfWeek(v.startsOn) >= was))
    if (over.length) await tx.delete(items).where(inArray(items.id, over.map((v) => v.id)))
    if (at !== gap) await tx.update(items).set({ startsOn: localDate }).where(eq(items.id, at.id))
    await change(tx, seriesId, week, localDate, { ...rest, part, weekday: weekday(localDate) }, now)
    if (gap) await tx.update(items).set({ endsOn: addDays(was, -1) }).where(eq(items.id, gap.id))
  } else {
    await change(tx, seriesId, week, localDate, { ...rest, part, weekday: weekday(localDate) }, now)
  }
  await sync(tx, seriesId, now, whole)
}
export async function cancelFollowing(tx: Tx, plan: PlanRow) {
  const { now, whole } = await openSchedule(tx)
  await endAfter(tx, plan.seriesId!, addDays(plan.week!, -1), now); await sync(tx, plan.seriesId!, now, whole)
}

/* ── From a file ── */
const zNamedCategory = z.object({ name: z.string().trim().min(1).max(24), mode: z.enum(['sets', 'session']), color: z.string().regex(/^#[0-9a-fA-F]{6}$/) })
export const zScheduleFile = z.object({
  app: z.literal('wrkout', 'This is not a WRKOUT schedule'), kind: z.literal('schedule', 'This is not a WRKOUT schedule'), startsOn: zDay,
  categories: z.array(zNamedCategory).max(20),
  templates: z.array(zTemplate.omit({ categoryId: true }).extend({ id: z.uuid(), category: z.string() })).max(40),
  activities: z.array(z.object({
    id: z.uuid(), weekday: z.enum(WEEKDAYS), part: z.enum(PARTS), title: zTitle,
    /** Without a category it is a note, such as work. */
    category: z.string().optional(), template: z.uuid().optional(), durationMin: zDetails.shape.durationMin.optional(), distanceM: zDetails.shape.distanceM.optional(),
  })).min(1).max(60),
})

/** Adds what is not there yet, so adding the same file again changes nothing. Existing templates, activities and history stay as they are. */
export async function importSchedule(db: Db, file: z.infer<typeof zScheduleFile>) {
  return db.transaction(async (tx) => {
    const { now, whole } = await openSchedule(tx), key = (s: string) => s.trim().toLowerCase()
    const byName = new Map((await tx.select().from(categories).where(isNull(categories.deletedAt))).map((c) => [key(c.name), c.id]))
    const category = async (name: string) => {
      const known = byName.get(key(name)), described = file.categories.find((c) => key(c.name) === key(name))
      if (known) return known
      if (!described) throw new HttpError(400, 'invalid', `The file does not describe the category ${name}`)
      const [last] = await tx.select({ p: max(categories.position) }).from(categories)
      const [row] = await tx.insert(categories).values({ ...described, color: described.color.toUpperCase(), position: (last?.p ?? -1) + 1 }).returning({ id: categories.id })
      byName.set(key(name), row!.id)
      return row!.id
    }
    const added = { templates: 0, activities: 0 }, templateIds = new Map<string, string>()
    for (const { id, category: name, ...t } of file.templates) {
      const [same] = await tx.select({ id: templates.id }).from(templates).where(and(isNull(templates.deletedAt), or(eq(templates.id, id), sql`lower(${templates.name}) = ${key(t.name)}`))).orderBy(asc(templates.createdAt))
      if (same) { templateIds.set(id, same.id); continue }
      templateIds.set(id, (await writeTemplate(tx, null, { ...t, categoryId: await category(name) })).id); added.templates++
    }
    for (const a of file.activities) {
      const there = await versionsOf(tx, a.id)
      if (sessions(there, now, horizon(now)).length) continue
      if (there.length) await tx.delete(items).where(eq(items.seriesId, a.id)) // it came to an end, so it may start again
      if (a.template && !templateIds.has(a.template)) throw new HttpError(400, 'invalid', `The file does not contain the template for ${a.title}`)
      await insert(tx, {
        id: randomUUID(), kind: a.category ? 'training' : 'note', weekday: WEEKDAYS.indexOf(a.weekday), part: a.part, title: a.title, categoryId: a.category ? await category(a.category) : null,
        templateId: a.template ? templateIds.get(a.template)! : null, durationMin: a.durationMin ?? null, distanceM: a.distanceM ?? null, startsOn: file.startsOn,
      }, now, whole, a.id)
      added.activities++
    }
    return added
  })
}
