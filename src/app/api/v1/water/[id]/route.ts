import { z } from 'zod'
import { route } from '@/server/http'
import { removeWater } from '@/server/training'
export const DELETE = route<{ id: string }>(({ db, params }) => removeWater(db, z.uuid().parse(params.id)))
