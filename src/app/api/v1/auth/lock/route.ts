import { lock } from '@/server/auth'
import { route } from '@/server/http'

/** Sent when the app goes to the background and the owner chose to confirm it every time. */
export const POST = route(async ({ db, session }) => { if (session.lockAfterMin !== null) await lock(db, session.id); return { ok: true } }, { whileLocked: true })
