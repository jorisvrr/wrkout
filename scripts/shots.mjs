// Mobile screenshots of every screen, using the fixture server. node scripts/shots.mjs [outDir] [width] [height]
import { chromium, webkit } from '@playwright/test'
import { mkdirSync } from 'node:fs'
const [out = 'docs/screenshots', w = '402', h = '874'] = process.argv.slice(2)
mkdirSync(out, { recursive: true })
const base = 'http://localhost:3201'
const browser = await (process.env.BROWSER === 'chromium' ? chromium : webkit).launch() // headless WebKit does not paint backdrop blur; Chromium does
const context = await browser.newContext({ baseURL: base, viewport: { width: +w, height: +h }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
await context.addInitScript(() => { const f = () => { document.documentElement?.style.setProperty('--safe-top', '59px'); document.documentElement?.style.setProperty('--safe-bottom', '34px') }; f(); addEventListener('DOMContentLoaded', f) })
const login = await context.request.post('/api/v1/auth/login', { data: { password: 'fixtures-only' }, headers: { origin: base } })
if (!login.ok()) throw new Error(`login ${login.status()}`)
const pre = await (await context.request.get('/api/v1/workouts/prefill')).json()
const [latest] = await (await context.request.get('/api/v1/workouts?limit=1')).json()
const push = pre.templates.find((t) => t.name === 'Push')
const plans = pre.plans, gymPlan = plans.find((p) => p.templateId), other = plans.find((p) => !p.templateId)
const problems = []
async function shot(name, url, act, fullPage = false) {
  const page = await context.newPage()
  page.on('console', (m) => m.type() === 'error' && problems.push(`${name}: ${m.text().slice(0, 300)}`))
  page.on('pageerror', (e) => problems.push(`${name}: ${e.message.slice(0, 300)}`))
  await page.goto(url)
  await page.waitForLoadState('networkidle')
  if (act) await act(page)
  await page.waitForTimeout(900)
  const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  if (over > 0) problems.push(`${name}: scrolls ${over}px sideways`)
  await page.screenshot({ path: `${out}/${name}.png`, fullPage })
  await page.close()
}
const tap = (n) => (p) => p.getByRole('button', { name: n, exact: typeof n === 'string' }).first().click()
const then = (...steps) => async (p) => { for (const f of steps) { await f(p); await p.waitForTimeout(550) } }
const scrollTo = (y) => (p) => p.locator('.layer:not([inert]) .scroll').last().evaluate((e, y) => e.scrollTo(0, y), y)
const all = [
  ['today', '/'], ['today-scrolled', '/', scrollTo(520)], ['today-end', '/', scrollTo(5000)], ['today-recovery', '/', tap(/^Recovery/)], ['today-sleep', '/', tap(/^Sleep \d/)], ['today-water', '/', tap(/^Water/)], ['today-steps', '/', tap(/Show history/)], ['today-day', '/', tap(/, today/)],
  ['calendar-week', '/calendar', tap('Week')], ['calendar-month', '/calendar'], ['calendar-year', '/calendar', tap('Year')], ['calendar-end', '/calendar', scrollTo(900)],
  ['calendar-next-month', '/calendar', tap('Next month')], ['calendar-day-ahead', '/calendar', then(tap('Week'), tap('Next week'), (p) => p.locator('.leaf:not([inert])').getByRole('button', { name: /planned:/ }).first().click())],
  ['plan-choose', '/log', tap('Plan')], ['plan-gym', '/calendar', then(scrollTo(900), tap(new RegExp(`^${gymPlan.title}, planned`)))], ['plan-session', '/calendar', then(scrollTo(900), tap(new RegExp(`^${other.title}, planned`)))], ['plan-log', `/log?plan=${gymPlan.id}`],
  ['training-templates', '/train'], ['training-menu', '/train', tap('Push options')], ['training-history', '/train', tap('History')], ['training-records', '/train', tap('Records')],
  ['log-choose', '/log'], ['log-push', `/log?template=${push.id}`], ['log-set-menu', `/log?template=${push.id}`, tap(/set 1, options/)], ['log-run', `/log?category=${pre.categories.find((c) => c.name === 'Running').id}`],
  ['log-add-exercise', `/log?template=${push.id}`, tap('Add exercise')], ['log-cancel', `/log?template=${push.id}`, then((p) => p.getByLabel('Bench Press, set 1, reps').fill('9'), tap('Cancel'))], ['workout', `/workouts/${latest.id}`], ['template', `/templates/${push.id}`],
  ['settings', '/settings'], ['settings-categories', '/settings/categories'], ['settings-category-edit', '/settings/categories', tap(/^Running/)],
  ['settings-schedule', '/settings/schedule'], ['settings-schedule-new', '/settings/schedule', tap(/^Add (an activity|to Monday)$/)], ['settings-scores', '/settings/scores'], ['settings-health', '/settings/health'], ['settings-health-setup', '/settings/health/setup'], ['settings-water', '/settings/water'], ['settings-access', '/settings/access'],
]
const only = process.env.ONLY && new RegExp(process.env.ONLY), queue = all.filter(([n]) => !only || only.test(n))
await Promise.all(Array.from({ length: 7 }, async () => { for (let s; (s = queue.shift());) await shot(...s).catch((e) => problems.push(`${s[0]}: ${e.message.slice(0, 300)}`)) }))
await browser.close()
console.log(problems.length ? problems.join('\n') : `No problems, ${all.length} screens`)
