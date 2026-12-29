import { defineConfig, devices } from '@playwright/test'
import { tmpdir } from 'node:os'
import path from 'node:path'
const phone = { isMobile: true, hasTouch: true, deviceScaleFactor: 2 }
// Runs against a production build with a throwaway database. Your own data in data/personal is never opened.
export default defineConfig({
  testDir: './tests/e2e', outputDir: 'node_modules/.cache/e2e', reporter: 'list', timeout: 40_000, expect: { timeout: 7_000 }, workers: 4,
  use: { baseURL: 'http://localhost:3210', trace: 'retain-on-failure' },
  projects: [
    { name: 'setup', testMatch: /setup\.ts/, use: { ...phone, browserName: 'webkit', viewport: { width: 402, height: 874 } } },
    { name: 'iphone', testMatch: /(mobile|screens)\.spec/, dependencies: ['setup'], use: { ...phone, browserName: 'webkit', viewport: { width: 402, height: 874 }, storageState: 'node_modules/.cache/e2e-auth.json' } },
    // Counts workouts, so nothing else may be logging at the same time.
    { name: 'iphone-plans', testMatch: /plans\.spec/, dependencies: ['iphone'], use: { ...phone, browserName: 'webkit', viewport: { width: 402, height: 874 }, storageState: 'node_modules/.cache/e2e-auth.json' } },
    { name: 'iphone-schedule', testMatch: /schedule\.spec/, dependencies: ['iphone-plans'], use: { ...phone, browserName: 'webkit', viewport: { width: 402, height: 874 }, storageState: 'node_modules/.cache/e2e-auth.json' } },
    { name: 'iphone-access', testMatch: /access\.spec/, dependencies: ['iphone-schedule', 'desktop-frame'], use: { ...phone, browserName: 'chromium', userAgent: devices['iPhone 15'].userAgent, viewport: { width: 402, height: 874 }, storageState: 'node_modules/.cache/e2e-auth.json' } },
    { name: 'desktop-frame', testMatch: /frame\.spec/, dependencies: ['setup'], use: { ...devices['Desktop Chrome'], storageState: 'node_modules/.cache/e2e-auth.json' } },
  ],
  webServer: {
    command: 'node node_modules/next/dist/bin/next start --port 3210', url: 'http://localhost:3210/login', reuseExistingServer: false, timeout: 60_000,
    env: { DATA_DIR: path.join(tmpdir(), `wrkout-e2e-${process.pid}`), DATABASE_URL: '', SETUP_TOKEN: '', APP_DATA: '', GOOGLE_CLIENT_ID: '', GOOGLE_CLIENT_SECRET: '', HEALTH_TOKEN_KEY: '', APP_URL: '', CRON_SECRET: '', NEXT_DIST_DIR: '.next-e2e' },
  },
})
