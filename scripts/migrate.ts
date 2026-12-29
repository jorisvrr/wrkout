// Applies pending migrations to the cloud database: by hand with `npm run db:migrate`, and with --build before every Vercel build.
// The embedded local database migrates itself when it opens.
import { existsSync } from 'node:fs'
if (existsSync('.env.local')) process.loadEnvFile('.env.local')
const build = process.argv.includes('--build'), preview = process.env.VERCEL_ENV === 'preview'
// Migrations need a direct connection; Neon calls that one unpooled. The app itself uses the pooled address.
const address = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL_DIRECT || process.env.DATABASE_URL
if (!address) {
  if (build && process.env.VERCEL_ENV !== 'production') { console.log('No database for this build, so there is nothing to migrate.'); process.exit(0) }
  console.error('DATABASE_URL is missing. In Vercel: Storage, connect the Neon database to this project.'); process.exit(1)
}
const { default: postgres } = await import('postgres')
const { drizzle } = await import('drizzle-orm/postgres-js')
const { migrate } = await import('drizzle-orm/postgres-js/migrator')
const { cloudOptions } = await import('../src/db/client')
const { ensureDefaults } = await import('../src/db/defaults')
const { url, options } = cloudOptions(address)
const client = postgres(url, { ...options, max: 1, connect_timeout: 30, onnotice: () => undefined })

if (preview) {
  // A preview only gets a database of its own. One with personal data in it is left exactly as it is, and the app will refuse it too.
  const [t] = await client`select to_regclass('wrkout.settings') is not null as used`
  const fixtures = t!.used ? (await client`select fixtures from wrkout.settings`.catch(() => []))[0]?.fixtures === true : true
  if (!fixtures) { console.warn('This preview is connected to a database with personal data. Nothing was changed, and the preview will not open it.'); await client.end(); process.exit(0) }
  await client.unsafe('drop schema if exists wrkout cascade; drop schema if exists drizzle cascade')
}
const db = drizzle(client)
await migrate(db, { migrationsFolder: 'drizzle' })
await ensureDefaults(db as never)
if (preview) { const { fill } = await import('../fixtures/fill'); await fill(db as never); console.log('Preview filled with invented data. Password: fixtures-only') }
await client.end()
console.log('Migrations applied.')
