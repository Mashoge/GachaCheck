import { useCallback, useEffect, useState } from 'react'
import { STORIES, type GameStory } from '../../data/story'
import { messageOf } from '../../lib/errors'
import { loadStory, saveStory, withHoyolab, type StoryRow } from '../../lib/story'
import { useRefreshOnFocus } from '../../lib/useRefreshOnFocus'

export type GameStoryState = { story: GameStory | undefined; row: StoryRow | null | undefined; error: string | null; save: (next: StoryRow) => void }

/**
 * Your story row for a game: loaded, and again when you come back to the app, saved as you change it (shown
 * at once, put back if the save fails). G2-15: when the PC helper has brought news from HoYoLAB (a new act,
 * exploration numbers), it's put in and saved straight away, so it's there everywhere.
 */
export function useGameStory(gameId: string, presetId: string | null): GameStoryState {
  const story = presetId ? STORIES[presetId] : undefined
  const [row, setRow] = useState<StoryRow | null | undefined>(undefined) // undefined = loading
  const [error, setError] = useState<string | null>(null)

  // What came back from the database: shown with HoYoLAB's news put in, which is then saved
  const take = useCallback((r: StoryRow | null) => {
    const next = r && story ? withHoyolab(story, r) : null
    setRow(next ?? r)
    if (next) saveStory(gameId, next).catch(() => { /* shown anyway; tried again next time */ })
  }, [gameId, story])

  const refresh = useCallback(async () => {
    if (!story) return
    try {
      take(await loadStory(gameId))
    } catch {
      // Keep what's shown; the first load reports problems
    }
  }, [gameId, story, take])

  useEffect(() => {
    if (!story) return
    let live = true
    loadStory(gameId)
      .then((r) => live && take(r))
      .catch((err) => live && (setRow(null), setError(messageOf(err))))
    return () => { live = false }
  }, [gameId, story, take])
  useRefreshOnFocus(refresh)

  const save = (next: StoryRow) => {
    const before = row
    setRow(next)
    setError(null)
    saveStory(gameId, next).catch((err) => {
      setRow(before)
      setError(messageOf(err))
    })
  }
  return { story, row, error, save }
}

export const STORY_PANEL_ID = 'story-panel'
