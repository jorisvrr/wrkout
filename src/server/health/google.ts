import 'server-only'
import { createHash, randomBytes } from 'node:crypto'
import { and, eq, gt, lt } from 'drizzle-orm'
import { healthConnection, healthDaily, healthHeartDay, healthHourly, healthSyncState, oauthStates, sleepSessions } from '@/db/schema'
import { dataMode, type Db } from '@/db/client'
import { sha256 } from '../auth'
import { HttpError } from '../http'
import { open, seal } from './crypto'

export const PROVIDER = 'google_health'
const API = 'https://health.googleapis.com/v4/users/me'
const SCOPE = 'https://www.googleapis.com/auth/googlehealth.'
export const SCOPES = {
  activity: `${SCOPE}activity_and_fitness.readonly`,
  vitals: `${SCOPE}health_metrics_and_measurements.readonly`,
  sleep: `${SCOPE}sleep.readonly`,
}
/** Optional: the tracker's name, battery and when the phone last read it. Everything else works without it. */
export const DEVICE_SCOPE = `${SCOPE}settings.readonly`

function client() {
  // Real measurements never go into a database with invented data, whatever keys this server happens to have.
  if (dataMode() === 'fixtures') throw new HttpError(409, 'fixtures', 'This server shows fixture data and does not connect to Google Health')
  const id = process.env.GOOGLE_CLIENT_ID, secret = process.env.GOOGLE_CLIENT_SECRET
  if (!id || !secret || !process.env.HEALTH_TOKEN_KEY) throw new HttpError(503, 'not_configured', 'Google Health is not set up on this server yet')
  return { id, secret }
}
/**
 * The public address. On Vercel the production domain is known, so APP_URL is only needed for a domain of your own.
 * Only the origin counts: an address copied from the browser may end in a path or in #/login, and Google refuses that.
 */
export function appUrl() {
  const set = (process.env.APP_URL || process.env.VERCEL_PROJECT_PRODUCTION_URL || 'http://localhost:3200').trim()
  return new URL(set.includes('://') ? set : `https://${set}`).origin
}
export const redirectUri = () => `${appUrl()}/api/v1/health/callback`

/* ── OAuth ──────────────────────────────────────────────────────── */

export async function authorizationUrl(db: Db) {
  const { id } = client()
  const state = randomBytes(24).toString('base64url'), verifier = randomBytes(48).toString('base64url')
  await db.delete(oauthStates).where(lt(oauthStates.expiresAt, new Date()))
  await db.insert(oauthStates).values({ stateHash: sha256(state), verifierEnc: seal(verifier, 'verifier'), expiresAt: new Date(Date.now() + 10 * 60_000) })
  const q = new URLSearchParams({
    client_id: id, redirect_uri: redirectUri(), response_type: 'code', scope: [...Object.values(SCOPES), DEVICE_SCOPE].join(' '), state,
    access_type: 'offline', prompt: 'consent', // consent guarantees a refresh token on reconnect
    code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256',
  })
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`
}

type TokenResponse = { access_token: string; expires_in: number; refresh_token?: string; scope?: string }

async function tokenRequest(params: Record<string, string>): Promise<TokenResponse> {
  const { id, secret } = client()
  const res = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', body: new URLSearchParams({ client_id: id, client_secret: secret, ...params }), signal: AbortSignal.timeout(15_000) })
  const data = (await res.json().catch(() => ({}))) as TokenResponse & { error?: string }
  if (!res.ok) throw new HttpError(data.error === 'invalid_grant' ? 401 : 502, data.error ?? 'token_error', 'Google did not accept the connection')
  return data
}

export async function completeAuthorization(db: Db, state: string, code: string) {
  // Single use: the state row is removed as it is read.
  const [saved] = await db.delete(oauthStates).where(and(eq(oauthStates.stateHash, sha256(state)), gt(oauthStates.expiresAt, new Date()))).returning()
  if (!saved) throw new HttpError(400, 'invalid_state', 'This connection attempt has expired')
  const t = await tokenRequest({ grant_type: 'authorization_code', code, code_verifier: open(saved.verifierEnc, 'verifier'), redirect_uri: redirectUri() })
  if (!t.refresh_token) throw new HttpError(502, 'no_refresh_token', 'Google did not return a refresh token')
  const scopes = (t.scope ?? '').split(' ').filter((s) => s.startsWith(SCOPE))
  if (!Object.values(SCOPES).some((s) => scopes.includes(s))) throw new HttpError(400, 'no_scopes', 'No health permissions were granted')
  const row = {
    status: 'connected' as const, accessTokenEnc: seal(t.access_token, 'access'), refreshTokenEnc: seal(t.refresh_token, 'refresh'),
    accessExpiresAt: new Date(Date.now() + t.expires_in * 1000), scopes, connectedAt: new Date(), lastError: null, syncStartedAt: null,
  }
  await db.insert(healthConnection).values({ provider: PROVIDER, ...row }).onConflictDoUpdate({ target: healthConnection.provider, set: row })
}

/** Removes the tokens here and at Google. Imported history stays. */
export async function disconnect(db: Db) {
  const [c] = await db.select().from(healthConnection).where(eq(healthConnection.provider, PROVIDER))
  if (!c) return
  await db.update(healthConnection).set({ status: 'disconnected', accessTokenEnc: null, refreshTokenEnc: null, accessExpiresAt: null, scopes: [], lastError: null }).where(eq(healthConnection.provider, PROVIDER))
  if (c.refreshTokenEnc) await fetch('https://oauth2.googleapis.com/revoke', { method: 'POST', body: new URLSearchParams({ token: open(c.refreshTokenEnc, 'refresh') }), signal: AbortSignal.timeout(10_000) }).catch(() => undefined)
}

/** Disconnects and removes everything that came from Google. Workouts, plans and water are the owner's own and stay. */
export async function deleteMeasurements(db: Db) {
  await disconnect(db)
  await db.transaction(async (tx) => {
    for (const t of [healthDaily, healthHourly, healthHeartDay, sleepSessions, healthSyncState, healthConnection]) await tx.delete(t)
  })
}

export async function accessToken(db: Db): Promise<string> {
  const [c] = await db.select().from(healthConnection).where(eq(healthConnection.provider, PROVIDER))
  if (!c?.refreshTokenEnc || c.status !== 'connected') throw new HttpError(409, 'not_connected', 'Google Health is not connected')
  if (c.accessTokenEnc && c.accessExpiresAt && c.accessExpiresAt.getTime() > Date.now() + 120_000) return open(c.accessTokenEnc, 'access')
  try {
    const t = await tokenRequest({ grant_type: 'refresh_token', refresh_token: open(c.refreshTokenEnc, 'refresh') })
    await db.update(healthConnection).set({
      accessTokenEnc: seal(t.access_token, 'access'), accessExpiresAt: new Date(Date.now() + t.expires_in * 1000),
      ...(t.refresh_token ? { refreshTokenEnc: seal(t.refresh_token, 'refresh') } : {}),
    }).where(eq(healthConnection.provider, PROVIDER))
    return t.access_token
  } catch (error) {
    if (error instanceof HttpError && error.code === 'invalid_grant') {
      await db.update(healthConnection).set({ status: 'needs_reconnect', lastError: 'Google ended the connection' }).where(eq(healthConnection.provider, PROVIDER))
      throw new HttpError(409, 'needs_reconnect', 'Google ended the connection. Reconnect in Settings.')
    }
    throw error
  }
}

/* ── REST client ────────────────────────────────────────────────── */

export type DataSource = { platform?: string; recordingMethod?: string; device?: { manufacturer?: string; displayName?: string; formFactor?: string }; application?: { packageName?: string } }
export type PairedDevice = { deviceVersion?: string; batteryLevel?: number; lastSyncTime?: string; deviceType?: string }

export class GoogleApiError extends Error { constructor(public status: number, message: string) { super(message) } }
const RETRY = new Set([429, 503, 504])
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

export function healthClient(token: string, retryBaseMs = 500) {
  async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      const res = await fetch(`${API}${path}`, { ...init, headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(20_000) })
      if (res.ok) return (await res.json()) as T
      if (!RETRY.has(res.status) || attempt >= 4) {
        const e = (await res.json().catch(() => null)) as { error?: { message?: string } } | null
        throw new GoogleApiError(res.status, e?.error?.message ?? `Google Health answered ${res.status}`)
      }
      await wait(retryBaseMs * 2 ** attempt * (0.5 + Math.random()))
    }
  }
  async function paged<T>(fetchPage: (token?: string) => Promise<{ items: T[]; next?: string }>) {
    const all: T[] = []
    let next: string | undefined
    do { const page = await fetchPage(next); all.push(...page.items); next = page.next || undefined } while (next)
    return all
  }
  return {
    /** The latest records of one type with the device or app that made them. */
    sources: async (type: string, filter: string) => (await call<{ dataPoints?: { dataSource?: DataSource }[] }>(`/dataTypes/${type}/dataPoints?${new URLSearchParams({ filter, pageSize: '25' })}`)).dataPoints?.flatMap((p) => (p.dataSource ? [p.dataSource] : [])) ?? [],
    devices: async () => (await call<{ pairedDevices?: PairedDevice[] }>('/pairedDevices')).pairedDevices ?? [],
    /** `reconcile` merges overlapping records from several devices, so one night never arrives twice. */
    reconcile: <T>(type: string, filter: string) => paged<T>(async (pageToken) => {
      const q = new URLSearchParams({ filter, ...(pageToken ? { pageToken } : {}) })
      const r = await call<{ dataPoints?: T[]; nextPageToken?: string }>(`/dataTypes/${type}/dataPoints:reconcile?${q}`)
      return { items: r.dataPoints ?? [], next: r.nextPageToken }
    }),
    dailyRollUp: <T>(type: string, start: object, end: object) => paged<T>(async (pageToken) => {
      const r = await call<{ rollupDataPoints?: T[]; nextPageToken?: string }>(`/dataTypes/${type}/dataPoints:dailyRollUp`, { method: 'POST', body: JSON.stringify({ range: { start, end }, windowSizeDays: 1, ...(pageToken ? { pageToken } : {}) }) })
      return { items: r.rollupDataPoints ?? [], next: r.nextPageToken }
    }),
    rollUp: <T>(type: string, startTime: Date, endTime: Date, windowSeconds: number) => paged<T>(async (pageToken) => {
      const r = await call<{ rollupDataPoints?: T[]; nextPageToken?: string }>(`/dataTypes/${type}/dataPoints:rollUp`, { method: 'POST', body: JSON.stringify({ range: { startTime: startTime.toISOString(), endTime: endTime.toISOString() }, windowSize: `${windowSeconds}s`, pageSize: 10_000, ...(pageToken ? { pageToken } : {}) }) })
      return { items: r.rollupDataPoints ?? [], next: r.nextPageToken }
    }),
  }
}
export type HealthClient = ReturnType<typeof healthClient>
