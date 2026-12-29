import type { RegistrationResponseJSON } from '@simplewebauthn/server'
import { browserName } from '@/server/auth'
import { route } from '@/server/http'
import { listPasskeys, register } from '@/server/passkeys'

export const GET = route(({ db }) => listPasskeys(db))
export const POST = route(async ({ req, db }) => register(db, req, (await req.json().catch(() => null)) as RegistrationResponseJSON, browserName(req).replace(/^.* on /, '')))
