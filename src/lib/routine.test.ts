import { describe, expect, it } from 'vitest'
import { circularMedian, clockLabel, followsRoutine, learnRoutine, minutesOfDay, routineOrder, type RoutineTask } from './routine'

const clock = { timezone: 'Asia/Manila', daily_reset_time: '04:00:00', weekly_reset_day: 1 }
const TZ = 'Asia/Manila'
const now = new Date('2026-12-25T15:00:00Z') // 11 PM in Manila
const task = (id: string, frequency = 'daily', more: Partial<RoutineTask> = {}): RoutineTask =>
  ({ id, title: id.toUpperCase(), frequency, category: 'routine', hidden: false, archived: false, ...more })
const tasks = [task('checkin'), task('commissions'), task('resin'), task('teapot'), task('bosses', 'weekly')]
// Manila evening time on a day `d` days ago: 20:00 + minutes
const evening = (d: number, minutes: number) => new Date(Date.parse('2026-12-25T12:00:00Z') - d * 86_400_000 + minutes * 60_000).toISOString()

function ticks(days: number[], order: [string, number][]) {
  const m = new Map<string, { at: string }[]>()
  for (const d of days) for (const [id, min] of order) m.set(id, [...(m.get(id) ?? []), { at: evening(d, min) }])
  return m
}

describe('learnRoutine', () => {
  it('learns the order I tick dailies in, and when', () => {
    // I always do commissions first, then resin, then the check-in; the teapot only twice
    const c = ticks([1, 2, 3, 4, 5, 6], [['commissions', 5], ['resin', 30], ['checkin', 50]])
    c.set('teapot', [{ at: evening(1, 60) }, { at: evening(2, 60) }])
    const r = learnRoutine(tasks, c, clock, now, TZ)
    expect(r.steps.map((s) => s.id)).toEqual(['commissions', 'resin', 'checkin'])
    expect(r.steps[0]).toMatchObject({ place: 0, days: 6, minutes: 20 * 60 + 5 })
    expect(r.days).toBe(6)
  })

  it('ignores days with a single tick, old ticks and hidden or archived tasks', () => {
    const c = ticks([1, 2, 3], [['commissions', 5], ['resin', 30]])
    c.set('checkin', [{ at: evening(70, 0) }, { at: evening(71, 0) }, { at: evening(72, 0) }])
    const r = learnRoutine([...tasks.slice(0, 1), task('commissions'), task('resin', 'daily', { hidden: true })], c, clock, now, TZ)
    expect(r.days).toBe(0)
    expect(r.steps).toEqual([])
  })

  it('names the weekday I usually clear a weekly on', () => {
    const sundays = ['2026-12-20T13:00:00Z', '2026-12-13T13:00:00Z', '2026-12-06T13:30:00Z', '2026-12-02T13:00:00Z']
    const r = learnRoutine(tasks, new Map([['bosses', sundays.map((at) => ({ at }))]]), clock, now, TZ)
    expect(r.weekly).toEqual([{ id: 'bosses', title: 'BOSSES', weekday: 0, share: 0.75, clears: 4 }])
  })
})

describe('routine order', () => {
  const routine = { steps: [{ id: 'resin' }, { id: 'checkin' }].map((s) => ({ ...s, title: '', place: 0, minutes: 0, days: 3 })), days: 5, weekly: [] }
  it('puts the learned tasks first and keeps the rest in their order, hidden ones included', () => {
    const all = [...tasks, task('hiddenone', 'daily', { hidden: true }), task('gone', 'daily', { archived: true })]
    expect(routineOrder(all, routine)).toEqual(['resin', 'checkin', 'commissions', 'teapot', 'hiddenone'])
  })
  it('knows when the checklist already follows it', () => {
    expect(followsRoutine(tasks, routine)).toBe(false)
    expect(followsRoutine([task('resin'), task('commissions'), task('checkin')], routine)).toBe(true)
  })
})

describe('times of day', () => {
  it('takes the middle of times around midnight correctly', () => {
    expect(circularMedian([23 * 60 + 50, 10, 20])).toBe(10)
    expect(circularMedian([60, 120, 180])).toBe(120)
  })
  it('reads and writes times in a time zone', () => {
    expect(minutesOfDay(new Date('2026-12-25T12:30:00Z'), TZ)).toBe(20 * 60 + 30)
    expect(clockLabel(20 * 60 + 5)).toBe('8:05 PM')
    expect(clockLabel(0)).toBe('12:00 AM')
  })
})
