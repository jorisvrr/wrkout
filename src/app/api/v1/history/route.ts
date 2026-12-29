import { z } from 'zod'
import { route } from '@/server/http'
import { HISTORY_METRICS, metricHistory } from '@/server/today'

const zQuery = z.object({ metric: z.enum(HISTORY_METRICS), days: z.coerce.number().int().min(1).max(92) })
export const GET = route(({ req, db }) => { const q = zQuery.parse(Object.fromEntries(req.nextUrl.searchParams)); return metricHistory(db, q.metric, q.days) })
