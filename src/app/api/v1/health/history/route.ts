import { z } from 'zod'
import { body, route } from '@/server/http'
import { importHistory, requestHistory } from '@/server/health/sync'

export const maxDuration = 300
const schema = z.object({ days: z.union([z.literal(90), z.literal(365), z.literal(1095)]).optional() })

/** Imports for up to 40 seconds and says how far it got. The screen asks again until it is done; the daily sync finishes the rest. */
export const POST = route(async ({ req, db }) => {
  const { days } = await body(req, schema)
  if (days) await requestHistory(db, days)
  return importHistory(db, 40_000)
})
