import { useMemo, useState, type CSSProperties } from 'react'
import { Button } from '../../components/ui'
import { Panel } from './GameParts'
import { COLOR } from '../../lib/recapStyle'
import { clockLabel, followsRoutine, learnRoutine, MIN_ROUTINE_DAYS, routineOrder, WEEKDAYS } from '../../lib/routine'
import { reorderGameTasks } from '../../lib/games'
import { messageOf } from '../../lib/errors'
import { clockOf, type Game, type TodayData } from '../../lib/today'

// G2-12, part 1: my usual routine for this game, learned from when I tick things, with one button to order
// the checklist that way. Shown in this device's time zone.

export function RoutinePanel({ game, data, now, onChanged }: { game: Game; data: TodayData; now: Date; onChanged: () => Promise<void> }) {
  const hour = Math.floor(now.getTime() / 3_600_000)
  const routine = useMemo(
    () => learnRoutine(game.tasks, data.completions, clockOf(game), now),
    [game, data, hour], // eslint-disable-line react-hooks/exhaustive-deps
  )
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [justApplied, setJustApplied] = useState(false)
  const color = COLOR[game.preset_id ?? ''] ?? 'var(--color-accent)'

  if (routine.days < MIN_ROUTINE_DAYS || routine.steps.length < 2) {
    return (
      <Panel label="Your routine" aside={<span className="text-xs text-muted">From your ticks</span>}>
        <p className="py-3 text-sm text-muted">
          After about a week of ticking dailies, your usual order and times show up here ({Math.min(routine.days, MIN_ROUTINE_DAYS)} of {MIN_ROUTINE_DAYS} days so far).
        </p>
      </Panel>
    )
  }

  const follows = followsRoutine(game.tasks, routine)
  const apply = async () => {
    setBusy(true)
    setError(null)
    try {
      await reorderGameTasks(game.id, routineOrder(game.tasks, routine))
      await onChanged()
      setJustApplied(true)
    } catch (err) {
      setError(messageOf(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Panel label="Your routine" aside={<span className="text-xs text-muted">From {routine.days} days of ticks</span>}>
      <div className="grid grid-cols-1 gap-5 py-4 md:grid-cols-[minmax(0,1fr)_minmax(0,16rem)] md:gap-8" style={{ '--g': color } as CSSProperties}>
        <div className="flex flex-col gap-3">
          <p className="text-sm text-muted">The order you usually do your dailies in.</p>
          <ol className="gc-routine">
            {routine.steps.map((s, i) => (
              <li key={s.id}>
                <span className="gc-routine-num" aria-hidden="true">{i + 1}</span>
                <span className="min-w-0 flex-1 truncate">{s.title}</span>
                <span className="shrink-0 text-xs text-muted tabular-nums">around {clockLabel(s.minutes)}</span>
              </li>
            ))}
          </ol>
        </div>
        <div className="flex flex-col gap-3">
          {routine.weekly.length > 0 && (
            <div className="flex flex-col gap-1">
              <span className="gc-label">Weeklies</span>
              {routine.weekly.map((w) => (
                <span key={w.id} className="text-sm">{w.title}: <span className="text-muted">usually on {WEEKDAYS[w.weekday]}s</span></span>
              ))}
            </div>
          )}
          <div className="flex flex-col gap-2">
            {follows ? (
              <p className="text-sm text-muted">{justApplied ? 'Done. Your checklist now follows this order.' : 'Your checklist already follows this order.'}</p>
            ) : (
              <>
                <Button variant="secondary" size="sm" className="self-start" disabled={busy} onClick={() => void apply()}>
                  {busy ? 'Ordering…' : 'Order my checklist this way'}
                </Button>
                <p className="text-xs text-muted">Your dailies get listed in this order here and on Today. You can still change it on the Games page, under Manage tasks.</p>
              </>
            )}
            {error && <p className="text-xs text-urgent" role="alert">{error}</p>}
          </div>
        </div>
      </div>
    </Panel>
  )
}
