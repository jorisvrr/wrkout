import { randomBytes, randomUUID } from 'node:crypto'
import { NextRequest } from 'next/server'
import { openEmbedded, type Db } from '../../src/db/client'

process.env.HEALTH_TOKEN_KEY = randomBytes(32).toString('base64')
process.env.GOOGLE_CLIENT_ID = 'test-client'
process.env.GOOGLE_CLIENT_SECRET = 'test-secret'
delete process.env.SETUP_TOKEN
delete process.env.VERCEL

/** A fresh in-memory Postgres with the real migrations, also used by the route handlers under test. */
export async function freshDb(): Promise<Db> {
  const { db } = await openEmbedded(null)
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
