import { body, json, route } from '@/server/http'
import { addActivity, getSchedule, pauseSchedule, zActivity, zWholeSchedule } from '@/server/schedule'

export const GET = route(({ db }) => getSchedule(db))
export const POST = route(async ({ req, db }) => json(await addActivity(db, await body(req, zActivity)), { status: 201 }))
/** Pauses or resumes everything at once. */
export const PATCH = route(async ({ req, db }) => pauseSchedule(db, await body(req, zWholeSchedule)))
