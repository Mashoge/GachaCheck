// G2-4: "Last week" on Today. Built only from ticks GachaCheck already saves: for each game, how many of its
// dailies were done on each day of its last full week, its weeklies, and the two weeks before for
// comparison. Each game uses its own reset clock, so NTE's week (05:00) and Genshin's (04:00) each count
// their own days. A missed day is just a number here; the card decides how gently to show it.
import { dailyPeriod, weeklyPeriod, type Period, type ResetClock } from './time'
import type { TodayData } from './today'

type RecapTask = {
  id: string
  frequency: string
  category: string | null
  hidden: boolean
  optional: boolean
  archived: boolean
  weekly_target: number | null
  created_at?: string | null
  title?: string
}
type RecapGame = {
  id: string
  name: string
  preset_id: string | null
  timezone: string
  daily_reset_time: string
  weekly_reset_day: number
  tasks: readonly RecapTask[]
}
type Completions = TodayData['completions']

/** One day of one game: dailies done and counted, or null when the game had no dailies yet. */
export type DayMark = { done: number; total: number } | null

export type GameWeek = {
  gameId: string
  presetId: string // the preset, or the game's id for a custom game
  name: string
  days: DayMark[] // seven days, oldest first
  dayStarts: Date[]
  done: number
  total: number
  fullDays: number
  countedDays: number
  perfect: boolean // every counted day had all its dailies done (and there were seven)
  weeklyDone: number
  weeklyTotal: number
  run: number // full days in a row up to the end of that week
  note: string
}

export type WeekRecap = {
  weekStart: Date // the first game's week, for the date range and "hide until next week"
  weekEnd: Date
  games: GameWeek[]
  done: number
  total: number
  totals: ({ done: number; total: number; byGame: number[] } | null)[] // three weeks ago, two weeks ago, last week
  label: string | null
  summary: string
  insight: { text: string; presetId: string } | null
}

const DAY = 86_400_000

const clockOf = (g: RecapGame): ResetClock => ({
  timezone: g.timezone,
  daily_reset_time: g.daily_reset_time,
  weekly_reset_day: g.weekly_reset_day,
})

// The dailies Today counts: daily, not endgame, not optional, not a "N days a week" target, not hidden
const isCountedDaily = (t: RecapTask) =>
  t.frequency === 'daily' && t.category !== 'endgame' && !t.optional && t.weekly_target == null && !t.hidden
const isCountedWeekly = (t: RecapTask) => t.frequency === 'weekly' && !t.optional && !t.hidden

function doneIn(completions: Completions, taskId: string, p: Period): boolean {
  const start = p.start.getTime()
  const end = p.end!.getTime()
  return (completions.get(taskId) ?? []).some((c) => {
    const at = new Date(c.at).getTime()
    return at >= start && at < end
  })
}

// A task counts for a period if it existed before the period ended; a removed task only where it was ticked
function countsIn(t: RecapTask, completions: Completions, p: Period): boolean {
  if (t.created_at && new Date(t.created_at).getTime() >= p.end!.getTime()) return false
  return !t.archived || doneIn(completions, t.id, p)
}

/** The seven daily periods of the week that starts at `weekStart`, in the game's own clock. */
export function daysOf(clock: ResetClock, weekStart: Date): Period[] {
  const days: Period[] = []
  let p = dailyPeriod(clock, weekStart)
  for (let i = 0; i < 7; i++) {
    days.push(p)
    p = dailyPeriod(clock, p.end!)
  }
  return days
}

export function dayMark(game: RecapGame, completions: Completions, p: Period): DayMark {
  const tasks = game.tasks.filter((t) => isCountedDaily(t) && countsIn(t, completions, p))
  if (tasks.length === 0) return null
  return { done: tasks.filter((t) => doneIn(completions, t.id, p)).length, total: tasks.length }
}

export const isFull = (m: DayMark) => !!m && m.done >= m.total

/** The last finished week of a game, `back` weeks before (0 = last week). */
export function pastWeek(clock: ResetClock, now: Date, back = 0): Period {
  let p = weeklyPeriod(clock, now)
  for (let i = 0; i <= back; i++) p = weeklyPeriod(clock, new Date(p.start.getTime() - 1))
  return p
}

/** Full days in a row, counting back from the day that ends at `end` (stops at the first day that isn't). */
export function runBefore(game: RecapGame, completions: Completions, end: Date, limitDays = 90): number {
  const clock = clockOf(game)
  let run = 0
  let p = dailyPeriod(clock, new Date(end.getTime() - 1))
  for (let i = 0; i < limitDays; i++) {
    const m = dayMark(game, completions, p)
    if (!isFull(m)) break
    run++
    p = dailyPeriod(clock, new Date(p.start.getTime() - 1))
  }
  return run
}

const weekdayName = (d: Date, tz: string) => new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: tz }).format(d)

function listNames(names: string[]): string {
  if (names.length <= 1) return names.join('')
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}

const SHORT_NAME: Record<string, string> = { genshin: 'Genshin', wuwa: 'WuWa', nte: 'NTE' }
const shortName = (g: RecapGame) => (g.preset_id && SHORT_NAME[g.preset_id]) || g.name

function gameWeek(game: RecapGame, completions: Completions, now: Date): GameWeek {
  const clock = clockOf(game)
  const week = pastWeek(clock, now)
  const periods = daysOf(clock, week.start)
  const days = periods.map((p) => dayMark(game, completions, p))
  const counted = days.filter((d) => d !== null)
  const fullDays = counted.filter(isFull).length
  const weeklies = game.tasks.filter((t) => isCountedWeekly(t) && countsIn(t, completions, week))
  const run = runBefore(game, completions, week.end!)
  const tz = game.timezone

  // A short, kind line under the weeklies: the most specific thing that is true
  let note: string
  const lastMiss = days.reduce((at, d, i) => (d && !isFull(d) ? i : at), -1)
  const partials = days.flatMap((d, i) => (d && !isFull(d) && d.done > 0 ? [i] : []))
  const misses = days.flatMap((d, i) => (d && d.done === 0 ? [i] : []))
  if (counted.length === 0) note = 'No dailies yet'
  else if (fullDays === counted.length) note = run > counted.length ? `On a ${run}-day run` : 'All done, every day'
  else if (fullDays === 0) note = 'A quiet week'
  else if (lastMiss >= 0 && lastMiss < 5 && days.slice(lastMiss + 1).every(isFull)) note = `Back on it since ${weekdayName(periods[lastMiss + 1].start, tz)}`
  else if (misses.length === 0 && partials.length === 1) note = `${weekdayName(periods[partials[0]].start, tz)} was a short one`
  else note = `${counted.length - fullDays} ${counted.length - fullDays === 1 ? 'day' : 'days'} with some left`

  return {
    gameId: game.id,
    presetId: game.preset_id ?? game.id,
    name: shortName(game),
    days,
    dayStarts: periods.map((p) => p.start),
    done: counted.reduce((s, d) => s + d!.done, 0),
    total: counted.reduce((s, d) => s + d!.total, 0),
    fullDays,
    countedDays: counted.length,
    perfect: counted.length === 7 && fullDays === 7,
    weeklyDone: weeklies.filter((t) => doneIn(completions, t.id, week)).length,
    weeklyTotal: weeklies.length,
    run,
    note,
  }
}

function weekTotal(games: readonly RecapGame[], completions: Completions, now: Date, back: number) {
  const byGame = games.map((g) => {
    const clock = clockOf(g)
    return daysOf(clock, pastWeek(clock, now, back).start).reduce(
      (s, p) => {
        const m = dayMark(g, completions, p)
        return m ? { done: s.done + m.done, total: s.total + m.total } : s
      },
      { done: 0, total: 0 },
    )
  })
  const total = byGame.reduce((s, x) => s + x.total, 0)
  if (total === 0) return null
  return { done: byGame.reduce((s, x) => s + x.done, 0), total, byGame: byGame.map((x) => x.done) }
}

/** The label above the number: one honest word or two about the week, or none. */
export function weekLabel(games: Pick<GameWeek, 'perfect' | 'countedDays'>[], totals: WeekRecap['totals']): string | null {
  const [w3, w2, w1] = totals
  if (!w1) return null
  const played = games.filter((g) => g.countedDays > 0)
  if (played.length > 0 && played.every((g) => g.perfect)) return 'Full clear'
  const pct = w1.done / w1.total
  if (w2 && w3 && w1.done > w2.done && w2.done < w3.done && w2.done / w2.total < 0.8) return 'Comeback week'
  if (w2 && w3 && w1.done > w2.done && w1.done > w3.done) return 'Best week in a month'
  if (w2 && w1.done > w2.done) return 'Better than last week'
  if (pct >= 0.85) return 'Steady week'
  if (pct < 0.5) return 'Busy week'
  return null
}

/** The line under the number: the change from the week before, and any perfect weeks. */
export function weekSummary(games: Pick<GameWeek, 'perfect' | 'name'>[], totals: WeekRecap['totals']): string {
  const [, prev, last] = totals
  const perfect = games.filter((g) => g.perfect).map((g) => g.name)
  let change = ''
  if (last && prev) {
    const diff = last.done - prev.done
    change = diff > 0 ? `${diff} more than the week before` : diff < 0 ? `${-diff} fewer than the week before` : 'The same as the week before'
  }
  const perfectText = perfect.length > 0 ? `a perfect week in ${listNames(perfect)}` : ''
  if (change && perfectText) return `${change}, and ${perfectText}.`
  if (change) return `${change}.`
  if (perfectText) return `${perfectText[0].toUpperCase()}${perfectText.slice(1)}.`
  return 'Your first week with GachaCheck history.'
}

/** Which game slipped first on busy days: the days only it missed, while the others were all done. */
export function weekInsight(games: GameWeek[], tz: string): WeekRecap['insight'] {
  const played = games.filter((g) => g.countedDays > 0)
  if (played.length < 2) return null
  let best: { game: GameWeek; days: number[] } | null = null
  for (const g of played) {
    const others = played.filter((o) => o !== g)
    const days = g.days.flatMap((d, i) => (d && !isFull(d) && others.every((o) => o.days[i] === null || isFull(o.days[i])) ? [i] : []))
    if (days.length >= 2 && (!best || days.length > best.days.length)) best = { game: g, days }
  }
  if (!best) return null
  // Days with nothing done say it plainly; if there are fewer than two, every short day is named
  const zeros = best.days.filter((i) => best.game.days[i]!.done === 0)
  const named = zeros.length >= 2 ? zeros : best.days
  const names = named.map((i) => weekdayName(best.game.dayStarts[i], tz))
  const words = ['', 'one', 'two', 'three', 'four', 'five']
  const rest = played.length - 1
  const others = rest === 1 ? 'the other game' : `the other ${words[rest] ?? rest}`
  const verb = named.every((i) => best.game.days[i]!.done === 0) ? 'went by' : 'were short'
  return { text: `${best.game.name} slips first on busy days: ${listNames(names)} ${verb} while ${others} stayed done.`, presetId: best.game.presetId }
}

export function buildWeekRecap(data: Pick<TodayData, 'games' | 'completions'>, now: Date): WeekRecap | null {
  const games = data.games as unknown as RecapGame[]
  if (games.length === 0) return null
  const weeks = games.map((g) => gameWeek(g, data.completions, now))
  if (weeks.every((w) => w.countedDays === 0)) return null
  const totals = [2, 1, 0].map((back) => weekTotal(games, data.completions, now, back))
  const first = pastWeek(clockOf(games[0]), now)
  const last = totals[2]
  return {
    weekStart: first.start,
    weekEnd: first.end!,
    games: weeks,
    done: last?.done ?? 0,
    total: last?.total ?? 0,
    totals,
    label: weekLabel(weeks, totals),
    summary: weekSummary(weeks, totals),
    insight: weekInsight(weeks, games[0].timezone),
  }
}

/** The recap shows from the weekly reset until three days later, unless hidden for that week. */
export function recapVisible(clock: ResetClock, now: Date, hiddenWeek: string | null, force = false): boolean {
  const thisWeek = weeklyPeriod(clock, now)
  if (hiddenWeek === recapWeekKey(clock, now) && !force) return false
  return force || now.getTime() - thisWeek.start.getTime() < 3 * DAY
}

/** A key for "the week this recap is about", so hiding it lasts until the next one. */
export const recapWeekKey = (clock: ResetClock, now: Date) => pastWeek(clock, now).start.toISOString()

/** "Dec 14 – 20" (or "Nov 30 – Dec 6") in the game's time zone. */
export function weekRange(start: Date, end: Date, tz: string): string {
  const lastDay = new Date(end.getTime() - DAY / 2)
  const md = (d: Date) => new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: tz }).format(d)
  const m = (d: Date) => new Intl.DateTimeFormat('en-US', { month: 'short', timeZone: tz }).format(d)
  const day = (d: Date) => new Intl.DateTimeFormat('en-US', { day: 'numeric', timeZone: tz }).format(d)
  return m(start) === m(lastDay) ? `${md(start)} – ${day(lastDay)}` : `${md(start)} – ${md(lastDay)}`
}

// ---------- History on a game's page (G2-4) ----------

export type HistoryWeek = { start: Date; days: DayMark[]; dayStarts: Date[] } // days still to come are null
export type GameHistory = {
  weeks: HistoryWeek[] // oldest first; the last one is this week. Weeks before the game's tasks existed are left out
  since: Date | null // the first day with dailies, when that's within the eight weeks
  run: number // full days in a row up to now (today counts once it's all done)
  best: { length: number; from: Date; to: Date } | null // the longest run in these weeks
  fullDays: number // finished days with every daily done
  countedDays: number // finished days that had dailies
  weeklyDone: number // finished weeks only
  weeklyTotal: number
  leftMost: string | null // the weekly left undone most often (at least twice), by title
}

/** The last `count` weeks of one game (this week included), and the numbers beside them. */
export function buildGameHistory(game: RecapGame, completions: Completions, now: Date, count = 8): GameHistory {
  const clock = clockOf(game)
  const thisWeek = weeklyPeriod(clock, now)
  const today = dailyPeriod(clock, now)
  const starts = Array.from({ length: count }, (_, i) => (i === count - 1 ? thisWeek : pastWeek(clock, now, count - 2 - i)).start)

  const all: HistoryWeek[] = starts.map((start) => {
    const periods = daysOf(clock, start)
    return {
      start,
      dayStarts: periods.map((p) => p.start),
      days: periods.map((p) => (p.start > now ? null : dayMark(game, completions, p))),
    }
  })
  // Start at the first week that had any dailies (the game added later than eight weeks ago)
  const firstWeek = all.findIndex((w) => w.days.some((d) => d !== null))
  const weeks = firstWeek > 0 ? all.slice(firstWeek) : firstWeek === -1 ? all.slice(-1) : all
  const firstDay = weeks[0].days.findIndex((d) => d !== null)
  const since = firstWeek > 0 || (firstWeek === 0 && firstDay > 0) ? weeks[0].dayStarts[firstDay] : null

  // Finished days in order, for the best run and the totals (today joins once it's all done)
  const finished: { start: Date; mark: DayMark }[] = []
  for (const w of weeks) {
    w.days.forEach((mark, i) => {
      const start = w.dayStarts[i]
      if (start < today.start || (start.getTime() === today.start.getTime() && isFull(mark))) finished.push({ start, mark })
    })
  }
  let best: GameHistory['best'] = null
  let streak = 0
  let from: Date | null = null
  for (const d of finished) {
    if (isFull(d.mark)) {
      if (streak === 0) from = d.start
      streak++
      if (!best || streak > best.length) best = { length: streak, from: from!, to: d.start }
    } else if (d.mark) {
      streak = 0
    } // a day with no dailies yet neither breaks nor extends a run
  }
  const run = isFull(dayMark(game, completions, today)) ? runBefore(game, completions, today.end!) : runBefore(game, completions, today.start)

  // Weeklies over the finished weeks
  let weeklyDone = 0
  let weeklyTotal = 0
  const missed = new Map<string, number>()
  for (const w of weeks.slice(0, -1)) {
    const period = { start: w.start, end: new Date(daysOf(clock, w.start)[6].end!) }
    for (const t of game.tasks.filter((x) => isCountedWeekly(x) && countsIn(x, completions, period))) {
      weeklyTotal++
      if (doneIn(completions, t.id, period)) weeklyDone++
      else missed.set(t.id, (missed.get(t.id) ?? 0) + 1)
    }
  }
  const worst = [...missed.entries()].sort((a, b) => b[1] - a[1])[0]
  const leftMost = worst && worst[1] >= 2 ? game.tasks.find((t) => t.id === worst[0])?.title ?? null : null

  const counted = finished.filter((d) => d.mark)
  return {
    weeks,
    since,
    run,
    best,
    fullDays: counted.filter((d) => isFull(d.mark)).length,
    countedDays: counted.length,
    weeklyDone,
    weeklyTotal,
    leftMost,
  }
}
