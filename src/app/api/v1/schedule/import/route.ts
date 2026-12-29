import { body, route } from '@/server/http'
import { importSchedule, zScheduleFile } from '@/server/schedule'
export const POST = route(async ({ req, db }) => importSchedule(db, await body(req, zScheduleFile)))
