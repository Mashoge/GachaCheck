import { PRESETS } from '../data/presets'
import type { GameEvent } from './events'

// UX-25: "Now running" on Events as a row of slanted slices (the selected one shows its art and details).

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
 * Which slices fit at once on a wide screen: `size` in a row, keeping the selected one in view and
 * moving as little as possible from the row shown before (`from`). Returns the first index shown.
 */
export function galleryStart(total: number, selected: number, size: number, from = 0): number {
  if (total <= size) return 0
  const last = total - size
  let start = Math.min(Math.max(from, 0), last)
  if (selected < start) start = selected
  if (selected >= start + size) start = selected - size + 1
  return Math.min(Math.max(start, 0), last)
}

/** The server a game is played on, as a short name ("Asia"), or null when it isn't set or known. */
export function serverName(presetId: string | null | undefined, server: string | null | undefined): string | null {
  const label = PRESETS.find((p) => p.id === presetId)?.servers.find((s) => s.id === server)?.label
  return label ? label.replace(/\s*\(.*\)$/, '') : null
}
