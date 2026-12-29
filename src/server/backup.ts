import 'server-only'
import { getTableColumns, sql, type Table } from 'drizzle-orm'
import * as s from '@/db/schema'
import type { Db } from '@/db/client'
import { HttpError } from './http'

/** Parents before children, so a restore satisfies every foreign key. Passwords, sessions and Google tokens are deliberately left out. */
const TABLES = {
  settings: s.settings, categories: s.categories, exercises: s.exercises, templates: s.templates, templateExercises: s.templateExercises,
  scheduleItems: s.scheduleItems, plannedWorkouts: s.plannedWorkouts, workouts: s.workouts, workoutExercises: s.workoutExercises, workoutSets: s.workoutSets, waterEntries: s.waterEntries,
  healthDaily: s.healthDaily, healthHourly: s.healthHourly, healthHeartDay: s.healthHeartDay, sleepSessions: s.sleepSessions,
} satisfies Record<string, Table>

export async function exportAll(db: Db) {
  const tables: Record<string, unknown[]> = {}
  await db.transaction(async (tx) => { for (const [name, table] of Object.entries(TABLES)) tables[name] = await tx.select().from(table as never) }, { isolationLevel: 'repeatable read' })
  return { app: 'wrkout', schema: 1, exportedAt: new Date().toISOString(), tables }
}

/** Only restores into a database without training or health records, so it can never overwrite history. */
export async function restoreAll(db: Db, dump: { app?: string; schema?: number; tables?: Record<string, Record<string, unknown>[]> }) {
  if (dump.app !== 'wrkout' || dump.schema !== 1 || !dump.tables) throw new HttpError(400, 'invalid_backup', 'This is not a WRKOUT backup')
  const [here] = await db.select({ fixtures: s.settings.fixtures }).from(s.settings)
  if (Boolean(dump.tables.settings?.[0]?.fixtures) !== Boolean(here?.fixtures)) throw new HttpError(409, 'wrong_kind', here?.fixtures ? 'This database is for invented fixture data' : 'This backup holds invented fixture data')
  // Passkeys are not in a backup, so a lock would come back without the Face ID that opens it.
  for (const row of dump.tables.settings ?? []) row.lockAfterMin = null
  return db.transaction(async (tx) => {
    for (const t of [s.workouts, s.plannedWorkouts, s.scheduleItems, s.waterEntries, s.healthDaily, s.sleepSessions]) {
      const [row] = await tx.select({ n: sql<number>`count(*)::int` }).from(t)
      if (row!.n > 0) throw new HttpError(409, 'not_empty', 'Restore needs an empty database: this one already holds records')
    }
    // Only the untouched defaults remain at this point.
    for (const t of [s.templateExercises, s.templates, s.exercises, s.categories, s.settings]) await tx.delete(t)
    const counts: Record<string, number> = {}
    for (const [name, table] of Object.entries(TABLES)) {
      const dates = Object.entries(getTableColumns(table as Table)).filter(([, c]) => c.dataType === 'date').map(([k]) => k)
      const rows = (dump.tables![name] ?? []).map((r) => ({ ...r, ...Object.fromEntries(dates.map((k) => [k, r[k] ? new Date(r[k] as string) : null])) }))
      for (let i = 0; i < rows.length; i += 200) await tx.insert(table as never).values(rows.slice(i, i + 200) as never)
      counts[name] = rows.length
    }
    return counts
  })
}
