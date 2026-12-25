// G2-12, part 2: my play sessions, what I did in them, and the gentle "you usually start around…" note.
//
// A session is what GachaCheck saw me do: ticks and stamina spends, with gaps of under 45 minutes between
// them (the same rule as History's play hours). Once one has been over for 20 minutes, Today asks once what
// I did in it, with a few chips for that game. Nothing watches the game itself.
import { SESSION_GAP_MS, type LogRow, spendTimes } from './playHistory'
import { supabase } from './supabase'

export const ASK_AFTER_MS = 20 * 60_000 // a session is over once nothing has happened for this long
export const ASK_WITHIN_MS = 24 * 3_600_000 // older sessions aren't asked about

/** The chips for each game: the things a session is usually spent on, beyond the dailies GachaCheck already sees. */
export const ACTIVITIES: Record<string, string[]> = {
  genshin: ['Weekly boss', 'Artifacts', 'Talent or weapon mats', 'Leveling', 'Exploring', 'Story', 'Event', 'Abyss or Theater'],
  wuwa: ['Weekly boss', 'Echoes', 'Forgery', 'Leveling', 'Exploring', 'Story', 'Event', 'Tower or Wastes'],
  nte: ['Anomaly Zone', 'Weekly boss', 'Arcs', 'Leveling', 'City life', 'Exploring', 'Story', 'Event'],
}
export const OTHER_ACTIVITIES = ['Farming', 'Leveling', 'Exploring', 'Story', 'Event']
export const activitiesFor = (presetId: string | null) => ACTIVITIES[presetId ?? ''] ?? OTHER_ACTIVITIES

export type PlaySession = { game_id: string; started_at: string; ended_at: string; activities: string[] }
export type Span = { start: Date; end: Date }

/** Sessions from what I did, oldest first. */
export function sessionsFrom(times: Date[]): Span[] {
  const sorted = [...times].sort((a, b) => a.getTime() - b.getTime())
  const out: Span[] = []
  for (const t of sorted) {
    const last = out[out.length - 1]
    if (last && t.getTime() - last.end.getTime() <= SESSION_GAP_MS) last.end = t
    else out.push({ start: t, end: t })
  }
  return out
}

export type GameSignals = { gameId: string; presetId: string | null; name: string; ticks: Date[]; log: LogRow[] }

/** The latest finished session not yet asked about, across my games (null when there's nothing to ask). */
export function sessionToAsk(games: GameSignals[], answered: PlaySession[], now: Date): (Span & { gameId: string; presetId: string | null; name: string }) | null {
  const asked = new Set(answered.map((s) => `${s.game_id}|${Date.parse(s.started_at)}`))
  let best: (Span & { gameId: string; presetId: string | null; name: string }) | null = null
  for (const g of games) {
    const spans = sessionsFrom([...g.ticks, ...spendTimes(g.log)])
    const last = spans[spans.length - 1]
    if (!last) continue
    const quiet = now.getTime() - last.end.getTime()
    if (quiet < ASK_AFTER_MS || quiet > ASK_WITHIN_MS) continue
    if (asked.has(`${g.gameId}|${last.start.getTime()}`)) continue
    if (!best || last.end > best.end) best = { ...last, gameId: g.gameId, presetId: g.presetId, name: g.name }
  }
  return best
}

/** What I usually do in this game's sessions: each activity with how many answered sessions had it. */
export function usualActivities(sessions: PlaySession[], gameId: string): { answered: number; top: { label: string; count: number }[] } {
  const mine = sessions.filter((s) => s.game_id === gameId && s.activities.length > 0)
  const counts = new Map<string, number>()
  for (const s of mine) for (const a of new Set(s.activities)) counts.set(a, (counts.get(a) ?? 0) + 1)
  const top = [...counts].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
  return { answered: mine.length, top }
}

/**
 * "No Genshin yet today. You usually start around 8:05 PM." For a game with a learned routine: once it's an
 * hour past my usual start, nothing is ticked yet today and the game isn't resting.
 */
export function offPattern(
  games: { name: string; usualStart: number | null; tickedToday: boolean; resting: boolean; dailiesLeft: number }[],
  minutesNow: number,
): { name: string; usualStart: number } | null {
  for (const g of games) {
    if (g.usualStart === null || g.tickedToday || g.resting || g.dailiesLeft === 0) continue
    const late = minutesNow - g.usualStart
    // Between an hour after and the end of the evening (a start around 11 PM stops at midnight)
    if (late >= 60 && late <= 4 * 60) return { name: g.name, usualStart: g.usualStart }
  }
  return null
}

/** A reminder time just before I usually start: 15 minutes earlier, on a quarter hour. */
export function nudgeBefore(usualStartMinutes: number): number {
  const m = Math.floor((usualStartMinutes - 15) / 15) * 15
  return (m + 1440) % 1440
}

// ---------- Reading and saving ----------

export async function loadPlaySessions(since: Date): Promise<PlaySession[]> {
  const { data, error } = await supabase
    .from('play_sessions')
    .select('game_id, started_at, ended_at, activities')
    .gte('started_at', since.toISOString())
    .order('started_at')
    .limit(2000)
  if (error) throw error
  return data ?? []
}

export async function savePlaySession(session: PlaySession): Promise<void> {
  const { error } = await supabase.from('play_sessions').upsert(session, { onConflict: 'game_id,started_at' })
  if (error) throw error
}
