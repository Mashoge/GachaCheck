import { useMemo, type CSSProperties } from 'react'
import { Marks } from './RecapMarks'
import { Panel } from '../pages/game/GameParts'
import { COLOR, DAY_SLOT, dayLabel } from '../lib/recapStyle'
import { buildGameHistory } from '../lib/weekRecap'
import type { Game, TodayData } from '../lib/today'

// G2-4: History on a game's page. The last eight weeks drawn in the game's own shape (one row per week,
// this week at the bottom), then the current run, the best run, days fully cleared and weeklies. Built
// from the same ticks as Today (the page's shared data reaches back far enough for eight weeks).

export function GameHistory({ game, data, now }: { game: Game; data: TodayData; now: Date }) {
  const day = Math.floor(now.getTime() / 3_600_000) // rebuilt hourly or when ticks change, not every minute
  const h = useMemo(() => buildGameHistory(game as never, data.completions, now), [game, data, day]) // eslint-disable-line react-hooks/exhaustive-deps
  const tz = game.timezone
  const presetId = game.preset_id ?? game.id
  const color = COLOR[presetId] ?? 'var(--color-accent)'
  const slot = DAY_SLOT[presetId] ?? { w: 14, gap: 10, pad: 0 }
  const fmt = (o: Intl.DateTimeFormatOptions) => (d: Date) => new Intl.DateTimeFormat('en-US', { ...o, timeZone: tz }).format(d)
  const md = fmt({ month: 'short', day: 'numeric' })
  const weekday = fmt({ weekday: 'long' })
  const initial = fmt({ weekday: 'narrow' })
  const month = fmt({ month: 'short' })(now).toUpperCase()

  const span = h.since ? `Since ${md(h.since)}` : 'Last 8 weeks'
  if (h.countedDays === 0 && h.weeks.every((w) => w.days.every((d) => !d || d.done === 0))) {
    return (
      <Panel label="History" aside={<span className="text-xs text-muted">{span}</span>}>
        <p className="py-3 text-sm text-muted">Your history fills in here as you tick dailies.</p>
      </Panel>
    )
  }

  const pct = h.countedDays > 0 ? Math.round((h.fullDays / h.countedDays) * 100) : 0
  const best = h.best
  const runNote =
    h.run === 0 ? 'Finish today’s dailies to start one'
      : best && h.run < best.length ? `${best.length - h.run + 1} more and you beat your best (${best.length} days, ${md(best.from)} – ${md(best.to)})`
        : h.since ? 'Your best so far' : 'Your best in these eight weeks'

  return (
    <Panel label="History" aside={<span className="text-xs text-muted">{span}</span>} className="relative">
      <span className="gc-hist-month" aria-hidden="true">{month}</span>
      <div className="relative grid gap-6 py-4 md:grid-cols-[auto_minmax(0,1fr)] md:gap-8">
        <div className="flex flex-col gap-1">
          <span className="gc-rc-days" aria-hidden="true" style={{ gap: slot.gap, paddingLeft: 60 + slot.pad }}>
            {h.weeks[0].dayStarts.map((d, i) => <span key={i} style={{ width: slot.w }}>{initial(d)}</span>)}
          </span>
          <ol className="flex flex-col gap-1.5">
            {h.weeks.map((w, i) => (
              <li key={w.start.toISOString()} className="flex items-center gap-3" role="img"
                aria-label={`${i === h.weeks.length - 1 ? 'This week' : `Week of ${md(w.start)}`}: ${w.days.flatMap((m, j) => (w.dayStarts[j] > now ? [] : [dayLabel(m, weekday(w.dayStarts[j]))])).join(', ')}`}>
                <span className="w-12 shrink-0 text-right text-[11px] text-muted" aria-hidden="true">{i === h.weeks.length - 1 ? 'This wk' : md(w.start)}</span>
                <Marks game={{ presetId, days: w.days }} waveHeight={30} />
              </li>
            ))}
          </ol>
        </div>
        <div className="grid content-start gap-3 sm:grid-cols-2">
          <div className="gc-hist-run flex flex-col gap-1 rounded-xl border p-4 sm:col-span-2" style={{ '--g': color } as CSSProperties}>
            <span className="gc-label">Current run</span>
            <span className="flex flex-wrap items-baseline gap-x-3">
              <span className="gc-hist-num">{h.run}</span>
              <span className="font-display text-lg font-semibold">{h.run === 1 ? 'day' : 'days'} of full clears</span>
            </span>
            <span className="text-xs text-muted">{runNote}</span>
          </div>
          <div className="flex flex-col gap-1 rounded-xl border border-line p-4">
            <span className="gc-label">Days fully cleared</span>
            <span className="font-display text-2xl font-semibold">{h.fullDays} / {h.countedDays}</span>
            <span className="text-xs text-muted">{pct}% of days with every daily done</span>
          </div>
          {h.weeklyTotal > 0 && (
            <div className="flex flex-col gap-1 rounded-xl border border-line p-4">
              <span className="gc-label">Weeklies</span>
              <span className="font-display text-2xl font-semibold">{h.weeklyDone} / {h.weeklyTotal}</span>
              <span className="text-xs text-muted">{h.leftMost ? `${h.leftMost} is the one left most` : 'None left undone more than once'}</span>
            </div>
          )}
        </div>
      </div>
    </Panel>
  )
}
