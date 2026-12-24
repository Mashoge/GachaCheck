import { describe, expect, it } from 'vitest'
import { lastReport, timerLines, todayTimerLines, type TimerRow } from './gameTimers'

const NOW = new Date('2026-12-24T12:00:00Z')
const at = (mins: number) => new Date(NOW.getTime() + mins * 60_000).toISOString()
const row = (key: string, ready: string | null, value: number | null, max: number | null): TimerRow => ({ key, ready_at: ready, value, max, updated_at: at(-5) })

describe('timerLines', () => {
  it('counts down to expeditions and says when they are all back', () => {
    expect(timerLines([row('expeditions', at(80), 2, 5)], NOW)[0]).toMatchObject({ sub: '5 out', right: '1h 20m', ready: false })
    expect(timerLines([row('expeditions', at(-1), 2, 5)], NOW)[0]).toMatchObject({ sub: 'All 5 back', right: 'Ready', ready: true })
    expect(timerLines([row('expeditions', null, 0, 0)], NOW)[0]).toMatchObject({ sub: 'None out', right: 'Send some' })
  })

  it('shows the Transformer ready or on cooldown, and the boss discounts left', () => {
    expect(timerLines([row('transformer', at(-10), null, null)], NOW)[0]).toMatchObject({ right: 'Ready', ready: true })
    expect(timerLines([row('transformer', at(60 * 24 * 3), null, null)], NOW)[0].ready).toBe(false)
    expect(timerLines([row('boss-discounts', null, 1, 3)], NOW)[0]).toMatchObject({ sub: '1 of 3 left this week', right: '1 left' })
    expect(timerLines([row('boss-discounts', null, 0, 3)], NOW)[0]).toMatchObject({ sub: 'All used this week', right: 'Done' })
  })

  it('keeps a fixed order and skips what the helper never sent', () => {
    const lines = timerLines([row('boss-discounts', null, 1, 3), row('transformer', at(5), null, null), row('expeditions', at(5), 0, 5)], NOW)
    expect(lines.map((l) => l.key)).toEqual(['expeditions', 'transformer', 'boss-discounts'])
    expect(timerLines(undefined, NOW)).toEqual([])
  })
})

describe('todayTimerLines', () => {
  it('shows expeditions always and the Transformer only when ready', () => {
    const rows = [row('expeditions', at(5), 0, 5), row('transformer', at(5), null, null), row('boss-discounts', null, 1, 3)]
    expect(todayTimerLines(rows, NOW).map((l) => l.key)).toEqual(['expeditions'])
    expect(todayTimerLines([...rows.slice(0, 1), row('transformer', at(-5), null, null)], NOW).map((l) => l.key)).toEqual(['expeditions', 'transformer'])
  })
})

describe('lastReport', () => {
  it('is the newest update', () => {
    expect(lastReport([{ ...row('expeditions', null, 0, 0), updated_at: at(-30) }, row('transformer', null, null, null)])?.toISOString()).toBe(at(-5))
    expect(lastReport([])).toBeNull()
  })
})
