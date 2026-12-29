import { z } from 'zod'
import { body, route } from '@/server/http'
import { completePlan } from '@/server/plans'

export const POST = route<{ id: string }>(async ({ req, db, params }) => completePlan(db, z.uuid().parse(params.id), (await body(req, z.object({ workoutId: z.uuid() }))).workoutId))
