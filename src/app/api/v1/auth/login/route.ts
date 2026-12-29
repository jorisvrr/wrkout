import { z } from 'zod'
import type { NextRequest } from 'next/server'
import { getDb } from '@/db/client'
import { owner } from '@/db/schema'
import { browserName, clearLoginAttempts, clientKey, COOKIE, cookieOptions, createSession, takeLoginAttempt, verifyPassword } from '@/server/auth'
import { assertSameOrigin, body, failure, HttpError, json } from '@/server/http'

const schema = z.object({ password: z.string().min(1, 'Enter your password').max(200), device: z.string().trim().min(1).max(60).optional() })

/** Browsers get an httpOnly cookie. The iOS app passes `device` and gets a token of its own, which can be revoked separately. */
export async function POST(req: NextRequest) {
  try {
    const input = await body(req, schema)
    if (!input.device) assertSameOrigin(req)
    const db = await getDb(), key = clientKey(req)
    if (!(await takeLoginAttempt(db, key))) throw new HttpError(429, 'rate_limited', 'Too many attempts. Try again in 15 minutes.')
    const [o] = await db.select().from(owner)
    if (!o || !(await verifyPassword(input.password, o.passwordHash))) throw new HttpError(401, 'wrong_password', 'That password is not correct')
    await clearLoginAttempts(db, key)
    if (input.device) { const s = await createSession(db, 'device', input.device); return json({ token: s.token, expiresAt: s.expiresAt }) }
    const s = await createSession(db, 'web', browserName(req))
    const res = json({ ok: true })
    res.cookies.set(COOKIE, s.token, cookieOptions(req, s.expiresAt))
    return res
  } catch (error) { return failure(error) }
}
