import { lockStore } from './lock'

export class ApiError extends Error { constructor(public status: number, public code: string, message: string) { super(message) } }

export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  let res: Response
  try {
    res = await fetch(`/api/v1${path}`, { method: init.method ?? 'GET', ...(init.body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(init.body) }) })
  } catch { throw new ApiError(0, 'offline', 'No connection. Check your network and try again.') }
  const data = await res.json().catch(() => null)
  if (res.ok) return data as T
  if (res.status === 423) lockStore.lock()
  if (res.status === 401 && !path.startsWith('/auth/')) location.assign('/login')
  throw new ApiError(res.status, data?.error?.code ?? 'internal', data?.error?.message ?? 'Something went wrong. Try again.')
}

/** crypto.randomUUID only exists on https and localhost. An iPhone on http://192.168.x.x needs this. */
export function newId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const b = crypto.getRandomValues(new Uint8Array(16))
  b[6] = (b[6]! & 0x0f) | 0x40; b[8] = (b[8]! & 0x3f) | 0x80
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}
export const int = (n: number) => Math.round(n).toLocaleString('en-GB')
export const kg = (n: number) => `${Number(n.toFixed(2))}`
export const litres = (ml: number) => (ml / 1000).toLocaleString('en-GB', { minimumFractionDigits: ml % 100 ? 2 : 1, maximumFractionDigits: 2 })
export const clock = (min: number) => `${Math.floor(min / 60)}:${String(Math.round(min % 60)).padStart(2, '0')}`
export const minutes = (min: number) => (min < 60 ? `${min} min` : min % 60 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${min / 60} h`)
export const km = (m: number) => `${(m / 1000).toLocaleString('en-GB', { maximumFractionDigits: 2 })} km`
export function ago(iso: string) {
  const min = Math.floor((Date.now() - Date.parse(iso)) / 60_000)
  return min < 1 ? 'just now' : min < 60 ? `${min} min ago` : min < 1440 ? `${Math.floor(min / 60)} h ago` : `${Math.floor(min / 1440)} d ago`
}
