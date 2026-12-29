// Runs the app on port 3201 with invented data from data/fixtures. Your own data is not opened.
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, statSync } from 'node:fs'
const env = { ...process.env, APP_DATA: 'fixtures', DATABASE_URL: '', NEXT_DIST_DIR: '.next-fixtures', SETUP_TOKEN: '',
  // Next also reads .env.local. Emptied here, so invented data and real measurements can never end up in one database.
  GOOGLE_CLIENT_ID: '', GOOGLE_CLIENT_SECRET: '', HEALTH_TOKEN_KEY: '', APP_URL: '' }
const marker = 'data/fixtures.version'
const stale = !existsSync(marker) || statSync(marker).mtime.toDateString() !== new Date().toDateString()
if (stale || process.argv.includes('--reset')) {
  const r = spawnSync(process.execPath, ['--conditions=react-server', '--import', 'tsx', 'fixtures/seed.ts'], { stdio: 'inherit', env })
  if (r.status) process.exit(r.status)
}
const child = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'dev', '--webpack', '--port', '3201', ...(process.argv.includes('--lan') ? ['--hostname', '0.0.0.0'] : [])], { stdio: 'inherit', env })
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => child.kill(s))
child.on('exit', (c) => process.exit(c ?? 0))
