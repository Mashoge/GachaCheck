import { describe, expect, it } from 'vitest'
import { doNextItems } from './doNext'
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

  it('adds weeklies only in their last day', () => {
    const d = data([game('genshin', [task('Weekly bosses', { frequency: 'weekly' })])])
    expect(titles(d, MON_NOON)).toEqual([])
    expect(titles(d, SUN_NOON)).toEqual(['Weekly bosses'])
  })

  it('keeps only currency and stamina in Essentials, plus anything about to be lost', () => {
    const d = data([game('genshin', [
      task('Daily commissions', { preset_key: 'commissions' }),
      task('Collect and send expeditions', { preset_key: 'expeditions' }),
      task('My own task'),
      task('Weekly bosses', { frequency: 'weekly', preset_key: 'weekly-bosses' }),
    ])])
    expect(titles(d, SUN_NOON, 'essentials')).toEqual(['Daily commissions', 'Weekly bosses'])
    // Same deadline (Monday 04:00): essentials first, then the game's own order
    expect(titles(d, SUN_NOON, 'everything')).toEqual(['Daily commissions', 'Weekly bosses', 'Collect and send expeditions', 'My own task'])
  })

  it('records a tick against the current period', () => {
    const [item] = doNextItems(data([game('genshin', [task('d')])]), MON_NOON, 'everything')
    expect(item.periodStart.toISOString()).toBe(new Date('2026-11-16T04:00:00+08:00').toISOString())
    expect(item.dueAt.toISOString()).toBe(new Date('2026-11-17T04:00:00+08:00').toISOString())
  })
})
