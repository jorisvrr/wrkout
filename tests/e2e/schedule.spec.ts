import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

test.describe.configure({ mode: 'serial' })
type Plan = { id: string; localDate: string; title: string; distanceM: number | null; seriesId: string | null }
const DAY = 864e5, add = (d: string, n: number) => new Date(Date.parse(d) + n * DAY).toISOString().slice(0, 10)
const get = <T,>(p: Page, path: string) => p.evaluate(async (x) => (await fetch(`/api/v1${x}`)).json(), path) as Promise<T>
const today = async (p: Page) => (await get<{ today: string }>(p, '/schedule')).today
/** The first Monday that is at least a week away. */
const start = async (p: Page) => { const d = add(await today(p), 7); return add(d, (8 - new Date(d).getUTCDay()) % 7) }
const planned = async (p: Page, title: string, from: string) => (await get<{ plans: Plan[] }>(p, `/calendar?from=${from}&to=${add(from, 27)}`)).plans.filter((x) => x.seriesId && x.title === title)
const sheet = (p: Page, name: string) => p.getByRole('dialog', { name })
const pick = async (p: Page, row: string, option: string) => { await p.getByRole('button', { name: new RegExp(`^${row},`) }).click(); await p.getByRole('menu').getByRole('menuitemcheckbox', { name: option, exact: true }).click(); await expect(p.getByRole('menu')).toHaveCount(0) }
const open = async (p: Page) => { await p.goto('/settings'); await p.getByRole('link', { name: /Training schedule/ }).click(); await expect(p.getByRole('heading', { name: 'Training schedule' })).toBeVisible() }

test('add a weekly run by hand, and see it in the calendar from its first day', async ({ page }) => {
  await open(page)
  const first = await start(page)
  await page.getByRole('button', { name: 'Add an activity' }).click()
  await pick(page, 'Activity', 'Running'); await pick(page, 'Every', 'Tuesday')
  const s = sheet(page, 'New activity')
  await s.getByLabel('Name').fill('Easy run'); await s.getByLabel('Distance (km)').fill('5'); await s.getByRole('button', { name: 'Evening' }).click(); await s.getByLabel('First day').fill(first)
  await s.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Easy run, tuesday evening. Edit' })).toBeVisible()
  await expect(page.getByText(/Nothing is planned before that day/)).toBeVisible()
  expect((await planned(page, 'Easy run', first)).map((x) => [x.localDate, x.distanceM])).toEqual([1, 8, 15, 22].map((n) => [add(first, n), 5000]))
  expect(await planned(page, 'Easy run', add(first, -28))).toEqual([])
  expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id)).toEqual([])
})

test('a schedule file is added once', async ({ page }) => {
  await open(page)
  const template = crypto.randomUUID(), file = {
    app: 'wrkout', kind: 'schedule', startsOn: await start(page), categories: [{ name: 'Gym', mode: 'sets', color: '#708ED4' }],
    templates: [{ id: template, name: 'Full body', category: 'Gym', exercises: [{ name: 'Leg press', sets: 2, repsMin: 8, repsMax: 12 }, { name: 'Split squats', sets: 3, repsMin: 8, repsMax: 8, perSide: true }] }],
    activities: [{ id: crypto.randomUUID(), weekday: 'Friday', part: 'morning', title: 'Full body', category: 'Gym', template, durationMin: 45 }, { id: crypto.randomUUID(), weekday: 'Sunday', part: 'afternoon', title: 'Work' }],
  }
  for (const message of ['Schedule added', 'All of this was already there']) {
    await page.locator('[data-schedule-file]').setInputFiles({ name: 'schedule.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(file)) })
    await sheet(page, 'Add this schedule?').getByRole('button', { name: 'Add', exact: true }).click()
    await expect(page.getByText(message)).toBeVisible(); await expect(page.getByRole('dialog')).toHaveCount(0)
  }
  expect(await planned(page, 'Full body', file.startsOn)).toHaveLength(4)
  expect(await planned(page, 'Work', file.startsOn)).toHaveLength(0)
  await page.locator('[data-schedule-file]').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{}') })
  await expect(page.getByText('This is not a WRKOUT schedule')).toBeVisible()
})

/** Opens a planned session from the week it is in. */
async function session(page: Page, title: string, date: string) {
  await page.goto('/calendar'); await page.getByRole('button', { name: 'Week', exact: true }).click()
  const now = await today(page), monday = (d: string) => Date.parse(d) - ((new Date(d).getUTCDay() + 6) % 7) * DAY
  for (let i = 0; i < (monday(date) - monday(now)) / DAY / 7; i++) await page.getByRole('button', { name: 'Next week' }).click()
  await page.locator(`.leaf:not([inert]) .week-day`).nth((new Date(date).getUTCDay() + 6) % 7).click()
  await page.getByRole('dialog').getByRole('button', { name: new RegExp(`^${title}, planned`) }).click()
  await expect(sheet(page, 'Planned workout')).toBeVisible(); await page.waitForTimeout(500)
  await sheet(page, 'Planned workout').getByRole('button', { name: 'Expand' }).click()
}

test('change this session only, then this and future sessions', async ({ page }) => {
  await open(page)
  const first = await start(page), dates = async () => (await planned(page, 'Easy run', first)).map((x) => [x.localDate, x.distanceM])
  await session(page, 'Easy run', add(first, 1))
  await sheet(page, 'Planned workout').getByLabel('Distance (km)').fill('6')
  await sheet(page, 'Planned workout').getByRole('button', { name: 'Save' }).click()
  await page.getByRole('button', { name: 'This session only' }).click()
  await expect(page.getByText('Only this session changed')).toBeVisible()
  expect(await dates()).toEqual([[add(first, 1), 6000], [add(first, 8), 5000], [add(first, 15), 5000], [add(first, 22), 5000]])

  await session(page, 'Easy run', add(first, 8))
  await sheet(page, 'Planned workout').getByLabel('Day', { exact: true }).fill(add(first, 9))
  await sheet(page, 'Planned workout').getByRole('button', { name: 'Save' }).click()
  await page.getByRole('button', { name: 'This and future sessions' }).click()
  await expect(page.getByText(/^Every Wednesday from/)).toBeVisible()
  expect(await dates()).toEqual([[add(first, 1), 6000], [add(first, 9), 5000], [add(first, 16), 5000], [add(first, 23), 5000]])
})

test('move, pause, remove, and nothing is left behind', async ({ page }) => {
  await open(page)
  const first = await start(page), count = async (t: string) => (await planned(page, t, first)).length
  await page.getByRole('switch', { name: 'Pause the schedule' }).click()
  await expect.poll(() => count('Full body')).toBe(0)
  await page.getByLabel('Resume on').fill(add(first, 14)); await expect.poll(() => count('Full body')).toBe(2)
  await page.getByRole('switch', { name: 'Pause the schedule' }).click(); await expect.poll(() => count('Full body')).toBe(4)

  await page.getByRole('button', { name: 'Full body, friday morning. Edit' }).click()
  await pick(page, 'Every', 'Thursday')
  await sheet(page, 'Edit activity').getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('button', { name: 'Full body, thursday morning. Edit' })).toBeVisible()
  expect((await planned(page, 'Full body', first)).map((x) => x.localDate)).toEqual([3, 10, 17, 24].map((n) => add(first, n)))

  // The run was changed from its second week on, so it has two rows. It is still one activity, and the question says that both go.
  const rows = page.getByRole('button', { name: /, options$/ })
  await expect(rows).toHaveCount(4)
  for (const [row, question, left] of [['Easy run on Tuesday', 'Remove Easy run on Tuesday and Wednesday?', 2], ['Full body on Thursday', 'Remove Full body on Thursday?', 1], ['Work on Sunday', 'Remove Work on Sunday?', 0]] as const) {
    await page.getByRole('button', { name: `${row}, options` }).click(); await page.getByRole('menuitem', { name: 'Remove' }).click()
    await expect(page.getByRole('dialog').getByText(question)).toBeVisible()
    await page.getByRole('dialog').getByRole('button', { name: 'Remove', exact: true }).click()
    await expect(rows).toHaveCount(left); await expect(page.getByRole('dialog')).toHaveCount(0)
  }
  await expect(page.getByText('Plan your week once')).toBeVisible()
  expect((await get<{ plans: Plan[] }>(page, `/calendar?from=${first}&to=${add(first, 300)}`)).plans.filter((x) => x.seriesId)).toEqual([])
})

test('0 kg stands in for a weight, and the reps to aim for can be changed', async ({ page }) => {
  await page.goto('/train')
  await page.getByRole('link', { name: 'Log Full body' }).click()
  await expect(page.getByText('Aim for 2 × 8–12')).toBeVisible()
  const kg = page.getByLabel('Leg press, set 1, weight in kilograms'), reps = page.getByLabel('Leg press, set 1, reps')
  await expect(kg).toHaveValue('0'); await expect(reps).toHaveAttribute('placeholder', '8–12')
  await reps.fill('10'); await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Workout saved')).toBeVisible()
  expect((await get<{ exercise: string }[]>(page, '/records')).some((r) => /leg press/i.test(r.exercise))).toBe(false)
  await page.getByRole('button', { name: 'Full body options' }).click(); await page.getByRole('menuitem', { name: 'Edit template' }).click()
  await page.getByRole('button', { name: /^Split squats, 3 × 8 per side/ }).click()
  await page.getByRole('button', { name: 'Higher: At most' }).click()
  await expect(sheet(page, 'Split squats').getByText('3 × 8–9 per side')).toBeVisible()
})
