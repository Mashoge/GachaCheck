import { describe, expect, it } from 'vitest'
import { rightNow } from './rightNow'
import type { AttentionItem, GameCard } from './today'

const NOW = new Date('2026-11-28T02:00:00+08:00')
const inMin = (m: number) => new Date(NOW.getTime() + m * 60_000)

function card(presetId: string, name: string, extra: Partial<GameCard> = {}): GameCard {
  return {
    id: presetId, presetId, name, resetAt: inMin(120), dailyDone: 4, dailyTotal: 4, meter: null, note: null, skipped: false,
    weeklyDone: 0, weeklyTotal: 0, weeklyResetAt: inMin(7 * 24 * 60), overflow: null, meterSoon: false, hasEndgame: false, timers: [], ...extra,
  }
}
const meter = (name: string, fullAtMin: number | null, full = false) =>
  ({ id: name, name, cap: 200, value: full ? 200 : 150, full, isOverflow: false, fullAt: fullAtMin == null ? null : inMin(fullAtMin), nextPointAt: null })
const item = (presetId: string, gameName: string, kind: AttentionItem['kind'], atMin: number, extra: Partial<AttentionItem> = {}): AttentionItem =>
  ({ key: `${presetId}-${kind}-${atMin}`, presetId, gameName, title: '', at: inMin(atMin), urgent: kind !== 'dailies', kind, ...extra })

const genshin = (extra: Partial<GameCard> = {}) => card('genshin', 'Genshin Impact', extra)
const wuwa = (extra: Partial<GameCard> = {}) => card('wuwa', 'Wuthering Waves', extra)

describe('Right now headline', () => {
  it('shows nothing without games', () => {
    expect(rightNow([], [], NOW)).toBeNull()
  })

  it('leads with a full meter', () => {
    const r = rightNow([genshin({ meter: meter('Resin', null, true) })], [item('genshin', 'Genshin Impact', 'full', 0, { subject: 'Resin' })], NOW)
    expect(r).toMatchObject({ tone: 'urgent', text: 'Resin is full', detail: 'Genshin Impact · nothing else urgent' })
  })

  it('lists what else comes up within a day, from any game, under the sentence (TOD-11)', () => {
    const r = rightNow(
      [genshin({ meter: meter('Resin', null, true) }), wuwa({ meter: meter('Waveplates', 220) }), card('nte', 'Neverness to Everness', { meter: meter('Character Pixels', 2100) })],
      [
        item('genshin', 'Genshin Impact', 'full', 0, { subject: 'Resin' }),
        item('genshin', 'Genshin Impact', 'event', 281, { subject: 'Stress Block Smashing Project' }),
        item('wuwa', 'Wuthering Waves', 'dailies', 281, { count: 3 }), // dailies stay in Do next
        item('wuwa', 'Wuthering Waves', 'endgame', 60 * 30, { subject: 'Tower of Adversity' }), // more than a day away
      ],
      NOW,
    )!
    expect(r.text).toBe('Resin is full')
    expect(r.detail).toBe('Genshin Impact · nothing else urgent')
    expect(r.comingUp.map((c) => [c.presetId, c.text])).toEqual([
      ['wuwa', 'WuWa Waveplates full'],
      ['genshin', 'Stress Block Smashing Project ends'],
    ])
    expect(r.moreComingUp).toBe(0)
  })

  it('leaves out of Coming up what the sentence already names', () => {
    const r = rightNow(
      [genshin()],
      [item('genshin', 'Genshin Impact', 'event', 60, { subject: 'Soon event' }), item('genshin', 'Genshin Impact', 'event', 300, { subject: 'Later event' })],
      NOW,
    )!
    expect(r.text).toBe('Soon event ends in 1h')
    expect(r.comingUp.map((c) => c.text)).toEqual(['Later event ends'])
  })

  it('treats a meter capping within the hour as urgent, and names what comes after', () => {
    const r = rightNow(
      [wuwa({ meter: meter('Waveplates', 35), dailyDone: 1 })],
      [item('wuwa', 'Wuthering Waves', 'dailies', 120, { count: 3 })],
      NOW,
    )!
    expect(r.tone).toBe('urgent')
    expect(r.text).toBe('Waveplates cap in 35m')
    expect(r.detail).toMatch(/^Wuthering Waves · then 3 WuWa dailies before the .+ reset$/)
  })

  it('warns about dailies in the last 3 hours before a reset', () => {
    const r = rightNow([wuwa({ dailyDone: 1 })], [item('wuwa', 'Wuthering Waves', 'dailies', 120, { count: 3 })], NOW)!
    expect(r).toMatchObject({ tone: 'urgent', text: 'Last 2h for 3 WuWa dailies' })
  })

  it('counts dailies left when nothing is close, with the next thing', () => {
    const r = rightNow(
      [genshin({ meter: meter('Resin', 600), dailyDone: 1 })],
      [item('genshin', 'Genshin Impact', 'dailies', 300, { count: 3 }), item('genshin', 'Genshin Impact', 'event', 900, { subject: 'Lantern Rite' })],
      NOW,
    )!
    expect(r.tone).toBe('soon')
    expect(r.text).toBe('3 dailies left today')
    expect(r.detail).toMatch(/^Nothing urgent · next: Genshin Resin caps at /)
  })

  it('says all clear until the next thing once everything is done', () => {
    const r = rightNow([genshin({ meter: meter('Resin', 600) })], [], NOW)!
    expect(r.tone).toBe('clear')
    expect(r.text).toMatch(/^All clear until /)
    expect(r.detail).toBe('Dailies done · next: Genshin Resin caps')
  })

  it('says all clear with nothing coming up', () => {
    expect(rightNow([genshin()], [], NOW)).toMatchObject({ tone: 'clear', text: 'All clear', detail: 'Dailies done · nothing coming up' })
  })

  it('leaves out games resting today', () => {
    const r = rightNow(
      [genshin({ skipped: true, meter: meter('Resin', null, true) })],
      [item('genshin', 'Genshin Impact', 'full', 0, { subject: 'Resin' })],
      NOW,
    )!
    expect(r.tone).toBe('clear')
  })

  it('mentions how many more urgent things there are', () => {
    const r = rightNow(
      [wuwa({ dailyDone: 0 })],
      [
        item('wuwa', 'Wuthering Waves', 'event', 30, { subject: 'Tower' }),
        item('wuwa', 'Wuthering Waves', 'endgame', 60, { subject: 'Whimpering Wastes' }),
        item('wuwa', 'Wuthering Waves', 'dailies', 120, { count: 4 }),
      ],
      NOW,
    )!
    expect(r.text).toBe('Tower ends in 30m')
    expect(r.detail).toMatch(/^Wuthering Waves · then Whimpering Wastes resets .+ \(\+1 more\)$/)
  })

  it('leads with all full meters together, leaving out an overflow meter whose main meter is full', () => {
    const crystals = { ...meter('Waveplate Crystals', null, true), isOverflow: true }
    const r = rightNow(
      [
        card('nte', 'Neverness to Everness', { meter: meter('Character Pixels', null, true), dailyDone: 0 }),
        wuwa({ meter: meter('Waveplates', null, true), overflow: crystals, dailyDone: 0 }),
      ],
      [
        item('nte', 'Neverness to Everness', 'full', 0, { subject: 'Character Pixels' }),
        item('wuwa', 'Wuthering Waves', 'full', 0, { subject: 'Waveplate Crystals' }),
        item('wuwa', 'Wuthering Waves', 'full', 0, { subject: 'Waveplates' }),
        item('wuwa', 'Wuthering Waves', 'dailies', 84, { count: 3 }),
        item('nte', 'Neverness to Everness', 'dailies', 144, { count: 7 }),
      ],
      NOW,
    )!
    expect(r.text).toBe('Character Pixels and Waveplates are full')
    expect(r.detail).toMatch(/^NTE · WuWa · then 3 WuWa dailies before the .+ reset \(\+1 more\)$/)
  })

  it('counts three or more full meters', () => {
    const r = rightNow(
      [genshin({ meter: meter('Resin', null, true) }), wuwa({ meter: meter('Waveplates', null, true) }), card('nte', 'Neverness to Everness', { meter: meter('Character Pixels', null, true) })],
      [
        item('genshin', 'Genshin Impact', 'full', 0, { subject: 'Resin' }),
        item('wuwa', 'Wuthering Waves', 'full', 0, { subject: 'Waveplates' }),
        item('nte', 'Neverness to Everness', 'full', 0, { subject: 'Character Pixels' }),
      ],
      NOW,
    )!
    expect(r).toMatchObject({ tone: 'urgent', text: '3 meters are full', detail: 'Genshin Resin, WuWa Waveplates, NTE Character Pixels · nothing else urgent' })
  })

  describe('estimated meters (no sync for WuWa and NTE)', () => {
    const old = (name: string, fullAtMin: number | null, full: boolean, hoursAgo: number) =>
      ({ ...meter(name, fullAtMin, full), recordedAt: new Date(NOW.getTime() - hoursAgo * 3_600_000) })

    it('says "should be full" and when it was last set', () => {
      const r = rightNow([wuwa({ meter: old('Waveplates', null, true, 28) })], [item('wuwa', 'Wuthering Waves', 'full', 0, { subject: 'Waveplates' })], NOW)
      expect(r).toMatchObject({ tone: 'urgent', text: 'Waveplates should be full', detail: 'Wuthering Waves · estimate, last set 1d 4h ago · nothing else urgent' })
    })

    it('stays sure about a fresh value, like synced Resin', () => {
      const r = rightNow([genshin({ meter: old('Resin', null, true, 0.2) })], [item('genshin', 'Genshin Impact', 'full', 0, { subject: 'Resin' })], NOW)!
      expect(r.text).toBe('Resin is full')
    })

    it('hedges a cap that is close', () => {
      const r = rightNow([card('nte', 'Neverness to Everness', { meter: old('Character Pixels', 20, false, 13) })], [], NOW)!
      expect(r.text).toBe('Character Pixels should cap in 20m')
    })

    it('names the estimated games when several meters lead together', () => {
      const r = rightNow(
        [genshin({ meter: old('Resin', null, true, 0.1) }), wuwa({ meter: old('Waveplates', null, true, 30) })],
        [item('genshin', 'Genshin Impact', 'full', 0, { subject: 'Resin' }), item('wuwa', 'Wuthering Waves', 'full', 0, { subject: 'Waveplates' })],
        NOW,
      )!
      expect(r.text).toBe('Resin and Waveplates are full')
      expect(r.detail).toBe('Genshin · WuWa · WuWa estimated · nothing else urgent')
    })

    it('says "estimates" once when every full meter is a guess', () => {
      const r = rightNow(
        [card('nte', 'Neverness to Everness', { meter: old('Character Pixels', null, true, 240) }), wuwa({ meter: old('Waveplates', null, true, 237) })],
        [item('nte', 'Neverness to Everness', 'full', 0, { subject: 'Character Pixels' }), item('wuwa', 'Wuthering Waves', 'full', 0, { subject: 'Waveplates' })],
        NOW,
      )!
      expect(r).toMatchObject({ tone: 'urgent', text: 'Character Pixels and Waveplates should be full', detail: 'NTE · WuWa estimates · nothing else urgent' })
    })
  })
})
