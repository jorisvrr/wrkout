import { expect, test, type CDPSession, type Page } from '@playwright/test'

// Face ID is played by the browser's own virtual authenticator, so every signature is real and checked by the server.
// Only Chromium has one. The lock counts for every browser, so this runs after all other tests.
const locked = (p: Page) => p.getByRole('dialog', { name: 'WRKOUT is locked' })
const status = (p: Page) => p.evaluate(async () => (await fetch('/api/v1/today')).status)
async function faceId(p: Page) {
  const cdp = await p.context().newCDPSession(p)
  await cdp.send('WebAuthn.enable')
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } })
  return { cdp, authenticatorId, accept: (ok: boolean) => cdp.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified: ok }) }
}
async function visibility(p: Page, state: 'hidden' | 'visible') {
  await p.evaluate((s) => { Object.defineProperty(document, 'visibilityState', { value: s, configurable: true }); document.dispatchEvent(new Event('visibilitychange')) }, state)
}
/** A closed and reopened app: same cookies, same Face ID, but nothing left of the session in memory. */
const forget = (p: Page) => p.evaluate(() => sessionStorage.clear())

test('Face ID: set up with the lock, close and reopen, password as the way back, sign in without password', async ({ page, request }) => {
  const token = (await (await request.post('/api/v1/auth/login', { data: { password: 'a long password', device: 'Widget test' } })).json()).token as string
  const widget = async () => (await request.get('/api/v1/widgets/snapshot', { headers: { Authorization: `Bearer ${token}`, Cookie: '' } })).status()
  const face: { accept: (ok: boolean) => Promise<unknown>; cdp: CDPSession } = await faceId(page)
  await page.goto('/settings/access')
  await page.getByRole('radio', { name: /^Ask for Face ID every time/ }).click()
  await expect(page.getByText('Face ID is on')).toBeVisible()
  await expect(page.getByRole('radio', { name: /^Ask for Face ID every time/ })).toBeChecked()
  expect(await status(page)).toBe(200)

  // To the background: locked at once, on the server too, while the widgets go on.
  await face.accept(false)
  await visibility(page, 'hidden')
  await expect(locked(page)).toBeVisible()
  await expect.poll(() => status(page)).toBe(423)
  expect(await widget()).toBe(200)
  await visibility(page, 'visible') // Face ID does not recognise this face
  await page.waitForTimeout(600)
  await expect(locked(page)).toBeVisible()
  expect(await status(page)).toBe(423)
  await page.getByRole('button', { name: 'Use password' }).click()
  await locked(page).getByLabel('Password', { exact: true }).fill('not the password')
  await page.getByRole('button', { name: 'Unlock', exact: true }).click()
  await expect(page.getByText('That password is not correct')).toBeVisible()
  await locked(page).getByLabel('Password', { exact: true }).fill('a long password')
  await page.getByRole('button', { name: 'Unlock', exact: true }).click()
  await expect(locked(page)).toHaveCount(0)
  await expect(page.getByRole('radio', { name: /^Ask for Face ID every time/ })).toBeVisible() // still where it was

  // Opened again: no data is drawn before Face ID, and with the right face it opens by itself.
  await forget(page); await page.goto('/')
  await expect(locked(page)).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Main' })).toHaveCount(0)
  await face.accept(true)
  await page.getByRole('button', { name: 'Unlock with Face ID' }).click()
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible()
  await forget(page); await page.goto('/')
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible()
  await expect(locked(page)).toHaveCount(0)

  // After a while away, instead of every time.
  await page.goto('/settings/access')
  await page.getByRole('radio', { name: /^Ask for Face ID after a while/ }).click()
  await page.getByRole('button', { name: 'Time away' }).click()
  await page.getByRole('menuitemcheckbox', { name: '1 hour' }).click()
  await expect(page.getByText('After 1 hour away')).toBeVisible()
  await visibility(page, 'hidden'); await visibility(page, 'visible')
  await expect(locked(page)).toHaveCount(0)

  // Signed out, Face ID replaces the password.
  await page.getByRole('button', { name: 'Sign out', exact: true }).click()
  await page.getByRole('button', { name: 'Sign out now' }).click()
  await expect(page).toHaveURL(/\/login/)
  await page.getByRole('button', { name: 'Sign in with Face ID' }).click()
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible()

  // Removing the last passkey switches the lock off, so nobody ends up typing the password every time.
  await page.goto('/settings/access')
  await page.getByRole('button', { name: /^iPhone\. Remove/ }).click()
  await page.getByRole('button', { name: 'Remove', exact: true }).click()
  await expect(page.getByRole('radio', { name: 'Open immediately' })).toBeChecked()
  expect(await widget()).toBe(200)
})
