import { and, desc, gt, isNull } from 'drizzle-orm'
import { sessions } from '@/db/schema'
import { route } from '@/server/http'

export const GET = route(async ({ db, session }) => {
  const rows = await db.select({ id: sessions.id, kind: sessions.kind, name: sessions.name, createdAt: sessions.createdAt, lastUsedAt: sessions.lastUsedAt }).from(sessions)
    .where(and(isNull(sessions.revokedAt), gt(sessions.expiresAt, new Date()))).orderBy(desc(sessions.lastUsedAt))
  return rows.map((s) => ({ ...s, current: s.id === session.id }))
})
