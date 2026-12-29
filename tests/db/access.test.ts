import assert from 'node:assert/strict'
import test from 'node:test'
import { eq } from 'drizzle-orm'
import * as setup from '../../src/app/api/v1/auth/setup/route'
import * as login from '../../src/app/api/v1/auth/login/route'
import * as lockRoute from '../../src/app/api/v1/auth/lock/route'
import * as unlockRoute from '../../src/app/api/v1/auth/unlock/route'
import * as passkey from '../../src/app/api/v1/auth/passkey/route'
import * as options from '../../src/app/api/v1/auth/passkey/options/route'
import * as passkeyRow from '../../src/app/api/v1/auth/passkeys/[id]/route'
import * as passkeysRoute from '../../src/app/api/v1/auth/passkeys/route'
import * as settingsRoute from '../../src/app/api/v1/settings/route'
import * as exportRoute from '../../src/app/api/v1/export/route'
import * as todayRoute from '../../src/app/api/v1/today/route'
import * as snapshot from '../../src/app/api/v1/widgets/snapshot/route'
import { assertKind, cloudOptions, dataMode } from '../../src/db/client'
import { authChallenges, passkeys, sessions, settings } from '../../src/db/schema'
import { exportAll, restoreAll } from '../../src/server/backup'
import { args, freshDb, request, uuid } from './helpers'

const PASSWORD = 'correct horse battery', none = args({} as Record<string, never>)
const cookieOf = (r: Response) => r.headers.get('set-cookie')!.split(';')[0]!

test('the lock: only with Face ID, enforced by the server, by time and on request, and never for the widgets', async () => {
  const db = await freshDb()
  const cookie = cookieOf(await setup.POST(request('POST', '/', { body: { password: PASSWORD } })))
  const token = (await (await login.POST(request('POST', '/', { origin: null, body: { password: PASSWORD, device: 'iPhone' } }))).json()).token as string
  const set = async (lockAfterMin: number | null) => (await settingsRoute.PATCH(request('PATCH', '/', { cookie, body: { lockAfterMin } }), none)).status
  const read = async () => (await todayRoute.GET(request('GET', '/', { cookie }), none)).status
  const away = (min: number) => db.update(sessions).set({ activeAt: new Date(Date.now() - min * 60_000) }).where(eq(sessions.kind, 'web'))
  assert.equal(await set(15), 409, 'a lock without Face ID would mean typing the password all the time')
  const id = uuid(); await db.insert(passkeys).values({ id, credentialId: 'c', publicKey: 'AA', name: 'iPhone' })
  assert.equal(await set(7), 400)
  assert.equal(await set(15), 200)

  await away(14); assert.equal(await read(), 200)
  await away(14); assert.equal(await read(), 200, 'being used starts the period again')
  await away(16); assert.equal(await read(), 423)
  assert.equal((await exportRoute.GET(request('GET', '/', { cookie }), none)).status, 423, 'nothing at all is given out')
  assert.equal(await set(null), 423, 'the lock cannot be switched off from outside')
  assert.equal((await passkeysRoute.GET(request('GET', '/', { cookie }), none)).status, 423)
  assert.equal((await snapshot.GET(request('GET', '/', { token }), none)).status, 200)

  const open = (password: string) => unlockRoute.POST(request('POST', '/', { cookie, body: { password } }), none)
  assert.equal((await open('wrong')).status, 403); assert.equal(await read(), 423)
  assert.equal((await open(PASSWORD)).status, 200); assert.equal(await read(), 200)

  await set(0); assert.equal(await read(), 200)
  await lockRoute.POST(request('POST', '/', { cookie }), none)
  assert.equal(await read(), 423, 'locked on purpose does not wait for a time')
  await open(PASSWORD); await away(3)
  assert.equal(await read(), 423, 'a phone that lost its connection before it could lock is closed too')
  await open(PASSWORD)
  await passkeyRow.DELETE(request('DELETE', '/', { cookie }), args({ id }))
  assert.equal((await db.select().from(settings))[0]!.lockAfterMin, null)
  await away(9999); assert.equal(await read(), 200, 'without a lock this device simply stays signed in')
})

test('passkeys: unknown keys and used-up questions are refused, and strangers learn nothing about them', async () => {
  const db = await freshDb()
  const cookie = cookieOf(await setup.POST(request('POST', '/', { body: { password: PASSWORD } })))
  await db.insert(passkeys).values({ credentialId: 'c2VjcmV0', publicKey: 'AA', name: 'iPhone' })
  const ask = async (o = {}) => (await options.POST(request('POST', '/', o))).json()
  assert.deepEqual((await ask()).allowCredentials ?? [], [])
  assert.equal((await ask({ cookie })).allowCredentials[0].id, 'c2VjcmV0')
  assert.equal((await options.POST(request('POST', '/', { origin: 'https://evil.example' }))).status, 403)
  for (const body of [null, {}, { id: 'unknown' }, { id: 'c2VjcmV0', rawId: 'c2VjcmV0', type: 'public-key', response: {} }]) assert.equal((await passkey.POST(request('POST', '/', { body }))).status, 401)
  await db.update(authChallenges).set({ expiresAt: new Date(0) }); await ask()
  assert.equal((await db.select().from(authChallenges)).length, 1, 'old questions are cleaned up')
})

test('invented and personal data are never opened as each other', async () => {
  const db = await freshDb()
  await assertKind(db, 'personal')
  await assert.rejects(assertKind(db, 'fixtures'), /personal data/)
  const personal = await exportAll(db)
  await db.update(settings).set({ fixtures: true })
  await assertKind(db, 'fixtures')
  await assert.rejects(assertKind(db, 'personal'), /fixture data/)
  await assert.rejects(restoreAll(db, personal as never), /fixture data/)
  const env = { ...process.env }
  try {
    process.env.APP_DATA = 'fixtures'; assert.equal(dataMode(), 'fixtures')
    process.env.VERCEL_ENV = 'production'; assert.equal(dataMode(), 'personal', 'production ignores the fixture switch')
    delete process.env.APP_DATA; process.env.VERCEL_ENV = 'preview'; assert.equal(dataMode(), 'fixtures', 'a preview never shows personal data')
  } finally { process.env = env }
})

test('cloud addresses: identity checked at Neon, no setting a pooler would refuse', () => {
  const neon = cloudOptions('postgresql://u:p@ep-x-pooler.eu-central-1.aws.neon.tech/db?sslmode=require&channel_binding=require')
  assert.equal(neon.options.ssl, 'verify-full'); assert.ok(!neon.url.includes('channel_binding'))
  assert.equal(cloudOptions('postgresql://u:p@db.example.com/x').options.ssl, 'require')
  assert.equal(cloudOptions('postgresql://u:p@localhost:5433/x').options.ssl, undefined)
})
