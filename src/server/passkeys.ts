import 'server-only'
import { generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse, type AuthenticationResponseJSON, type RegistrationResponseJSON } from '@simplewebauthn/server'
import { and, count, eq, gt, lt } from 'drizzle-orm'
import type { NextRequest } from 'next/server'
import type { Db } from '@/db/client'
import { authChallenges, passkeys, settings } from '@/db/schema'
import { HttpError } from './http'

const TTL_MS = 5 * 60_000
/** A passkey belongs to one hostname. The browser refuses to use it anywhere else, which is what makes it safe against copies of this site. */
function site(req: NextRequest) {
  const host = req.headers.get('host') ?? 'localhost'
  const https = (req.headers.get('x-forwarded-proto') ?? req.nextUrl.protocol).startsWith('https')
  return { rpID: host.replace(/:\d+$/, ''), origin: `${https ? 'https' : 'http'}://${host}` }
}
type Transport = NonNullable<Parameters<typeof generateRegistrationOptions>[0]['excludeCredentials']>[number]['transports']
const known = (rows: { credentialId: string; transports: string[] }[]) => rows.map((p) => ({ id: p.credentialId, transports: p.transports as Transport }))

async function remember(db: Db, challenge: string, purpose: 'register' | 'sign_in') {
  await db.delete(authChallenges).where(lt(authChallenges.expiresAt, new Date()))
  const [n] = await db.select({ n: count() }).from(authChallenges)
  if (n!.n > 200) throw new HttpError(429, 'rate_limited', 'Too many attempts. Try again in a few minutes.')
  await db.insert(authChallenges).values({ challenge, purpose, expiresAt: new Date(Date.now() + TTL_MS) })
}
/** True once per challenge: it is deleted by the same statement that finds it. */
const take = (db: Db, purpose: 'register' | 'sign_in') => async (challenge: string) =>
  (await db.delete(authChallenges).where(and(eq(authChallenges.challenge, challenge), eq(authChallenges.purpose, purpose), gt(authChallenges.expiresAt, new Date()))).returning({ c: authChallenges.challenge })).length === 1

export async function registrationOptions(db: Db, req: NextRequest) {
  const rows = await db.select().from(passkeys)
  const options = await generateRegistrationOptions({
    rpName: 'WRKOUT', rpID: site(req).rpID, userName: 'owner', userDisplayName: 'WRKOUT', userID: new TextEncoder().encode('wrkout-owner'),
    attestationType: 'none', excludeCredentials: known(rows),
    authenticatorSelection: { residentKey: 'required', userVerification: 'required', authenticatorAttachment: 'platform' },
  })
  await remember(db, options.challenge, 'register')
  return options
}

export async function register(db: Db, req: NextRequest, response: RegistrationResponseJSON, name: string) {
  const { rpID, origin } = site(req)
  const v = await verifyRegistrationResponse({ response, expectedChallenge: take(db, 'register'), expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true }).catch(() => null)
  if (!v?.verified || !v.registrationInfo) throw new HttpError(400, 'passkey', 'Face ID could not be set up. Try again.')
  const c = v.registrationInfo.credential
  const [row] = await db.insert(passkeys).values({ credentialId: c.id, publicKey: Buffer.from(c.publicKey).toString('base64url'), counter: c.counter, transports: c.transports ?? [], name }).onConflictDoNothing().returning({ id: passkeys.id })
  if (!row) throw new HttpError(409, 'passkey_exists', 'This device is already set up')
  return row
}

/** `list` names the owner's passkeys, so iOS goes straight to Face ID. Only a browser that is already signed in gets to see them. */
export async function signInOptions(db: Db, req: NextRequest, list: boolean) {
  const rows = list ? await db.select().from(passkeys) : []
  const options = await generateAuthenticationOptions({ rpID: site(req).rpID, userVerification: 'required', allowCredentials: known(rows) })
  await remember(db, options.challenge, 'sign_in')
  return options
}

export async function verifyPasskey(db: Db, req: NextRequest, response: AuthenticationResponseJSON) {
  const { rpID, origin } = site(req)
  const [p] = await db.select().from(passkeys).where(eq(passkeys.credentialId, String(response?.id ?? '')))
  const v = p && await verifyAuthenticationResponse({
    response, expectedChallenge: take(db, 'sign_in'), expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true,
    credential: { id: p.credentialId, publicKey: new Uint8Array(Buffer.from(p.publicKey, 'base64url')), counter: p.counter, transports: p.transports as Transport },
  }).catch(() => null)
  if (!v || !v.verified) throw new HttpError(401, 'passkey', 'Face ID was not accepted. Try again or use your password.')
  await db.update(passkeys).set({ counter: v.authenticationInfo.newCounter, lastUsedAt: new Date() }).where(eq(passkeys.id, p.id))
}

export const listPasskeys = (db: Db) => db.select({ id: passkeys.id, name: passkeys.name, createdAt: passkeys.createdAt, lastUsedAt: passkeys.lastUsedAt }).from(passkeys).orderBy(passkeys.createdAt)
export const hasPasskey = async (db: Db) => (await db.select({ id: passkeys.id }).from(passkeys).limit(1)).length > 0

/** Without a passkey left, a lock would mean typing the password every time, so it is switched off together with the last one. */
export async function removePasskey(db: Db, id: string) {
  await db.transaction(async (tx) => {
    await tx.delete(passkeys).where(eq(passkeys.id, id))
    if ((await tx.select({ id: passkeys.id }).from(passkeys).limit(1)).length === 0) await tx.update(settings).set({ lockAfterMin: null }).where(eq(settings.id, 1))
  })
}
