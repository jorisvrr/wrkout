import { z } from 'zod'
import { body, json, route } from '@/server/http'
import { createWorkout, listWorkouts, zDay, zWorkout } from '@/server/training'

const query = z.object({ from: zDay.optional(), to: zDay.optional(), limit: z.coerce.number().int().min(1).max(100).default(30), offset: z.coerce.number().int().min(0).default(0) })

export const GET = route(({ req, db }) => listWorkouts(db, query.parse(Object.fromEntries(req.nextUrl.searchParams))))
export const POST = route(async ({ req, db }) => json(await createWorkout(db, await body(req, zWorkout)), { status: 201 }))
