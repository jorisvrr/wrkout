import { body, route } from '@/server/http'
import { orderActivities, zOrder } from '@/server/schedule'
export const PUT = route(async ({ req, db }) => orderActivities(db, (await body(req, zOrder)).ids))
