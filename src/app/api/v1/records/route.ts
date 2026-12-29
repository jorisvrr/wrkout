import { route } from '@/server/http'
import { records } from '@/server/training'
export const GET = route(async ({ db }) => (await records(db)).best)
