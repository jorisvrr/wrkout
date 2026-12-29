/** Calendar dates are plain 'YYYY-MM-DD' strings. All arithmetic runs in UTC so a local timezone can never shift a day. */
export type Day = string

const utc = (d: Day) => new Date(`${d}T00:00:00Z`)
const iso = (d: Date) => d.toISOString().slice(0, 10)

export const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(utc(s).getTime()) && iso(utc(s)) === s
export const addDays = (d: Day, n: number): Day => { const x = utc(d); x.setUTCDate(x.getUTCDate() + n); return iso(x) }
export const diffDays = (a: Day, b: Day) => Math.round((utc(b).getTime() - utc(a).getTime()) / 86_400_000)
/** 0 = Monday … 6 = Sunday. */
export const weekday = (d: Day) => (utc(d).getUTCDay() + 6) % 7
export const startOfWeek = (d: Day) => addDays(d, -weekday(d))
export const startOfMonth = (d: Day) => `${d.slice(0, 7)}-01`
export const endOfMonth = (d: Day) => { const x = utc(startOfMonth(d)); x.setUTCMonth(x.getUTCMonth() + 1, 0); return iso(x) }
export const addMonths = (d: Day, n: number) => { const x = utc(startOfMonth(d)); x.setUTCMonth(x.getUTCMonth() + n); return iso(x) }
export const range = (from: Day, to: Day): Day[] => Array.from({ length: Math.max(0, diffDays(from, to) + 1) }, (_, i) => addDays(from, i))

const fmt = (opts: Intl.DateTimeFormatOptions) => { const f = new Intl.DateTimeFormat('en-GB', { ...opts, timeZone: 'UTC' }); return (d: Day) => f.format(utc(d)) }
export const formatDay = fmt({ weekday: 'long', day: 'numeric', month: 'long' })
export const formatShort = fmt({ weekday: 'short', day: 'numeric', month: 'short' })
export const formatDayMonth = fmt({ day: 'numeric', month: 'short' })
export const formatMonth = fmt({ month: 'long', year: 'numeric' })
export const formatMonthName = fmt({ month: 'long' })
export const formatFull = fmt({ day: 'numeric', month: 'short', year: 'numeric' })

export function localParts(at: Date, timeZone: string) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(at).map((x) => [x.type, x.value]))
  return { day: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour), minute: Number(p.minute), second: Number(p.second) }
}
export const today = (timeZone: string, now = new Date()): Day => localParts(now, timeZone).day

/** The instant a local calendar day begins, correct across daylight-saving changes. */
export function startOfDayInstant(d: Day, timeZone: string): Date {
  let t = utc(d).getTime()
  for (let i = 0; i < 3; i++) {
    const p = localParts(new Date(t), timeZone)
    const seen = Date.parse(`${p.day}T${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}:${String(p.second).padStart(2, '0')}Z`)
    const delta = utc(d).getTime() - seen
    if (delta === 0) break
    t += delta
  }
  return new Date(t)
}

export const isTimezone = (tz: string) => { try { new Intl.DateTimeFormat('en', { timeZone: tz }); return true } catch { return false } }

export function relativeDay(d: Day, now: Day, inline = false) {
  const n = diffDays(d, now)
  return n === 0 ? (inline ? 'today' : 'Today') : n === 1 ? (inline ? 'yesterday' : 'Yesterday') : n > 1 && n < 7 ? `${n} days ago` : formatDayMonth(d)
}
