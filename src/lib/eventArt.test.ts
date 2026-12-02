import { describe, expect, it } from 'vitest'
import { shownPictures } from './eventArt'

const ART = 'https://sdk.hoyoverse.com/upload/ann/a.png'

describe('shownPictures', () => {
  const events = [
    { id: 'a', image_url: ART },
    { id: 'b', image_url: ART },
    { id: 'c', image_url: null },
    { id: 'd', image_url: 'https://example.com/x.png' },
  ]

  it('uses your own picture first, then the official art', () => {
    expect(shownPictures(events, { b: 'blob:own', c: 'blob:c' }, true)).toEqual({ a: ART, b: 'blob:own', c: 'blob:c' })
  })

  it('never shows art from anywhere but a publisher', () => {
    expect(shownPictures(events, {}, true).d).toBeUndefined()
  })

  it('leaves the official art out with Data saver', () => {
    expect(shownPictures(events, { c: 'blob:c' }, false)).toEqual({ c: 'blob:c' })
  })
})
