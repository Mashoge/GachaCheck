// TOD-9: "Do next" on Today: one list of what's left across all games, ticked right there, ordered by what you'd lose.
//   - every daily not done yet (not optional, not skipped, not a counted "N a week" task)
//   - weeklies whose weekly reset is within a day, and endgame modes not cleared that end within a day
//   - games resting today are left out
// "Essentials" keeps only what gives premium currency or spends stamina (marked in the presets) and endgame
// modes (they pay premium currency). A plain weekly isn't essential just because the week ends soon: on a
// Sunday night that would bury the dailies under every weekly of every game. Pure, so it is unit-tested.

import { isEssentialTask } from '../data/presets'
import { clockOf, isSkippedNow, isTaskSkipped, isVisible, taskProgress, type Task, type TodayData } from './today'

export const DEADLINE_SOON_MS = 86_400_000 // weeklies and endgame join the list in their last day

const KIND_RANK = { daily: 0, endgame: 1, weekly: 2 } as const

export type DoNextView = 'essentials' | 'everything'

export type DoNextItem = {
  task: Task
  gameId: string
  presetId: string
  gameName: string
  periodStart: Date // what a tick is recorded against
  dueAt: Date // the reset or end that would lose it
  kind: 'daily' | 'weekly' | 'endgame'
  essential: boolean
}

export function doNextItems(data: TodayData, now: Date, view: DoNextView): DoNextItem[] {
  const items: DoNextItem[] = []
  for (const game of data.games) {
    if (isSkippedNow(game, now)) continue
    const clock = clockOf(game)
    const presetId = game.preset_id ?? ''
    game.tasks.forEach((task) => {
      if (!isVisible(task) || task.optional || isTaskSkipped(task, now) || task.weekly_target != null) return
      const kind = task.category === 'endgame' ? 'endgame' : task.frequency === 'daily' ? 'daily' : task.frequency === 'weekly' ? 'weekly' : null
      if (!kind) return
      const p = taskProgress(task, data, clock, now)
      if (!p.period?.end || p.period.start > now || p.doneForNow) return
      const left = p.period.end.getTime() - now.getTime()
      if (kind !== 'daily' && left > DEADLINE_SOON_MS) return
      const essential = kind === 'endgame' || isEssentialTask(presetId, task.preset_key)
      if (view === 'essentials' && !essential) return
      items.push({ task, gameId: game.id, presetId, gameName: game.name, periodStart: p.period.start, dueAt: p.period.end, kind, essential })
    })
  }
  // Soonest deadline first; within the same deadline essentials first, then dailies before endgame before
  // weeklies, then taking turns between games (each game's first, then each game's second...), so the first
  // rows aren't all one game
  const turn = new Map<string, number>()
  return items
    .map((item, order) => {
      const key = `${item.gameId}:${Number(item.essential)}:${item.kind}`
      const n = turn.get(key) ?? 0
      turn.set(key, n + 1)
      return { item, order, n }
    })
    .sort(
      (a, b) =>
        a.item.dueAt.getTime() - b.item.dueAt.getTime() ||
        Number(b.item.essential) - Number(a.item.essential) ||
        KIND_RANK[a.item.kind] - KIND_RANK[b.item.kind] ||
        a.n - b.n ||
        a.order - b.order,
    )
    .map(({ item }) => item)
}
