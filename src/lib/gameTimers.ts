// G2-14: what the PC helper reports from HoYoLAB besides Resin and commissions: expeditions, the Parametric
// Transformer and the weekly boss discounts. Readiness is worked out from the saved ready time, so it stays
// right between syncs (and while the PC is off); counts are as of the last sync.
import { formatDuration } from './time'

export type TimerRow = { key: string; ready_at: string | null; value: number | null; max: number | null; updated_at: string }

export type TimerLine = {
  key: 'expeditions' | 'transformer' | 'boss-discounts'
  title: string
  sub: string
  right: string // "Ready", a countdown, or a short state
  ready: boolean
}

const ORDER = ['expeditions', 'transformer', 'boss-discounts'] as const

export function timerLines(rows: readonly TimerRow[] | null | undefined, now: Date): TimerLine[] {
  const out: TimerLine[] = []
  for (const key of ORDER) {
    const r = rows?.find((x) => x.key === key)
    if (!r) continue
    const at = r.ready_at ? new Date(r.ready_at) : null
    const ready = !!at && at <= now
    if (key === 'expeditions') {
      const out_ = r.max ?? 0
      if (out_ === 0) out.push({ key, title: 'Expeditions', sub: 'None out', right: 'Send some', ready: false })
      else if (ready) out.push({ key, title: 'Expeditions', sub: `All ${out_} back`, right: 'Ready', ready: true })
      else out.push({ key, title: 'Expeditions', sub: `${out_} out`, right: formatDuration(at!.getTime() - now.getTime()), ready: false })
    } else if (key === 'transformer') {
      out.push(ready
        ? { key, title: 'Parametric Transformer', sub: 'Off cooldown', right: 'Ready', ready: true }
        : { key, title: 'Parametric Transformer', sub: 'On cooldown', right: at ? formatDuration(at.getTime() - now.getTime()) : '—', ready: false })
    } else {
      const left = r.value ?? 0
      const limit = r.max ?? 3
      out.push({ key, title: 'Weekly boss discounts', sub: left === 0 ? 'All used this week' : `${left} of ${limit} left this week`, right: left === 0 ? 'Done' : `${left} left`, ready: false })
    }
  }
  return out
}

/** For Today's card: expeditions always (sending them is a daily habit), the Transformer only once it's ready. */
export const todayTimerLines = (rows: readonly TimerRow[] | null | undefined, now: Date) =>
  timerLines(rows, now).filter((l) => l.key === 'expeditions' || (l.key === 'transformer' && l.ready))

/** When the helper last reported, for "Updated 5m ago". */
export function lastReport(rows: readonly TimerRow[] | null | undefined): Date | null {
  const times = (rows ?? []).map((r) => new Date(r.updated_at).getTime())
  return times.length ? new Date(Math.max(...times)) : null
}
