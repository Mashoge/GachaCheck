import { useEffect, useState, type CSSProperties } from 'react'
import { Button, CheckIcon } from './ui'
import { GameIcon } from './GameIcon'
import { RosterMotif } from './RosterMotif'
import { DeadlineTag } from './DeadlineTag'
import { SHORT, type DoNextItem, type EssentialGroup } from '../lib/doNext'
import { useUndoableTicks } from '../lib/useUndoableTicks'
import { urgencyOf } from '../lib/urgency'
import { doneLines, firstShowing, shownToday } from '../lib/doneMoment'
import { formatClock, formatDuration } from '../lib/time'

// UX-16: Essentials as one tall card per game, side by side, always in the same order as the game cards
// below. Everything is visible and tickable at once (no coverflow). A game whose essentials are all ticked
// turns into a "Done!" card; when every game is done, the three cards close into one message that says
// you're free to get on with your day, and how much optional stuff is left in Everything.
// UX-17: a row is a toggle (tap a ticked one to untick it), so rows carry no Undo of their own; the
// "Done!" card has the one Undo, for a few seconds. Once nothing can be undone, the three cards fuse:
// the outer two slide into the middle one, which becomes the message (once a game day).
export function EssentialBanners({ groups, now, icons, more, onMore, onTick, onUntick }: {
  groups: EssentialGroup[]
  now: Date
  icons: Record<string, string | undefined>
  more: number // tasks in Everything (for the all-done message)
  onMore: () => void
  onTick: (item: DoNextItem) => Promise<string | null>
  onUntick: (taskId: string, completionIds: string[]) => void
}) {
  const { ticked, tick, undo } = useUndoableTicks(onTick, onUntick)
  const resetMs = Math.min(...groups.map((g) => g.dueAt.getTime()))
  const ready = groups.every((g) => g.left === 0) && !groups.some((g) => g.chips.some((c) => ticked[c.item.task.id]?.completionId))
  // The fuse plays when everything turns done while you watch (not when you open the page later that day).
  // Remembered per game day, so unticking something brings the cards back and ticking it again just merges.
  const [fusedFor, setFusedFor] = useState<number | null>(() => (ready && shownToday('essentials', new Date(resetMs)) ? resetMs : null))
  const fused = fusedFor === resetMs
  useEffect(() => {
    if (!ready || fused) return
    const still = shownToday('essentials', new Date(resetMs)) || window.matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.hasAttribute('data-saver')
    const id = window.setTimeout(() => setFusedFor(resetMs), still ? 0 : 900)
    return () => window.clearTimeout(id)
  }, [ready, fused, resetMs])

  if (ready && fused) return <AllEssentialsDone groups={groups} icons={icons} more={more} onMore={onMore} />

  const untick = (c: EssentialGroup['chips'][number]) => {
    const t = ticked[c.item.task.id]
    if (t) return undo(c.item.task.id)
    if (c.completionIds.length > 0) onUntick(c.item.task.id, c.completionIds)
  }

  return (
    <div className="gc-ecols grid gap-3 sm:grid-cols-3" data-fusing={ready ? '' : undefined}>
      {groups.map((g) => {
        const done = g.left === 0
        const urgency = done ? 'calm' : urgencyOf(g.dueAt.getTime() - now.getTime())
        const undoable = g.chips.find((c) => ticked[c.item.task.id]?.completionId)
        return (
          <article
            key={g.gameId}
            data-game={g.presetId}
            data-done={done ? '' : undefined}
            data-urgency={urgency === 'calm' ? undefined : urgency}
            aria-label={`${g.gameName} essentials${done ? ', done' : `, ${g.left} left`}`}
            className="gc-ecol relative isolate flex min-h-64 min-w-0 flex-col overflow-hidden rounded-2xl border border-line bg-surface"
            style={{ '--gc': `var(--color-game-${g.presetId}, var(--color-accent))` } as CSSProperties}
          >
            <RosterMotif game={g.presetId} urgency={urgency} left={(g.dueAt.getTime() - now.getTime()) / 10_800_000} />
            <div className="flex items-center gap-2 px-4 pt-4">
              <GameIcon presetId={g.presetId} url={icons[g.gameId]} size={22} />
              <h3 className="min-w-0 truncate font-semibold">{SHORT[g.presetId] ?? g.gameName}</h3>
              {!done && <span className="ml-auto shrink-0 text-xs text-muted">{g.left} left</span>}
            </div>
            {done ? (
              // The game's "Done!": a check, and Undo while the last tick can still be taken back
              <div className="gc-ecol-done flex flex-1 flex-col items-center justify-center gap-2 px-4 pb-5 text-center">
                <span className="gc-ebanner-check grid size-12 place-items-center rounded-full"><CheckIcon size={24} /></span>
                <p className="font-display text-xl font-bold">Done!</p>
                <p className="text-xs text-muted">Essentials secured · reset at {formatClock(g.dueAt)}</p>
                {undoable && (
                  <Button size="sm" variant="link" onClick={() => undo(undoable.item.task.id)} aria-label={`Undo ${undoable.item.task.title}`}>Undo</Button>
                )}
              </div>
            ) : (
              <>
                <div className="px-4 pt-2"><DeadlineTag at={g.dueAt} now={now} prefix="Reset in" /></div>
                <ul className="flex flex-1 flex-col gap-2 px-3 py-3">
                  {g.chips.map((c, index) => {
                    const t = ticked[c.item.task.id]
                    const isDone = c.done || !!t
                    return (
                      <li key={c.item.task.id} className="flex items-center">
                        <button
                          type="button"
                          aria-pressed={isDone}
                          disabled={c.item.kind === 'endgame' && isDone}
                          onClick={() => (isDone ? untick(c) : void tick(c.item, index))}
                          title={isDone ? 'Tap again to untick' : undefined}
                          className="gc-echip flex min-h-11 min-w-0 flex-1 items-center gap-2.5 rounded-xl border px-3 py-2 text-left text-sm disabled:cursor-default"
                          data-done={isDone ? '' : undefined}
                        >
                          <span className="gc-echip-box grid size-4 shrink-0 place-items-center rounded-[5px] border">{isDone && <CheckIcon size={12} />}</span>
                          <span className="min-w-0 flex-1">
                            {c.item.task.title}
                            {c.item.kind === 'endgame' && <span className="block text-xs text-muted">ends in {formatDuration(c.item.dueAt.getTime() - now.getTime())}</span>}
                          </span>
                        </button>
                      </li>
                    )
                  })}
                </ul>
              </>
            )}
          </article>
        )
      })}
    </div>
  )
}

/** The three cards closed into one: shown once with a little merge the first time each game day. */
function AllEssentialsDone({ groups, icons, more, onMore }: {
  groups: EssentialGroup[]
  icons: Record<string, string | undefined>
  more: number
  onMore: () => void
}) {
  const resetAt = new Date(Math.min(...groups.map((g) => g.dueAt.getTime())))
  const [fresh] = useState(() => firstShowing('essentials', resetAt))
  // Fusing makes the outer cards disappear into this one, so it starts right where the middle card was
  const { title, text } = doneLines('essentials', resetAt)
  return (
    <div role="status" className="gc-eall gc-done relative overflow-hidden rounded-2xl border px-5 py-5" data-level="all" data-fresh={fresh ? '' : undefined}>
      <div className="gc-eall-body flex flex-wrap items-center gap-x-5 gap-y-3">
        <span className="gc-done-check grid size-12 shrink-0 place-items-center rounded-full"><CheckIcon size={24} /></span>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <p className="gc-done-title font-display text-xl font-bold leading-tight">{title}</p>
          <p className="text-sm text-muted">{text}</p>
          <ul className="mt-1 flex flex-wrap gap-2" aria-label="Games">
            {groups.map((g) => (
              <li key={g.gameId} className="flex items-center gap-1.5 rounded-full border border-line px-2.5 py-1 text-xs">
                <GameIcon presetId={g.presetId} url={icons[g.gameId]} size={14} />
                {SHORT[g.presetId] ?? g.gameName}
                <span className="text-[#4fd18b]"><CheckIcon size={12} /></span>
              </li>
            ))}
          </ul>
        </div>
        {more > 0 && (
          <Button size="sm" variant="secondary" className="shrink-0" onClick={onMore}>
            {more} optional {more === 1 ? 'task' : 'tasks'} in Everything
          </Button>
        )}
      </div>
    </div>
  )
}
