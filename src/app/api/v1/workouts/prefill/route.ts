import { today } from '@/lib/dates'
import { route } from '@/server/http'
import { listPlans } from '@/server/plans'
import { getSettings, lastPerformances, listCategories, listExercises, listTemplates } from '@/server/training'

/** Everything the workout editor needs, in one request. */
export const GET = route(async ({ db }) => {
  const [s, last, categories, exercises, templates, plans] = await Promise.all([getSettings(db), lastPerformances(db), listCategories(db), listExercises(db), listTemplates(db), listPlans(db)])
  return { today: today(s.timezone), last, categories, exercises, templates, plans }
})
