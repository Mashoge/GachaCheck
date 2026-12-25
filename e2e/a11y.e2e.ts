import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { startAsGuest } from './support'

// G2-8: every main page checked for accessibility problems (axe, WCAG 2.1 A and AA rules), as a guest with
// all three games. Serious and critical problems fail the run; the rest are listed in the report.

async function check(page: Page, name: string, { themed = false } = {}) {
  let axe = new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
  // A game page sits on its game's sky or night, drawn as gradients. axe can't measure text against a
  // gradient and compares it with the black page underneath instead, so every line would fail. Text
  // colours there are checked against the theme's own colours in src/lib/themeContrast.test.ts.
  if (themed) axe = axe.disableRules(['color-contrast'])
  const result = await axe.analyze()
  const bad = result.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
  const lines = bad.map((v) => `${v.id} (${v.impact}): ${v.help}\n  ${v.nodes.slice(0, 8).map((n) => `${n.target.join(' ')}: ${(n.failureSummary ?? '').split('\n').slice(1).join(' ').slice(0, 160)}`).join('\n  ')}`)
  expect(lines, `${name} has accessibility problems`).toEqual([])
}

test('the main pages have no serious accessibility problems', async ({ page }) => {
  test.setTimeout(120_000)
  await startAsGuest(page)
  for (const name of ['Genshin Impact', 'Wuthering Waves', 'Neverness to Everness']) {
    await page.locator('article').filter({ hasText: name }).getByRole('button', { name: 'Add' }).click()
  }
  await page.getByRole('button', { name: 'Go to Today' }).click()
  await expect(page.locator('[data-game="nte"]').first()).toBeVisible()
  await page.waitForTimeout(1500) // let the first-visit moments finish
  await check(page, 'Today')

  for (const [path, name] of [['/game/genshin', 'Genshin page'], ['/game/wuwa', 'WuWa page'], ['/game/nte', 'NTE page'], ['/events', 'Events'], ['/games', 'Games'], ['/reminders', 'Reminders']]) {
    await page.goto(path)
    await page.waitForLoadState('networkidle')
    await page.waitForTimeout(1500)
    await check(page, name, { themed: path.startsWith('/game/') })
  }
})
