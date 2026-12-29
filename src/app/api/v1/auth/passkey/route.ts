import type { AuthenticationResponseJSON } from '@simplewebauthn/server'
import type { NextRequest } from 'next/server'
import { getDb } from '@/db/client'
import { authenticate, browserName, COOKIE, cookieOptions, createSession, unlock } from '@/server/auth'
import { assertSameOrigin, failure, json } from '@/server/http'
import { verifyPasskey } from '@/server/passkeys'

/** Face ID: opens a locked browser again, or signs in a new one. */
export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req)
    const db = await getDb()
    await verifyPasskey(db, req, (await req.json().catch(() => null)) as AuthenticationResponseJSON)
    const session = await authenticate(db, req), res = json({ ok: true })
    if (session?.via === 'cookie') { await unlock(db, session.id); return res }
    const s = await createSession(db, 'web', browserName(req))
    res.cookies.set(COOKIE, s.token, cookieOptions(req, s.expiresAt))
    return res
  } catch (error) { return failure(error) }
}
