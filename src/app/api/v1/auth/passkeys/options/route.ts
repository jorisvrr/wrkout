import { route } from '@/server/http'
import { registrationOptions } from '@/server/passkeys'

export const POST = route(({ req, db }) => registrationOptions(db, req))
