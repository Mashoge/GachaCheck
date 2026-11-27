// EVT-15: your own event pictures (EVT-11) are deleted a day after their event ends. The Events page only
// lists events that haven't ended, so after that the picture is never shown again and only takes up space.
// Pure logic, unit-tested; the reminder job loads the rows, removes the files, then clears the paths.

export const PICTURE_GRACE_MS = 86_400_000 // one day after the end

export type OwnEventPicture = { id: string; ends_at: string; picture_path: string }

// Your marks on a shared official event, with the catalog's end time. A "server_local" time depends on
// the game's server timezone, which this row doesn't know, so it is read as the latest moment it could
// be anywhere (UTC−12): a picture is never removed early, at worst half a day late.
export type CatalogEventPicture = {
  event_id: string
  picture_path: string
  catalog_events: { ends_local: string | null; time_basis: string; utc_offset_minutes: number | null } | null
}

const LATEST_OFFSET_MINUTES = -12 * 60

/** When an official event surely has ended; null if its end isn't known. */
export function catalogEndsBy(c: CatalogEventPicture['catalog_events']): Date | null {
  if (!c?.ends_local) return null
  // ends_local is a wall-clock time ("2026-12-01 03:59:00"); read it as if it were UTC, then shift
  const wall = Date.parse(`${c.ends_local.replace(' ', 'T').slice(0, 19)}Z`)
  if (Number.isNaN(wall)) return null
  const offset = c.time_basis === 'server_local' ? LATEST_OFFSET_MINUTES : c.utc_offset_minutes ?? LATEST_OFFSET_MINUTES
  return new Date(wall - offset * 60_000)
}

export function endedPictures(own: OwnEventPicture[], marks: CatalogEventPicture[], now: Date) {
  const cutoff = now.getTime() - PICTURE_GRACE_MS
  const ownDone = own.filter((e) => e.picture_path && new Date(e.ends_at).getTime() < cutoff)
  const marksDone = marks.filter((m) => {
    const end = catalogEndsBy(m.catalog_events)
    return !!m.picture_path && !!end && end.getTime() < cutoff
  })
  return {
    ownIds: ownDone.map((e) => e.id),
    catalogEventIds: marksDone.map((m) => m.event_id),
    paths: [...ownDone.map((e) => e.picture_path), ...marksDone.map((m) => m.picture_path)],
  }
}
