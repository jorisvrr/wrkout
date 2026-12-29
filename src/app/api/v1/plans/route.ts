import { body, json, route } from '@/server/http'
import { createPlan, listPlans, zPlan } from '@/server/plans'

export const GET = route(({ db }) => listPlans(db))
export const POST = route(async ({ req, db }) => json(await createPlan(db, await body(req, zPlan)), { status: 201 }))
