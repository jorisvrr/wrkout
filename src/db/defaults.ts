import { categories, exercises, settings, templateExercises, templates } from './schema'
import type { Db } from './client'

export const DEFAULT_CATEGORIES = [
  { name: 'Gym', color: '#708ED4', mode: 'sets' as const },
  { name: 'Running', color: '#2B8560', mode: 'session' as const },
  { name: 'Tennis', color: '#D18C55', mode: 'session' as const },
]

const DEFAULT_TEMPLATES: Record<string, string[]> = {
  Push: ['Bench Press', 'Overhead Press', 'Incline Dumbbell Press', 'Lateral Raise', 'Triceps Pushdown'],
  Pull: ['Pull-Up', 'Barbell Row', 'Lat Pulldown', 'Face Pull', 'Biceps Curl'],
  Legs: ['Squat', 'Romanian Deadlift', 'Leg Press', 'Leg Curl', 'Calf Raise'],
}

/** Creates the starting categories and templates once. Existence of the settings row marks it done, so anything deleted later stays deleted. */
export async function ensureDefaults(db: Db) {
  await db.transaction(async (tx) => {
    const created = await tx.insert(settings).values({ id: 1 }).onConflictDoNothing().returning({ id: settings.id })
    if (created.length === 0) return
    const cats = await tx.insert(categories).values(DEFAULT_CATEGORIES.map((c, position) => ({ ...c, position }))).returning()
    const gym = cats.find((c) => c.name === 'Gym')!
    for (const [position, [name, list]] of Object.entries(DEFAULT_TEMPLATES).entries()) {
      const [template] = await tx.insert(templates).values({ name, categoryId: gym.id, position }).returning()
      const rows = await tx.insert(exercises).values(list.map((n) => ({ name: n }))).returning()
      await tx.insert(templateExercises).values(rows.map((e, i) => ({ templateId: template!.id, exerciseId: e.id, position: i, sets: 3 })))
    }
  })
}
