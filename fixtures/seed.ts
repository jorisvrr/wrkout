// Writes invented data into data/fixtures (or DATA_DIR), never into data/personal or the cloud. See fill.ts.
import { rmSync } from 'node:fs'
import path from 'node:path'
import { openEmbedded } from '../src/db/client'
import { fill } from './fill'

if (process.env.DATABASE_URL) throw new Error('Fixtures are never written to a cloud database from here')
const dir = process.env.DATA_DIR ?? path.join(process.cwd(), 'data', 'fixtures')
if (path.basename(dir) === 'personal') throw new Error('Fixtures are never written to data/personal')
rmSync(dir, { recursive: true, force: true }); rmSync(`${dir}.version`, { force: true })
const { db, close } = await openEmbedded(dir)
await fill(db)
await close()
console.log(`Fixtures written to ${dir}. Password: fixtures-only`)
