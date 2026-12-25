import { expect, test } from '@playwright/test'
import { admin, startAsAccount } from './support'

// G2-2: an account chooses where reminders go. (Subscribing a device needs a real push service, which a test
// browser doesn't have; the encryption and sending are covered by tests/webpush.test.ts.)

test('an account can send reminders to its devices, Discord or both', async ({ page }) => {
  const userId = await startAsAccount(page)
  await page.goto('/reminders')
  const where = page.getByRole('region', { name: 'Where reminders go' })
  await expect(where).toBeVisible()
  await expect(where.getByRole('button', { name: 'Discord', exact: true })).toHaveAttribute('aria-pressed', 'true')

  await where.getByRole('button', { name: 'My devices' }).click()
  await expect(where.getByText('No device has notifications on yet, so everything still goes to Discord.')).toBeVisible()
  await expect.poll(async () => (await admin.from('user_settings').select('reminder_channel').eq('user_id', userId).single()).data?.reminder_channel).toBe('push')

  await where.getByRole('button', { name: 'Both' }).click()
  await expect.poll(async () => (await admin.from('user_settings').select('reminder_channel').eq('user_id', userId).single()).data?.reminder_channel).toBe('both')
})

test("a guest doesn't see it, since guests get no reminders", async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Continue as guest' }).click()
  await page.goto('/reminders')
  await expect(page.getByRole('heading', { name: 'Reminders', level: 1 })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Where reminders go' })).toHaveCount(0)
})
