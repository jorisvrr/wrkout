import { z } from 'zod'
import { owner } from '@/db/schema'
import { clearLoginAttempts, clientKey, takeLoginAttempt, unlock, verifyPassword } from '@/server/auth'
import { body, HttpError, route } from '@/server/http'

/** The way back in when Face ID is not available. */
export const POST = route(async ({ req, db, session }) => {
  const { password } = await body(req, z.object({ password: z.string().min(1, 'Enter your password').max(200) })), key = clientKey(req)
  if (!(await takeLoginAttempt(db, key))) throw new HttpError(429, 'rate_limited', 'Too many attempts. Try again in 15 minutes.')
  const [o] = await db.select().from(owner)
  if (!o || !(await verifyPassword(password, o.passwordHash))) throw new HttpError(403, 'wrong_password', 'That password is not correct')
  await clearLoginAttempts(db, key); await unlock(db, session.id)
  return { ok: true }
}, { whileLocked: true })
