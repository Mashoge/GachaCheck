import type { CSSProperties } from 'react'
import { Button, CheckIcon } from './ui'
import { GameIcon } from './GameIcon'
import { RosterMotif } from './RosterMotif'
import { DeadlineTag } from './DeadlineTag'
import { SHORT, type DoNextItem, type EssentialGroup } from '../lib/doNext'
import { useUndoableTicks } from '../lib/useUndoableTicks'
import { urgencyOf } from '../lib/urgency'
import { formatDuration } from '../lib/time'

// UX-10: Essentials as one banner per game, side by side, all visible (nothing rotates away). The game
// that needs you most is the wide, spotlit banner; a game whose essentials are done shrinks into a narrow
// strip with a check, which is the motion: it happens because you did something. Each essential is a chip
// you tick right on the banner, with the same few seconds of Undo as the list.
export function EssentialBanners({ groups, now, icons, onTick, onUntick }: {
  groups: EssentialGroup[]
  now: Date
  icons: Record<string, string | undefined>
  onTick: (item: DoNextItem) => Promise<string | null>
  onUntick: (taskId: string, completionIds: string[]) => void
}) {
  const { ticked, tick, undo } = useUndoableTicks(onTick, onUntick)
  const spotlit = groups.find((g) => g.left > 0)?.gameId
  return (
    <div className="flex gap-3 max-sm:flex-col">
      {groups.map((g) => {
        const done = g.left === 0
        const undoable = g.chips.find((c) => ticked[c.item.task.id]?.completionId)
        const urgency = done ? 'calm' : urgencyOf(g.dueAt.getTime() - now.getTime())
        return (
          <article
            key={g.gameId}
            data-game={g.presetId}
            data-done={done ? '' : undefined}
            data-spot={g.gameId === spotlit ? '' : undefined}
            data-urgency={urgency === 'calm' ? undefined : urgency}
            aria-label={`${g.gameName} essentials${done ? ', all done' : `, ${g.left} left`}`}
            className="gc-ebanner relative isolate flex min-h-28 min-w-0 flex-col overflow-hidden rounded-2xl border border-line bg-surface"
            style={{ '--gc': `var(--color-game-${g.presetId}, var(--color-accent))` } as CSSProperties}
          >
            <RosterMotif game={g.presetId} urgency={urgency} left={(g.dueAt.getTime() - now.getTime()) / 10_800_000} />
            {done ? (
              // The strip: the game, a check, and Undo while the last tick can still be taken back
              <div className="flex flex-1 flex-col items-center justify-center gap-2 px-2 py-3 text-center">
                <GameIcon presetId={g.presetId} url={icons[g.gameId]} size={22} />
                <span className="gc-ebanner-check grid size-8 place-items-center rounded-full"><CheckIcon size={16} /></span>
                <span className="text-xs text-muted">{SHORT[g.presetId] ?? g.gameName}</span>
                {undoable && (
                  <Button size="sm" variant="link" onClick={() => undo(undoable.item.task.id)} aria-label={`Undo ${undoable.item.task.title}`}>Undo</Button>
                )}
              </div>
            ) : (
              <div className="flex flex-1 flex-col gap-3 px-4 py-3.5">
                <div className="flex items-center gap-2">
                  <GameIcon presetId={g.presetId} url={icons[g.gameId]} size={20} />
                  <h3 className="gc-ebanner-name min-w-0 truncate text-sm font-semibold">{SHORT[g.presetId] ?? g.gameName}</h3>
                  <span className="text-xs text-muted">{g.left} left</span>
                  <span className="ml-auto shrink-0"><DeadlineTag at={g.dueAt} now={now} prefix="Reset" /></span>
                </div>
                <ul className="flex flex-wrap gap-2">
                  {g.chips.map((c, index) => {
                    const t = ticked[c.item.task.id]
                    const isDone = c.done || !!t
                    return (
                      <li key={c.item.task.id} className="flex min-w-0 max-w-full items-center gap-1">
                        <button
                          type="button"
                          aria-pressed={isDone}
                          disabled={isDone}
                          onClick={() => void tick(c.item, index)}
                          className="gc-echip flex min-h-9 min-w-0 max-w-full items-center gap-2 whitespace-nowrap rounded-full border px-3 text-left text-sm disabled:cursor-default"
                          data-done={isDone ? '' : undefined}
                          title={c.item.task.title}
                        >
                          <span className="gc-echip-box grid size-4 shrink-0 place-items-center rounded-[5px] border">{isDone && <CheckIcon size={12} />}</span>
                          <span className="min-w-0 truncate">{c.item.task.title}</span>
                          {c.item.kind === 'endgame' && (
                            <span className="shrink-0 text-xs text-muted">ends {formatDuration(c.item.dueAt.getTime() - now.getTime())}</span>
                          )}
                        </button>
                        {t?.completionId && (
                          <Button size="sm" variant="link" onClick={() => undo(c.item.task.id)} aria-label={`Undo ${c.item.task.title}`}>Undo</Button>
                        )}
                      </li>
                    )
                  })}
                </ul>
              </div>
            )}
          </article>
        )
      })}
    </div>
  )
}
