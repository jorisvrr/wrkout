import { body, json, route } from '@/server/http'
import { createCategory, listCategories, zCategory } from '@/server/training'
export const GET = route(({ db }) => listCategories(db))
export const POST = route(async ({ req, db }) => json(await createCategory(db, await body(req, zCategory)), { status: 201 }))
