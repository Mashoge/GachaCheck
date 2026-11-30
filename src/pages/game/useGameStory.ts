import { useEffect, useState } from 'react'
import { STORIES, type GameStory } from '../../data/story'
import { messageOf } from '../../lib/errors'
import { loadStory, saveStory, type StoryRow } from '../../lib/story'

export type GameStoryState = { story: GameStory | undefined; row: StoryRow | null | undefined; error: string | null; save: (next: StoryRow) => void }

/** Your story row for a game: loaded once, saved as you change it (shown at once, put back if the save fails). */
export function useGameStory(gameId: string, presetId: string | null): GameStoryState {
  const story = presetId ? STORIES[presetId] : undefined
  const [row, setRow] = useState<StoryRow | null | undefined>(undefined) // undefined = loading
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!story) return
    let live = true
    loadStory(gameId)
      .then((r) => live && setRow(r))
      .catch((err) => live && (setRow(null), setError(messageOf(err))))
    return () => { live = false }
  }, [gameId, story])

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
