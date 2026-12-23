import { describe, expect, it } from 'vitest'
import { defaultIconUrl, iconCandidates } from './gameIcons'

describe('defaultIconUrl', () => {
  it('gives each preset its re-hosted icon, shrunk to 128 px', () => {
    expect(defaultIconUrl('genshin')).toBe('https://ik.imagekit.io/wyokynuaq4/Icons/genshin.png?tr=w-128,h-128')
    expect(defaultIconUrl('wuwa')).toContain('/Icons/wuwa.png')
    expect(defaultIconUrl('nte')).toContain('/Icons/nte.png')
  })

  it('gives nothing for custom games', () => {
    expect(defaultIconUrl(null)).toBeNull()
    expect(defaultIconUrl(undefined)).toBeNull()
    expect(defaultIconUrl('custom')).toBeNull()
    expect(defaultIconUrl('')).toBeNull()
  })
})

describe('iconCandidates', () => {
  it('tries your upload first, then the default icon', () => {
    expect(iconCandidates('wuwa', 'https://signed/mine.png', false)).toEqual([
      'https://signed/mine.png',
      defaultIconUrl('wuwa'),
    ])
  })

  it('uses the default icon when you have no upload', () => {
    expect(iconCandidates('nte', null, false)).toEqual([defaultIconUrl('nte')])
  })

  it('skips the default icon with Data saver on, but keeps your upload', () => {
    expect(iconCandidates('genshin', null, true)).toEqual([])
    expect(iconCandidates('genshin', 'https://signed/mine.png', true)).toEqual(['https://signed/mine.png'])
  })

  it('has nothing to try for a custom game without an upload', () => {
    expect(iconCandidates(null, null, false)).toEqual([])
  })
})
