import { expect, test, type Page } from '@playwright/test'
import { admin, guestId, startAsGuest } from './support'

// G2-3: with no signal, the app still opens, ticks wait on the device, and they're sent once it's back.

test('a tick made offline survives a reload with no signal and is saved when back online', async ({ page, context }) => {
  await startAsGuest(page)
  await page.locator('article').filter({ hasText: 'Genshin Impact' }).getByRole('button', { name: 'Add' }).click()
  await page.getByRole('button', { name: 'Go to Today' }).click()
  await expect(page.getByText(/^0 of \d+ dailies$/)).toBeVisible()

  // The service worker keeps the app: wait until it's in charge, and load once so it keeps the files
  await page.evaluate(async () => { await navigator.serviceWorker.ready })
  await page.reload()
  await expect(page.getByText(/^0 of \d+ dailies$/)).toBeVisible()
  await page.waitForTimeout(600) // the saved copy is written a moment after a change

  await context.setOffline(true)
  const commissions = page.locator('button[data-game="genshin"][aria-pressed]', { hasText: 'Daily commissions' }).first()
  await commissions.click()
  await expect(commissions).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('status').filter({ hasText: 'Offline · 1 waiting' })).toBeVisible()
  await page.waitForTimeout(600)

  // Reopen with no signal at all: the app and the tick are still there
  await page.reload()
  await expect(page.getByText(/^1 of \d+ dailies$/)).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: 'Offline · 1 waiting' })).toBeVisible()
  const id = await guestId(page)
  expect((await admin.from('completions').select('id', { count: 'exact', head: true }).eq('user_id', id)).count).toBe(0)

  // Back online: sent, and the badge goes
  await context.setOffline(false)
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect.poll(async () => (await admin.from('completions').select('id', { count: 'exact', head: true }).eq('user_id', id)).count).toBe(1)
  await expect(page.getByRole('status').filter({ hasText: /waiting|Offline/ })).toHaveCount(0)
  await expect(page.getByText(/^1 of \d+ dailies$/)).toBeVisible()
})

// The sign-in token lasts an hour, so most real "no signal" moments come with an expired one.
const expireToken = (page: Page) => page.evaluate(() => {
  const key = Object.keys(localStorage).find((k) => k.endsWith('-auth-token'))!
  const session = JSON.parse(localStorage.getItem(key)!) as object
  localStorage.setItem(key, JSON.stringify({ ...session, expires_at: Math.floor(Date.now() / 1000) - 600, expires_in: 0 }))
})
const savedTicks = async (id: string) => (await admin.from('completions').select('id', { count: 'exact', head: true }).eq('user_id', id)).count
const dailyButtons = (page: Page) => page.locator('button[data-game="genshin"][aria-pressed]')

async function openWithSavedCopy(page: Page) {
  await startAsGuest(page)
  await page.locator('article').filter({ hasText: 'Genshin Impact' }).getByRole('button', { name: 'Add' }).click()
  await page.getByRole('button', { name: 'Go to Today' }).click()
  await expect(page.getByText(/^0 of \d+ dailies$/)).toBeVisible()
  await page.evaluate(async () => { await navigator.serviceWorker.ready })
  await page.reload()
  await expect(page.getByText(/^0 of \d+ dailies$/)).toBeVisible()
  await page.waitForTimeout(600)
}

test('opens and ticks offline after the sign-in token has expired', async ({ page, context }) => {
  test.setTimeout(150_000)
  await openWithSavedCopy(page)
  const id = await guestId(page)
  await context.setOffline(true)
  await expireToken(page)
  await page.reload()
  await expect(page.getByText(/^0 of \d+ dailies$/)).toBeVisible({ timeout: 5_000 }) // not a login screen, and no long wait

  await dailyButtons(page).filter({ hasText: 'Daily commissions' }).first().click()
  await expect(page.getByRole('status').filter({ hasText: 'Offline · 1 waiting' })).toBeVisible()
  await page.waitForTimeout(600)
  await page.reload()
  await expect(page.getByText(/^1 of \d+ dailies$/)).toBeVisible({ timeout: 5_000 })

  await context.setOffline(false)
  await expect.poll(() => savedTicks(id), { timeout: 100_000 }).toBe(1)
})

test('waiting ticks are kept when the connection is back but the sign-in is not', async ({ page, context }) => {
  test.setTimeout(200_000)
  await openWithSavedCopy(page)
  const id = await guestId(page)
  await context.setOffline(true)
  await dailyButtons(page).filter({ hasText: 'Daily commissions' }).first().click()
  await expect(page.getByRole('status').filter({ hasText: 'Offline · 1 waiting' })).toBeVisible()
  await expireToken(page)

  // Only the sign-in service is still down. The auth library gives up after about 30 seconds, and used to
  // send the tick without an account then: refused, and gone from the queue
  await context.route('**/auth/v1/token**', (r) => r.abort('internetdisconnected'))
  await context.setOffline(false)
  await page.waitForTimeout(45_000)
  await expect(page.getByRole('status').filter({ hasText: '1 waiting' })).toBeVisible()
  await expect(page.getByText(/^1 of \d+ dailies$/)).toBeVisible()
  expect(await savedTicks(id)).toBe(0)

  await context.unroute('**/auth/v1/token**')
  await expect.poll(() => savedTicks(id), { timeout: 100_000 }).toBe(1)
})

test('undoing one of several ticks made offline at once leaves the others', async ({ page, context }) => {
  await openWithSavedCopy(page)
  const id = await guestId(page)
  await context.setOffline(true)
  // Two ticks in the same instant, like "All dailies done"
  const names = await dailyButtons(page).evaluateAll((els) => {
    const two = els.filter((e) => e.getAttribute('aria-pressed') === 'false').slice(0, 2) as HTMLElement[]
    two.forEach((e) => e.click())
    return two.map((e) => e.textContent ?? '')
  })
  expect(names).toHaveLength(2)
  await expect(page.getByRole('status').filter({ hasText: 'Offline · 2 waiting' })).toBeVisible()
  await page.getByRole('button', { name: 'Undo' }).first().click()
  await expect(page.getByRole('status').filter({ hasText: 'Offline · 1 waiting' })).toBeVisible()
  await context.setOffline(false)
  await expect.poll(() => savedTicks(id), { timeout: 60_000 }).toBe(1)
})
