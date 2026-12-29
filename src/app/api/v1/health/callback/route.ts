import { NextResponse, type NextRequest } from 'next/server'
import { getDb } from '@/db/client'
import { HttpError } from '@/server/http'
import { appUrl, completeAuthorization } from '@/server/health/google'

/**
 * Google sends the owner back here. No session is asked for: an iPhone may finish this in a browser sheet that is not signed in,
 * or while WRKOUT is locked. What proves the request is the state, a one-time secret that only a signed-in owner can start.
 */
export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams
  let result = 'connected'
  if (q.get('error')) result = 'cancelled'
  else try { await completeAuthorization(await getDb(), q.get('state') ?? '', q.get('code') ?? '') } catch (e) {
    if (!(e instanceof HttpError)) console.error(e)
    result = e instanceof HttpError ? e.code : 'failed'
  }
  return NextResponse.redirect(new URL(`/settings/health?result=${encodeURIComponent(result)}`, appUrl()))
}
