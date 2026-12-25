import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { supabase } from './supabase'
import { loadGames, type GameSummary } from './games'
import { messageOf } from './errors'
import { meterStates, overCapBy, pingThreshold, staleFor, type MeterState } from './stamina'
import { dailyPeriod, weeklyPeriod, formatDuration, formatWhen, type ResetClock } from './time'
import { isTaskSkipped, progress } from '../../supabase/functions/_shared/progress.ts'
import { useRefreshOnFocus } from './useRefreshOnFocus'
import { createShared } from './shared'
import { groupCompletionRows, nonResettingTaskIds, type CompletionRow } from './completionHistory'
import type { TimerRow } from './gameTimers'
import { liveSession, storedSession } from './deviceSession'
import { applyQueue, enqueue, flushQueue, forgetDevice, isNetworkError, OfflineError, offlineState, opId, readCopy, readQueue, saveCopy } from './offline'

export type Game = GameSummary
export type Task = GameSummary['tasks'][number]
export type EventRow = { id: string; game_id: string; name: string; ends_at: string }
export type Completion = { id: string; at: string }

export type TodayData = {
  games: GameSummary[]
  completions: Map<string, Completion[]> // task id → completions, oldest first
  events: EventRow[]
}

/** TOD-7: a game is resting until its skipped_until moment (its next daily reset). Same rule as the reminder job. */
export const isSkippedNow = (game: { skipped_until?: string | null }, now: Date) =>
  !!game.skipped_until && new Date(game.skipped_until) > now

export { isTaskSkipped } // SUP-5: one task skipped for its current cycle (same rule as the reminder job)

export const clockOf = (game: Game): ResetClock => ({
  timezone: game.timezone,
  daily_reset_time: game.daily_reset_time,
  weekly_reset_day: game.weekly_reset_day,
})

// How many times a task was ticked in its current period, and whether that counts as done.
// Tasks with a weekly target (e.g. "5 days a week") count across the week; a daily one can be ticked once a day.
// Uses the same rule as the reminder job (supabase/functions/_shared/progress.ts).
// "doneForNow" is hidden in What's left and counted as done in the group header.
export function taskProgress(task: Task, data: TodayData, clock: ResetClock, now: Date) {
  return progress(task, (data.completions.get(task.id) ?? []).map((c) => c.at), clock, now)
}

// Ids of the task's completions in its current period (what an untick removes)
export function periodCompletionIds(task: Task, data: TodayData, clock: ResetClock, now: Date): string[] {
  const p = taskProgress(task, data, clock, now).period
  if (!p) return []
  const start = p.start.getTime()
  const end = p.end ? p.end.getTime() : Infinity
  return (data.completions.get(task.id) ?? [])
    .filter((c) => {
      const at = new Date(c.at).getTime()
      return at >= start && at < end
    })
    .map((c) => c.id)
}

// What "All done" ticks: the dailies counted on Today (visible, not optional) that aren't done yet.
// Tasks with a weekly target (+1 once a day) are left for you to count yourself.
export function dailiesLeft(game: Game, data: TodayData, now: Date): Task[] {
  const clock = clockOf(game)
  return game.tasks.filter(
    (t) =>
      t.frequency === 'daily' && t.category !== 'endgame' && !t.archived && !t.hidden && !t.optional && t.weekly_target == null &&
      !isTaskSkipped(t, now) && !taskProgress(t, data, clock, now).doneForNow,
  )
}

// G2-3: whose data is on this device (for the saved copy and the offline queue)
let deviceUser: string | null = null
function userId(): string | null {
  deviceUser = storedSession()?.user.id ?? null // kept on this device, so no network needed
  return deviceUser
}

const SLOW_MS = 5_000 // opening the app: after this long, show the saved copy and keep trying behind it

// Loads Today's data, or (G2-3) the copy saved on this device when the server can't be reached. Changes still
// waiting to be sent are put on top either way.
async function loadToday(): Promise<TodayData> {
  const user = userId()
  if (user) offlineState.set({ waiting: readQueue(user).length })
  try {
    const server = liveSession().then(loadTodayFromServer)
    // Nothing on screen yet but a saved copy to show: don't make a bad signal hold the app up
    const fresh = await (user && !todayData.get() && readCopy(user) ? orOffline(server, SLOW_MS) : server)
    offlineState.set({ offline: false, savedAt: null })
    return user ? applyQueue(fresh, readQueue(user)) : fresh
  } catch (err) {
    const copy = user && isNetworkError(err) ? readCopy<Game, EventRow>(user) : null
    if (!copy) throw err
    offlineState.set({ offline: true, savedAt: copy.savedAt })
    const { savedAt: _, ...data } = copy
    void _
    return applyQueue(data, readQueue(user!))
  }
}

/** The server's answer, or OfflineError after `ms`; a late answer then loads the page's data again. */
async function orOffline<T>(server: Promise<T>, ms: number): Promise<T> {
  let late = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const slow = new Promise<never>((_, reject) => { timer = setTimeout(() => { late = true; reject(new OfflineError()) }, ms) })
  server.then(() => { if (late) void todayData.refresh().catch(() => {}) }, () => { /* reported by the race, or offline already */ })
  return Promise.race([server, slow]).finally(() => clearTimeout(timer))
}

// Loads games (syncing outdated presets), recent completions, full goal history and upcoming events.
async function loadTodayFromServer(): Promise<TodayData> {
  const since = new Date(Date.now() - 62 * 86_400_000).toISOString()
  const [games, completionsRes, eventsRes] = await Promise.all([
    loadGames(),
    supabase.from('completions').select('id, task_id, completed_at').gte('completed_at', since).order('completed_at'),
    // The view already leaves out hidden events and adds the shared catalog events for your games
    supabase.from('user_events').select('id, game_id, name, starts_at, ends_at').is('completed_at', null).gte('ends_at', new Date().toISOString()).order('ends_at').order('name'),
  ])
  if (completionsRes.error) throw completionsRes.error
  if (eventsRes.error) throw eventsRes.error

  const nonResettingIds = nonResettingTaskIds(games)
  const nonResettingRes = nonResettingIds.length > 0
    ? await supabase.from('completions').select('id, task_id, completed_at').in('task_id', nonResettingIds).order('completed_at')
    : { data: [] as CompletionRow[], error: null }
  if (nonResettingRes.error) throw nonResettingRes.error

  const completions = groupCompletionRows(completionsRes.data, nonResettingRes.data, new Set(nonResettingIds))
  // Only events that are running now: upcoming and finished ones live on the Events page
  const rows = eventsRes.data as unknown as (EventRow & { starts_at: string | null })[]
  const started = rows.filter((e) => !e.starts_at || new Date(e.starts_at) <= new Date())
  return { games, completions, events: started }
}

// THM-10: Today, the game pages and Events share one copy of this data (shared.ts), so moving between
// them shows it at once instead of "Loading…"; each page still loads a fresh copy in the background.
const todayData = createShared(loadToday)

// G2-3: every version of the copy is saved on this device (a moment after it changes), for opening offline
let saveTimer: ReturnType<typeof setTimeout> | null = null
todayData.subscribe(() => {
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    const d = todayData.get()
    if (d && deviceUser) saveCopy(deviceUser, d)
  }, 400)
})

/** G2-3: sends the changes waiting on this device, then reloads if any went through. */
export async function syncOfflineQueue(): Promise<void> {
  const user = deviceUser ?? userId()
  if (!user || readQueue(user).length === 0 || offlineState.get().syncing) return
  offlineState.set({ syncing: true })
  // Before each change: without a sign-in the server accepts, the queue waits (it must never be sent, and
  // refused, without my account)
  const signedIn = async () => {
    const id = await liveSession().then((s) => s.user.id, () => null)
    if (id !== user) throw new OfflineError()
  }
  try {
    const result = await flushQueue(user, {
      async tick(op) {
        await signedIn()
        const { error } = await supabase.from('completions').insert({ task_id: op.taskId, user_id: user, period_start: op.periodStart, amount: 1, completed_at: op.at })
        if (error && error.code === '23505') return 'duplicate' // already ticked on another device: counts once
        if (error) throw error
        return 'ok'
      },
      async untick(op) {
        await signedIn()
        const { error } = await supabase.from('completions').delete().in('id', op.ids)
        if (error) throw error
      },
      async meter(op) {
        await signedIn()
        // The newest value wins: one set later somewhere else is kept
        const { error } = await supabase.from('stamina_meters')
          .update({ current_value: op.value, value_recorded_at: op.at })
          .eq('id', op.meterId).lt('value_recorded_at', op.at)
        if (error) throw error
      },
    })
    offlineState.set({
      offline: result.stopped,
      failed: result.dropped.length > 0 ? `${result.dropped.length === 1 ? 'A change' : `${result.dropped.length} changes`} made offline couldn't be saved: ${result.dropped[0]}` : offlineState.get().failed,
    })
    if (result.sent > 0 || result.dropped.length > 0) await todayData.refresh().catch(() => {})
  } finally {
    offlineState.set({ syncing: false })
  }
}

/** Reloads Today's shared copy (after games are added elsewhere). */
export const refreshTodayData = () => todayData.refresh()
/** Forget the shared copy on sign-out, so the next account never sees it. */
export const forgetTodayData = () => {
  todayData.clear()
  if (deviceUser) forgetDevice(deviceUser) // G2-3: the saved copy and any waiting changes go too
  deviceUser = null
}

export function useTodayData() {
  const data = useSyncExternalStore(todayData.subscribe, todayData.get)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    todayData.refresh().catch((err: unknown) => {
      if (!cancelled) setError(messageOf(err))
    })
    return () => {
      cancelled = true
    }
  }, [])

  const refresh = useCallback(async () => {
    try {
      await syncOfflineQueue() // G2-3: waiting changes first, so the fresh copy has them
      await todayData.refresh()
      setError(null)
    } catch (err) {
      setError(messageOf(err))
    }
  }, [])
  useRefreshOnFocus(refresh)

  // G2-3: back online, or still waiting: send what's queued (and try again every half minute meanwhile)
  useEffect(() => {
    const send = () => void syncOfflineQueue()
    window.addEventListener('online', send)
    const id = setInterval(() => { if (offlineState.get().waiting > 0 && navigator.onLine) send() }, 30_000)
    send()
    return () => { window.removeEventListener('online', send); clearInterval(id) }
  }, [])

  // Change the shared copy right away so ticks feel instant; the server call follows.
  const setData = useCallback((fn: (d: TodayData) => TodayData) => todayData.change(fn), [])
  const patchCompletions = useCallback((taskId: string, change: (list: Completion[]) => Completion[]) => {
    todayData.change((d) => {
      const completions = new Map(d.completions)
      completions.set(taskId, change(d.completions.get(taskId) ?? []))
      return { ...d, completions }
    })
  }, [])

  // Adds one completion for the task's current period (a tick, or +1 on a weekly target). `at` dates it on an
  // earlier day (TOD-11: "Adjust" on a counted task fills in a day you forgot); otherwise it's now.
  const addCompletion = useCallback(
    async (taskId: string, periodStart: Date, at?: Date) => {
      const tempId = `temp-${opId()}` // unique even when a whole list is ticked at once
      patchCompletions(taskId, (list) => [...list, { id: tempId, at: (at ?? new Date()).toISOString() }])
      try {
        const { user: { id: userId } } = await liveSession()
        const { data: row, error: err } = await supabase
          .from('completions')
          .insert({ task_id: taskId, user_id: userId, period_start: periodStart.toISOString(), amount: 1, ...(at ? { completed_at: at.toISOString() } : {}) })
          .select('id, completed_at')
          .single()
        if (err) throw err
        patchCompletions(taskId, (list) => list.map((c) => (c.id === tempId ? { id: row.id, at: row.completed_at } : c)))
        return row.id
      } catch (err) {
        // G2-3: no signal: the tick stays and waits to be sent
        if (isNetworkError(err) && deviceUser) {
          enqueue(deviceUser, { kind: 'tick', id: opId(), taskId, periodStart: periodStart.toISOString(), at: (at ?? new Date()).toISOString(), tempId, custom: !!at })
          offlineState.set({ offline: true })
          return tempId
        }
        setError(messageOf(err))
        await refresh()
        return null
      }
    },
    [patchCompletions, refresh],
  )

  // Removes completions by id (untick removes all in the period; −1 removes the newest).
  const removeCompletions = useCallback(
    async (taskId: string, ids: string[]): Promise<boolean> => {
      if (ids.length === 0) return true
      patchCompletions(taskId, (list) => list.filter((c) => !ids.includes(c.id)))
      try {
        // A tick still waiting to be sent has nothing on the server to delete
        const serverIds = ids.filter((id) => !id.startsWith('temp-'))
        if (serverIds.length > 0) {
          await liveSession()
          const { error: err } = await supabase.from('completions').delete().in('id', serverIds)
          if (err) throw err
        }
        if (deviceUser && serverIds.length < ids.length) enqueue(deviceUser, { kind: 'untick', id: opId(), taskId, ids })
        return true
      } catch (err) {
        if (isNetworkError(err) && deviceUser) {
          enqueue(deviceUser, { kind: 'untick', id: opId(), taskId, ids })
          offlineState.set({ offline: true })
          return true
        }
        setError(messageOf(err))
        await refresh()
        return false
      }
    },
    [patchCompletions, refresh],
  )

  // Saves what the game shows right now. Overflow meters (Crystals) are snapshotted first,
  // because they stop filling once their parent drops below cap.
  const setMeterValue = useCallback(
    async (game: Game, meterId: string, value: number) => {
      const now = new Date()
      const iso = now.toISOString()
      const states = meterStates(game.stamina_meters, now)
      const children = game.stamina_meters.filter((m) => m.fills_when_full_of === meterId)
      const updates = [
        ...children.map((c) => ({ id: c.id, current_value: states.find((s) => s.id === c.id)?.value ?? c.current_value })),
        { id: meterId, current_value: Math.max(0, Math.round(value)) },
      ]
      setData((d) => ({
          ...d,
          games: d.games.map((g) =>
            g.id !== game.id
              ? g
              : {
                  ...g,
                  stamina_meters: g.stamina_meters.map((m) => {
                    const u = updates.find((x) => x.id === m.id)
                    return u ? { ...m, current_value: u.current_value, value_recorded_at: iso } : m
                  }),
                },
          ),
        }),
      )
      try {
        await liveSession()
        for (const u of updates) {
          const { error: err } = await supabase
            .from('stamina_meters')
            .update({ current_value: u.current_value, value_recorded_at: iso })
            .eq('id', u.id)
          if (err) throw err
        }
      } catch (err) {
        if (isNetworkError(err) && deviceUser) {
          for (const u of updates) enqueue(deviceUser, { kind: 'meter', id: opId(), meterId: u.id, value: u.current_value, at: iso })
          offlineState.set({ offline: true })
          return
        }
        setError(messageOf(err))
        await refresh()
      }
    },
    [refresh, setData],
  )

  // TOD-7: rest a game until its next daily reset, or bring it back. The local copy changes at once.
  const setSkipped = useCallback(
    async (game: Game, skip: boolean) => {
      const until = skip ? dailyPeriod(clockOf(game), new Date()).end!.toISOString() : null
      setData((d) => ({ ...d, games: d.games.map((g) => (g.id === game.id ? { ...g, skipped_until: until } : g)) }))
      try {
        const { error: err } = await supabase.from('games').update({ skipped_until: until }).eq('id', game.id)
        if (err) throw err
      } catch (err) {
        setError(messageOf(err))
        await refresh()
      }
    },
    [refresh, setData],
  )

  // SUP-5: skip one task until the end of its current cycle, or bring it back (until = null).
  const setTaskSkipped = useCallback(
    async (taskId: string, until: Date | null) => {
      const value = until ? until.toISOString() : null
      setData((d) => ({
        ...d,
        games: d.games.map((g) => (g.tasks.some((t) => t.id === taskId) ? { ...g, tasks: g.tasks.map((t) => (t.id === taskId ? { ...t, skipped_until: value } : t)) } : g)),
      }))
      try {
        const { error: err } = await supabase.from('tasks').update({ skipped_until: value }).eq('id', taskId)
        if (err) throw err
      } catch (err) {
        setError(messageOf(err))
        await refresh()
      }
    },
    [refresh, setData],
  )

  return { data, error, loading: !data && !error, refresh, addCompletion, removeCompletions, setMeterValue, setSkipped, setTaskSkipped }
}

// ---- What Today shows ----

export type AttentionItem = {
  key: string
  presetId: string
  gameName: string
  title: string
  at: Date // when it happens (now for things already full)
  urgent: boolean
  // What it is, for the "Right now" headline: a full meter, a meter about to cap, dailies before the reset,
  // an endgame mode or an event ending. `subject` is the meter, mode or event name; `count` the dailies left.
  kind: 'full' | 'meter' | 'dailies' | 'endgame' | 'event'
  subject?: string
  count?: number
}

export type DailyProgress = {
  done: number
  total: number
}

export type GameCard = {
  id: string
  presetId: string
  name: string
  resetAt: Date
  dailyDone: number
  dailyTotal: number
  meter: MeterState | null
  note: { text: string; title: string; at: Date | null; soon: boolean } | null // the soonest endgame not cleared
  skipped: boolean // resting today: left out of daily progress and the "dailies left" row
  weeklyDone: number
  weeklyTotal: number
  weeklyResetAt: Date // UX-7: when this game's week ends (its weeklies left can make the card urgent)
  overflow: MeterState | null // a meter that fills once the main one is full (WuWa's Waveplate Crystals)
  meterSoon: boolean // the main meter is at its ping threshold (SUP-3) but not full yet
  hasEndgame: boolean
  timers: TimerRow[] // G2-14: expeditions, Transformer and boss discounts from the PC helper (Genshin)
}

// ---- Which number leads a Today card (THM-8) ----

export const DAILY_RUSH_MS = 3 * 3_600_000

/**
 * The card's big number is usually the stamina meter. In the last 3 hours before the daily reset, with
 * dailies still left, it becomes the dailies: those rewards are lost at reset, while a capping meter only
 * wastes refill. A resting game (TOD-7) always shows its meter.
 */
export function cardHeadline(card: Pick<GameCard, 'meter' | 'skipped' | 'dailyDone' | 'dailyTotal' | 'resetAt'>, now: Date): 'meter' | 'dailies' {
  if (!card.meter) return 'dailies'
  const rush = card.resetAt.getTime() - now.getTime() <= DAILY_RUSH_MS
  return !card.skipped && card.dailyDone < card.dailyTotal && rush ? 'dailies' : 'meter'
}

/** The short tag next to the meter's name: when it fills, and whether that needs you soon. */
/**
 * The stamina tag on a Today card. `text` is the whole phrase (read out by screen readers and shown on
 * hover); `short` is what sits beside the "full" icon (THM-12): the time, "Now", "+12" or "in 1h 5m".
 */
export function meterTag(card: Pick<GameCard, 'meter' | 'meterSoon'>, now: Date): { text: string; short: string; urgent: boolean } | null {
  const m = card.meter
  if (!m) return null
  if (m.full) {
    const over = overCapBy(m)
    return over > 0 ? { text: `Above cap +${over}`, short: `+${over}`, urgent: true } : { text: 'Full now', short: 'Now', urgent: true }
  }
  if (!m.fullAt) return null
  if (card.meterSoon) {
    const left = formatDuration(m.fullAt.getTime() - now.getTime())
    return { text: `Caps in ${left}`, short: `in ${left}`, urgent: true }
  }
  const when = formatWhen(m.fullAt, now).replace(/^tomorrow\b/, 'tmrw')
  return { text: `Full ${when}`, short: when.replace(/^tmrw\b/, 'Tmrw'), urgent: false }
}

/**
 * Dailies left, grouped by when they reset (games that share a reset time together), soonest first.
 * Resting games and games with nothing left are skipped, so the parts add up to the progress total.
 */
export function leftByReset(cards: Pick<GameCard, 'skipped' | 'dailyDone' | 'dailyTotal' | 'resetAt'>[]): { at: Date; left: number }[] {
  const groups = new Map<number, number>()
  for (const c of cards) {
    const left = c.dailyTotal - c.dailyDone
    if (c.skipped || left <= 0) continue
    const minute = Math.floor(c.resetAt.getTime() / 60_000) * 60_000
    groups.set(minute, (groups.get(minute) ?? 0) + left)
  }
  return [...groups].sort(([a], [b]) => a - b).map(([at, left]) => ({ at: new Date(at), left }))
}

const DAY = 86_400_000
export const isVisible = (t: Task) => !t.archived && !t.hidden

// Optional tasks (subscriptions, mail) don't count towards "dailies left".
// SUP-5: neither do tasks skipped for this cycle.
const counted = (t: Task, now: Date) => isVisible(t) && !t.optional && !isTaskSkipped(t, now)

export function buildToday(data: TodayData, now: Date) {
  const horizon = now.getTime() + DAY
  const attention: AttentionItem[] = []
  const cards: GameCard[] = []

  for (const game of data.games) {
    const presetId = game.preset_id ?? game.id
    const clock = clockOf(game)
    const day = dailyPeriod(clock, now)
    const doneFor = (t: Task) => taskProgress(t, data, clock, now).done

    // Dailies
    const dailies = game.tasks.filter((t) => t.frequency === 'daily' && counted(t, now))
    const dailyDone = dailies.filter(doneFor).length
    const left = dailies.length - dailyDone
    const skipped = isSkippedNow(game, now)
    if (left > 0 && !skipped) {
      attention.push({
        key: `${game.id}-dailies`, presetId, gameName: game.name,
        title: `${left} ${left === 1 ? 'daily' : 'dailies'} left`, at: day.end!, urgent: false, kind: 'dailies', count: left,
      })
    }

    // Weeklies (THM-8: the card's "This week" line)
    const weeklies = game.tasks.filter((t) => t.frequency === 'weekly' && counted(t, now))
    const weeklyDone = weeklies.filter(doneFor).length

    // Stamina: full, or at its ping threshold (SUP-3; default within 10% of cap)
    const meters = meterStates(game.stamina_meters, now)
    const main = meters.find((m) => !m.isOverflow) ?? null
    const mainRow = main ? game.stamina_meters.find((r) => r.id === main.id) : undefined
    const meterSoon = !!main && !main.full && !!mainRow && main.value >= pingThreshold(mainRow)
    for (const m of meters) {
      const threshold = pingThreshold(game.stamina_meters.find((r) => r.id === m.id) ?? m)
      // An overflow meter (Waveplate Crystals) full while its main meter is full too: one line, not two
      if (m.full && m.isOverflow && main?.full) continue
      if (m.full) {
        // Above the cap after a refill is allowed (STA-1), and said so, since it isn't the same as just full
        const over = overCapBy(m)
        const state = over > 0 ? `above cap (+${over})` : 'full'
        // An old value (no sync for WuWa/NTE) is only an estimate
        const be = staleFor(m, now) !== null ? 'should be' : m.name.endsWith('s') ? 'are' : 'is'
        const alsoFull = !m.isOverflow ? meters.find((o) => o.isOverflow && o.full) : undefined
        attention.push({ key: m.id, presetId, gameName: game.name, title: `${m.name} ${be} ${state}${alsoFull ? ` · ${alsoFull.name} too` : ''}`, at: now, urgent: true, kind: 'full', subject: m.name })
      } else if (m.value >= threshold && m.fullAt && m.fullAt.getTime() <= horizon) {
        attention.push({ key: m.id, presetId, gameName: game.name, title: `${m.name} caps at ${formatWhen(m.fullAt, now)}`, at: m.fullAt, urgent: false, kind: 'meter', subject: m.name })
      }
    }

    // Endgame not cleared and ending within 24 h; also the soonest one for the card
    let soonest: GameCard['note'] = null
    for (const t of game.tasks.filter((x) => x.category === 'endgame' && isVisible(x) && !isTaskSkipped(x, now))) {
      const progress = taskProgress(t, data, clock, now)
      if (!progress.period?.end || progress.done || progress.period.start > now) continue
      const at = progress.period.end
      if (at.getTime() <= horizon) {
        attention.push({ key: t.id, presetId, gameName: game.name, title: `${t.title} not cleared`, at, urgent: true, kind: 'endgame', subject: t.title })
      }
      if (!soonest || (soonest.at && at < soonest.at)) {
        soonest = { text: `${t.title} not cleared`, title: t.title, at, soon: at.getTime() - now.getTime() < 3 * DAY }
      }
    }

    // Events ending within 24 h
    for (const ev of data.events.filter((e) => e.game_id === game.id)) {
      const at = new Date(ev.ends_at)
      if (at.getTime() <= horizon) {
        attention.push({ key: ev.id, presetId, gameName: game.name, title: `${ev.name} ends`, at, urgent: true, kind: 'event', subject: ev.name })
      }
    }

    cards.push({
      id: game.id, presetId, name: game.name, resetAt: day.end!,
      dailyDone, dailyTotal: dailies.length,
      meter: main,
      note: soonest,
      skipped,
      weeklyDone, weeklyTotal: weeklies.length, weeklyResetAt: weeklyPeriod(clock, now).end!,
      overflow: meters.find((m) => m.isOverflow) ?? null,
      meterSoon,
      hasEndgame: game.tasks.some((x) => x.category === 'endgame' && isVisible(x)),
      timers: game.game_timers ?? [],
    })
  }

  attention.sort((a, b) => a.at.getTime() - b.at.getTime() || a.title.localeCompare(b.title))

  // Reuse each card's counted daily totals so the global summary matches per-game progress.
  // A game skipped for today (TOD-7) is left out, so resting a game doesn't hold the bar back.
  const dailyProgress = cards.filter((card) => !card.skipped).reduce<DailyProgress>(
    (total, card) => ({ done: total.done + card.dailyDone, total: total.total + card.dailyTotal }),
    { done: 0, total: 0 },
  )

  return { attention, cards, dailyProgress }
}
