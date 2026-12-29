import type { NextRequest } from 'next/server'
import { getDb } from '@/db/client'
import { safeEqual } from '@/server/auth'
import { failure, HttpError, json } from '@/server/http'
import { importHistory, syncHealth } from '@/server/health/sync'

export const maxDuration = 300

/** Called by a scheduler. Refuses everything until CRON_SECRET is set. */
export async function GET(req: NextRequest) {
  try {
    const secret = process.env.CRON_SECRET
    if (!secret || !safeEqual(req.headers.get('authorization') ?? '', `Bearer ${secret}`)) throw new HttpError(401, 'unauthenticated', 'Not allowed')
    const db = await getDb(), sync = await syncHealth(db, { ifOlderThanMin: 10 })
    return json({ ...sync, history: await importHistory(db, 200_000).catch(() => null) })
  } catch (error) { return failure(error) }
}
