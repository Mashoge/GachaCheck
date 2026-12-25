import { expect, test } from '@playwright/test'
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
