import { z } from 'zod'
import type { NextRequest } from 'next/server'
import { getDb } from '@/db/client'
import { owner } from '@/db/schema'
import { browserName, clearLoginAttempts, clientKey, COOKIE, cookieOptions, createSession, hashPassword, safeEqual, takeLoginAttempt } from '@/server/auth'
import { assertSameOrigin, body, failure, HttpError, json } from '@/server/http'

const schema = z.object({ password: z.string().min(10, 'Use at least 10 characters').max(200), setupToken: z.string().max(200).optional() })

/** Creates the one owner. A public deployment also needs SETUP_TOKEN, so nobody else can claim it first. */
export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req)
    const input = await body(req, schema)
    const db = await getDb()
    if (process.env.SETUP_TOKEN || process.env.VERCEL) {
      if (!(await takeLoginAttempt(db, clientKey(req)))) throw new HttpError(429, 'rate_limited', 'Too many attempts. Try again in 15 minutes.')
      if (!process.env.SETUP_TOKEN || !input.setupToken || !safeEqual(input.setupToken, process.env.SETUP_TOKEN)) throw new HttpError(403, 'setup_token', 'That setup code is not correct')
    }
    const created = await db.insert(owner).values({ id: 1, passwordHash: await hashPassword(input.password) }).onConflictDoNothing().returning({ id: owner.id })
    if (created.length === 0) throw new HttpError(409, 'already_set_up', 'WRKOUT already has an owner. Sign in instead.')
    await clearLoginAttempts(db, clientKey(req))
    const s = await createSession(db, 'web', browserName(req))
    const res = json({ ok: true })
    res.cookies.set(COOKIE, s.token, cookieOptions(req, s.expiresAt))
    return res
  } catch (error) { return failure(error) }
}
