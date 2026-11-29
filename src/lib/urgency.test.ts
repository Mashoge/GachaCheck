import { describe, expect, it } from 'vitest'
import { clockDown, pulseTarget, urgencyOf } from './urgency'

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
