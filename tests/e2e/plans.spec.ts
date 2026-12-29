import { expect, test, type Page } from '@playwright/test'

const main = (p: Page) => p.getByRole('navigation', { name: 'Main' })
const dialog = (p: Page, name: string) => p.getByRole('dialog', { name })
async function plan(p: Page, what: string, date?: string) {
  await p.getByRole('button', { name: 'Log a workout', exact: true }).click()
  await p.getByRole('dialog').getByRole('button', { name: 'Plan', exact: true }).click()
  if (date) await dialog(p, 'Add a workout').getByLabel('Day', { exact: true }).fill(date)
  await p.getByRole('button', { name: `Plan ${what}`, exact: true }).click()
  await expect(p.getByText(new RegExp(`${what} planned`))).toBeVisible()
  await expect(p.getByRole('dialog')).toHaveCount(0)
}
const month = (p: Page) => p.getByRole('region', { name: 'Training consistency' })
const total = async (p: Page) => Number((await month(p).locator('.stat').first().innerText()).replace(/\D/g, ''))
/** The mark of today, as strong as it is drawn at this moment. */
const strength = (p: Page) => month(p).locator('.day.today .mark').last().evaluate((e) => Number(getComputedStyle(e).opacity))

test('plan, reschedule, complete from Today and undo', async ({ page }) => {
  await page.goto('/')
  const now = await page.evaluate(async () => (await (await fetch('/api/v1/today')).json()).date as string)
  const day = (n: number) => new Date(Date.parse(now) + n * 864e5).toISOString().slice(0, 10)
  await expect(month(page)).toBeVisible()
  const before = await total(page)
  await plan(page, 'Tennis')
  await main(page).getByRole('link', { name: 'Calendar' }).click()
  await page.getByRole('button', { name: 'Tennis, planned tomorrow' }).click()
  await dialog(page, 'Planned workout').getByLabel('Name').fill('Doubles')
  await dialog(page, 'Planned workout').getByLabel('Name').press('Enter')
  await dialog(page, 'Planned workout').getByLabel('Day', { exact: true }).fill(now)
  await expect(dialog(page, 'Planned workout').getByText('Today', { exact: true })).toBeVisible()
  await dialog(page, 'Planned workout').getByRole('button', { name: 'Close', exact: true }).click()

  await main(page).getByRole('link', { name: 'Today' }).click()
  await expect(page.getByRole('region', { name: 'Planned today' })).toContainText('Doubles')
  expect(await total(page)).toBe(before)
  await expect.poll(() => strength(page)).toBe(0.25)
  // Watch the mark on every frame: it has to fill in on the way to full colour, not jump, and never blink.
  await page.evaluate(() => {
    const w = window as unknown as { seen: number[] }; w.seen = []
    const e = document.querySelector('[aria-label="Training consistency"] .day.today .mark.plan')!
    const look = () => { w.seen.push(e.isConnected ? Number(getComputedStyle(e).opacity) : -1); if (w.seen.length < 400) requestAnimationFrame(look) }
    look()
  })
  await page.getByRole('button', { name: 'Mark Doubles as completed' }).click()
  await expect.poll(() => strength(page)).toBe(1)
  const seen = await page.evaluate(() => (window as unknown as { seen: number[] }).seen)
  expect(Math.min(...seen)).toBeGreaterThanOrEqual(0.25)
  expect(seen.some((o) => o > 0.3 && o < 0.95)).toBe(true)
  expect(seen.every((o, i) => i === 0 || o >= seen[i - 1]! - 0.001)).toBe(true)
  await expect(page.getByRole('region', { name: 'Planned today' })).toHaveCount(0)
  expect(await total(page)).toBe(before + 1)

  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByRole('region', { name: 'Planned today' })).toContainText('Doubles')
  await expect.poll(() => total(page)).toBe(before)

  // Cancel it, bring it back, cancel it for good.
  for (const undo of [true, false]) {
    await page.getByRole('region', { name: 'Planned today' }).getByRole('button', { name: /^Doubles, planned/ }).click()
    await page.getByRole('button', { name: 'Cancel this workout' }).click()
    await expect(page.getByRole('region', { name: 'Planned today' })).toHaveCount(0)
    if (undo) { await page.getByRole('button', { name: 'Undo' }).click(); await expect(page.getByRole('region', { name: 'Planned today' })).toBeVisible() }
  }
  expect(day(1) > now).toBe(true)
})

test('a planned gym session becomes a log with sets, now or later', async ({ page }) => {
  await page.goto('/')
  await plan(page, 'Pull')
  await main(page).getByRole('link', { name: 'Calendar' }).click()
  await page.getByRole('button', { name: 'Pull, planned tomorrow' }).click()
  await page.getByRole('button', { name: 'Log sets and weights' }).click()
  await expect(page.getByText('Completes your planned workout.')).toBeVisible()
  await page.getByLabel('Barbell Row, set 1, weight in kilograms').fill('60')
  await page.getByLabel('Barbell Row, set 1, reps').fill('8')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Pull, planned tomorrow' })).toHaveCount(0)
  await page.getByRole('button', { name: 'View' }).click()
  await expect(page.getByText('60 kg × 8')).toBeVisible()

  await plan(page, 'Pull')
  await main(page).getByRole('link', { name: 'Calendar' }).click()
  await page.getByRole('button', { name: 'Pull, planned tomorrow' }).click()
  await page.getByRole('button', { name: 'Mark as completed' }).click()
  await expect(page.getByText('Pull completed')).toBeVisible()
  await main(page).getByRole('link', { name: 'Today' }).click()
  await page.getByRole('region', { name: 'Recent workouts' }).getByRole('link', { name: /^Pull/ }).first().click()
  await page.getByRole('link', { name: 'Add sets and weights' }).click()
  await expect(page.getByLabel('Barbell Row, set 1, weight in kilograms')).toHaveValue('60')
  await page.getByLabel('Barbell Row, set 1, reps').fill('9')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText('60 kg × 9')).toBeVisible()
})
