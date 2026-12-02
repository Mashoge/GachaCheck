// TOD-9: "Do next" on Today: one list of what's left across all games, ticked right there, ordered by what you'd lose.
//   - every daily not done yet (not optional, not skipped, not a counted "N a week" task)
//   - a counted "N a week" task (To Temper Thyself) only on a day it can't be missed: when it needs every
//     day left in the week, today included (TOD-11). Any other day it waits on the game page
//   - endgame modes not cleared that end within a day
//   - weeklies are not in it: on the last day before the weekly reset they get their own "Week ends" bar
//     (weekEndGroups below), so a Sunday doesn't bury the dailies under every weekly of every game
//   - games resting today are left out
// "Essentials" keeps only what gives premium currency or spends stamina (marked in the presets) and endgame
// modes (they pay premium currency). Pure, so it is unit-tested.

import { isEssentialTask } from '../data/presets'
import { dailyPeriod } from './time'
import { clockOf, isSkippedNow, isTaskSkipped, isVisible, taskProgress, type Task, type TodayData } from './today'

/** Short game names for the narrow game column in Do next and Week ends */
export const SHORT: Record<string, string> = { genshin: 'Genshin', wuwa: 'WuWa', nte: 'NTE' }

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
  /** TOD-11: a counted "N a week" task on a day with none to spare: where it stands this week */
  counted?: { count: number; target: number; level: PaceLevel }
}

/**
 * TOD-11: how close a counted weekly is to slipping, for its marks (WeekMarks) and words. It climbs like an alert meter:
 *   calm:  days to spare        spare: one day to spare, or none left but today is already in
 *   tight: no days to spare (today included)      last: today is the last chance
 *   out:   can't be reached this week any more   done: met
 */
export type PaceLevel = 'calm' | 'spare' | 'tight' | 'last' | 'out' | 'done'

export function paceOf(p: { count: number; target: number; done: boolean; today: boolean; period: { end: Date | null } | null }, now: Date): { level: PaceLevel; label: string; lost: number } {
  if (p.done) return { level: 'done', label: 'done this week', lost: 0 }
  const { slack, daysLeft } = countedPace(p, now)
  // How many of the week's marks can no longer be reached: drawn apart from the ones still possible
  if (slack < 0) return { level: 'out', label: 'out of reach this week', lost: -slack }
  if (slack === 0) {
    if (p.today) return { level: 'spare', label: 'no days to spare', lost: 0 } // today is in: nothing to do until tomorrow
    return daysLeft === 1 ? { level: 'last', label: 'last chance today', lost: 0 } : { level: 'tight', label: 'no days to spare', lost: 0 }
  }
  return { level: slack === 1 ? 'spare' : 'calm', label: `${slack} ${slack === 1 ? 'day' : 'days'} to spare`, lost: 0 }
}

const DAY_MS = 86_400_000

/**
 * TOD-11: how much room a counted "N a week" task (once a day) has left this week. Daily and weekly resets
 * fall at the same time, so the days left are whole days, today included. slack 0 means it needs every day
 * left; below 0 it can't be reached any more this week.
 */
export function countedPace(p: { count: number; target: number; today: boolean; period: { end: Date | null } | null }, now: Date) {
  const daysLeft = p.period?.end ? Math.ceil((p.period.end.getTime() - now.getTime()) / DAY_MS) : 0
  const needed = Math.max(0, p.target - p.count)
  const available = daysLeft - (p.today ? 1 : 0)
  return { daysLeft, needed, slack: available - needed }
}

export function doNextItems(data: TodayData, now: Date, view: DoNextView): DoNextItem[] {
  const items: DoNextItem[] = []
  for (const game of data.games) {
    if (isSkippedNow(game, now)) continue
    const clock = clockOf(game)
    const presetId = game.preset_id ?? ''
    game.tasks.forEach((task) => {
      // TOD-11: a counted task you chose to show (it may be an optional one) joins only on a day with none to spare
      if (task.weekly_target != null) {
        if (!isVisible(task) || isTaskSkipped(task, now) || task.frequency !== 'daily' || view === 'essentials') return
        const p = taskProgress(task, data, clock, now)
        const pace = countedPace(p, now)
        if (!p.period?.end || p.period.start > now || p.done || p.today || pace.slack !== 0) return
        items.push({
          task, gameId: game.id, presetId, gameName: game.name, periodStart: p.period.start,
          // ranked with the essentials: missing today loses the week's reward
          dueAt: dailyPeriod(clock, now).end ?? p.period.end, kind: 'daily', essential: true,
          counted: { count: p.count, target: p.target, level: paceOf(p, now).level },
        })
        return
      }
      if (!isVisible(task) || task.optional || isTaskSkipped(task, now)) return
      const kind = task.category === 'endgame' ? 'endgame' : task.frequency === 'daily' ? 'daily' : task.frequency === 'weekly' ? 'weekly' : null
      if (!kind || kind === 'weekly') return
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

export type WeekEndGroup = { gameId: string; presetId: string; gameName: string; dueAt: Date; items: DoNextItem[] }

/** TOD-10: on the last day before a game's weekly reset, its weeklies not done yet (essential ones first).
 * Games resting today, and counted "N a week" tasks, are left out, like in Do next. */
export function weekEndGroups(data: TodayData, now: Date): WeekEndGroup[] {
  const groups: WeekEndGroup[] = []
  for (const game of data.games) {
    if (isSkippedNow(game, now)) continue
    const clock = clockOf(game)
    const presetId = game.preset_id ?? ''
    const items: DoNextItem[] = []
    for (const task of game.tasks) {
      if (task.frequency !== 'weekly' || task.category === 'endgame') continue
      if (!isVisible(task) || task.optional || isTaskSkipped(task, now) || task.weekly_target != null) continue
      const p = taskProgress(task, data, clock, now)
      if (!p.period?.end || p.period.start > now || p.doneForNow) continue
      if (p.period.end.getTime() - now.getTime() > DEADLINE_SOON_MS) continue
      const essential = isEssentialTask(presetId, task.preset_key)
      items.push({ task, gameId: game.id, presetId, gameName: game.name, periodStart: p.period.start, dueAt: p.period.end, kind: 'weekly', essential })
    }
    if (items.length === 0) continue
    items.sort((a, b) => Number(b.essential) - Number(a.essential))
    groups.push({ gameId: game.id, presetId, gameName: game.name, dueAt: items[0].dueAt, items })
  }
  return groups.sort((a, b) => a.dueAt.getTime() - b.dueAt.getTime())
}

// completionIds: this period's ticks, so a ticked row can be unticked by tapping it again (UX-17)
export type EssentialChip = { item: DoNextItem; done: boolean; completionIds: string[] }
export type EssentialGroup = { gameId: string; presetId: string; gameName: string; dueAt: Date; chips: EssentialChip[]; left: number }

/** UX-10: the Essentials banners: per game not resting, its essential dailies (done or not) and any endgame
 * mode ending within a day. Games with something left come first (soonest reset, then most left; the first
 * is a column on Today, in the games' own order). */
export function essentialGroups(data: TodayData, now: Date): EssentialGroup[] {
  const endgame = doNextItems(data, now, 'essentials').filter((i) => i.kind === 'endgame')
  const groups: EssentialGroup[] = []
  for (const game of data.games) {
    if (isSkippedNow(game, now)) continue
    const clock = clockOf(game)
    const presetId = game.preset_id ?? ''
    const chips: EssentialChip[] = []
    for (const task of game.tasks) {
      if (task.frequency !== 'daily' || task.category === 'endgame' || !isEssentialTask(presetId, task.preset_key)) continue
      if (!isVisible(task) || task.optional || isTaskSkipped(task, now) || task.weekly_target != null) continue
      const p = taskProgress(task, data, clock, now)
      if (!p.period?.end || p.period.start > now) continue
      chips.push({
        item: { task, gameId: game.id, presetId, gameName: game.name, periodStart: p.period.start, dueAt: p.period.end, kind: 'daily', essential: true },
        done: p.doneForNow,
        completionIds: (data.completions.get(task.id) ?? []).filter((c) => new Date(c.at) >= p.period!.start).map((c) => c.id),
      })
    }
    // TOD-11: a counted "N a week" task (To Temper Thyself) on a day with no spare days: an essential for the
    // day. Judged as the day began, so it stays (ticked) once today is in instead of vanishing
    for (const task of game.tasks) {
      if (task.weekly_target == null || task.frequency !== 'daily' || !isVisible(task) || isTaskSkipped(task, now)) continue
      const p = taskProgress(task, data, clock, now)
      if (!p.period?.end || p.period.start > now) continue
      const before = { ...p, count: p.count - (p.today ? 1 : 0), today: false, done: false }
      const pace = countedPace(before, now)
      if (pace.slack !== 0) continue
      const day = dailyPeriod(clock, now)
      chips.push({
        item: {
          task, gameId: game.id, presetId, gameName: game.name, periodStart: p.period.start, dueAt: day.end ?? p.period.end,
          kind: 'daily', essential: true,
          counted: { count: p.count, target: p.target, level: p.today ? 'spare' : paceOf(before, now).level },
        },
        done: p.today,
        completionIds: (data.completions.get(task.id) ?? []).filter((c) => new Date(c.at) >= day.start).map((c) => c.id),
      })
    }
    for (const item of endgame.filter((i) => i.gameId === game.id)) chips.push({ item, done: false, completionIds: [] })
    if (chips.length === 0) continue
    const daily = chips.find((c) => c.item.kind === 'daily')
    groups.push({
      gameId: game.id, presetId, gameName: game.name,
      dueAt: (daily ?? chips[0]).item.dueAt,
      chips,
      left: chips.filter((c) => !c.done).length,
    })
  }
  // UX-16: in the games' own order (the same as the cards below), so each game keeps its place
  return groups
}
