// EVT-16: official event art, shown straight from where the publisher put it.
// EVT-19: for events the publisher gave no cover, a copy of its released art kept in GachaCheck's own
// ImageKit folder (one subfolder per game), still credited to the publisher and removed on request.
//
// Only these addresses are accepted, by the feed, the collector's ingest and the app, so a picture on an
// event card always comes from the game's publisher and nothing else can be slipped in (an outside image
// host could see who opens the page). The database checks the same list (public.is_official_art).
// Shared by the Edge Functions, the app and the tests.

type Source = { game: string; credit: string; host: string; /** whole address, for a shared host */ only?: RegExp }

export const OFFICIAL_ART: Source[] = [
  { game: 'genshin', credit: 'HoYoverse', host: 'sdk.hoyoverse.com' },
  { game: 'wuwa', credit: 'Kuro Games', host: 'hw-media-cdn-mingchao.kurogame.com' },
  { game: 'nte', credit: 'Perfect World', host: 'ntevmg.perfectworld.com' },
  // NTE's own event covers on Steam (EVT-17): Steam's image server holds every game's pictures, so only the
  // NTE publisher account's folder (46134382), and only Steam's hash-named files, are accepted
  {
    game: 'nte',
    credit: 'Perfect World · Steam',
    host: 'clan.akamai.steamstatic.com',
    only: /^https:\/\/clan\.akamai\.steamstatic\.com\/images\/46134382\/[0-9a-f]{40}\.(?:jpg|png)$/,
  },
  // Our own copies (EVT-19): only GachaCheck's ImageKit account, its Covers folder, the game's subfolder
  // and plain event-name files, so no other ImageKit account or transformed address passes
  {
    game: 'wuwa',
    credit: 'Kuro Games',
    host: 'ik.imagekit.io',
    only: /^https:\/\/ik\.imagekit\.io\/wyokynuaq4\/Covers\/wuwa\/[a-z0-9]+(?:-[a-z0-9]+)*\.(?:jpg|png|webp)$/,
  },
  {
    game: 'genshin',
    credit: 'HoYoverse',
    host: 'ik.imagekit.io',
    only: /^https:\/\/ik\.imagekit\.io\/wyokynuaq4\/Covers\/genshin\/[a-z0-9]+(?:-[a-z0-9]+)*\.(?:jpg|png|webp)$/,
  },
  {
    game: 'nte',
    credit: 'Perfect World',
    host: 'ik.imagekit.io',
    only: /^https:\/\/ik\.imagekit\.io\/wyokynuaq4\/Covers\/nte\/[a-z0-9]+(?:-[a-z0-9]+)*\.(?:jpg|png|webp)$/,
  },
]

const MAX_LENGTH = 500

function sourceOf(value: unknown): { url: string; source: Source } | null {
  if (typeof value !== 'string') return null
  const url = value.trim()
  if (url.length > MAX_LENGTH) return null
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return null
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port) return null
  const source = OFFICIAL_ART.find((s) => s.host === parsed.hostname && (!s.only || s.only.test(url)))
  return source ? { url, source } : null
}

/** The address when it is an https link to official art (see the list above), otherwise null. */
export function officialArtUrl(value: unknown): string | null {
  return sourceOf(value)?.url ?? null
}

/** Who made the art at this address (for the credit on the card), or null when it is not official art. */
export function artCredit(url: string | null | undefined): string | null {
  return sourceOf(url)?.source.credit ?? null
}
