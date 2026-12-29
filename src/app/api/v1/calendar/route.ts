import { diffDays, today } from '@/lib/dates'
import { HttpError, route } from '@/server/http'
import { listPlans } from '@/server/plans'
import { calendar, getSettings, listCategories, streaks, zDay } from '@/server/training'

export const GET = route(async ({ req, db }) => {
  const q = req.nextUrl.searchParams
  const from = zDay.parse(q.get('from')), to = zDay.parse(q.get('to'))
  if (diffDays(from, to) < 0 || diffDays(from, to) > 400) throw new HttpError(400, 'invalid_range', 'Choose a range of at most 400 days')
  const now = today((await getSettings(db)).timezone)
  const [entries, plans, categories, streak] = await Promise.all([calendar(db, from, to), listPlans(db, { from, to }), listCategories(db), streaks(db, now)])
  return { today: now, entries, plans, categories, streak }
})
