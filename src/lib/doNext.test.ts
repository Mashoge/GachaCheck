import { describe, expect, it } from 'vitest'
import { doNextItems, weekEndGroups } from './doNext'
import type { Game, Task, TodayData } from './today'

const MON_NOON = new Date('2026-11-16T12:00:00+08:00')
const SUN_NOON = new Date('2026-11-22T12:00:00+08:00') // the weekly reset is Monday 04:00

const task = (id: string, extra: Partial<Task> = {}) =>
  ({ id, title: id, frequency: 'daily', category: 'routine', hidden: false, optional: false, archived: false, weekly_target: null, monthly_day: null, cycle_anchor: null, cycle_days: null, cycle_ends_at: null, preset_key: null, ...extra }) as unknown as Task
const game = (id: string, tasks: Task[], extra: Partial<Game> = {}) =>
  ({ id, name: id, preset_id: id, timezone: 'Etc/GMT-8', daily_reset_time: id === 'nte' ? '05:00' : '04:00', weekly_reset_day: 1, tasks, stamina_meters: [], ...extra }) as unknown as Game
const data = (games: Game[], done: string[] = []): TodayData =>
  ({ games, completions: new Map(done.map((id) => [id, [{ id: `c-${id}`, at: '2026-11-16T08:00:00+08:00' }]])), events: [] })
const titles = (d: TodayData, now: Date, view: 'essentials' | 'everything' = 'everything') => doNextItems(d, now, view).map((i) => i.task.title)

describe('Do next (TOD-9)', () => {
  it('lists the dailies left across games, soonest reset first', () => {
    const d = data([
      game('nte', [task('NTE daily')]),
      game('genshin', [task('Genshin done'), task('Genshin open')]),
    ], ['Genshin done'])
    expect(titles(d, MON_NOON)).toEqual(['Genshin open', 'NTE daily'])
  })

  it('leaves out optional, hidden, skipped, counted and resting', () => {
    const d = data([
      game('genshin', [
        task('optional', { optional: true }),
        task('hidden', { hidden: true }),
        task('skipped', { skipped_until: '2026-11-17T04:00:00+08:00' }),
        task('counted', { weekly_target: 5 }),
        task('kept'),
      ]),
      game('wuwa', [task('resting game')], { skipped_until: '2026-11-17T04:00:00+08:00' }),
    ])
    expect(titles(d, MON_NOON)).toEqual(['kept'])
  })

  it('leaves weeklies to the Week ends bar, which shows only on the last day', () => {
    const d = data([
      game('genshin', [task('Weekly bosses', { frequency: 'weekly' }), task('Done weekly', { frequency: 'weekly' }), task('Counted', { frequency: 'weekly', weekly_target: 5 })]),
      game('wuwa', [task('Weekly shop', { frequency: 'weekly' }), task('Weekly activity points', { frequency: 'weekly', preset_key: 'weekly-activity' })]),
      game('nte', [task('NTE weekly', { frequency: 'weekly' })], { skipped_until: '2026-11-23T05:00:00+08:00' }),
    ], ['Done weekly'])
    expect(titles(d, SUN_NOON)).toEqual([])
    expect(weekEndGroups(d, MON_NOON)).toEqual([])
    const groups = weekEndGroups(d, SUN_NOON)
    expect(groups.map((g) => [g.gameName, g.items.map((i) => i.task.title)])).toEqual([
      ['genshin', ['Weekly bosses']],
      ['wuwa', ['Weekly activity points', 'Weekly shop']], // essential first
    ])
    expect(groups[0].dueAt.toISOString()).toBe(new Date('2026-11-23T04:00:00+08:00').toISOString())
  })

  it('keeps only currency, stamina and endgame in Essentials', () => {
    const d = data([game('genshin', [
      task('Daily commissions', { preset_key: 'commissions' }),
      task('Collect and send expeditions', { preset_key: 'expeditions' }),
      task('My own task'),
      task('Weekly bosses', { frequency: 'weekly', preset_key: 'weekly-bosses' }),
    ])])
    expect(titles(d, SUN_NOON, 'essentials')).toEqual(['Daily commissions'])
    // Essentials first, then the game's own order
    expect(titles(d, SUN_NOON, 'everything')).toEqual(['Daily commissions', 'Collect and send expeditions', 'My own task'])
  })

  it('takes turns between games on the same deadline', () => {
    const d = data([
      game('genshin', [task('G1', { preset_key: 'commissions' }), task('G2', { preset_key: 'spend-resin' }), task('G3', { preset_key: 'hoyolab' })]),
      game('wuwa', [task('W1', { preset_key: 'daily-activity' }), task('W2', { preset_key: 'spend-waveplates' })]),
    ])
    expect(titles(d, MON_NOON, 'essentials')).toEqual(['G1', 'W1', 'G2', 'W2', 'G3'])
  })

  it('records a tick against the current period', () => {
    const [item] = doNextItems(data([game('genshin', [task('d')])]), MON_NOON, 'everything')
    expect(item.periodStart.toISOString()).toBe(new Date('2026-11-16T04:00:00+08:00').toISOString())
    expect(item.dueAt.toISOString()).toBe(new Date('2026-11-17T04:00:00+08:00').toISOString())
  })
})
