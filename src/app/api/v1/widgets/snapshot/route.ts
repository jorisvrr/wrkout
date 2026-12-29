import { after } from 'next/server'
import { route } from '@/server/http'
import { syncHealth } from '@/server/health/sync'
import { widgetSnapshot } from '@/server/today'

/**
 * With `?sync=1` new measurements are fetched from Google first, when the last import is over 15 minutes old, and with
 * `?sync=now`, from the refresh button, when it is over a minute old. A widget only
 * gets a few seconds, so it waits at most four; a longer import finishes after the answer and is in the next one.
 */
export const GET = route(async ({ req, db }) => {
  const wanted = req.nextUrl.searchParams.get('sync')
  if (wanted) {
    const sync = syncHealth(db, { ifOlderThanMin: wanted === 'now' ? 1 : 15 }).catch((error) => console.error('health sync for widgets', error))
    after(() => sync)
    await Promise.race([sync, new Promise((r) => setTimeout(r, 4000))])
  }
  return widgetSnapshot(db)
})
