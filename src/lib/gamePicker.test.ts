import { describe, expect, it } from 'vitest'
import { PRESETS, findPreset } from '../data/presets'
import { presetSummary, serverForTimeZone } from './gamePicker'

const genshin = findPreset('genshin')!
const wuwa = findPreset('wuwa')!
const nte = findPreset('nte')!

describe('serverForTimeZone', () => {
  it('puts Southeast Asia on SEA where the game has it, else Asia', () => {
    expect(serverForTimeZone(wuwa, 'Asia/Manila')).toBe('sea')
    expect(serverForTimeZone(nte, 'Asia/Jakarta')).toBe('sea')
    expect(serverForTimeZone(genshin, 'Asia/Manila')).toBe('asia')
  })

  it('uses each game’s Hong Kong / Taiwan server', () => {
    expect(serverForTimeZone(genshin, 'Asia/Taipei')).toBe('tw-hk-mo')
    expect(serverForTimeZone(wuwa, 'Asia/Hong_Kong')).toBe('hmt')
    expect(serverForTimeZone(nte, 'Asia/Macau')).toBe('asia')
  })

  it('maps the other regions and falls back to the preset default', () => {
    expect(serverForTimeZone(genshin, 'America/New_York')).toBe('america')
    expect(serverForTimeZone(wuwa, 'Europe/Berlin')).toBe('europe')
    expect(serverForTimeZone(nte, 'Asia/Tokyo')).toBe('asia')
    expect(serverForTimeZone(genshin, 'UTC')).toBe(genshin.defaultServer)
  })

  it('always returns a server the game has', () => {
    for (const preset of PRESETS) {
      for (const tz of ['Asia/Manila', 'Asia/Taipei', 'America/Chicago', 'Europe/Paris', 'Australia/Sydney', 'Etc/UTC']) {
        expect(preset.servers.map((s) => s.id)).toContain(serverForTimeZone(preset, tz))
      }
    }
  })
})

describe('presetSummary', () => {
  it('counts the tasks that start shown and names the main meters and endgame modes', () => {
    const s = presetSummary(wuwa)
    expect(s.line).toMatch(/^\d+ dailies · \d+ weeklies · Waveplates$/)
    expect(s.line).not.toContain('Crystals') // the overflow meter is a detail, not a headline
    expect(s.endgame).toEqual(['Tower of Adversity', 'Whimpering Wastes', 'Endstate Matrix'])
    const optionalDailies = wuwa.tasks.filter((t) => t.rule === 'daily' && t.optional).length
    expect(optionalDailies).toBeGreaterThan(0)
    expect(s.line.startsWith(`${wuwa.tasks.filter((t) => t.rule === 'daily' && !t.optional).length} dailies`)).toBe(true)
  })
})
