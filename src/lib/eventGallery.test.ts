import { describe, expect, it } from 'vitest'
import { galleryEvents, galleryPage, serverName } from './eventGallery'
import type { GameEvent } from './events'

const now = new Date('2026-12-04T12:00:00Z')
const at = (h: number) => new Date(now.getTime() + h * 3600_000).toISOString()
const ev = (id: string, endsH: number, over: Partial<GameEvent> = {}): GameEvent => ({
  id, game_id: 'g', name: id, starts_at: null, ends_at: at(endsH), note: null, remind: true, completed_at: null,
  source: 'catalog', origin: 'catalog', kind: 'event', official_url: null, catalog_event_id: id, picture_path: null, image_url: null, ...over,
})

describe('galleryEvents', () => {
  it('keeps running events, to-do first, each part ending soonest first', () => {
    const list = galleryEvents([
      ev('late', 90),
      ev('ended', -1),
      ev('upcoming', 50, { starts_at: at(2) }),
      ev('done-soon', 5, { completed_at: at(-3) }),
      ev('soon', 10),
      ev('started', 20, { starts_at: at(-5) }),
    ], now)
    expect(list.map((e) => e.id)).toEqual(['soon', 'started', 'late', 'done-soon'])
  })
})

describe('galleryPage', () => {
  it('keeps the current set when nothing is open', () => {
    expect(galleryPage(12, 5, 1)).toBe(1)
  })
  it('shows the set holding the open event', () => {
    expect(galleryPage(12, 5, 0, 7)).toBe(1)
    expect(galleryPage(12, 5, 2, 0)).toBe(0)
  })
  it('stays in range when events end or the filter changes', () => {
    expect(galleryPage(4, 5, 2)).toBe(0)
    expect(galleryPage(0, 5, 1)).toBe(0)
    expect(galleryPage(11, 5, -1)).toBe(0)
  })
})

describe('serverName', () => {
  it('names the server without its offset', () => {
    expect(serverName('genshin', 'asia')).toBe('Asia')
    expect(serverName('genshin', 'tw-hk-mo')).toBe('TW, HK, MO')
  })
  it('is null when unknown', () => {
    expect(serverName('genshin', null)).toBeNull()
    expect(serverName('nope', 'asia')).toBeNull()
  })
})
