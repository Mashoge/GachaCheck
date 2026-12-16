import type { GamePreset } from '../data/presets'

// The "Which games do you play?" screen on an empty Today (shown to new accounts and guests).

// SEA time zones: these players are on WuWa's and NTE's SEA servers (Genshin has none, so Asia)
const SEA = new Set([
  'Asia/Manila', 'Asia/Singapore', 'Asia/Kuala_Lumpur', 'Asia/Kuching', 'Asia/Jakarta', 'Asia/Makassar', 'Asia/Jayapura',
  'Asia/Pontianak', 'Asia/Bangkok', 'Asia/Ho_Chi_Minh', 'Asia/Saigon', 'Asia/Brunei', 'Asia/Phnom_Penh', 'Asia/Vientiane',
  'Asia/Yangon', 'Asia/Rangoon', 'Asia/Dili',
])
const HMT = new Set(['Asia/Hong_Kong', 'Asia/Taipei', 'Asia/Macau'])

/** The server a player in this time zone most likely uses, out of the ones the game has. */
export function serverForTimeZone(preset: GamePreset, timeZone: string): string {
  const wanted =
    SEA.has(timeZone) ? ['sea', 'asia']
    : HMT.has(timeZone) ? ['tw-hk-mo', 'hmt', 'asia']
    : /^(America|Canada|US|Brazil|Chile|Mexico)\//.test(timeZone) ? ['america']
    : /^(Europe|Africa|Atlantic)\//.test(timeZone) ? ['europe']
    : /^(Asia|Australia|Pacific|Indian)\//.test(timeZone) ? ['asia']
    : []
  return wanted.find((id) => preset.servers.some((s) => s.id === id)) ?? preset.defaultServer
}

/** What adding the game sets up, in a few words: "6 dailies · 4 weeklies · Original Resin". */
export function presetSummary(preset: GamePreset): { line: string; endgame: string[] } {
  const shown = preset.tasks.filter((t) => !t.optional && (t.category ?? 'routine') === 'routine')
  const dailies = shown.filter((t) => t.rule === 'daily').length
  const weeklies = shown.filter((t) => t.rule === 'weekly').length
  const parts = [
    dailies > 0 && `${dailies} ${dailies === 1 ? 'daily' : 'dailies'}`,
    weeklies > 0 && `${weeklies} ${weeklies === 1 ? 'weekly' : 'weeklies'}`,
    ...preset.meters.filter((m) => !m.fillsWhenFullOf).map((m) => m.name),
  ].filter(Boolean)
  return { line: parts.join(' · '), endgame: preset.tasks.filter((t) => t.category === 'endgame').map((t) => t.title) }
}
