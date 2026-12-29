import 'server-only'
import { NextResponse, type NextRequest } from 'next/server'
import { ZodError, type ZodType } from 'zod'
import { getDb, type Db } from '@/db/client'
import { authenticate, type Session } from './auth'

export class HttpError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message) }
}
export const notFound = (what: string) => new HttpError(404, 'not_found', `${what} not found`)

type Ctx<P> = { req: NextRequest; db: Db; session: Session; params: P }
type RouteArgs<P> = { params: Promise<P> }

export const json = (body: unknown, init?: ResponseInit) => {
  const res = NextResponse.json(body ?? null, init)
  res.headers.set('Cache-Control', 'no-store')
  return res
}

export function failure(error: unknown) {
  if (error instanceof HttpError) return json({ error: { code: error.code, message: error.message } }, { status: error.status })
  if (error instanceof ZodError) return json({ error: { code: 'invalid', message: error.issues[0]?.message ?? 'Invalid input', issues: error.issues } }, { status: 400 })
  console.error(error)
  return json({ error: { code: 'internal', message: 'Something went wrong on the server' } }, { status: 500 })
}

/** Browser requests carry a cookie, so writes must come from this site. Device requests carry a token and are exempt. */
export function assertSameOrigin(req: NextRequest) {
  if (req.method === 'GET' || req.method === 'HEAD') return
  const origin = req.headers.get('origin')
  if (!origin || new URL(origin).host !== req.headers.get('host')) throw new HttpError(403, 'cross_origin', 'Request blocked')
}

/** Every route needs a signed-in, unlocked session. `whileLocked` is only for the few that unlock it or sign it out. */
export function route<P = Record<string, never>>(handler: (ctx: Ctx<P>) => Promise<unknown>, { whileLocked = false } = {}) {
  return async (req: NextRequest, args: RouteArgs<P>) => {
    try {
      const db = await getDb()
      const session = await authenticate(db, req)
      if (!session) throw new HttpError(401, 'unauthenticated', 'Sign in to continue')
      if (session.via === 'cookie') assertSameOrigin(req)
      if (session.locked && !whileLocked) throw new HttpError(423, 'locked', 'WRKOUT is locked')
      const result = await handler({ req, db, session, params: await args.params })
      return result instanceof Response ? result : json(result)
    } catch (error) { return failure(error) }
  }
}

export async function body<T>(req: NextRequest, schema: ZodType<T>): Promise<T> {
  const raw = await req.json().catch(() => { throw new HttpError(400, 'invalid_json', 'The request body is not valid JSON') })
  return schema.parse(raw)
}
