import { route } from '@/server/http'
import { deleteMeasurements, disconnect } from '@/server/health/google'
import { healthDetails } from '@/server/health/sync'

export const GET = route(({ db }) => healthDetails(db))
/** Stops the import. With ?data=1 the imported measurements are deleted as well. */
export const DELETE = route(async ({ req, db }) => { await (req.nextUrl.searchParams.has('data') ? deleteMeasurements(db) : disconnect(db)); return { ok: true } })
