// The games' official app icons, re-hosted on the owner's ImageKit (Icons/<preset>.png) and credited in
// the app's fan notice and the README. They are the default picture for each game; an icon you upload on
// Games wins, and our own emblem (GameIcon) shows when Data saver is on or the picture can't load.
// ImageKit shrinks each one to 128 px, enough for the largest badge (52 px) on a sharp screen.
const BASE = 'https://ik.imagekit.io/wyokynuaq4/Icons'
const PRESETS = new Set(['genshin', 'wuwa', 'nte'])

/** The default icon for a game preset, or null for custom games and unknown presets. */
export function defaultIconUrl(presetId: string | null | undefined): string | null {
  return presetId && PRESETS.has(presetId) ? `${BASE}/${presetId}.png?tr=w-128,h-128` : null
}

/** Pictures to try for a badge, in order: your upload, then the default icon (none with Data saver on). */
export function iconCandidates(presetId: string | null | undefined, upload: string | null | undefined, dataSaver: boolean): string[] {
  const list: string[] = []
  if (upload) list.push(upload)
  const fallback = dataSaver ? null : defaultIconUrl(presetId)
  if (fallback && fallback !== upload) list.push(fallback)
  return list
}
