import { eq } from 'drizzle-orm'
import { sessions } from '@/db/schema'
import { COOKIE } from '@/server/auth'
import { json, route } from '@/server/http'

export const POST = route(async ({ db, session }) => {
  await db.update(sessions).set({ revokedAt: new Date() }).where(eq(sessions.id, session.id))
  const res = json({ ok: true })
  res.cookies.delete(COOKIE)
  return res
}, { whileLocked: true })
