import { expect, test } from '@playwright/test'
import { admin, guestId, startAsGuest } from './support'

// G2-12: the routine is learned from ticks, and one button orders the checklist that way.

test('learns the order I tick dailies in and orders the checklist that way', async ({ page }) => {
  await startAsGuest(page)
  await page.locator('article').filter({ hasText: 'Genshin Impact' }).getByRole('button', { name: 'Add' }).click()
  await page.getByRole('button', { name: 'Go to Today' }).click()
  await expect(page.locator('[data-game="genshin"]').first()).toBeVisible()

  const id = await guestId(page)
  const { data: game } = await admin.from('games').select('id, tasks(id, title, sort_order, frequency, category, hidden, archived)').eq('user_id', id).eq('preset_id', 'genshin').single()
  const dailies = game!.tasks
    .filter((t) => t.frequency === 'daily' && t.category === 'routine' && !t.hidden && !t.archived)
    .sort((a, b) => a.sort_order - b.sort_order)
  const mine = dailies.slice(0, 3).reverse() // I do the checklist's first three backwards

  // Six evenings, each a day earlier, ten minutes between ticks
  const rows = []
  for (let d = 1; d <= 6; d++) {
    for (const [i, t] of mine.entries()) {
      const at = new Date(Date.now() - d * 86_400_000 + i * 600_000)
      rows.push({ user_id: id, task_id: t.id, period_start: new Date(at.getTime() - 3_600_000).toISOString(), completed_at: at.toISOString() })
    }
  }
  expect((await admin.from('completions').insert(rows)).error).toBeNull()

  await page.goto('/game/genshin')
  const panel = page.locator('section.gc-panel').filter({ has: page.getByRole('heading', { name: 'Your routine' }) })
  await expect(panel.locator('.gc-routine li')).toHaveText(mine.map((t) => new RegExp(t.title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))))

  await panel.getByRole('button', { name: 'Order my checklist this way' }).click()
  await expect(panel.getByText('Done. Your checklist now follows this order.')).toBeVisible()
  const { data: after } = await admin.from('tasks').select('id, sort_order').in('id', mine.map((t) => t.id))
  const order = [...after!].sort((a, b) => a.sort_order - b.sort_order).map((t) => t.id)
  expect(order).toEqual(mine.map((t) => t.id))
})
