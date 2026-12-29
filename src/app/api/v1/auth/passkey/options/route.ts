import type { NextRequest } from 'next/server'
import { getDb } from '@/db/client'
import { authenticate } from '@/server/auth'
import { assertSameOrigin, failure, json } from '@/server/http'
import { signInOptions } from '@/server/passkeys'

export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req)
    const db = await getDb()
    return json(await signInOptions(db, req, Boolean(await authenticate(db, req))))
  } catch (error) { return failure(error) }
}
