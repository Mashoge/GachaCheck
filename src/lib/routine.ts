// G2-12, part 1: learn my routine from what I already tick, so the checklist can follow how I really play.
//
// For each game day (its own reset clock), the dailies I ticked are put in the order I ticked them. A task's
// place in my routine is the middle (median) of its places over the last eight weeks, from 0 (first) to 1
// (last). Weeklies get the weekday I usually clear them on. Nothing watches the game: only ticks.
import { dailyPeriod, type ResetClock } from './time'

export type RoutineTask = {
  id: string
  title: string
  frequency: string
  category: string | null
  hidden: boolean
  archived: boolean
}

export type LearnedStep = { id: string; title: string; place: number; minutes: number; days: number }
export type WeeklyHabit = { id: string; title: string; weekday: number; share: number; clears: number }
export type Routine = {
  /** Dailies in my usual order (ticked on at least MIN_DAYS days). */
  steps: LearnedStep[]
  /** Days with at least two dailies ticked: what the order is learned from. */
  days: number
  weekly: WeeklyHabit[]
}

export const ROUTINE_DAYS = 56
export const MIN_DAYS = 3 // a task joins the routine after this many days
export const MIN_ROUTINE_DAYS = 5 // and the routine shows after this many days with two or more ticks
const DAY = 86_400_000

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

/** Minutes after local midnight, in this device's time zone (or the one given). */
export function minutesOfDay(d: Date, timeZone?: string): number {
  const parts = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: 'numeric', hourCycle: 'h23', timeZone }).formatToParts(d)
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0)
  return get('hour') * 60 + get('minute')
}

export function weekdayOf(d: Date, timeZone?: string): number {
  const name = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone }).format(d)
  return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(name)
}

export function learnRoutine(
  tasks: RoutineTask[],
  completions: Map<string, { at: string }[]>,
  clock: ResetClock,
  now: Date,
  timeZone?: string,
): Routine {
  const from = now.getTime() - ROUTINE_DAYS * DAY
  const live = tasks.filter((t) => !t.archived && !t.hidden && t.category === 'routine')
  const dailies = live.filter((t) => t.frequency === 'daily')

  // Game day → the dailies ticked that day, with when
  const byDay = new Map<number, { id: string; at: number }[]>()
  for (const t of dailies) {
    for (const c of completions.get(t.id) ?? []) {
      const at = Date.parse(c.at)
      if (at < from || at > now.getTime()) continue
      const day = dailyPeriod(clock, new Date(at)).start.getTime()
      byDay.set(day, [...(byDay.get(day) ?? []), { id: t.id, at }])
    }
  }

  const places = new Map<string, { place: number[]; minutes: number[] }>()
  let days = 0
  for (const ticks of byDay.values()) {
    const sorted = ticks.sort((a, b) => a.at - b.at)
    // A task ticked twice in a day (undo and tick again) counts at its first tick
    const firsts = sorted.filter((t, i) => sorted.findIndex((u) => u.id === t.id) === i)
    if (firsts.length < 2) continue
    days++
    firsts.forEach((t, i) => {
      const p = places.get(t.id) ?? { place: [], minutes: [] }
      p.place.push(i / (firsts.length - 1))
      p.minutes.push(minutesOfDay(new Date(t.at), timeZone))
      places.set(t.id, p)
    })
  }

  const steps: LearnedStep[] = dailies
    .flatMap((t) => {
      const p = places.get(t.id)
      if (!p || p.place.length < MIN_DAYS) return []
      return [{ id: t.id, title: t.title, place: median(p.place), minutes: circularMedian(p.minutes), days: p.place.length }]
    })
    // Ties keep the checklist's own order
    .sort((a, b) => a.place - b.place || dailies.findIndex((t) => t.id === a.id) - dailies.findIndex((t) => t.id === b.id))

  const weekly: WeeklyHabit[] = live
    .filter((t) => t.frequency === 'weekly')
    .flatMap((t) => {
      const ticks = (completions.get(t.id) ?? []).map((c) => Date.parse(c.at)).filter((at) => at >= from && at <= now.getTime())
      if (ticks.length < MIN_DAYS) return []
      const counts = Array(7).fill(0) as number[]
      for (const at of ticks) counts[weekdayOf(new Date(at), timeZone)]++
      const weekday = counts.indexOf(Math.max(...counts))
      const share = counts[weekday] / ticks.length
      return share >= 0.5 ? [{ id: t.id, title: t.title, weekday, share, clears: ticks.length }] : []
    })

  return { steps, days, weekly }
}

/** The middle of some times of day, taking care that 11:50 PM and 12:10 AM are close. */
export function circularMedian(minutes: number[]): number {
  // Turn the clock so the biggest empty stretch sits at midnight, take the median, turn back
  const s = [...minutes].sort((a, b) => a - b)
  let gapEnd = s[0]
  let biggest = s[0] + 1440 - s[s.length - 1]
  for (let i = 1; i < s.length; i++) {
    if (s[i] - s[i - 1] > biggest) { biggest = s[i] - s[i - 1]; gapEnd = s[i] }
  }
  const shifted = s.map((m) => (m - gapEnd + 1440) % 1440)
  return Math.round(median(shifted) + gapEnd) % 1440
}

/** The daily routine group in the order the routine suggests: learned tasks first, the rest after in their
 * current order (what reorder_game_tasks needs: every active daily routine task, hidden ones included). */
export function routineOrder(tasks: RoutineTask[], routine: Routine): string[] {
  const group = tasks.filter((t) => !t.archived && t.category === 'routine' && t.frequency === 'daily').map((t) => t.id)
  const learned = routine.steps.map((s) => s.id)
  return [...learned, ...group.filter((id) => !learned.includes(id))]
}

/** Whether the checklist already follows the routine (only the learned tasks' order matters). */
export function followsRoutine(tasks: RoutineTask[], routine: Routine): boolean {
  const current = tasks.filter((t) => !t.archived && t.category === 'routine' && t.frequency === 'daily').map((t) => t.id)
  const learned = routine.steps.map((s) => s.id)
  return current.filter((id) => learned.includes(id)).every((id, i) => id === learned[i])
}

export const clockLabel = (minutes: number) => {
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
}
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
