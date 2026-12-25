import { Fragment, useState } from 'react'
import SpendPrompt from '../../components/SpendPrompt'
import { findPreset, findServer } from '../../data/presets'
import { meterStates, staleFor } from '../../lib/stamina'
import { dailyPeriod, formatDuration, formatWhen, weeklyPeriod } from '../../lib/time'
import { clockOf, dailiesLeft, isSkippedNow, isTaskSkipped, isVisible, periodCompletionIds, taskProgress, type Task, type TodayData } from '../../lib/today'
import { useBulkUndo } from '../../components/bulkUndo/useBulkUndo'
import { Button, RestIcon } from '../../components/ui'
import { Check, CountedRow, EndDateEditor, EndgameActions, EndgameSkip, LookSwitch, MeterCard, Panel, TaskRow, type SkipControl } from './GameParts'
import { paceOf } from '../../lib/doNext'
import StoryPanel, { StoryJump } from './StoryPanel'
import { useGameStory } from './useGameStory'
import { GameIcon } from '../../components/GameIcon'
import { useGameIcons } from '../../lib/useGameIcons'
import { useGameFonts } from '../../lib/gameFonts'
import { useMedia } from '../../lib/useMedia'
import { useDataSaver } from '../../lib/dataSaver'
import { GAMES_WITH_DAY, resolveGameMode, useDeviceDark, useLookChoice } from '../../lib/gameMode'
import { GameHistory } from '../../components/GameHistory'
import { RoutinePanel } from './RoutinePanel'
import { lastReport, timerLines } from '../../lib/gameTimers'

type Props = {
  game: TodayData['games'][number]
  data: TodayData
  now: Date
  quick: boolean
  onTick: (task: Task, periodStart: Date, at?: Date) => Promise<string | null>
  onRemove: (task: Task, ids: string[]) => Promise<boolean>
  onSetMeter: (meterId: string, value: number) => void
  onSetEndDate: (task: Task, endsAt: string, startDay: string | null, cycleOver: boolean) => void
  /** TOD-7: rest this game until its next daily reset (true), or bring it back (false) */
  onSetSkipped?: (skip: boolean) => void
  /** SUP-5: skip one task until the end of its current cycle (a date), or bring it back (null) */
  onSkipTask?: (task: Task, until: Date | null) => void
  /** Re-reads the page's data, after the routine reorders the checklist (G2-12) */
  onRefresh?: () => Promise<void>
}

const EVENTS_SHOWN = 4

export default function GameDashboard({ game, data, now, quick, onTick, onRemove, onSetMeter, onSetEndDate, onSetSkipped, onSkipTask, onRefresh }: Props) {
  const icons = useGameIcons([game]) // LTR-8
  // THM-11: the game's own numerals on its themed page, on the same terms as Today (mouse devices, not Data saver)
  const canHover = useMedia('(hover: hover) and (pointer: fine)')
  const dataSaver = useDataSaver()
  useGameFonts(canHover && !dataSaver.on)
  // THM-3: Day or Night (Auto: Night in dark mode, else the clock, re-checked as `now` ticks); only games with a Day look
  const lookChoice = useLookChoice()
  const deviceDark = useDeviceDark()
  const hasDay = GAMES_WITH_DAY.has(game.preset_id ?? '')
  const mode = hasDay ? resolveGameMode(lookChoice, now, deviceDark) : 'night'
  const skipped = isSkippedNow(game, now)
  const clock = clockOf(game)
  const preset = game.preset_id ? findPreset(game.preset_id) : undefined
  const serverLabel = preset && game.server ? findServer(preset, game.server)?.label : null
  const day = dailyPeriod(clock, now)
  const week = weeklyPeriod(clock, now)
  const tasks = game.tasks.filter(isVisible)
  const meters = meterStates(game.stamina_meters, now)
  const byId = new Map(game.stamina_meters.map((m) => [m.id, m]))

  const groups = [
    { label: 'Daily', items: tasks.filter((t) => t.category !== 'endgame' && t.frequency === 'daily') },
    { label: 'Weekly', items: tasks.filter((t) => t.category !== 'endgame' && t.frequency === 'weekly') },
    { label: 'Monthly', items: tasks.filter((t) => t.category !== 'endgame' && t.frequency === 'monthly') },
  ].filter((g) => g.items.length > 0)
  const endgame = tasks.filter((t) => t.category === 'endgame')
  const hoyolab = timerLines(game.game_timers, now)
  const reported = lastReport(game.game_timers)
  const goals = tasks.filter((t) => t.category === 'goal' || t.frequency === 'none')
  const events = data.events.filter((e) => e.game_id === game.id)

  const progressOf = (t: Task) => taskProgress(t, data, clock, now)
  const completionIds = (t: Task) => periodCompletionIds(t, data, clock, now)
  // TOD-11: "Adjust +" fills in the latest earlier day this week with nothing counted (null: none left)
  const freePastDay = (t: Task): Date | null => {
    const week = progressOf(t).period
    if (!week) return null
    const ats = (data.completions.get(t.id) ?? []).map((c) => new Date(c.at).getTime())
    const todayStart = dailyPeriod(clock, now).start.getTime()
    for (let k = 1; k <= 7; k++) {
      const start = todayStart - k * 86_400_000
      if (start < week.start.getTime()) break
      if (!ats.some((a) => a >= start && a < start + 86_400_000)) return new Date(start + 12 * 3_600_000)
    }
    return null
  }
  // TOD-11: a counted task's tick for today only (what "take today back" removes)
  const todayIds = (t: Task) => {
    const start = dailyPeriod(clock, now).start.getTime()
    return (data.completions.get(t.id) ?? []).filter((c) => new Date(c.at).getTime() >= start).map((c) => c.id)
  }
  const skippedNow = (t: Task) => isTaskSkipped(t, now)

  // SUP-5: Skip lasts until the end of the task's current cycle. Goals have no cycle, and a mode that hasn't
  // opened yet (or has no dates) has nothing to skip, so those get no Skip.
  const skipOf = (t: Task): SkipControl | undefined => {
    if (!onSkipTask) return undefined
    const p = progressOf(t)
    if (skippedNow(t)) return { skipped: formatWhen(new Date(t.skipped_until!), now), onSkip: () => {}, onUndo: () => onSkipTask(t, null) }
    if (t.category === 'goal' || !p.period?.end || p.period.start > now) return undefined
    const end = p.period.end
    return { skipped: null, onSkip: () => onSkipTask(t, end), onUndo: () => {} }
  }

  // A "Spend …" task is linked to a stamina meter in the preset. Ticking it asks what the meter shows now,
  // so reminders keep working from a real value.
  // The soonest few events; the rest one tap away, so a long list doesn't push the page down
  const [allEvents, setAllEvents] = useState(false)
  const storyState = useGameStory(game.id, game.preset_id)
  const [askFor, setAskFor] = useState<string | null>(null) // id of the task whose meter we're asking about
  const meterFor = (t: Task) => {
    const key = preset?.tasks.find((pt) => pt.key === t.preset_key)?.meter
    const row = key ? game.stamina_meters.find((m) => m.preset_key === key) : undefined
    return row ? meters.find((m) => m.id === row.id) : undefined
  }

  // The shared undo record survives route changes and contains only rows created by this bulk action.
  const { batches, begin, complete, dismiss, dismissPrompt } = useBulkUndo()
  const bulk = batches[game.id] ?? null
  const left = dailiesLeft(game, data, now)
  const tickAll = async () => {
    if (left.length === 0) return
    const spend = left.find((task) => meterFor(task))
    const promptMeterId = spend ? meterFor(spend)?.id ?? null : null
    const operationId = begin(game.id, left.length, promptMeterId)
    const results = await Promise.all(left.map(async (task) => ({
      taskId: task.id,
      completionId: await onTick(task, progressOf(task).period!.start),
    })))
    complete(game.id, operationId, results.filter((entry): entry is { taskId: string; completionId: string } => !!entry.completionId))
  }
  const bulkSaving = bulk?.status === 'saving'
  const undoAll = async () => {
    if (!bulk || bulk.status !== 'ready') return
    const results = await Promise.all(bulk.entries.map((entry) => {
      const task = game.tasks.find((candidate) => candidate.id === entry.taskId)
      return task ? onRemove(task, [entry.completionId]) : Promise.resolve(true)
    }))
    if (results.every(Boolean)) {
      dismiss(game.id, bulk.operationId)
      setAskFor(null)
    }
  }

  const toggle = (t: Task) => {
    const p = progressOf(t)
    if (!p.period) return
    if (p.done) {
      void onRemove(t, completionIds(t))
      if (askFor === t.id) setAskFor(null)
    } else {
      onTick(t, p.period.start)
      if (skippedNow(t)) onSkipTask?.(t, null) // did it after all: no longer skipped
      if (meterFor(t)) setAskFor(t.id)
    }
  }

  // THM-9 (step 3): the page in the Today page's voice. A title with the reset times as numbers, then one
  // panel per section with a spaced label; ticks, bars and tags in the game's colour (.gc-set).
  return (
    <section data-game={game.preset_id ?? undefined} data-mode={mode} aria-labelledby="game-title" className="gc-set gc-theme flex flex-col gap-6">
      {/* THM-11: the game's world behind its page (index.css; only Genshin so far) */}
      <div aria-hidden="true" className="gc-world" />
      <header className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2">
        <GameIcon presetId={game.preset_id} url={icons[game.id]} size={52} className="sm:row-span-2" />
        <h1 id="game-title" className="gc-title font-display text-2xl font-bold leading-tight sm:self-end sm:text-3xl">{game.name}</h1>
        <p className="col-span-3 flex flex-wrap items-baseline gap-x-5 gap-y-1 sm:col-span-1 sm:col-start-2 sm:row-start-2 sm:self-start">
          <Stat label="Daily reset" value={formatDuration(day.end!.getTime() - now.getTime())} />
          <Stat label="Weekly" value={formatDuration(week.end!.getTime() - now.getTime())} />
          <StoryJump state={storyState} />
          {serverLabel && <span className="text-xs text-muted">{serverLabel} server</span>}
        </p>
        {/* Phone: the Day/Night switch on top, Skip below; wider screens: side by side, the switch last */}
        <span className="col-start-3 row-start-1 flex flex-col-reverse items-end gap-1.5 sm:row-span-2 sm:flex-row sm:items-center sm:gap-3">
          <span className="flex items-center gap-2">
            {skipped && <span className="gc-tag" data-tone="rest">Resting today</span>}
            {onSetSkipped && (skipped ? (
              <Button variant="link" size="sm" className="gc-head-btn" onClick={() => onSetSkipped(false)}>Undo skip</Button>
            ) : (
              <Button variant="quiet" size="sm" icon className="gc-head-btn" onClick={() => onSetSkipped(true)} aria-label={`Rest ${game.name} today`} title="Rest today: no reminders until the reset">
                <RestIcon size={16} />
              </Button>
            ))}
          </span>
          {hasDay && <LookSwitch choice={lookChoice} mode={mode} />}
        </span>
        {skipped && (
          <p className="col-span-3 text-xs text-muted">
            Skipped until the next reset: left out of today's progress, and no reminders for this game until then. You can still tick tasks.
          </p>
        )}
      </header>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 [grid-template-areas:'stamina'_'checklist'_'side'] md:grid-cols-[minmax(0,1fr)_340px] md:grid-rows-[auto_1fr] md:[grid-template-areas:'checklist_stamina'_'checklist_side']">
        {/* Stamina: values come from the last recorded snapshot, or what you enter */}
        <Panel label="Stamina" className="gc-panel-stamina [grid-area:stamina]">
          <div className="flex flex-col divide-y divide-line">
            {meters.length === 0 && <p className="py-3 text-sm text-muted">This game has no stamina meter.</p>}
            {meters.map((m) => {
              const row = byId.get(m.id)!
              const parent = row.fills_when_full_of ? byId.get(row.fills_when_full_of) : undefined
              const sub = m.full
                ? m.value > m.cap ? 'Above cap · no refill until you spend' : 'Full now'
                : m.fullAt
                  ? `+1 in ${formatDuration(m.nextPointAt!.getTime() - now.getTime())} · full ${formatWhen(m.fullAt, now)}`
                  : `Fills while ${parent?.name ?? 'the main meter'} is full`
              // WuWa and NTE have no sync: an old value is only an estimate, so say when it was set
              const age = m.isOverflow ? null : staleFor(m, now)
              const shown = age !== null ? `${sub} · estimate, set ${formatDuration(age)} ago` : sub
              const estimated = !!preset?.meters.find((pm) => pm.key === row.preset_key)?.estimated
              return (
                <div key={m.id} className="py-3.5 first:pt-3 last:pb-4">
                  <MeterCard game={game.preset_id} state={m} row={row} sub={shown} estimated={estimated} onSet={(v) => onSetMeter(m.id, v)} />
                </div>
              )
            })}
          </div>
          {bulk?.promptVisible && bulk.promptMeterId && (() => {
            const meter = meters.find((candidate) => candidate.id === bulk.promptMeterId)
            return meter ? (
              <div className="-mx-4 border-t border-line [&_form]:border-b-0">
                <SpendPrompt
                  meter={meter}
                  onSave={(value) => {
                    onSetMeter(meter.id, value)
                    dismissPrompt(game.id, bulk.operationId)
                  }}
                  onSkip={() => dismissPrompt(game.id, bulk.operationId)}
                />
              </div>
            ) : null
          })()}
        </Panel>

        {/* Daily, Weekly, Monthly */}
        <div className="flex flex-col gap-5 [grid-area:checklist]">
          {groups.map((group) => {
            // Counted the same way as Today: optional tasks are listed but not counted (THM-8)
            // SUP-5: skipped tasks leave the count too, until their reset
            const required = group.items.filter((t) => !t.optional && !skippedNow(t))
            const done = required.filter((t) => progressOf(t).doneForNow).length
            const optionalCount = group.items.length - required.length
            // A task that is waiting for its stamina value stays visible until that is answered
            const shown = quick ? group.items.filter((t) => (!progressOf(t).doneForNow && !skippedNow(t)) || t.id === askFor) : group.items
            return (
              <Panel
                key={group.label}
                label={group.label}
                aside={
                  <>
                    {group.label === 'Daily' && bulk && (
                      <Button size="sm" variant="link" onClick={() => void undoAll()} disabled={bulkSaving}>
                        {bulkSaving ? 'Saving…' : `Undo (${bulk.entries.length})`}
                      </Button>
                    )}
                    {group.label === 'Daily' && !bulk && left.length > 1 && (
                      <Button size="sm" variant="secondary" className="gc-btn" onClick={() => void tickAll()}>
                        All done
                      </Button>
                    )}
                    {optionalCount > 0 && <span className="gc-tag" data-tone="rest">{optionalCount} optional</span>}
                    <span className="gc-count font-display text-lg font-semibold leading-none" aria-label={`${done} of ${required.length} done`}>
                      {done}<span className="text-muted">/{required.length}</span>
                    </span>
                  </>
                }
              >
                <div className="flex flex-col [&>*:last-child]:border-b-0">
                  {shown.map((t) =>
                    t.weekly_target ? (
                      <CountedRow
                        key={t.id}
                        task={t}
                        presetId={game.preset_id ?? ''}
                        progress={progressOf(t)}
                        pace={progressOf(t).target > 1 ? paceOf(progressOf(t), now) : null}
                        onToggleToday={() => (progressOf(t).today ? onRemove(t, todayIds(t)) : onTick(t, progressOf(t).period!.start))}
                        onAdd={freePastDay(t) ? () => onTick(t, progressOf(t).period!.start, freePastDay(t)!) : undefined}
                        onUndo={() => onRemove(t, completionIds(t).slice(-1))}
                        skip={skipOf(t)}
                      />
                    ) : (
                      <Fragment key={t.id}>
                        <TaskRow task={t} done={progressOf(t).done} onToggle={() => toggle(t)} skip={skipOf(t)} />
                        {askFor === t.id && meterFor(t) && (
                          <SpendPrompt
                            meter={meterFor(t)!}
                            onSave={(v) => {
                              onSetMeter(meterFor(t)!.id, v)
                              setAskFor(null)
                            }}
                            onSkip={() => setAskFor(null)}
                          />
                        )}
                      </Fragment>
                    ),
                  )}
                  {shown.length === 0 && (
                    <p className="py-3 text-sm text-muted">
                      {group.label === 'Daily' ? 'All dailies done. Nothing left before the reset.' : `All ${group.label.toLowerCase()} tasks done.`}
                    </p>
                  )}
                </div>
              </Panel>
            )
          })}

          {/* STO-1: under the checklist, where the wide column gives the track room and it's seen without hunting */}
          {game.preset_id && <StoryPanel state={storyState} presetId={game.preset_id} events={events} now={now} />}
        </div>

        {/* Endgame, Events, Goals */}
        <div className="flex flex-col gap-5 [grid-area:side]">
          {/* G2-14: what the PC helper reads from HoYoLAB besides Resin and commissions */}
          {hoyolab.length > 0 && (
            <Panel label="From HoYoLAB" aside={reported ? <span className="text-xs text-muted">Updated {formatDuration(Math.max(60_000, now.getTime() - reported.getTime()))} ago</span> : undefined}>
              <div className="-mx-4 flex flex-col divide-y divide-line">
                {hoyolab.map((t) => (
                  <div key={t.key} className="flex min-h-12 items-center justify-between gap-3 px-4 py-2.5">
                    <span className="min-w-0 text-sm font-semibold">
                      {t.title}
                      <span className="block text-xs font-normal text-muted">{t.sub}</span>
                    </span>
                    <span className={`shrink-0 font-display text-sm font-semibold ${t.ready ? 'gc-ready' : ''}`}>{t.right}</span>
                  </div>
                ))}
              </div>
            </Panel>
          )}
          {endgame.length > 0 && (
            <Panel label="Endgame">
              <div className="-mx-4 flex flex-col divide-y divide-line">
                {endgame
                  .filter((t) => !quick || (!progressOf(t).done && !skippedNow(t)))
                  .map((t) => {
                    const p = progressOf(t)
                    const skip = skipOf(t)
                    const notStarted = !!p.period && p.period.start > now // e.g. Endstate Matrix opens 7 days into a version
                    const left = p.period?.end ? p.period.end.getTime() - now.getTime() : null
                    const soon = !notStarted && left !== null && left < 3 * 86_400_000 && !p.done && !skip?.skipped
                    return (
                      <div key={t.id} className="gc-end-row flex flex-col">
                        <Button
                          variant="quiet"
                          aria-pressed={p.done}
                          disabled={!p.period || notStarted}
                          onClick={() => toggle(t)}
                          className="flex min-h-12 w-full items-center gap-3 rounded-none py-2.5 text-left disabled:cursor-default"
                          style={{ display: 'flex', justifyContent: 'flex-start', minHeight: 48, paddingInline: 16, borderRadius: 0 }}
                        >
                          <Check done={p.done} />
                          <span className="flex min-w-0 flex-1 flex-col">
                            <span className="gc-end-title text-sm font-medium text-ink">{t.title}</span>
                            <span className={`text-xs ${soon ? 'text-urgent' : 'text-muted'}`}>
                              {!p.period
                                ? 'Dates not set yet'
                                : notStarted
                                  ? `Opens ${formatWhen(p.period.start, now)}`
                                  : p.done ? 'Cleared this cycle' : skip?.skipped ? 'Skipped this cycle' : soon ? 'Not cleared · ending soon' : 'Not cleared'}
                            </span>
                          </span>
                          {(notStarted || left !== null) && (
                            <span className="flex shrink-0 flex-col items-end">
                              <span className="gc-label">{notStarted ? 'Starts in' : 'Resets in'}</span>
                              <span className={`gc-end-time font-display text-base font-semibold leading-tight ${soon ? 'text-urgent' : 'text-ink'}`}>
                                {formatDuration(notStarted ? p.period!.start.getTime() - now.getTime() : left!)}
                              </span>
                            </span>
                          )}
                        </Button>
                        {/* One small row of actions: SUP-5 skip this cycle (or Undo skip), and for modes without a
                            fixed schedule, the dates of the current cycle */}
                        {(() => {
                          const skipAction = skip && (skip.skipped || !p.done) ? <EndgameSkip title={t.title} skip={skip} /> : null
                          if (t.frequency === 'dated') {
                            return (
                              <EndDateEditor
                                task={t}
                                active={!!p.period}
                                timezone={game.timezone}
                                zoneLabel={serverLabel ?? 'game'}
                                now={now}
                                onSave={(endsAt, startDay) => onSetEndDate(t, endsAt, startDay, !p.period)}
                                actions={skipAction}
                              />
                            )
                          }
                          return skipAction ? <EndgameActions>{skipAction}</EndgameActions> : null
                        })()}
                      </div>
                    )
                  })}
              </div>
            </Panel>
          )}

          <Panel label="Events" aside={events.length > 0 ? <span className="gc-tag" data-tone="rest">{events.length}</span> : undefined}>
            {events.length === 0 ? (
              <p className="py-3 text-sm text-muted">No events added for this game.</p>
            ) : (
              <div className="flex flex-col divide-y divide-line">
                {(allEvents ? events : events.slice(0, EVENTS_SHOWN)).map((ev) => {
                  const left = new Date(ev.ends_at).getTime() - now.getTime()
                  return (
                    <div key={ev.id} className="gc-event-row flex min-h-11 items-center justify-between gap-3 py-2 text-sm">
                      <span className="min-w-0">{ev.name}</span>
                      <span className="gc-tag shrink-0" data-tone={left < 86_400_000 ? 'urgent' : undefined}>Ends in {formatDuration(left)}</span>
                    </div>
                  )
                })}
                {events.length > EVENTS_SHOWN && (
                  <div className="py-1.5">
                    <Button size="sm" variant="quiet" aria-expanded={allEvents} onClick={() => setAllEvents(!allEvents)}>
                      {allEvents ? 'Show fewer' : `Show all ${events.length}`}
                    </Button>
                  </div>
                )}
              </div>
            )}
          </Panel>

          {goals.length > 0 && (
            <Panel label="Goals">
              <div className="flex flex-col [&>*:last-child]:border-b-0">
                {goals
                  .filter((t) => !quick || !progressOf(t).done)
                  .map((t) => (
                    <TaskRow
                      key={t.id}
                      task={t}
                      done={progressOf(t).done}
                      onToggle={() => toggle(t)}
                      meta={t.due_at ? `Due ${formatWhen(new Date(t.due_at), now)}` : undefined}
                    />
                  ))}
              </div>
            </Panel>
          )}
        </div>
      </div>

      {/* G2-12: my usual routine, learned from my ticks */}
      {onRefresh && <RoutinePanel game={game} data={data} now={now} onChanged={onRefresh} />}

      {/* G2-4: the last eight weeks, in the game's own shape */}
      <GameHistory game={game} data={data} now={now} />
    </section>
  )
}

/** A spaced label with its number, e.g. DAILY RESET 3h 31m. */
function Stat({ label, value }: { label: string; value: string }) {
  return (
    <span className="flex items-baseline gap-2">
      <span className="gc-label">{label}</span>
      <span className="gc-stat-num font-display text-base font-semibold">{value}</span>
    </span>
  )
}
