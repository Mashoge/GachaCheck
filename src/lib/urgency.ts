// UX-5: how close a deadline is, in three steps, so urgency stays rare enough to mean something:
//   calm  more than 3 hours left: the usual quiet tag
//   soon  3 hours to 1 hour: orange, with an hourglass
//   last  the last hour: hot, a live mm:ss countdown, and (for the one closest thing on the page) a pulse
import { DAILY_RUSH_MS, type GameCard } from './today'

export const LAST_HOUR_MS = 3_600_000

export type Urgency = 'calm' | 'soon' | 'last'

export const urgencyOf = (ms: number): Urgency => (ms <= LAST_HOUR_MS ? 'last' : ms <= DAILY_RUSH_MS ? 'soon' : 'calm')

/** "47:05" for the last hour (never below 0:00) */
export function clockDown(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** The one deadline that pulses: the soonest still ahead, and only in its last hour. */
export function pulseTarget(deadlines: Date[], now: Date): number | null {
  const t = now.getTime()
  const ahead = deadlines.map((d) => d.getTime()).filter((d) => d > t && d - t <= LAST_HOUR_MS)
  return ahead.length > 0 ? Math.min(...ahead) : null
}

export type CardDeadline = { urgency: Urgency; at: Date; kind: 'daily' | 'weekly'; left: number }

/** UX-7: what makes a Today card urgent: the sooner of its daily reset (dailies left) and its weekly reset
 * (weeklies left). On a tie the dailies lead (they are what the card's big number shows). A resting game,
 * or one with nothing left, is calm. */
export function cardDeadline(card: GameCard, now: Date): CardDeadline | null {
  if (card.skipped) return null
  const options: CardDeadline[] = []
  const dailies = card.dailyTotal - card.dailyDone
  const weeklies = card.weeklyTotal - card.weeklyDone
  if (dailies > 0) options.push({ kind: 'daily', at: card.resetAt, left: dailies, urgency: urgencyOf(card.resetAt.getTime() - now.getTime()) })
  if (weeklies > 0) options.push({ kind: 'weekly', at: card.weeklyResetAt, left: weeklies, urgency: urgencyOf(card.weeklyResetAt.getTime() - now.getTime()) })
  const urgent = options.filter((o) => o.urgency !== 'calm').sort((a, b) => a.at.getTime() - b.at.getTime())
  return urgent[0] ?? null
}
