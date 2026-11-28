import { describe, expect, it } from 'vitest'
import { spendButtons } from './presets'

describe('spend buttons (STA-7)', () => {
  it("uses the meter's own list, then its game's usual costs, then 20/40/60", () => {
    expect(spendButtons({ spend_presets: [30], preset_key: 'pixels' })).toEqual([30])
    expect(spendButtons({ spend_presets: [], preset_key: 'pixels' })).toEqual([40, 60, 80])
    expect(spendButtons({ spend_presets: [], preset_key: 'waveplates' })).toEqual([40, 60, 80, 120])
    expect(spendButtons({ spend_presets: [], preset_key: 'resin' })).toEqual([20, 40, 60])
    expect(spendButtons({ spend_presets: [], preset_key: null })).toEqual([20, 40, 60])
  })
})
