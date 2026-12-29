import { and, isNull, ne } from 'drizzle-orm'
import { z } from 'zod'
import { owner, sessions } from '@/db/schema'
import { clearLoginAttempts, clientKey, hashPassword, takeLoginAttempt, verifyPassword } from '@/server/auth'
import { body, HttpError, route } from '@/server/http'

const schema = z.object({ current: z.string().max(200), next: z.string().min(10, 'Use at least 10 characters').max(200) })

/** Changing the password signs out every other browser and device. */
export const PUT = route(async ({ req, db, session }) => {
  const input = await body(req, schema)
  if (!(await takeLoginAttempt(db, clientKey(req)))) throw new HttpError(429, 'rate_limited', 'Too many attempts. Try again in 15 minutes.')
  const [o] = await db.select().from(owner)
  if (!o || !(await verifyPassword(input.current, o.passwordHash))) throw new HttpError(403, 'wrong_password', 'Your current password is not correct')
  await db.update(owner).set({ passwordHash: await hashPassword(input.next) })
  await db.update(sessions).set({ revokedAt: new Date() }).where(and(ne(sessions.id, session.id), isNull(sessions.revokedAt)))
  await clearLoginAttempts(db, clientKey(req))
  return { ok: true }
})
