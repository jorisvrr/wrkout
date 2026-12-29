import { z } from 'zod'
import { route } from '@/server/http'
import { removePasskey } from '@/server/passkeys'

export const DELETE = route<{ id: string }>(async ({ db, params }) => { await removePasskey(db, z.uuid().parse(params.id)); return { ok: true } })
