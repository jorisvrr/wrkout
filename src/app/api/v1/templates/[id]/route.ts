import { z } from 'zod'
import { body, route } from '@/server/http'
import { deleteTemplate, saveTemplate, zTemplate } from '@/server/training'
type P = { id: string }
export const PUT = route<P>(async ({ req, db, params }) => saveTemplate(db, z.uuid().parse(params.id), await body(req, zTemplate)))
export const DELETE = route<P>(async ({ db, params }) => { await deleteTemplate(db, z.uuid().parse(params.id)); return { ok: true } })
