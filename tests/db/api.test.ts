import assert from 'node:assert/strict'
import test from 'node:test'
import * as setup from '../../src/app/api/v1/auth/setup/route'
import * as login from '../../src/app/api/v1/auth/login/route'
import * as logout from '../../src/app/api/v1/auth/logout/route'
import * as todayRoute from '../../src/app/api/v1/today/route'
import * as water from '../../src/app/api/v1/water/route'
import * as snapshot from '../../src/app/api/v1/widgets/snapshot/route'
import * as history from '../../src/app/api/v1/history/route'
import * as cron from '../../src/app/api/cron/sync/route'
import { args, freshDb, request, uuid } from './helpers'

const PASSWORD = 'correct horse battery'
const none = args({} as Record<string, never>)
const cookieOf = (r: Response) => r.headers.get('set-cookie')!.split(';')[0]!

test('everything needs a session; setup works once', async () => {
  await freshDb()
  assert.equal((await todayRoute.GET(request('GET', '/api/v1/today'), none)).status, 401)
  assert.equal((await setup.POST(request('POST', '/', { body: { password: 'short' } }))).status, 400)
  const res = await setup.POST(request('POST', '/', { body: { password: PASSWORD } }))
  assert.equal(res.status, 200)
  assert.match(res.headers.get('set-cookie')!, /HttpOnly/i)
  assert.equal((await setup.POST(request('POST', '/', { body: { password: 'another password' } }))).status, 409)
  const view = await todayRoute.GET(request('GET', '/', { cookie: cookieOf(res) }), none)
  assert.equal(view.status, 200)
  assert.equal(view.headers.get('cache-control'), 'no-store')
  const v = await view.json()
  assert.equal(v.steps.value, null, 'no data is null, never zero')
  assert.equal(v.scores.recovery.status, 'unavailable')

  await logout.POST(request('POST', '/', { cookie: cookieOf(res) }), none)
  assert.equal((await todayRoute.GET(request('GET', '/', { cookie: cookieOf(res) }), none)).status, 401)
})

test('a public deployment needs the setup code', async () => {
  await freshDb()
  process.env.SETUP_TOKEN = 'code-123'
  try {
    assert.equal((await setup.POST(request('POST', '/', { body: { password: PASSWORD, setupToken: 'wrong' } }))).status, 403)
    assert.equal((await setup.POST(request('POST', '/', { body: { password: PASSWORD, setupToken: 'code-123' } }))).status, 200)
  } finally { delete process.env.SETUP_TOKEN }
})

test('cross-site writes are blocked, guesses are limited, devices use their own token', async () => {
  await freshDb()
  const cookie = cookieOf(await setup.POST(request('POST', '/', { body: { password: PASSWORD } })))
  const drink = { id: uuid(), amountMl: 250 }
  for (const origin of ['https://evil.example', null]) assert.equal((await water.POST(request('POST', '/', { cookie, origin, body: drink }), none)).status, 403)
  assert.equal((await water.POST(request('POST', '/', { cookie, body: drink }), none)).status, 201)

  const device = await (await login.POST(request('POST', '/', { origin: null, body: { password: PASSWORD, device: 'iPhone 16' } }))).json()
  const res = await water.POST(request('POST', '/', { token: device.token, origin: null, body: { id: uuid(), amountMl: 500, source: 'widget' } }), none)
  assert.equal((await res.json()).totalMl, 750, 'widget and web share one total')
  const snap = await (await snapshot.GET(request('GET', '/', { token: device.token }), none)).json()
  assert.equal(snap.water.totalMl, 750); assert.equal(snap.schema, 1)
  assert.equal((await todayRoute.GET(request('GET', '/', { cookie: `wrkout_session=${device.token}` }), none)).status, 401, 'a device token is not a browser session')

  const codes: number[] = []
  for (let i = 0; i < 9; i++) codes.push((await login.POST(request('POST', '/', { body: { password: 'nope' } }))).status)
  assert.deepEqual([codes[0], codes.at(-1)], [401, 429])
})

test('the scheduler endpoint is closed without its secret', async () => {
  await freshDb()
  delete process.env.CRON_SECRET
  assert.equal((await cron.GET(request('GET', '/', { token: 'undefined' }))).status, 401)
  process.env.CRON_SECRET = 's3cret'
  assert.equal((await cron.GET(request('GET', '/', { token: 'guess' }))).status, 401)
  assert.equal((await cron.GET(request('GET', '/', { token: 's3cret' }))).status, 200)
})

test('history: one value per day, gaps stay empty, today is left out of the average', async () => {
  await freshDb()
  const cookie = cookieOf(await setup.POST(request('POST', '/', { body: { password: PASSWORD } })))
  const get = (q: string) => history.GET(request('GET', `/api/v1/history?${q}`, { cookie }), none)
  const add = (amountMl: number, localDate?: string) => water.POST(request('POST', '/', { cookie, body: { id: uuid(), amountMl, localDate } }), none)
  const { today: now, days } = await (await get('metric=water&days=7')).json()
  assert.equal(days.length, 7); assert.equal(days.at(-1).day, now)
  assert.ok(days.every((d: { value: null }) => d.value === null), 'nothing logged is null, never zero')
  await add(500, days[4].day); await add(250, days[4].day); await add(1250, days[5].day); await add(9 * 100)
  const v = await (await get('metric=water&days=7')).json()
  assert.deepEqual(v.days.map((d: { value: number | null }) => d.value), [null, null, null, null, 750, 1250, 900])
  assert.equal(v.average, 1000); assert.equal(v.counted, 2)
  assert.equal((await get('metric=weight&days=7')).status, 400)
  assert.equal((await get('metric=steps&days=400')).status, 400)
  assert.equal((await history.GET(request('GET', '/api/v1/history?metric=steps&days=7'), none)).status, 401)
})
