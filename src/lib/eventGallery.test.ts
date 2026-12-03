import { describe, expect, it } from 'vitest'
import { galleryEvents, galleryStart, serverName } from './eventGallery'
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

describe('galleryStart', () => {
  it('shows everything when it fits', () => {
    expect(galleryStart(4, 3, 5)).toBe(0)
  })
  it('keeps the row still while the selection stays inside it', () => {
    expect(galleryStart(9, 2, 5, 0)).toBe(0)
    expect(galleryStart(9, 4, 5, 0)).toBe(0)
  })
  it('moves just enough to show the selection', () => {
    expect(galleryStart(9, 5, 5, 0)).toBe(1)
    expect(galleryStart(9, 8, 5, 1)).toBe(4)
    expect(galleryStart(9, 2, 5, 4)).toBe(2)
  })
  it('never runs past the end', () => {
    expect(galleryStart(9, 8, 5, 7)).toBe(4)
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
