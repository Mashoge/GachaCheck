import { describe, expect, it } from 'vitest'
import { tickBurst } from './tickMoment'

describe('tickBurst', () => {
  it('counts ticks inside the window and forgets older ones', () => {
    const times: number[] = []
    expect(tickBurst(times, 0)).toBe(1)
    expect(tickBurst(times, 1000)).toBe(2)
    expect(tickBurst(times, 2000)).toBe(3)
    expect(tickBurst(times, 3000)).toBe(4) // a fourth quick tick: the flourish is dropped
    expect(tickBurst(times, 9000)).toBe(1) // after a pause it plays again
  })
})
