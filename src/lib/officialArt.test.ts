import { describe, expect, it } from 'vitest'
import { artCredit, officialArtUrl } from '../../supabase/functions/_shared/officialArt.ts'
import { pickFeedEvents } from '../../supabase/functions/_shared/genshinFeed.ts'
import { checkPayload } from '../../supabase/functions/_shared/ingest.ts'

const GENSHIN = 'https://sdk.hoyoverse.com/upload/ann/2026/10/22/087457d4e71c622ef4310ac47ceaefbd_37499916569621753_transformed.png'
const WUWA = 'https://hw-media-cdn-mingchao.kurogame.com/object/1794326400000/cselekr70qwkawu0tn-1794391345509.png'
const NTE = 'https://ntevmg.perfectworld.com/webops/nte/104en.jpg'

describe('officialArtUrl', () => {
  it("accepts https links on each publisher's image server", () => {
    expect(officialArtUrl(GENSHIN)).toBe(GENSHIN)
    expect(officialArtUrl(WUWA)).toBe(WUWA)
    expect(officialArtUrl(` ${NTE} `)).toBe(NTE)
  })

  it('refuses anything else', () => {
    for (const bad of [
      'http://sdk.hoyoverse.com/a.png', // not https
      'https://example.com/a.png', // another host
      'https://sdk.hoyoverse.com.evil.example/a.png', // a look-alike host
      'https://user@sdk.hoyoverse.com/a.png', // a sign-in in the link
      'https://sdk.hoyoverse.com:8443/a.png', // another port
      'not a link',
      '',
      null,
      42,
      `https://sdk.hoyoverse.com/${'a'.repeat(500)}.png`, // too long
    ]) expect(officialArtUrl(bad)).toBeNull()
  })

  it('names who made the art', () => {
    expect(artCredit(GENSHIN)).toBe('HoYoverse')
    expect(artCredit(WUWA)).toBe('Kuro Games')
    expect(artCredit(NTE)).toBe('Perfect World')
    expect(artCredit('https://example.com/a.png')).toBeNull()
    expect(artCredit(null)).toBeNull()
  })
})

describe('Genshin feed banners', () => {
  const notice = (banner: unknown) => ({
    retcode: 0,
    data: {
      list: [
        {
          type_label: 'Event',
          list: [{ ann_id: 21970, type_label: 'Event', tag_label: '3', subtitle: 'Hour of Ruin', title: 'Hour of Ruin', banner, start_time: '2026-11-02 12:00:00', end_time: '2026-12-15 14:59:59' }],
        },
      ],
    },
  })
  const now = new Date('2026-12-03T12:00:00+08:00')

  it("keeps the notice's banner when it is on HoYoverse's image server", () => {
    expect(pickFeedEvents(notice(GENSHIN), now, 'Etc/GMT-8').events[0].imageUrl).toBe(GENSHIN)
  })

  it('leaves the event without art when the banner is empty or elsewhere', () => {
    expect(pickFeedEvents(notice(''), now, 'Etc/GMT-8').events[0].imageUrl).toBeNull()
    expect(pickFeedEvents(notice('https://example.com/a.png'), now, 'Etc/GMT-8').events[0].imageUrl).toBeNull()
  })
})

describe('collector cover pictures', () => {
  const body = (image_url: unknown) => ({
    source: 'wuwa_official_site',
    game: 'wuwa',
    articles: [{ external_id: '5783', title: 'Patch Notes for Version 3.8', article_kind: 'patch_notes', image_url, observations: [] }],
  })

  it('passes an official cover through and defaults to none', () => {
    const ok = checkPayload(body(WUWA))
    expect(ok.ok && ok.payload.articles[0].image_url).toBe(WUWA)
    const none = checkPayload(body(undefined))
    expect(none.ok && none.payload.articles[0].image_url).toBeNull()
  })

  it('rejects a cover from anywhere else', () => {
    const r = checkPayload(body('https://example.com/a.png'))
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.errors.join(' ')).toMatch(/image_url/)
  })
})

describe('NTE covers on Steam (EVT-17)', () => {
  const STEAM = 'https://clan.akamai.steamstatic.com/images/46134382/3818c182de48525a8f7dd7314dbd77fe085fa154.jpg'

  it("accepts NTE's own folder, Steam's hash-named files only", () => {
    expect(officialArtUrl(STEAM)).toBe(STEAM)
    expect(artCredit(STEAM)).toBe('Perfect World · Steam')
    for (const bad of [
      'https://clan.akamai.steamstatic.com/images/1234/3818c182de48525a8f7dd7314dbd77fe085fa154.jpg', // another account
      'https://clan.akamai.steamstatic.com/images/46134382/../1234/3818c182de48525a8f7dd7314dbd77fe085fa154.jpg',
      'https://clan.akamai.steamstatic.com/images/46134382/cover.jpg',
      `${STEAM}?x=1`,
      'https://shared.akamai.steamstatic.com/images/46134382/3818c182de48525a8f7dd7314dbd77fe085fa154.jpg',
    ]) expect(officialArtUrl(bad)).toBeNull()
  })

  it('passes a named cover list through the ingest check', () => {
    const body = {
      source: 'nte_official_site',
      game: 'nte',
      articles: [{ external_id: '1', title: 'Patch notes', article_kind: 'patch_notes', observations: [] }],
      art: [{ name: "Tycoon's Deck", image_url: STEAM }],
    }
    const ok = checkPayload(body)
    expect(ok.ok && ok.payload.art).toEqual([{ name: "Tycoon's Deck", image_url: STEAM }])
    const none = checkPayload({ ...body, art: undefined })
    expect(none.ok && none.payload.art).toEqual([])
    const bad = checkPayload({ ...body, art: [{ name: 'X', image_url: 'https://example.com/x.jpg' }] })
    expect(bad.ok).toBe(false)
  })
})

describe('our own cover copies on ImageKit (EVT-19)', () => {
  const WUWA_COPY = 'https://ik.imagekit.io/wyokynuaq4/Covers/wuwa/lollo-campaign-groundwork.jpg'
  const NTE_COPY = 'https://ik.imagekit.io/wyokynuaq4/Covers/nte/gold-clash.webp'

  it("accepts our folder's plain event-name files, credited to the publisher", () => {
    expect(officialArtUrl(WUWA_COPY)).toBe(WUWA_COPY)
    expect(artCredit(WUWA_COPY)).toBe('Kuro Games')
    expect(officialArtUrl(NTE_COPY)).toBe(NTE_COPY)
    expect(artCredit(NTE_COPY)).toBe('Perfect World')
    expect(artCredit('https://ik.imagekit.io/wyokynuaq4/Covers/genshin/frames-of-fierce-splendor.png')).toBe('HoYoverse')
    for (const bad of [
      'https://ik.imagekit.io/someoneelse/Covers/wuwa/lollo-campaign-groundwork.jpg', // another account
      'https://ik.imagekit.io/wyokynuaq4/lollo-campaign-groundwork.jpg', // outside the folder
      'https://ik.imagekit.io/wyokynuaq4/Covers/hsr/a.jpg', // no such game folder
      'https://ik.imagekit.io/wyokynuaq4/Covers/wuwa/../nte/gold-clash.jpg',
      'https://ik.imagekit.io/wyokynuaq4/Covers/wuwa/Lollo.jpg', // not a slug
      'https://ik.imagekit.io/wyokynuaq4/Covers/wuwa/tr:w-200/lollo.jpg',
      `${WUWA_COPY}?tr=w-200`,
      'https://ik.imagekit.io/wyokynuaq4/Covers/wuwa/lollo.gif',
    ]) expect(officialArtUrl(bad)).toBeNull()
  })
})
