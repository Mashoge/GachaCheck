import { expect, test } from '@playwright/test'
import { admin, guestId, startAsGuest } from './support'

// G2-15: what the PC helper brings from HoYoLAB moves the Story panel on by itself. The helper itself needs
// a real HoYoLAB account, so this puts its result where sync_genshin keeps it (game_story.hoyolab).

test('the Story panel follows HoYoLAB forward, fills in exploration, and keeps up with a new act', async ({ page }) => {
  await startAsGuest(page)
  await page.locator('article').filter({ hasText: 'Genshin Impact' }).getByRole('button', { name: 'Add' }).click()
  await page.getByRole('button', { name: 'Go to Today' }).click()
  await expect(page.locator('[data-game="genshin"]').first()).toBeVisible()

  const id = await guestId(page)
  const { data: game } = await admin.from('games').select('id').eq('user_id', id).eq('preset_id', 'genshin').single()
  const hoyolab = (title: string, extra = {}) => ({
    quests: [{ num: 'Chapter VII: Act VII', title, status: 'StatusOngoing' }], all_main_done: false,
    story_at: new Date().toISOString(), ...extra,
  })

  // You last tapped Act V, and HoYoLAB shows Act VII in progress
  const { error } = await admin.from('game_story').insert({
    game_id: game!.id, user_id: id, status: 'on', step_key: 'g7-5', exploration: { Snezhnaya: { v: 3 } },
    hoyolab: hoyolab('To a Dawn Unstained', { exploration: { 'Nod Krai': { v: 72.4 } }, explored_at: new Date().toISOString() }),
  })
  expect(error).toBeNull()

  await page.goto('/game/genshin')
  const panel = page.locator('#story-panel')
  await expect(panel.locator('.gc-story-name', { hasText: 'To a Dawn Unstained' })).toBeVisible()
  await expect(panel.getByText(/^Kept up from HoYoLAB/)).toBeVisible()
  await expect(panel.getByText('Nod-Krai', { exact: true })).toBeVisible()
  await expect(panel.getByText('Snezhnaya', { exact: true })).toBeVisible() // what you typed stays

  // Saved, so it's the same everywhere
  const saved = async () => (await admin.from('game_story').select('step_key, exploration').eq('game_id', game!.id).single()).data
  await expect.poll(async () => (await saved())?.step_key).toBe('g7-7')
  expect((await saved())?.exploration).toEqual({ Snezhnaya: { v: 3 }, 'Nod-Krai': { v: 72.4 } })

  // Caught up, then a version GachaCheck doesn't know yet: shown as "Now" anyway, after coming back to the app
  await admin.from('game_story').update({ step_key: 'end@g7-8', hoyolab: hoyolab('An Act From the Future') }).eq('game_id', game!.id)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(panel.locator('.gc-story-name', { hasText: 'An Act From the Future' })).toBeVisible()
  await expect(panel.getByText('Chapter VII: Act VII, new in this version')).toBeVisible()
})
