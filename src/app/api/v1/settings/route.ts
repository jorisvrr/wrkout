import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { sessions, settings } from '@/db/schema'
import { isTimezone } from '@/lib/dates'
import { body, HttpError, route } from '@/server/http'
import { hasPasskey } from '@/server/passkeys'
import { getSettings } from '@/server/training'

const schema = z.object({
  timezone: z.string().refine(isTimezone, 'Choose a valid time zone'),
  waterQuickAdd: z.array(z.int().min(10, 'Use at least 10 ml').max(3000, 'Use at most 3000 ml')).min(1, 'Keep at least one amount').max(4),
  sleepGoalMin: z.int().min(240).max(720),
  birthYear: z.int().min(1920, 'Enter a valid birth year').max(new Date().getFullYear() - 10, 'Enter a valid birth year').nullable(),
  sex: z.enum(['male', 'female']).nullable(),
  maxHeartRate: z.int().min(120, 'Enter a value between 120 and 230').max(230, 'Enter a value between 120 and 230').nullable(),
  /** null opens at once, 0 asks for Face ID every time, a number asks after that many minutes away. */
  lockAfterMin: z.union([z.literal(0), z.literal(5), z.literal(15), z.literal(60), z.literal(240), z.literal(1440)]).nullable(),
}).partial()

export const GET = route(({ db }) => getSettings(db))
export const PATCH = route(async ({ req, db, session }) => {
  const input = await body(req, schema)
  if (input.lockAfterMin !== undefined) {
    if (input.lockAfterMin !== null && !(await hasPasskey(db))) throw new HttpError(409, 'no_passkey', 'Set up Face ID first')
    // Being away is only counted while the lock is on, so the count starts now.
    await db.update(sessions).set({ activeAt: new Date(), lockedAt: null }).where(eq(sessions.id, session.id))
  }
  const [row] = await db.update(settings).set({ ...input, updatedAt: new Date() }).returning()
  return row
})
