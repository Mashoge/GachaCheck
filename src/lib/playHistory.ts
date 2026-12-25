// G2-4, the last two parts: how much stamina sat full and went to waste, and the hours I usually play.
//
// Stamina wasted comes from the stamina log (G2-4, Dec 23): each saved value refills at its meter's rate until
// the next one, and whatever it would have gained past the cap is lost. Meters that only fill from another
// one's overflow (WuWa's Waveplate Crystals) are left out: they're what catches the overflow.
//
// Play hours come from what I did: ticks and stamina spends, grouped into sessions (a gap of 45 minutes starts
// a new one), and every hour a session touched counts once. Shown in this device's time zone.

import { supabase } from './supabase'

export type LogRow = { meter_id: string; value: number; cap: number; minutes_per_point: number; recorded_at: string }
export type WasteMeter = { id: string; name: string; fills_when_full_of: string | null }

export const WASTE_WINDOW_DAYS = 30
const MINUTE = 60_000
const HOUR = 60 * MINUTE

export type MeterWaste = { id: string; name: string; points: number; fullMs: number }
export type Waste = { meters: MeterWaste[]; since: Date | null }

/** Points each meter lost while full, from `from` (or its first logged value) to now. */
export function staminaWasted(meters: WasteMeter[], rows: LogRow[], from: Date, now: Date): Waste {
  const out: MeterWaste[] = []
  let since: Date | null = null
  for (const m of meters) {
    if (m.fills_when_full_of) continue
    const log = rows.filter((r) => r.meter_id === m.id).sort((a, b) => Date.parse(a.recorded_at) - Date.parse(b.recorded_at))
    if (log.length === 0) continue
    const first = new Date(Math.max(from.getTime(), Date.parse(log[0].recorded_at)))
    if (!since || first < since) since = first
    let fullMs = 0
    let points = 0
    log.forEach((r, i) => {
      const start = Date.parse(r.recorded_at)
      const end = i + 1 < log.length ? Date.parse(log[i + 1].recorded_at) : now.getTime()
      const perPoint = r.minutes_per_point * MINUTE
      const fullAt = start + Math.max(0, r.cap - r.value) * perPoint
      const a = Math.max(fullAt, from.getTime())
      const b = Math.min(end, now.getTime())
      if (b > a) {
        fullMs += b - a
        points += (b - a) / perPoint
      }
    })
    out.push({ id: m.id, name: m.name, points: Math.floor(points), fullMs })
  }
  return { meters: out, since }
}

/** When a value went down: a spend (or a correction downwards), so I was playing then. */
export function spendTimes(rows: LogRow[]): Date[] {
  const out: Date[] = []
  const byMeter = new Map<string, LogRow[]>()
  for (const r of rows) byMeter.set(r.meter_id, [...(byMeter.get(r.meter_id) ?? []), r])
  for (const list of byMeter.values()) {
    list.sort((a, b) => Date.parse(a.recorded_at) - Date.parse(b.recorded_at))
    for (let i = 1; i < list.length; i++) {
      const prev = list[i - 1]
      const t = Date.parse(list[i].recorded_at)
      const expected = Math.min(prev.cap, prev.value + (t - Date.parse(prev.recorded_at)) / (prev.minutes_per_point * MINUTE))
      if (list[i].value < Math.max(prev.value, expected) - 1) out.push(new Date(t))
    }
  }
  return out
}

export const SESSION_GAP_MS = 45 * MINUTE
/** Hours of the day (0–23, local) that each session touched, counted once per session. */
export function playHourCounts(times: Date[], hourOf: (d: Date) => number = (d) => d.getHours()): { counts: number[]; sessions: number } {
  const counts = Array(24).fill(0) as number[]
  const sorted = [...times].sort((a, b) => a.getTime() - b.getTime())
  let sessions = 0
  let i = 0
  while (i < sorted.length) {
    let j = i
    while (j + 1 < sorted.length && sorted[j + 1].getTime() - sorted[j].getTime() <= SESSION_GAP_MS) j++
    sessions++
    const hours = new Set<number>()
    for (let t = Math.floor(sorted[i].getTime() / HOUR) * HOUR; t <= sorted[j].getTime(); t += HOUR) hours.add(hourOf(new Date(t)))
    for (const h of hours) counts[h]++
    i = j + 1
  }
  return { counts, sessions }
}

export const MIN_SESSIONS = 6
/** The busiest stretch of up to three hours (it may wrap past midnight), when it holds a fair share of sessions. */
export function usualHours(counts: number[], sessions: number): { from: number; to: number } | null {
  if (sessions < MIN_SESSIONS) return null
  const at = (h: number) => counts[((h % 24) + 24) % 24]
  let from = 0
  let sum = -1
  for (let h = 0; h < 24; h++) {
    const s = at(h) + at(h + 1) + at(h + 2)
    if (s > sum) { sum = s; from = h }
  }
  if (sum < sessions * 0.4) return null // spread out over the day: no usual time to name
  // Trim quiet hours off either end of the stretch
  const peak = Math.max(at(from), at(from + 1), at(from + 2))
  let len = 3
  while (len > 1 && at(from) < peak / 3) { from = (from + 1) % 24; len-- }
  while (len > 1 && at(from + len - 1) < peak / 3) len--
  return { from, to: (from + len) % 24 }
}

export const hourLabel = (h: number) => `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? 'AM' : 'PM'}`
export const formatFull = (ms: number) => {
  const hours = Math.round(ms / HOUR)
  if (hours < 1) return 'under an hour'
  if (hours < 48) return `${hours} ${hours === 1 ? 'hour' : 'hours'}`
  return `${Math.round(hours / 24)} days`
}

// ---------- Reading the log ----------

export const LOG_DAYS = 56 // eight weeks, like History

/** These meters' stamina log for the last eight weeks, or as many days as asked (the database keeps 120 days). */
export async function loadStaminaLog(meterIds: string[], now: Date, days = LOG_DAYS): Promise<LogRow[]> {
  if (meterIds.length === 0) return []
  const { data, error } = await supabase
    .from('stamina_log')
    .select('meter_id, value, cap, minutes_per_point, recorded_at')
    .in('meter_id', meterIds)
    .gte('recorded_at', new Date(now.getTime() - days * 86_400_000).toISOString())
    .order('recorded_at')
    .limit(5000)
  if (error) throw error
  return (data ?? []).map((r) => ({ ...r, minutes_per_point: Number(r.minutes_per_point) }))
}
