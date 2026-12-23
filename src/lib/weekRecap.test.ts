import { describe, expect, it } from 'vitest'
import { buildWeekRecap, recapVisible, recapWeekKey, weekLabel, weekRange, weekSummary } from './weekRecap'
import type { TodayData } from './today'

// Manila, reset 04:00, weeks start Monday. "Now" is Wednesday Dec 23, so last week is Mon Dec 14 – Sun Dec 20.
const NOW = new Date('2026-12-23T12:00:00+08:00')
const clock = { timezone: 'Asia/Manila', daily_reset_time: '04:00', weekly_reset_day: 1 }

type T = { id: string; frequency: string; category: string | null; hidden: boolean; optional: boolean; archived: boolean; weekly_target: number | null; created_at: string }
const task = (id: string, extra: Partial<T> = {}): T => ({
  id, frequency: 'daily', category: null, hidden: false, optional: false, archived: false, weekly_target: null,
  created_at: '2026-11-01T00:00:00Z', ...extra,
})
const game = (id: string, preset: string | null, tasks: T[]) => ({
  id, name: preset === 'genshin' ? 'Genshin Impact' : preset === 'wuwa' ? 'Wuthering Waves' : preset === 'nte' ? 'Neverness to Everness' : id,
  preset_id: preset, ...clock, tasks,
})

// Ticks on Manila calendar days (10 AM, well after the 04:00 reset)
function ticks(map: Record<string, string[]>): TodayData['completions'] {
  const out: TodayData['completions'] = new Map()
  let n = 0
  for (const [taskId, days] of Object.entries(map)) {
    out.set(taskId, days.map((d) => ({ id: `c${n++}`, at: `${d}T10:00:00+08:00` })))
  }
  return out
}
const range = (from: number, to: number, month = '12') => Array.from({ length: to - from + 1 }, (_, i) => `2026-${month}-${String(from + i).padStart(2, '0')}`)

describe('buildWeekRecap', () => {
  const genshin = game('g1', 'genshin', [task('a'), task('b'), task('w1', { frequency: 'weekly' })])
  const nte = game('g2', 'nte', [task('x'), task('y')])

  it('counts each day of last week per game, with full days, weeklies and the perfect week', () => {
    const completions = ticks({
      a: range(1, 20), b: range(1, 20), w1: ['2026-12-16'],
      x: ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-19', '2026-12-20'],
      y: ['2026-12-14', '2026-12-15', '2026-12-19', '2026-12-20'],
    })
    const r = buildWeekRecap({ games: [genshin, nte] as never, completions }, NOW)!
    const [g, n] = r.games
    expect(g.days.map((d) => d!.done)).toEqual([2, 2, 2, 2, 2, 2, 2])
    expect(g.perfect).toBe(true)
    expect(g.weeklyDone).toBe(1)
    expect(g.weeklyTotal).toBe(1)
    expect(g.run).toBe(20) // Dec 1 to Dec 20
    expect(g.note).toBe('On a 20-day run')
    expect(n.days.map((d) => d!.done)).toEqual([2, 2, 1, 0, 0, 2, 2])
    expect(n.fullDays).toBe(4)
    expect(n.perfect).toBe(false)
    expect(n.note).toBe('Back on it since Saturday')
    expect(r.done).toBe(14 + 9)
    expect(r.total).toBe(28)
    expect(r.insight?.text).toBe('NTE slips first on busy days: Thursday and Friday went by while the other game stayed done.')
    expect(weekRange(r.weekStart, r.weekEnd, 'Asia/Manila')).toBe('Dec 14 – 20')
  })

  it('compares with the two weeks before', () => {
    const completions = ticks({ a: [...range(1, 6), ...range(8, 12), ...range(14, 20)], b: [...range(1, 3), ...range(14, 20)] })
    const r = buildWeekRecap({ games: [game('g1', 'genshin', [task('a'), task('b')])] as never, completions }, NOW)!
    expect(r.totals.map((t) => t?.done)).toEqual([6 + 3, 5, 14])
    expect(r.label).toBe('Full clear')
    expect(r.summary).toBe('9 more than the week before, and a perfect week in Genshin.')
  })

  it("doesn't count a daily before it existed, and counts a removed one only where it was ticked", () => {
    const completions = ticks({ a: range(14, 20), late: ['2026-12-19', '2026-12-20'], gone: ['2026-12-14'] })
    const g = game('g1', 'genshin', [
      task('a'),
      task('late', { created_at: '2026-12-18T23:00:00Z' }), // added Saturday Dec 19, Manila
      task('gone', { archived: true }),
    ])
    const r = buildWeekRecap({ games: [g] as never, completions }, NOW)!
    expect(r.games[0].days.map((d) => d && `${d.done}/${d.total}`)).toEqual(['2/2', '1/1', '1/1', '1/1', '1/1', '2/2', '2/2'])
  })

  it('leaves out optional, hidden, endgame and "N days a week" tasks like Today does', () => {
    const g = game('g1', 'wuwa', [
      task('a'), task('opt', { optional: true }), task('hid', { hidden: true }),
      task('end', { category: 'endgame' }), task('tgt', { weekly_target: 5 }),
    ])
    const r = buildWeekRecap({ games: [g] as never, completions: ticks({ a: range(14, 20) }) }, NOW)!
    expect(r.games[0].days.every((d) => d!.total === 1)).toBe(true)
    expect(r.games[0].name).toBe('WuWa')
  })

  it('uses the time of the reset, not midnight', () => {
    // 2 AM Tuesday Manila still belongs to Monday's day (reset 04:00)
    const completions: TodayData['completions'] = new Map([['a', [{ id: 'c', at: '2026-12-15T02:00:00+08:00' }]]])
    const r = buildWeekRecap({ games: [game('g1', 'genshin', [task('a')])] as never, completions }, NOW)!
    expect(r.games[0].days.map((d) => d!.done)).toEqual([1, 0, 0, 0, 0, 0, 0])
    expect(r.games[0].note).toBe('6 days with some left')
  })

  it('has nothing to show without any dailies', () => {
    expect(buildWeekRecap({ games: [], completions: new Map() }, NOW)).toBeNull()
    expect(buildWeekRecap({ games: [game('g1', 'genshin', [task('a', { created_at: '2026-12-22T00:00:00Z' })])] as never, completions: new Map() }, NOW)).toBeNull()
  })
})

describe('weekLabel', () => {
  const t = (done: number, total = 100) => ({ done, total, byGame: [done] })
  const g = [{ perfect: false, countedDays: 7 }]
  it('picks one honest label', () => {
    expect(weekLabel([{ perfect: true, countedDays: 7 }], [t(80), t(90), t(100)])).toBe('Full clear')
    expect(weekLabel(g, [t(90), t(60), t(85)])).toBe('Comeback week')
    expect(weekLabel(g, [t(84), t(89), t(97)])).toBe('Best week in a month')
    expect(weekLabel(g, [t(99), t(89), t(97)])).toBe('Better than last week')
    expect(weekLabel(g, [t(99), t(95), t(90)])).toBe('Steady week')
    expect(weekLabel(g, [t(99), t(95), t(40)])).toBe('Busy week')
    expect(weekLabel(g, [t(99), t(95), t(70)])).toBeNull()
    expect(weekLabel(g, [null, null, null])).toBeNull()
  })
})

describe('weekSummary', () => {
  it('says the change and any perfect weeks', () => {
    const t = (done: number) => ({ done, total: 100, byGame: [done] })
    expect(weekSummary([{ perfect: false, name: 'NTE' }], [null, t(10), t(7)])).toBe('3 fewer than the week before.')
    expect(weekSummary([{ perfect: true, name: 'Genshin' }, { perfect: true, name: 'WuWa' }], [null, null, t(7)])).toBe('A perfect week in Genshin and WuWa.')
    expect(weekSummary([{ perfect: false, name: 'NTE' }], [null, null, t(7)])).toBe('Your first week with GachaCheck history.')
  })
})

describe('recapVisible', () => {
  it('shows from the weekly reset for three days, unless hidden for that week', () => {
    const mon = new Date('2026-12-21T05:00:00+08:00')
    const thu = new Date('2026-12-24T05:00:00+08:00')
    expect(recapVisible(clock, mon, null)).toBe(true)
    expect(recapVisible(clock, NOW, null)).toBe(true) // Wednesday
    expect(recapVisible(clock, thu, null)).toBe(false)
    expect(recapVisible(clock, mon, recapWeekKey(clock, mon))).toBe(false)
    expect(recapVisible(clock, thu, null, true)).toBe(true) // ?recap previews it any day
  })
})
