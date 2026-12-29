import { json, route } from '@/server/http'
import { exportAll } from '@/server/backup'

export const GET = route(async ({ db }) => {
  const dump = await exportAll(db)
  return json(dump, { headers: { 'Content-Disposition': `attachment; filename="wrkout-${dump.exportedAt.slice(0, 10)}.json"` } })
})
