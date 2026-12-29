import { z } from 'zod'
import { body, route } from '@/server/http'
import { changeActivity, removeActivity, zActivityChange } from '@/server/schedule'
import { zDay } from '@/server/training'

type P = { id: string }
export const PATCH = route<P>(async ({ req, db, params }) => changeActivity(db, z.uuid().parse(params.id), await body(req, zActivityChange)))
/** Ends it from `?from=` on, or from today. Completed workouts stay. */
export const DELETE = route<P>(({ req, db, params }) => { const from = req.nextUrl.searchParams.get('from'); return removeActivity(db, z.uuid().parse(params.id), from ? zDay.parse(from) : null) })
