import { route } from '@/server/http'

/** An open screen reports itself here, so reading for a while does not count as being away. */
export const POST = route(async ({ session }) => ({ lockAfterMin: session.lockAfterMin }))
