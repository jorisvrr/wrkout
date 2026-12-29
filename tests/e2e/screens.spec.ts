import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

// Only looks at screens and changes nothing, so it can run next to the other tests.
test.describe.configure({ mode: 'parallel' })
async function open(p: Page, url: string) { await p.goto(url); await expect(p.locator('#shell')).toHaveCount(1) }

for (const urls of [['/', '/train', '/calendar', '/settings', '/log'], ['/settings/categories', '/settings/scores', '/settings/schedule', '/settings/water', '/settings/health'], ['/settings/health/setup', '/settings/access', '/templates/new', '/log?category=none']]) {
  test(`no sideways scroll, 44 px targets, 16 px inputs, no serious accessibility issues: ${urls.join(' ')}`, async ({ page }) => {
    for (const url of urls) {
      for (const width of [375, 402]) {
        await page.setViewportSize({ width, height: 812 })
        await open(page, url); await page.waitForLoadState('networkidle'); await page.waitForTimeout(700)
        const r = await page.evaluate(() => ({
          over: document.documentElement.scrollWidth - innerWidth + Math.max(0, ...[...document.querySelectorAll('.scroll')].map((e) => e.scrollWidth - e.clientWidth)),
          small: [...document.querySelectorAll<HTMLElement>('button, a, input, select')].filter((e) => getComputedStyle(e).visibility !== 'hidden' && !e.closest('[inert], .grabber, p, .segmented, label')).filter((e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0 && (b.height < 43.5 || b.width < 43.5) }).map((e) => (e.getAttribute('aria-label') ?? e.textContent ?? '').slice(0, 40)),
          zoom: [...document.querySelectorAll('input, select, textarea')].filter((e) => parseFloat(getComputedStyle(e).fontSize) < 16).length,
        }))
        expect(r, `${url} at ${width}`).toEqual({ over: 0, small: [], zoom: 0 })
      }
      const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
      expect(axe.violations.filter((v) => ['serious', 'critical'].includes(v.impact ?? '')).map((v) => `${url} ${v.id}: ${v.nodes.map((n) => n.html.slice(0, 140)).join(' | ')}`)).toEqual([])
    }
  })
}
