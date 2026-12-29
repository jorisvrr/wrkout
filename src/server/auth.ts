import 'server-only'
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { and, eq, gt, isNull, sql } from 'drizzle-orm'
import type { NextRequest } from 'next/server'
import { loginAttempts, owner, sessions, settings } from '@/db/schema'
import type { Db } from '@/db/client'

export const COOKIE = 'wrkout_session'
/** Both slide: every use starts the period again, so a device in regular use never has to sign in twice. */
const DAYS = { web: 365, device: 365 }
const SCRYPT = { N: 2 ** 16, r: 8, p: 2, maxmem: 256 * 1024 * 1024 }
export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex')

const derive = (password: string, salt: Buffer) => new Promise<Buffer>((resolve, reject) =>
  scrypt(password.normalize('NFKC'), salt, 32, SCRYPT, (e, key) => (e ? reject(e) : resolve(key))))

export async function hashPassword(password: string) {
  const salt = randomBytes(16)
  return `scrypt$${salt.toString('base64')}$${(await derive(password, salt)).toString('base64')}`
}
export async function verifyPassword(password: string, stored: string) {
  const [, salt, hash] = stored.split('$')
  const expected = Buffer.from(hash!, 'base64')
  return timingSafeEqual(await derive(password, Buffer.from(salt!, 'base64')), expected)
}
export const safeEqual = (a: string, b: string) => timingSafeEqual(Buffer.from(sha256(a)), Buffer.from(sha256(b)))

export type Session = { id: string; kind: 'web' | 'device'; via: 'cookie' | 'bearer'; /** Signed in, but Face ID or the password is needed before any data is given out. */ locked: boolean; lockAfterMin: number | null }

export async function createSession(db: Db, kind: 'web' | 'device', name: string) {
  const token = randomBytes(32).toString('base64url')
  const expiresAt = new Date(Date.now() + DAYS[kind] * 86_400_000)
  const [row] = await db.insert(sessions).values({ tokenHash: sha256(token), kind, name, expiresAt }).returning({ id: sessions.id })
  return { token, expiresAt, id: row!.id }
}

export async function sessionFromToken(db: Db, token: string, via: Session['via']): Promise<Session | null> {
  const [row] = await db.select({ s: sessions, lockAfterMin: settings.lockAfterMin }).from(sessions).leftJoin(settings, eq(settings.id, 1))
    .where(and(eq(sessions.tokenHash, sha256(token)), isNull(sessions.revokedAt), gt(sessions.expiresAt, new Date())))
  const s = row?.s
  if (!s || (via === 'cookie') !== (s.kind === 'web')) return null
  // Sliding expiry, written at most once an hour.
  if (Date.now() - s.lastUsedAt.getTime() > 3_600_000) {
    await db.update(sessions).set({ lastUsedAt: new Date(), expiresAt: new Date(Date.now() + DAYS[s.kind] * 86_400_000) }).where(eq(sessions.id, s.id))
  }
  // The lock is for browsers. The iPhone app has its own Face ID setting, and its widgets have to work while it is locked.
  const lockAfterMin = s.kind === 'web' ? (row.lockAfterMin ?? null) : null
  const away = Date.now() - s.activeAt.getTime()
  const locked = lockAfterMin !== null && (s.lockedAt !== null || away > Math.max(lockAfterMin, OPEN_MIN) * 60_000)
  if (lockAfterMin !== null && !locked && away > 20_000) await db.update(sessions).set({ activeAt: new Date() }).where(and(eq(sessions.id, s.id), isNull(sessions.lockedAt)))
  return { id: s.id, kind: s.kind, via, locked, lockAfterMin }
}

/** An open screen reports itself every 45 seconds; without that for this long, "every time it opens" counts it as closed. */
const OPEN_MIN = 2
export const lock = (db: Db, id: string) => db.update(sessions).set({ lockedAt: new Date() }).where(eq(sessions.id, id))
export const unlock = (db: Db, id: string) => db.update(sessions).set({ lockedAt: null, activeAt: new Date() }).where(eq(sessions.id, id))

export async function authenticate(db: Db, req: NextRequest): Promise<Session | null> {
  const header = req.headers.get('authorization')
  if (header?.startsWith('Bearer ')) return sessionFromToken(db, header.slice(7), 'bearer')
  const cookie = req.cookies.get(COOKIE)?.value
  return cookie ? sessionFromToken(db, cookie, 'cookie') : null
}

export function cookieOptions(req: NextRequest, expires: Date) {
  const https = (req.headers.get('x-forwarded-proto') ?? req.nextUrl.protocol).startsWith('https')
  return { httpOnly: true, sameSite: 'lax' as const, path: '/', secure: https, expires }
}

/** Enough to recognise a device in the list. Nothing is made of it beyond the name. */
export function browserName(req: NextRequest) {
  const ua = req.headers.get('user-agent') ?? ''
  const device = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Macintosh/.test(ua) ? 'Mac' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : ''
  const app = /Edg\//.test(ua) ? 'Edge' : /CriOS|Chrome\//.test(ua) ? 'Chrome' : /FxiOS|Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : /iPhone|iPad/.test(ua) ? 'Home Screen app' : 'Web browser'
  return device ? `${app} on ${device}` : app
}

export const hasOwner = async (db: Db) => (await db.select({ id: owner.id }).from(owner)).length > 0

const WINDOW_MS = 15 * 60_000
const MAX_FAILURES = 8
export const clientKey = (req: NextRequest) => sha256(req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'local')

/** Counts the attempt before the password is checked, so parallel guesses cannot slip past the limit. */
export async function takeLoginAttempt(db: Db, key: string): Promise<boolean> {
  const cutoff = new Date(Date.now() - WINDOW_MS).toISOString()
  const [row] = await db.insert(loginAttempts).values({ key, failures: 1 }).onConflictDoUpdate({
    target: loginAttempts.key,
    set: {
      failures: sql`case when ${loginAttempts.windowStart} < ${cutoff}::timestamptz then 1 else ${loginAttempts.failures} + 1 end`,
      windowStart: sql`case when ${loginAttempts.windowStart} < ${cutoff}::timestamptz then now() else ${loginAttempts.windowStart} end`,
    },
  }).returning({ failures: loginAttempts.failures })
  return row!.failures <= MAX_FAILURES
}
export const clearLoginAttempts = (db: Db, key: string) => db.delete(loginAttempts).where(eq(loginAttempts.key, key))
