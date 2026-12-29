import { getDb } from '@/db/client'
import { authenticate, hasOwner } from '@/server/auth'
import { failure, json } from '@/server/http'
import type { NextRequest } from 'next/server'

export async function GET(req: NextRequest) {
  try {
    const db = await getDb()
    return json({ hasOwner: await hasOwner(db), signedIn: Boolean(await authenticate(db, req)) })
  } catch (error) { return failure(error) }
}
