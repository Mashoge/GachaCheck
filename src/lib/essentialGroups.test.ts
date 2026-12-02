import { describe, expect, it } from 'vitest'
import { essentialGroups } from './doNext'
import type { Game, Task, TodayData } from './today'

const MON_NOON = new Date('2026-11-16T12:00:00+08:00')
const task = (id: string, key: string, extra: Partial<Task> = {}) =>
  ({ id, title: id, frequency: 'daily', category: 'routine', hidden: false, optional: false, archived: false, weekly_target: null, monthly_day: null, cycle_anchor: null, cycle_days: null, cycle_ends_at: null, preset_key: key, ...extra }) as unknown as Task
const game = (id: string, tasks: Task[], extra: Partial<Game> = {}) =>
  ({ id, name: id, preset_id: id, timezone: 'Etc/GMT-8', daily_reset_time: id === 'nte' ? '05:00' : '04:00', weekly_reset_day: 1, tasks, stamina_meters: [], ...extra }) as unknown as Game
const data = (games: Game[], done: string[] = []): TodayData =>
  ({ games, completions: new Map(done.map((id) => [id, [{ id: `c-${id}`, at: '2026-11-16T08:00:00+08:00' }]])), events: [] })

describe('Essentials banners (UX-10)', () => {
  it('groups each game\'s essentials, done or not, games with something left first', () => {
    const d = data([
      game('genshin', [task('G commissions', 'commissions'), task('G resin', 'spend-resin'), task('G expeditions', 'expeditions')]),
      game('wuwa', [task('W activity', 'daily-activity'), task('W plates', 'spend-waveplates')]),
    ], ['W activity', 'W plates', 'G resin'])
    const groups = essentialGroups(d, MON_NOON)
    expect(groups.map((g) => [g.gameName, g.left, g.chips.map((c) => [c.item.task.title, c.done])])).toEqual([
      ['genshin', 1, [['G commissions', false], ['G resin', true]]], // expeditions isn't essential
      ['wuwa', 0, [['W activity', true], ['W plates', true]]],
    ])
  })

  it('leaves out resting games and games without essentials', () => {
    const d = data([
      game('genshin', [task('G commissions', 'commissions')], { skipped_until: '2026-11-17T04:00:00+08:00' }),
      game('nte', [task('mine', 'my-own')]),
    ])
    expect(essentialGroups(d, MON_NOON)).toEqual([])
  })
})

describe('Counted weeklies on the Essentials card (TOD-11)', () => {
  const FRI_NOON = new Date('2026-11-20T12:00:00+08:00') // Fri, Sat, Sun left
  const with_ = (days: string[]) =>
    ({
      games: [game('genshin', [task('G commissions', 'commissions'), task('Temper', 'temper', { weekly_target: 5, optional: true })])],
      completions: new Map([['Temper', days.map((d, i) => ({ id: `t${i}`, at: `${d}T10:00:00+08:00` }))]]),
      events: [],
    }) as unknown as TodayData
  const temper = (d: TodayData) => essentialGroups(d, FRI_NOON)[0].chips.find((c) => c.item.task.title === 'Temper')

  it('joins on a day with no spare days, and stays ticked once today is in', () => {
    expect(temper(with_(['2026-11-16', '2026-11-17']))).toMatchObject({ done: false, item: { counted: { count: 2, target: 5, level: 'tight' } } })
    expect(temper(with_(['2026-11-16', '2026-11-17', '2026-11-20']))).toMatchObject({ done: true, completionIds: ['t2'] })
  })
  it('stays off with days to spare, or out of reach', () => {
    expect(temper(with_(['2026-11-16', '2026-11-17', '2026-11-18']))).toBeUndefined()
    expect(temper(with_(['2026-11-16']))).toBeUndefined()
  })
})
