import { randomBytes, randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { openEmbedded, type Db } from '../../src/db/client'
import { ensureDefaults } from '../../src/db/defaults'
import * as schema from '../../src/db/schema'

process.env.HEALTH_TOKEN_KEY = randomBytes(32).toString('base64')
process.env.GOOGLE_CLIENT_ID = 'test-client'
process.env.GOOGLE_CLIENT_SECRET = 'test-secret'
delete process.env.SETUP_TOKEN
delete process.env.VERCEL

/** A fresh in-memory Postgres with the real migrations, also used by the route handlers under test. */
export async function freshDb(): Promise<Db> {
  const db = process.env.TEST_PG ? await realDb(process.env.TEST_PG) : (await openEmbedded(null)).db
  ;(globalThis as Record<string, unknown>).__wrkoutDb = Promise.resolve(db)
  return db
}
export function request(method: string, path: string, opts: { body?: unknown; cookie?: string; token?: string; origin?: string | null } = {}) {
  const headers = new Headers({ host: 'localhost:3200', 'content-type': 'application/json' })
  if (opts.origin !== null) headers.set('origin', opts.origin ?? 'http://localhost:3200')
  if (opts.cookie) headers.set('cookie', opts.cookie)
  if (opts.token) headers.set('authorization', `Bearer ${opts.token}`)
  return new NextRequest(`http://localhost:3200${path}`, { method, headers, ...(opts.body === undefined ? {} : { body: JSON.stringify(opts.body) }) })
}
export const args = <P>(params: P) => ({ params: Promise.resolve(params) })
export const uuid = randomUUID

/** The same tests on a real Postgres server, as in production: TEST_PG=postgres://user@localhost:5432 npm run test:db */
async function realDb(server: string): Promise<Db> {
  const { default: postgres } = await import('postgres'), { drizzle } = await import('drizzle-orm/postgres-js'), { migrate } = await import('drizzle-orm/postgres-js/migrator')
  const name = `wrkout_test_${randomUUID().replaceAll('-', '')}`, quiet = { onnotice: () => undefined }, admin = postgres(`${server}/postgres`, quiet)
  await admin.unsafe(`create database ${name}`); await admin.end()
  const db = drizzle(postgres(`${server}/${name}`, { ...quiet, prepare: false, max: 5 }), { schema })
  await migrate(db, { migrationsFolder: 'drizzle' })
  await ensureDefaults(db as unknown as Db)
  return db as unknown as Db
}
