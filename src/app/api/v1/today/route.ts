import { route } from '@/server/http'
import { todayView } from '@/server/today'
export const GET = route(({ db }) => todayView(db))
