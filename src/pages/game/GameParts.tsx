import { useState, type CSSProperties, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { overCapBy, type MeterRow, type MeterState } from '../../lib/stamina'
import { spendButtons } from '../../data/presets'
import { zonedTime } from '../../lib/time'
import type { Task } from '../../lib/today'
import type { PaceLevel } from '../../lib/doNext'
import { WeekMarks } from '../../components/WeekMarks'
import { Button, cx, EventsIcon, Input, MoonIcon, SkipIcon, SunIcon } from '../../components/ui'
import { setLookChoice, type GameLookChoice, type GameMode } from '../../lib/gameMode'

/**
 * THM-3: Day, Night or Auto for the game pages. Auto follows your clock; while it's on, the sun or moon
 * that applies right now is marked faintly. Switching cross-fades the page where the browser can
 * (not with Data saver or reduced motion).
 */
export function LookSwitch({ choice, mode }: { choice: GameLookChoice; mode: GameMode }) {
  const pick = (next: GameLookChoice) => {
    if (next === choice) return
    const calm = document.documentElement.hasAttribute('data-saver') || window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const doc = document as Document & { startViewTransition?: (update: () => void) => unknown }
    if (calm || !doc.startViewTransition) setLookChoice(next)
    else doc.startViewTransition(() => flushSync(() => setLookChoice(next)))
  }
  // One button that steps Auto → Day → Night: you rarely change it, so it needn't take three buttons' room
  const order: GameLookChoice[] = ['auto', 'day', 'night']
  const next = order[(order.indexOf(choice) + 1) % order.length]
  const name: Record<GameLookChoice, string> = { auto: 'Auto', day: 'Day', night: 'Night' }
  const now = choice === 'auto' ? ` (${mode === 'day' ? 'Day' : 'Night'} now; Day from 6 AM to 6 PM on your clock)` : ''
  return (
    <div className="gc-look">
      <button
        type="button"
        aria-pressed="true"
        aria-label={`Page look: ${name[choice]}${now}. Switch to ${name[next]}`}
        title={`Look: ${name[choice]}${now} · click for ${name[next]}`}
        onClick={() => pick(next)}
      >
        {choice === 'day' ? <SunIcon size={17} /> : choice === 'night' ? <MoonIcon size={16} /> : <span className="text-xs font-semibold">Auto</span>}
      </button>
    </div>
  )
}

// Ticks, bars and tags take the game's colour on its page (--gc, from .gc-set in GameDashboard)
export function Check({ done }: { done: boolean }) {
  return (
    <span aria-hidden="true" className="gc-check" data-done={done ? '' : undefined}>
      {done && (
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round">
          <path d="M5 12l5 5L20 7" />
        </svg>
      )}
    </span>
  )
}

/** SUP-5: Skip (this cycle) or Undo, at the end of a task row. `skipped` is the "until" label when skipped. */
export type SkipControl = { skipped: string | null; onSkip: () => void; onUndo: () => void }

// The Skip icon shows when the row is hovered or focused on a mouse; on a touch screen it is always shown.
// Undo stays as words: a skipped task should say so plainly.
const ROW_ACTION = 'shrink-0 transition-opacity pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100 pointer-fine:group-focus-within:opacity-100 focus-visible:opacity-100'

function SkipButton({ title, done, skip }: { title: string; done: boolean; skip?: SkipControl }) {
  if (!skip) return null
  if (skip.skipped) {
    return <Button variant="link" size="sm" className="shrink-0" onClick={skip.onUndo} aria-label={`Undo skip for ${title}`}>Undo</Button>
  }
  if (done) return null
  return (
    <Button variant="quiet" size="sm" icon className={ROW_ACTION} onClick={skip.onSkip} aria-label={`Skip ${title} until it resets`} title="Skip until it resets">
      <SkipIcon size={16} />
    </Button>
  )
}

export function SkippedTag({ label }: { label: string }) {
  return <span className="gc-tag" data-tone="rest">Skipped until {label}</span>
}

export function TaskRow({ task, done, onToggle, meta, skip }: { task: Task; done: boolean; onToggle: () => void; meta?: string; skip?: SkipControl }) {
  const skipped = skip?.skipped ?? null
  return (
    <div className="gc-task group flex min-h-12 w-full items-center gap-2 border-b border-line">
      <Button
        variant="quiet"
        aria-pressed={done}
        onClick={onToggle}
        className="flex min-h-12 min-w-0 flex-1 items-center justify-start gap-3 rounded-none py-2 text-left"
        style={{ display: 'flex', justifyContent: 'flex-start', minHeight: 48, paddingInline: 0, borderRadius: 0 }}
      >
        <span className={skipped ? 'opacity-40' : undefined}><Check done={done} /></span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex flex-wrap items-center gap-2">
            <span className={`gc-task-title text-sm ${done ? 'text-muted line-through' : skipped ? 'opacity-60' : ''}`}>{task.title}</span>
            {task.optional && <span className="gc-tag" data-tone="rest">Optional</span>}
            {skipped && !done && <SkippedTag label={skipped} />}
          </span>
          {task.note && !done && !skipped && <span className="text-xs text-muted">{task.note}</span>}
        </span>
        {meta && <span className="whitespace-nowrap text-xs text-muted">{meta}</span>}
      </Button>
      <SkipButton title={task.title} done={done} skip={skip} />
    </div>
  )
}

// "Set end date" for endgame modes whose dates change each cycle. The time is the server's, as the game shows it.
/** The small row of actions under an endgame mode: Skip (or Undo skip), and Change dates for dated modes. */
export function EndgameActions({ children }: { children: ReactNode }) {
  return <div className="flex items-center justify-end gap-1 px-2 pb-1">{children}</div>
}

export function EndgameSkip({ title, skip }: { title: string; skip: SkipControl }) {
  return skip.skipped ? (
    <Button variant="link" size="sm" className="mr-auto pl-3" onClick={skip.onUndo} aria-label={`Undo skip for ${title}`}>Undo skip</Button>
  ) : (
    <Button variant="quiet" size="sm" icon onClick={skip.onSkip} aria-label={`Skip ${title} this cycle`} title="Skip this cycle">
      <SkipIcon size={16} />
    </Button>
  )
}

export function EndDateEditor({ task, active, timezone, zoneLabel, now, onSave, actions }: { task: Task; active: boolean; timezone: string; zoneLabel: string; now: Date; onSave: (endsAt: string, startDay: string | null) => void; actions?: ReactNode }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [startDraft, setStartDraft] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const id = `ends-${task.id}`

  const open = () => {
    setDraft(active && task.cycle_ends_at ? task.cycle_ends_at.replace(' ', 'T').slice(0, 16) : '')
    setStartDraft(active && task.cycle_anchor ? task.cycle_anchor.slice(0, 10) : '')
    setProblem(null)
    setEditing(true)
  }

  const save = () => {
    const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(draft)
    if (!match) return setProblem('Pick a date and a time.')
    const [y, m, d, h, mi] = match.slice(1).map(Number)
    const end = zonedTime(y, m, d, h, mi, timezone)
    if (end <= now) return setProblem('That time has already passed.')
    if (startDraft) {
      const [sy, sm, sd] = startDraft.split('-').map(Number)
      const start = zonedTime(sy, sm, sd, 0, 0, timezone)
      if (start >= end) return setProblem('The start has to be before the end.')
      if (end.getTime() - start.getTime() > 60 * 86_400_000) return setProblem('A cycle can be at most 60 days long.')
    }
    onSave(draft, startDraft || null)
    setEditing(false)
  }

  if (!editing) {
    // No dates yet: the words stay, since the mode can't count down until they're set
    return (
      <EndgameActions>
        {actions}
        {active ? (
          <Button variant="quiet" size="sm" icon onClick={open} aria-label={`Change the dates of ${task.title}`} title="Change dates">
            <EventsIcon size={16} />
          </Button>
        ) : (
          <Button variant="link" size="sm" className="mr-auto pl-3" onClick={open}>Set dates</Button>
        )}
      </EndgameActions>
    )
  }

  return (
    <form
      className="flex flex-wrap items-center gap-2 border-t border-line px-3 py-2.5"
      onSubmit={(e) => {
        e.preventDefault()
        save()
      }}
    >
      <p className="w-full text-xs text-muted">Enter the dates in {zoneLabel} server time, as the game shows them.</p>
      <label htmlFor={id} className="w-14 text-xs text-muted">Ends</label>
      <Input
        id={id}
        type="datetime-local"
        autoFocus
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        className="min-w-0 flex-1"
      />
      <span className="w-full" />
      <label htmlFor={`${id}-start`} className="w-14 text-xs text-muted">Starts</label>
      <Input
        id={`${id}-start`}
        type="date"
        value={startDraft}
        onChange={(e) => setStartDraft(e.target.value)}
        className="min-w-0 flex-1"
      />
      <p className="w-full text-xs text-muted">Starts is optional. Set it when the mode opens later, like Endstate Matrix 7 days into a version.</p>
      <Button type="submit" variant="primary">Save</Button>
      <Button type="button" variant="quiet" onClick={() => setEditing(false)}>Cancel</Button>
      {problem && <p className="w-full text-xs text-urgent">{problem}</p>}
    </form>
  )
}

/**
 * A counted "N a week" task (To Temper Thyself). The circle is the one thing to press: "did it today"; it
 * lights the next mark, and pressing it again takes today back. The week shows as marks in the game's
 * language (WeekMarks), which are themselves the way to fix the count: pressing them opens − / + (+ fills
 * in an earlier day you forgot, − takes back the newest). The status and the task's note share one line.
 */
export function CountedRow({ task, progress, pace, presetId, onToggleToday, onAdd, onUndo, skip }: {
  task: Task
  progress: { count: number; target: number; done: boolean; today: boolean; doneForNow: boolean }
  pace?: { label: string; level: PaceLevel; lost: number } | null
  presetId: string
  onToggleToday: () => void
  /** Fills in an earlier day this week; undefined when every earlier day is already counted */
  onAdd?: () => void
  onUndo: () => void
  skip?: SkipControl
}) {
  const skipped = skip?.skipped ?? null
  const [adjusting, setAdjusting] = useState(false)
  const metEarlier = progress.done && !progress.today // the week is met and today wasn't one of its days
  const out = pace?.level === 'out'
  // Short words only: where the week stands. What a day takes is the task's note: shown while the stepper is
  // open, and on hover (title) the rest of the time, so the row stays two short lines
  const status = pace && pace.level !== 'done' && !skipped
    ? (progress.today ? 'Done today' : pace.label.charAt(0).toUpperCase() + pace.label.slice(1))
    : null
  return (
    <div className="gc-task gc-counted group flex min-h-12 w-full items-center gap-2 border-b border-line" data-out={out || undefined}>
      <Button
        variant="quiet"
        aria-pressed={progress.today}
        disabled={metEarlier}
        onClick={onToggleToday}
        title={metEarlier ? 'Done for this week' : progress.today ? 'Take today back' : 'Did it today'}
        className="flex min-h-12 min-w-0 flex-1 items-center justify-start gap-3 rounded-none py-2 text-left"
        style={{ display: 'flex', justifyContent: 'flex-start', minHeight: 48, paddingInline: 0, borderRadius: 0 }}
      >
        <span className={skipped ? 'opacity-40' : undefined}><Check done={progress.doneForNow} /></span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className={`gc-task-title text-sm ${progress.done || out ? 'text-muted' : skipped ? 'opacity-60' : ''}`} title={task.note ?? undefined}>{task.title}</span>
            {skipped && !progress.done && <SkippedTag label={skipped} />}
          </span>
          {status && (
            <span className="gc-pace-word mt-0.5 self-start" data-level={progress.today ? 'calm' : pace!.level}>{status}</span>
          )}
          {adjusting && task.note && <span className="mt-1 text-xs text-muted">{task.note}</span>}
        </span>
      </Button>
      <WeekMarks
        presetId={presetId}
        count={progress.count}
        target={progress.target}
        level={pace?.level ?? 'calm'}
        label={pace?.label ?? ''}
        lost={pace?.lost ?? 0}
        onActivate={() => setAdjusting(!adjusting)}
        pressed={adjusting}
      />
      {/* Fixed width for the controls, so the marks line up whether or not Skip or the stepper shows */}
      <span className="flex min-w-20 items-center justify-end gap-1">
        {adjusting && (
          <>
            <Button size="sm" variant="secondary" className="gc-btn" icon onClick={onUndo} disabled={progress.count === 0} aria-label={`Remove a day from ${task.title}`}>−</Button>
            <Button size="sm" variant="secondary" className="gc-btn" icon onClick={onAdd} disabled={!onAdd || progress.count >= progress.target} aria-label={`Count an earlier day for ${task.title}`} title="Counts the latest earlier day this week">+</Button>
          </>
        )}
        <SkipButton title={task.title} done={progress.done} skip={skip} />
      </span>
    </div>
  )
}

export function MeterCard({ state, row, sub, estimated, onSet }: { state: MeterState; row: MeterRow & { preset_key?: string | null }; sub: string; estimated: boolean; onSet: (value: number) => void }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const spends = spendButtons(row)
  const pct = Math.min(100, Math.round((state.value / state.cap) * 100))

  const save = () => {
    const v = Number(draft)
    if (draft.trim() === '' || !Number.isFinite(v) || v < 0) return
    onSet(v)
    setEditing(false)
  }

  return (
    <div className="gc-meter-card flex flex-col gap-2">
      {/* The name and its tags wrap onto a second line when space is short; the number never breaks */}
      <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        <span className="gc-label">{state.name}</span>
        {estimated && <span className="gc-tag" data-tone="rest">Estimated</span>}
        {/* STA-1: going over the cap after a refill is allowed, and shown as such */}
        {overCapBy(state) > 0 && <span className="gc-tag">+{overCapBy(state)} over cap</span>}
      </span>
      <span className="flex items-baseline gap-1.5 whitespace-nowrap">
        <span className={`gc-meter-num font-display text-4xl font-bold leading-none tracking-tight ${state.full ? 'text-urgent' : ''}`}>{state.value}</span>
        <span className="font-display text-base font-semibold text-muted">/{state.cap}</span>
      </span>
      <span aria-hidden="true" className="gc-meter" style={{ '--p': `${pct}%` } as CSSProperties}>
        <i style={state.full ? { background: 'var(--color-urgent)' } : undefined} />
      </span>
      <span className={`text-xs ${state.full ? 'text-urgent' : 'text-muted'}`}>{sub}</span>

      {editing ? (
        <form
          className="mt-1 flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            save()
          }}
        >
          <label className="sr-only" htmlFor={`meter-${row.id}`}>{state.name} right now</label>
          <Input
            id={`meter-${row.id}`}
            type="number"
            inputMode="numeric"
            min={0}
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={`What the game shows (cap ${state.cap})`}
            className="w-0 min-w-0 flex-1"
          />
          <Button type="submit" variant="primary">Save</Button>
          <Button type="button" variant="quiet" onClick={() => setEditing(false)}>Cancel</Button>
        </form>
      ) : (
        <div className="mt-1 flex flex-wrap items-center gap-1.5">
          {!state.isOverflow &&
            spends.map((n) => (
              <Button
                key={n}
                size="sm"
                variant="secondary"
                onClick={() => onSet(Math.max(0, state.value - n))}
                aria-label={`Spent ${n} ${state.name}`}
                className="gc-btn px-2.5"
              >
                −{n}
              </Button>
            ))}
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setDraft(String(state.value))
              setEditing(true)
            }}
            className="gc-btn px-2.5"
          >
            Set value
          </Button>
        </div>
      )}
    </div>
  )
}

/** One section of the page: a panel with a spaced label, and its numbers or buttons on the right. */
export function Panel({ label, aside, className, children, id }: { label: string; aside?: ReactNode; className?: string; children: ReactNode; id?: string }) {
  return (
    <section id={id} className={cx('gc-panel overflow-hidden rounded-2xl border border-line bg-surface px-4', className)}>
      <div className="gc-panel-head -mx-4 flex min-h-12 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-line px-4 py-2">
        <h2 tabIndex={id ? -1 : undefined} className="gc-label gc-panel-label outline-none">{label}</h2>
        {aside && <span className="flex items-center gap-3">{aside}</span>}
      </div>
      {children}
    </section>
  )
}
