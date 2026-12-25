import { useMemo, useState, type CSSProperties } from 'react'
import { Button } from '../../components/ui'
import { Panel } from './GameParts'
import { COLOR } from '../../lib/recapStyle'
import { clockLabel, followsRoutine, learnRoutine, MIN_ROUTINE_DAYS, routineOrder, WEEKDAYS } from '../../lib/routine'
import { reorderGameTasks } from '../../lib/games'
import { messageOf } from '../../lib/errors'
import { clockOf, type Game, type TodayData } from '../../lib/today'
import { nudgeBefore, usualActivities } from '../../lib/sessions'
import { useSessions } from '../../lib/useSessions'
import { useShared } from '../../lib/useShared'
import { reminderData } from '../../lib/reminderSettings'
import { supabase } from '../../lib/supabase'
import { useIsGuest } from '../../lib/guest'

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
  // Part 2: what I usually do (from "What did you do?" on Today) and an evening reminder that fits my routine
  const { sessions } = useSessions([], false)
  const usual = sessions ? usualActivities(sessions, game.id) : null
  const { data: reminders } = useShared(reminderData)
  const guest = useIsGuest() // a guest gets no reminders, so there's nothing to move
  const [nudgeBusy, setNudgeBusy] = useState(false)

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

  // The evening reminder is one time for all games, in my own time zone; only suggested when this device is
  // in that time zone too, so "around 8:05 PM" means the same thing in both
  const settings = reminders?.settings ?? null
  const sameZone = settings?.timezone === Intl.DateTimeFormat().resolvedOptions().timeZone
  const nudgeNow = settings ? Number(settings.nudge_time.slice(0, 2)) * 60 + Number(settings.nudge_time.slice(3, 5)) : null
  const suggested = nudgeBefore(routine.steps[0].minutes)
  const offBy = nudgeNow === null ? 0 : Math.min(Math.abs(nudgeNow - suggested), 1440 - Math.abs(nudgeNow - suggested))
  const offerNudge = !guest && !!settings && settings.nudge_enabled && sameZone && offBy >= 30
  const moveNudge = async () => {
    if (!settings) return
    setNudgeBusy(true)
    setError(null)
    const time = `${String(Math.floor(suggested / 60)).padStart(2, '0')}:${String(suggested % 60).padStart(2, '0')}:00`
    reminderData.change((d) => (d.settings ? { ...d, settings: { ...d.settings, nudge_time: time } } : d))
    const { error: err } = await supabase.from('user_settings').update({ nudge_time: time }).eq('user_id', settings.user_id)
    if (err) {
      setError(messageOf(err))
      await reminderData.refresh().catch(() => {})
    }
    setNudgeBusy(false)
  }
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
          {usual && usual.answered >= 2 && usual.top.length > 0 && (
            <div className="flex flex-col gap-1">
              <span className="gc-label">What you usually do</span>
              {usual.top.slice(0, 3).map((a) => (
                <span key={a.label} className="text-sm">{a.label}: <span className="text-muted">{a.count} of {usual.answered} sessions</span></span>
              ))}
            </div>
          )}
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
            {offerNudge && nudgeNow !== null && (
              <div className="flex flex-col gap-2 border-t border-line pt-3">
                <p className="text-xs text-muted">
                  Your evening reminder (for all games) is at {clockLabel(nudgeNow)}, and you usually start with {routine.steps[0].title} around {clockLabel(routine.steps[0].minutes)}.
                </p>
                <Button variant="secondary" size="sm" className="self-start" disabled={nudgeBusy} onClick={() => void moveNudge()}>
                  Move it to {clockLabel(suggested)}
                </Button>
              </div>
            )}
            {error && <p className="text-xs text-urgent" role="alert">{error}</p>}
          </div>
        </div>
      </div>
    </Panel>
  )
}
