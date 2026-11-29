// UX-5: how close a deadline is, in three steps, so urgency stays rare enough to mean something:
//   calm  more than 3 hours left: the usual quiet tag
//   soon  3 hours to 1 hour: orange, with an hourglass
//   last  the last hour: hot, a live mm:ss countdown, and (for the one closest thing on the page) a pulse
import { DAILY_RUSH_MS } from './today'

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
