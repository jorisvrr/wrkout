import { z } from 'zod'
import { body, HttpError, route } from '@/server/http'
import { getWorkout, setWorkoutDeleted, updateWorkout, zWorkout } from '@/server/training'

type P = { id: string }
const id = (p: P) => z.uuid().parse(p.id)

export const GET = route<P>(({ db, params }) => getWorkout(db, id(params)))
export const PUT = route<P>(async ({ req, db, params }) => {
  const input = await body(req, z.object({ version: z.int(), workout: zWorkout }))
  if (input.workout.id !== params.id) throw new HttpError(400, 'invalid', 'The workout does not match the address')
  return updateWorkout(db, id(params), input.version, input.workout)
})
/** Deleted workouts are kept and can be restored. */
export const DELETE = route<P>(async ({ db, params }) => { await setWorkoutDeleted(db, id(params), true); return { ok: true } })
export const PATCH = route<P>(async ({ req, db, params }) => { await body(req, z.object({ deleted: z.literal(false) })); await setWorkoutDeleted(db, id(params), false); return { ok: true } })
