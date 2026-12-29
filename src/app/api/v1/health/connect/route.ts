import { route } from '@/server/http'
import { authorizationUrl } from '@/server/health/google'
export const POST = route(async ({ db }) => ({ url: await authorizationUrl(db) }))
