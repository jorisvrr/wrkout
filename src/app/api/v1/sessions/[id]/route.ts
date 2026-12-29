import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { sessions } from '@/db/schema'
import { route } from '@/server/http'

export const DELETE = route<{ id: string }>(async ({ db, params }) => {
  await db.update(sessions).set({ revokedAt: new Date() }).where(eq(sessions.id, z.uuid().parse(params.id)))
  return { ok: true }
})
