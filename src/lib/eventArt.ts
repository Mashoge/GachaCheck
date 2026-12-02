import { officialArtUrl } from '../../supabase/functions/_shared/officialArt.ts'

/**
 * EVT-16: the picture each event card shows, by event id. Your own picture (EVT-11) comes first; otherwise
 * the official art, loaded straight from the publisher's server. With Data saver (`withArt` false) only
 * pictures you added yourself are shown, since those are the ones already loading.
 */
export function shownPictures(
  events: { id: string; image_url: string | null }[],
  own: Record<string, string>,
  withArt: boolean,
): Record<string, string> {
  const shown: Record<string, string> = {}
  for (const e of events) {
    const art = withArt ? officialArtUrl(e.image_url) : null
    const picture = own[e.id] ?? art
    if (picture) shown[e.id] = picture
  }
  return shown
}
