import { addDays, today } from '@/lib/dates'
import { route } from '@/server/http'
import { listPlans } from '@/server/plans'
import { getSettings, lastPerformances, listCategories, listExercises, listTemplates } from '@/server/training'

/** Everything the workout editor needs, in one request. */
export const GET = route(async ({ db }) => {
  const now = today((await getSettings(db)).timezone)
  const [last, categories, exercises, templates, plans] = await Promise.all([lastPerformances(db), listCategories(db), listExercises(db), listTemplates(db), listPlans(db, { recurring: [addDays(now, -31), addDays(now, 28)] })])
  return { today: now, last, categories, exercises, templates, plans }
})
