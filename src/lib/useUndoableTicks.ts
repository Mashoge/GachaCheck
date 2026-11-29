import { useEffect, useRef, useState } from 'react'
import type { DoNextItem } from './doNext'

// TOD-9/TOD-10: a tick that stays on screen for a few seconds with Undo, so a mis-tap is one click to
// take back. Shared by Do next and the Week ends bar.

const UNDO_MS = 6000

export type Ticked = { item: DoNextItem; index: number; completionId: string | null }

export function useUndoableTicks(
  onTick: (item: DoNextItem) => Promise<string | null>,
  onUntick: (taskId: string, completionIds: string[]) => void,
) {
  const [ticked, setTicked] = useState<Record<string, Ticked>>({})
  const timers = useRef(new Map<string, number>())
  useEffect(() => {
    const t = timers.current
    return () => t.forEach((id) => window.clearTimeout(id))
  }, [])

  const forget = (taskId: string) => {
    window.clearTimeout(timers.current.get(taskId))
    timers.current.delete(taskId)
    setTicked((s) => {
      const rest = { ...s }
      delete rest[taskId]
      return rest
    })
  }

  const tick = async (item: DoNextItem, index: number) => {
    const id = item.task.id
    setTicked((s) => ({ ...s, [id]: { item, index, completionId: null } }))
    timers.current.set(id, window.setTimeout(() => forget(id), UNDO_MS))
    const completionId = await onTick(item)
    if (!completionId) return forget(id)
    setTicked((s) => (s[id] ? { ...s, [id]: { ...s[id], completionId } } : s))
  }

  const undo = (taskId: string) => {
    const t = ticked[taskId]
    if (t?.completionId) onUntick(taskId, [t.completionId])
    forget(taskId)
  }

  /** The list with just-ticked items kept where they were, checked, until their Undo runs out */
  const withTicked = (items: DoNextItem[], belongs: (item: DoNextItem) => boolean = () => true) => {
    const shown = [...items]
    for (const t of Object.values(ticked).filter((t) => belongs(t.item)).sort((a, b) => a.index - b.index)) {
      if (!shown.some((i) => i.task.id === t.item.task.id)) shown.splice(Math.min(t.index, shown.length), 0, t.item)
    }
    return shown
  }

  return { ticked, tick, undo, withTicked }
}
