import { expect, test } from '@playwright/test'
import { admin, guestId, startAsGuest } from './support'
import { daysOf, pastWeek } from '../src/lib/weekRecap'

// G2-6: what a new visitor does first, end to end: guest sign-in, adding games, ticking, the weekly recap
// and History, and leaving guest mode (which deletes everything).

test('a guest can add games, tick a daily, and it is still ticked after a reload', async ({ page }) => {
  await startAsGuest(page)
  await page.getByRole('button', { name: 'Add all three' }).click()
  await page.getByRole('button', { name: 'Go to Today' }).click()

  // Tick buttons carry their game (data-game), and NTE has a "Daily commissions" too
  const commissions = page.locator('button[data-game="genshin"][aria-pressed]', { hasText: 'Daily commissions' }).first()
  await expect(commissions).toHaveAttribute('aria-pressed', 'false')
  await commissions.click()
  await expect(commissions).toHaveAttribute('aria-pressed', 'true')

  // Saved in the database, not just on screen
  const id = await guestId(page)
  await expect.poll(async () => {
    const { count } = await admin.from('completions').select('id', { count: 'exact', head: true }).eq('user_id', id)
    return count
  }).toBe(1)

  // After a reload Today still counts it (done tasks may move out of the list, so check the count)
  await page.reload()
  await expect(page.getByText(/^1 of \d+ dailies$/)).toBeVisible()
  await expect(page.locator('[data-game="wuwa"]').first()).toBeVisible()
  await expect(page.locator('[data-game="nte"]').first()).toBeVisible()
})

test('last week shows up in the recap on Today and in History', async ({ page }) => {
  await startAsGuest(page)
  await page.locator('article').filter({ hasText: 'Genshin Impact' }).getByRole('button', { name: 'Add' }).click()
  await page.getByRole('button', { name: 'Go to Today' }).click()
  await expect(page.locator('[data-game="genshin"]').first()).toBeVisible()

  // Pretend the game was added a month ago and every daily was done every day last week
  const id = await guestId(page)
  const { data: game } = await admin.from('games').select('id, timezone, daily_reset_time, weekly_reset_day').eq('user_id', id).single()
  expect(game).toBeTruthy()
  await admin.from('tasks').update({ created_at: new Date(Date.now() - 30 * 86_400_000).toISOString() }).eq('game_id', game!.id)
  const { data: tasks } = await admin.from('tasks')
    .select('id').eq('game_id', game!.id).eq('frequency', 'daily').eq('optional', false).eq('hidden', false).eq('archived', false)
    .is('weekly_target', null).neq('category', 'endgame')
  expect(tasks!.length).toBeGreaterThan(0)
  const days = daysOf(game!, pastWeek(game!, new Date()).start)
  const rows = days.flatMap((d) => tasks!.map((t) => ({
    user_id: id, task_id: t.id, period_start: d.start.toISOString(), completed_at: new Date(d.start.getTime() + 3 * 3_600_000).toISOString(),
  })))
  const { error } = await admin.from('completions').insert(rows)
  expect(error).toBeNull()

  await page.goto('/?recap')
  const recap = page.locator('section', { has: page.getByRole('heading', { name: 'Last week' }) })
  await expect(recap).toBeVisible()
  await expect(recap.getByText(`/ ${rows.length} dailies`)).toBeVisible()
  await expect(recap.getByText('7 of 7 days')).toBeVisible()
  await expect(recap.getByText('Perfect week').first()).toBeVisible()

  // Hide it, see the line that says so, and bring it back
  await recap.getByRole('button', { name: 'Hide until next week' }).click()
  await expect(page.getByText(/Hidden\. A new recap comes after/)).toBeVisible()
  await page.getByRole('region', { name: 'Last week, hidden' }).getByRole('button', { name: 'Show' }).click()
  await expect(page.getByRole('button', { name: 'Hide until next week' })).toBeVisible()

  await page.goto('/game/genshin')
  const history = page.locator('.gc-panel').filter({ hasText: 'Current run' })
  await expect(history).toBeVisible()
  await expect(history.getByText('Days fully cleared')).toBeVisible()
  await expect(history.getByText(/^Since /)).toBeVisible()
})

test('leaving guest mode deletes the guest and everything they added', async ({ page }) => {
  await startAsGuest(page)
  await page.locator('article').filter({ hasText: 'Wuthering Waves' }).getByRole('button', { name: 'Add' }).click()
  await page.getByRole('button', { name: 'Go to Today' }).click()
  const id = await guestId(page)
  await expect.poll(async () => (await admin.from('games').select('id').eq('user_id', id)).data?.length).toBe(1)

  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await page.getByRole('button', { name: 'Sign in to an account' }).click()
  await page.getByRole('button', { name: 'Delete and sign in' }).click()
  await expect(page.getByRole('button', { name: 'Continue as guest' })).toBeVisible()

  await expect.poll(async () => (await admin.from('games').select('id').eq('user_id', id)).data?.length).toBe(0)
  const { data } = await admin.auth.admin.getUserById(id)
  expect(data.user).toBeNull()
})
