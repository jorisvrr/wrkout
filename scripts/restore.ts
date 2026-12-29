// npm run db:restore -- <backup.json>. Stop the dev server first when restoring into the embedded database.
import { existsSync, readFileSync } from 'node:fs'
if (existsSync('.env.local')) process.loadEnvFile('.env.local')
const file = process.argv[2]
if (!file) { console.error('Usage: npm run db:restore -- <backup.json>'); process.exit(1) }
const { getDb } = await import('../src/db/client')
const { restoreAll } = await import('../src/server/backup')
try { console.table(await restoreAll(await getDb(), JSON.parse(readFileSync(file, 'utf8')))) } catch (e) { console.error((e as Error).message); process.exit(1) }
process.exit(0)
