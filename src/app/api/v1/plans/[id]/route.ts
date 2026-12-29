import { z } from 'zod'
import { body, route } from '@/server/http'
import { changePlan, getPlan, zPlanChange } from '@/server/plans'

type P = { id: string }
export const GET = route<P>(({ db, params }) => getPlan(db, z.uuid().parse(params.id)))
/** Reschedule, rename, change the activity, cancel (`deleted: true`) or bring back. */
export const PATCH = route<P>(async ({ req, db, params }) => changePlan(db, z.uuid().parse(params.id), await body(req, zPlanChange)))
