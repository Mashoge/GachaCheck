import { describe, expect, it } from 'vitest'
import { catalogEndsBy, endedPictures } from '../../supabase/functions/_shared/eventPictures.ts'

const NOW = new Date('2026-11-26T12:00:00Z')

describe('pictures of ended events (EVT-15)', () => {
  it('removes your own event pictures a day after the event ends', () => {
    const out = endedPictures(
      [
        { id: 'a', ends_at: '2026-11-25T11:59:00Z', picture_path: 'u/g/event-a.webp' }, // over a day ago
        { id: 'b', ends_at: '2026-11-25T12:01:00Z', picture_path: 'u/g/event-b.webp' }, // not quite
      ],
      [],
      NOW,
    )
    expect(out).toEqual({ ownIds: ['a'], catalogEventIds: [], paths: ['u/g/event-a.webp'] })
  })

  it('reads a fixed-offset official end exactly', () => {
    expect(catalogEndsBy({ ends_local: '2026-11-25T19:59:00', time_basis: 'fixed_offset', utc_offset_minutes: 480 })?.toISOString())
      .toBe('2026-11-25T11:59:00.000Z')
  })

  it('reads a server-time official end as late as it could be, so nothing goes early', () => {
    expect(catalogEndsBy({ ends_local: '2026-11-25 03:59:00', time_basis: 'server_local', utc_offset_minutes: null })?.toISOString())
      .toBe('2026-11-25T15:59:00.000Z')
    const marks = [
      { event_id: 'x', picture_path: 'u/g/event-x.webp', catalog_events: { ends_local: '2026-11-24T23:00:00', time_basis: 'server_local', utc_offset_minutes: null } },
      { event_id: 'y', picture_path: 'u/g/event-y.webp', catalog_events: { ends_local: '2026-11-25T03:59:00', time_basis: 'server_local', utc_offset_minutes: null } },
      { event_id: 'z', picture_path: 'u/g/event-z.webp', catalog_events: null },
    ]
    expect(endedPictures([], marks, NOW)).toEqual({ ownIds: [], catalogEventIds: ['x'], paths: ['u/g/event-x.webp'] })
  })
})
