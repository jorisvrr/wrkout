import { body, json, route } from '@/server/http'
import { addWater, zWater } from '@/server/training'
export const POST = route(async ({ req, db }) => json(await addWater(db, await body(req, zWater)), { status: 201 }))
