import { route } from '@/server/http'
import { syncHealth } from '@/server/health/sync'
export const maxDuration = 300
/** ?auto=1 comes from opening the app and only syncs when the last one is older than 15 minutes. */
export const POST = route(({ req, db }) => syncHealth(db, req.nextUrl.searchParams.has('auto') ? { ifOlderThanMin: 15 } : {}))
