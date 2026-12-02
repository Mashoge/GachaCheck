import { describe, expect, it } from 'vitest'
import { countedPace, doNextItems, paceOf, weekEndGroups } from './doNext'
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

describe('Counted "N a week" tasks in Do next (TOD-11)', () => {
  const FRI_NOON = new Date('2026-11-20T12:00:00+08:00') // Fri, Sat, Sun left: 3 days
  const at = (...days: string[]) => days.map((d, i) => ({ id: `t${i}`, at: `${d}T10:00:00+08:00` }))
  const withTicks = (ticks: { id: string; at: string }[], extra: Partial<Task> = {}): TodayData =>
    ({ games: [game('genshin', [task('Temper', { weekly_target: 5, optional: true, ...extra })])], completions: new Map([['Temper', ticks]]), events: [] }) as unknown as TodayData

  it('joins only on a day with none to spare, with where it stands', () => {
    const tight = withTicks(at('2026-11-16', '2026-11-17')) // 2 of 5, 3 days left: needs all three
    const items = doNextItems(tight, FRI_NOON, 'everything')
    expect(items.map((i) => [i.task.title, i.counted])).toEqual([['Temper', { count: 2, target: 5, level: 'tight' }]])
    expect(items[0].dueAt.toISOString()).toBe('2026-11-20T20:00:00.000Z') // lost if today passes: the daily reset
    expect(doNextItems(withTicks(at('2026-11-16', '2026-11-17', '2026-11-18')), FRI_NOON, 'everything')).toEqual([]) // a day to spare
  })

  it('stays out once done today, once the week is met, when out of reach, when hidden, and in Essentials', () => {
    expect(doNextItems(withTicks(at('2026-11-16', '2026-11-20')), FRI_NOON, 'everything')).toEqual([]) // ticked today
    expect(doNextItems(withTicks(at('2026-11-16')), FRI_NOON, 'everything')).toEqual([]) // 1 of 5 with 3 days: out of reach
    expect(doNextItems(withTicks(at('2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20')), FRI_NOON, 'everything')).toEqual([])
    expect(doNextItems(withTicks(at('2026-11-16', '2026-11-17'), { hidden: true }), FRI_NOON, 'everything')).toEqual([])
    expect(doNextItems(withTicks(at('2026-11-16', '2026-11-17')), FRI_NOON, 'essentials')).toEqual([])
  })

  it('on the last day, 4 of 5 means today is the last chance', () => {
    const [item] = doNextItems(withTicks(at('2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19')), SUN_NOON, 'everything')
    expect(item.counted).toEqual({ count: 4, target: 5, level: 'last' })
  })
})

describe('countedPace', () => {
  it('counts whole days left, today included, and what is needed', () => {
    const period = { end: new Date('2026-11-23T04:00:00+08:00') }
    expect(countedPace({ count: 2, target: 5, today: false, period }, new Date('2026-11-20T12:00:00+08:00'))).toEqual({ daysLeft: 3, needed: 3, slack: 0 })
    expect(countedPace({ count: 3, target: 5, today: true, period }, new Date('2026-11-20T12:00:00+08:00'))).toEqual({ daysLeft: 3, needed: 2, slack: 0 })
    expect(countedPace({ count: 1, target: 5, today: false, period }, new Date('2026-11-22T03:00:00+08:00')).slack).toBe(-2) // before Sunday's 04:00 reset it's still Saturday: 2 days left
  })
})

describe('paceOf', () => {
  const period = { end: new Date('2026-11-23T04:00:00+08:00') } // the week ends Monday 04:00
  const FRI = new Date('2026-11-20T12:00:00+08:00') // 3 days left
  const SUN = new Date('2026-11-22T12:00:00+08:00') // 1 day left
  const p = (count: number, today = false) => ({ count, target: 5, done: count >= 5, today, period })
  it('climbs from calm to last as the spare days run out', () => {
    expect(paceOf(p(4), FRI)).toEqual({ level: 'calm', label: '2 days to spare', lost: 0 })
    expect(paceOf(p(3), FRI)).toEqual({ level: 'spare', label: '1 day to spare', lost: 0 })
    expect(paceOf(p(2), FRI)).toEqual({ level: 'tight', label: 'no days to spare', lost: 0 })
    expect(paceOf(p(4), SUN)).toEqual({ level: 'last', label: 'last chance today', lost: 0 })
  })
  it('eases off once today is in, and says so when it is out of reach or met', () => {
    expect(paceOf(p(3, true), FRI).level).toBe('spare')
    expect(paceOf(p(2), SUN)).toEqual({ level: 'out', label: 'out of reach this week', lost: 2 }) // 2 of 5 with Sunday left: 3 needed, 1 day
    expect(paceOf(p(5), SUN).level).toBe('done')
  })
})
