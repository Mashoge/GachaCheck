import { describe, expect, it } from 'vitest'
import { formatFull, hourLabel, playHourCounts, spendTimes, staminaWasted, usualHours, type LogRow } from './playHistory'

const t0 = Date.parse('2026-12-20T00:00:00Z')
const at = (h: number) => new Date(t0 + h * 3_600_000)
const row = (h: number, value: number, meter = 'resin', cap = 200, mpp = 8): LogRow =>
  ({ meter_id: meter, value, cap, minutes_per_point: mpp, recorded_at: at(h).toISOString() })
const meters = [
  { id: 'resin', name: 'Original Resin', fills_when_full_of: null },
  { id: 'crystals', name: 'Waveplate Crystals', fills_when_full_of: 'plates' },
]

describe('staminaWasted', () => {
  it('counts what refilled past the cap until the next value, and until now', () => {
    // 184/200 at 0h: full after 128 min, then full until 10h (472 min = 59 points), spent to 40 at 10h,
    // full again at 10h + 160×8 min = 31h20m, and now is 34h → 160 min = 20 points
    const w = staminaWasted(meters, [row(0, 184), row(10, 40)], at(-100), at(34))
    expect(w.meters).toEqual([{ id: 'resin', name: 'Original Resin', points: 79, fullMs: (472 + 160) * 60_000 }])
    expect(w.since).toEqual(at(0))
  })

  it('only counts from the start of the window', () => {
    const w = staminaWasted(meters, [row(0, 200)], at(30), at(34))
    expect(w.meters[0]).toMatchObject({ points: 30, fullMs: 4 * 3_600_000 })
    expect(w.since).toEqual(at(30))
  })

  it('leaves out meters that catch overflow, and meters with no log yet', () => {
    expect(staminaWasted(meters, [row(0, 480, 'crystals', 480, 12)], at(-1), at(5)).meters).toEqual([])
    expect(staminaWasted(meters, [], at(-1), at(5))).toEqual({ meters: [], since: null })
  })
})

describe('spendTimes', () => {
  it('finds the values that went down, not the refills', () => {
    expect(spendTimes([row(0, 100), row(2, 115), row(3, 40), row(9, 85)])).toEqual([at(3)])
  })
})

describe('play hours', () => {
  const evenings = Array.from({ length: 8 }, (_, d) => [at(d * 24 + 20), at(d * 24 + 20.5), at(d * 24 + 21.2)]).flat()

  it('groups ticks into sessions and counts each hour a session touched once', () => {
    const { counts, sessions } = playHourCounts([at(20), at(20.2), at(20.9), at(23)], (d) => d.getUTCHours())
    expect(sessions).toBe(2)
    expect(counts[20]).toBe(1)
    expect(counts[23]).toBe(1)
  })

  it('names the usual stretch once there are enough sessions', () => {
    const { counts, sessions } = playHourCounts([...evenings, at(9), at(33)], (d) => d.getUTCHours())
    expect(usualHours(counts, sessions)).toEqual({ from: 20, to: 22 })
    expect(usualHours(counts, 3)).toBeNull()
  })

  it('names nothing when sessions are spread over the day', () => {
    const counts = Array(24).fill(1)
    expect(usualHours(counts, 24)).toBeNull()
  })

  it('wraps past midnight', () => {
    const late = Array.from({ length: 7 }, (_, d) => [at(d * 24 + 23.5), at(d * 24 + 24.2)]).flat()
    const { counts, sessions } = playHourCounts(late, (d) => d.getUTCHours())
    expect(usualHours(counts, sessions)).toEqual({ from: 23, to: 1 })
  })

  it('writes hours and lengths plainly', () => {
    expect([hourLabel(0), hourLabel(12), hourLabel(20)]).toEqual(['12 AM', '12 PM', '8 PM'])
    expect([formatFull(20 * 60_000), formatFull(5 * 3_600_000), formatFull(80 * 3_600_000)]).toEqual(['under an hour', '5 hours', '3 days'])
  })
})
