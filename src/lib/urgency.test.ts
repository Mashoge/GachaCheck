import { describe, expect, it } from 'vitest'
import { cardDeadline, clockDown, pulseTarget, urgencyOf } from './urgency'
import type { GameCard } from './today'

const NOW = new Date('2026-11-30T03:10:00+08:00')
const inMin = (m: number) => new Date(NOW.getTime() + m * 60_000)

describe('urgency (UX-5)', () => {
  it('steps from calm to soon (3h) to last (1h)', () => {
    expect(urgencyOf(4 * 3_600_000)).toBe('calm')
    expect(urgencyOf(3 * 3_600_000)).toBe('soon')
    expect(urgencyOf(61 * 60_000)).toBe('soon')
    expect(urgencyOf(60 * 60_000)).toBe('last')
  })

  it('counts down the last hour in minutes and seconds', () => {
    expect(clockDown(47 * 60_000 + 5_000)).toBe('47:05')
    expect(clockDown(59_999)).toBe('0:59')
    expect(clockDown(-5_000)).toBe('0:00')
  })

  it('pulses only the soonest deadline still ahead, and only in its last hour', () => {
    expect(pulseTarget([inMin(50), inMin(20), inMin(-5)], NOW)).toBe(inMin(20).getTime())
    expect(pulseTarget([inMin(90)], NOW)).toBeNull()
    expect(pulseTarget([], NOW)).toBeNull()
  })
})

const card = (extra: Partial<GameCard>) =>
  ({ id: 'g', presetId: 'genshin', name: 'Genshin', resetAt: inMin(50), dailyDone: 6, dailyTotal: 6, weeklyDone: 0, weeklyTotal: 0, weeklyResetAt: inMin(50), skipped: false, ...extra }) as GameCard

describe('card urgency (UX-7)', () => {
  it('follows the weekly reset when only weeklies are left', () => {
    expect(cardDeadline(card({ weeklyTotal: 4, weeklyDone: 1 }), NOW)).toMatchObject({ kind: 'weekly', left: 3, urgency: 'last' })
  })
  it('lets the dailies lead on a tie, and the sooner deadline win otherwise', () => {
    expect(cardDeadline(card({ dailyDone: 4, weeklyTotal: 2 }), NOW)).toMatchObject({ kind: 'daily', left: 2 })
    expect(cardDeadline(card({ dailyDone: 4, resetAt: inMin(170), weeklyTotal: 2, weeklyResetAt: inMin(90) }), NOW)).toMatchObject({ kind: 'weekly', urgency: 'soon' })
  })
  it('is calm with nothing left, far deadlines, or a resting game', () => {
    expect(cardDeadline(card({}), NOW)).toBeNull()
    expect(cardDeadline(card({ weeklyTotal: 3, weeklyResetAt: inMin(60 * 30) }), NOW)).toBeNull()
    expect(cardDeadline(card({ weeklyTotal: 3, skipped: true }), NOW)).toBeNull()
  })
})
