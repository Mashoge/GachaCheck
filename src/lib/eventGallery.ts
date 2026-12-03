import { PRESETS } from '../data/presets'
import type { GameEvent } from './events'

// UX-25: "Now running" on Events as a row of slanted slices (one opens to show its picture and details).

/**
 * The events running now (started, not ended), the ones still to do first, each part ending soonest first.
 * Done ones stay at the end, greyed, so a slip of the finger is easy to undo.
 */
export function galleryEvents(events: GameEvent[], now: Date): GameEvent[] {
  const t = now.getTime()
  const ends = (e: GameEvent) => new Date(e.ends_at).getTime()
  return events
    .filter((e) => ends(e) > t && (!e.starts_at || new Date(e.starts_at).getTime() <= t))
    .sort((a, b) => Number(!!a.completed_at) - Number(!!b.completed_at) || ends(a) - ends(b) || a.name.localeCompare(b.name))
}

/**
 * Which set of events a wide screen shows (sets of `size`, the arrows move a whole set at a time): the set
 * holding the open event when one is open, otherwise the current one, kept in range as the list changes.
 */
export function galleryPage(total: number, size: number, page: number, openIndex = -1): number {
  if (openIndex >= 0 && size > 0) return Math.floor(openIndex / size)
  const last = Math.max(Math.ceil(total / Math.max(size, 1)) - 1, 0)
  return Math.min(Math.max(page, 0), last)
}

/** The server a game is played on, as a short name ("Asia"), or null when it isn't set or known. */
export function serverName(presetId: string | null | undefined, server: string | null | undefined): string | null {
  const label = PRESETS.find((p) => p.id === presetId)?.servers.find((s) => s.id === server)?.label
  return label ? label.replace(/\s*\(.*\)$/, '') : null
}
