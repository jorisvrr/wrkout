import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { eq } from 'drizzle-orm'
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core'
import * as schema from './schema'
import { ensureDefaults } from './defaults'

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>
export type DataMode = 'personal' | 'fixtures'

/**
 * Which kind of data this server is meant to show. On Vercel that is not a setting that can be wrong: production is always the
 * owner's own data, and a preview of unfinished code is always invented data.
 */
export function dataMode(): DataMode {
  if (process.env.VERCEL_ENV === 'production') return 'personal'
  if (process.env.VERCEL_ENV === 'preview') return 'fixtures'
  return process.env.APP_DATA === 'fixtures' ? 'fixtures' : 'personal'
}

/** The seed marks its database as invented. Opening it as real data, or real data as fixtures, stops here instead of on screen. */
export async function assertKind(db: Db, mode: DataMode) {
  const [s] = await db.select({ fixtures: schema.settings.fixtures }).from(schema.settings).where(eq(schema.settings.id, 1))
  if (!s) throw new Error('This database is not set up yet: run the migrations first')
  if (s.fixtures !== (mode === 'fixtures')) throw new Error(s.fixtures ? 'This database holds invented fixture data and cannot be used as personal data' : 'This database holds personal data and cannot be opened in fixture mode')
}

/** Connection settings for a cloud database. Neon has a public certificate, so its identity is checked too, not only encrypted. */
export function cloudOptions(url: string): { url: string; options: { prepare: false; ssl?: 'require' | 'verify-full' } } {
  const u = new URL(url)
  // postgres.js would pass this on to the server as a setting, which a connection pooler refuses.
  u.searchParams.delete('channel_binding')
  const local = ['localhost', '127.0.0.1'].includes(u.hostname)
  // A transaction pooler does not support prepared statements.
  return { url: u.toString(), options: { prepare: false, ...(u.hostname.endsWith('.neon.tech') ? { ssl: 'verify-full' } : local || u.searchParams.has('sslmode') ? {} : { ssl: 'require' }) } }
}

const migrationsFolder = () => path.join(process.cwd(), 'drizzle')

export async function openEmbedded(dir: string | null): Promise<{ db: Db; close: () => Promise<void> }> {
  const { PGlite } = await import('@electric-sql/pglite')
  const { drizzle } = await import('drizzle-orm/pglite')
  const { migrate } = await import('drizzle-orm/pglite/migrator')
  if (dir) backupBeforeMigration(dir)
  const client = dir ? new PGlite(dir) : new PGlite()
  const db = drizzle(client, { schema })
  await migrate(db, { migrationsFolder: migrationsFolder() })
  if (dir) writeFileSync(`${dir}.version`, latestMigration())
  await ensureDefaults(db as unknown as Db)
  return { db: db as unknown as Db, close: () => client.close() }
}

const latestMigration = () => readdirSync(migrationsFolder()).filter((f) => f.endsWith('.sql')).sort().at(-1) ?? ''

/** Copies the embedded database before new migrations touch it, keeping the five most recent copies. */
function backupBeforeMigration(dir: string) {
  mkdirSync(path.dirname(dir), { recursive: true })
  const marker = `${dir}.version`
  if (!existsSync(dir) || !existsSync(marker) || readFileSync(marker, 'utf8') === latestMigration()) return
  const root = path.join(path.dirname(dir), 'pre-migration')
  mkdirSync(root, { recursive: true })
  const name = path.basename(dir)
  cpSync(dir, path.join(root, `${name}-${new Date().toISOString().replace(/[:.]/g, '-')}`), { recursive: true })
  for (const old of readdirSync(root).filter((f) => f.startsWith(`${name}-`)).sort().slice(0, -5)) rmSync(path.join(root, old), { recursive: true })
}

async function open(): Promise<Db> {
  const mode = dataMode()
  if (process.env.DATABASE_URL) {
    const { default: postgres } = await import('postgres')
    const { drizzle } = await import('drizzle-orm/postgres-js')
    const { url, options } = cloudOptions(process.env.DATABASE_URL)
    // Idle connections are let go, so the database can go to sleep and does not use up its free hours.
    const db = drizzle(postgres(url, { ...options, max: 5, idle_timeout: 20, connect_timeout: 15 }), { schema }) as unknown as Db
    await assertKind(db, mode)
    return db
  }
  if (process.env.VERCEL) throw new Error('DATABASE_URL is required in the cloud')
  const { db } = await openEmbedded(process.env.DATA_DIR ?? path.join(process.cwd(), 'data', mode))
  await assertKind(db, mode)
  return db
}

const store = globalThis as unknown as { __wrkoutDb?: Promise<Db> }

export function getDb(): Promise<Db> {
  store.__wrkoutDb ??= open().catch((error) => {
    store.__wrkoutDb = undefined
    throw error
  })
  return store.__wrkoutDb
}
