import { describe, expect, it } from 'vitest'
import { meterStops } from './meterStops'

describe('meterStops', () => {
  it('puts one stop per daily, lit with the same maths as the fill', () => {
    const stops = meterStops(6)
    expect(stops).toHaveLength(6)
    expect(stops[5]).toBe(100)
    // 1 of 6 done fills exactly to the first stop, so it lights
    expect((1 / 6) * 100 >= stops[0]).toBe(true)
    expect((1 / 6) * 100 >= stops[1]).toBe(false)
  })

  it('uses quarters for stamina, a single daily or a very long list', () => {
    expect(meterStops()).toEqual([25, 50, 75, 100])
    expect(meterStops(1)).toEqual([25, 50, 75, 100])
    expect(meterStops(20)).toEqual([25, 50, 75, 100])
  })
})
