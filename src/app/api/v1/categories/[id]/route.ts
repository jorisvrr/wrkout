import { z } from 'zod'
import { body, route } from '@/server/http'
import { deleteCategory, updateCategory, zCategory } from '@/server/training'
type P = { id: string }
export const PUT = route<P>(async ({ req, db, params }) => updateCategory(db, z.uuid().parse(params.id), await body(req, zCategory)))
export const DELETE = route<P>(async ({ req, db, params }) => {
  const moveTo = req.nextUrl.searchParams.get('moveTo')
  await deleteCategory(db, z.uuid().parse(params.id), moveTo ? z.uuid().parse(moveTo) : null)
  return { ok: true }
})
