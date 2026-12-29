import { expect, test } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
test('a desktop browser shows the phone frame, at the path that was opened', async ({ page }) => {
  await page.goto('/calendar')
  await expect(page).toHaveURL(/\/preview#\/calendar/)
  const app = page.frameLocator('iframe')
  await expect(app.getByRole('heading', { name: 'Calendar' })).toBeVisible()
  expect(await page.locator('iframe').evaluate((e: HTMLIFrameElement) => [e.contentWindow!.innerWidth, e.contentWindow!.innerHeight])).toEqual([402, 874])
  await page.getByLabel('Preview').selectOption('iPhone 16 / 15')
  await expect.poll(() => page.locator('iframe').evaluate((e: HTMLIFrameElement) => [e.contentWindow!.innerWidth, e.contentWindow!.innerHeight])).toEqual([393, 852])
  await app.getByRole('link', { name: 'Training', exact: true }).click()
  await expect(page).toHaveURL(/#\/train/)
})

test('about and privacy are public, and nothing else is', async ({ browser }) => {
  for (const viewport of [{ width: 1280, height: 800 }, { width: 375, height: 700 }]) {
    const c = await browser.newContext({ viewport, storageState: { cookies: [], origins: [] } }), p = await c.newPage()
    for (const [path, title] of [['/about', 'A personal training dashboard'], ['/privacy', 'Privacy policy']] as const) {
      await p.goto(path)
      await expect(p.getByRole('heading', { level: 1, name: title })).toBeVisible(); expect(new URL(p.url()).pathname).toBe(path)
      expect(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
      expect((await new AxeBuilder({ page: p }).analyze()).violations).toEqual([])
    }
    for (const path of ['today', 'calendar', 'health', 'settings', 'export', 'widgets/snapshot', 'history?metric=steps&days=7']) expect((await c.request.get(`/api/v1/${path}`)).status(), path).toBe(401)
    for (const path of ['/', '/calendar', '/settings/health']) { const r = await c.request.get(path, { maxRedirects: 0 }); expect(r.status(), path).toBe(307); expect(r.headers().location).toContain('/login') }
    await c.close()
  }
})
