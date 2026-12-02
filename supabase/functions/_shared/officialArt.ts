// EVT-16: official event art, shown straight from the publisher's own servers (never copied or stored).
//
// Only addresses on these hosts are accepted, by the feed, the collector's ingest and the app, so a
// picture on an event card always comes from the game's publisher and nothing else can be slipped in
// (an outside image host could see who opens the page). The database checks the same list.
// Shared by the Edge Functions, the app and the tests.

export const OFFICIAL_ART: Record<string, { host: string; credit: string }> = {
  genshin: { host: 'sdk.hoyoverse.com', credit: 'HoYoverse' },
  wuwa: { host: 'hw-media-cdn-mingchao.kurogame.com', credit: 'Kuro Games' },
  nte: { host: 'ntevmg.perfectworld.com', credit: 'Perfect World' },
}

const HOSTS = new Set(Object.values(OFFICIAL_ART).map((a) => a.host))
const MAX_LENGTH = 500

/** The address when it is an https link to a publisher's image server, otherwise null. */
export function officialArtUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const url = value.trim()
  if (url.length > MAX_LENGTH) return null
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'https:' && HOSTS.has(parsed.hostname) && !parsed.username && !parsed.password && !parsed.port ? url : null
  } catch {
    return null
  }
}

/** Who made the art at this address (for the credit on the card), or null when it is not official art. */
export function artCredit(url: string | null | undefined): string | null {
  if (!url || !officialArtUrl(url)) return null
  const host = new URL(url).hostname
  return Object.values(OFFICIAL_ART).find((a) => a.host === host)?.credit ?? null
}
