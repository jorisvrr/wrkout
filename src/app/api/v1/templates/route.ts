import { body, json, route } from '@/server/http'
import { listTemplates, saveTemplate, zTemplate } from '@/server/training'
export const GET = route(({ db }) => listTemplates(db))
export const POST = route(async ({ req, db }) => json(await saveTemplate(db, null, await body(req, zTemplate)), { status: 201 }))
