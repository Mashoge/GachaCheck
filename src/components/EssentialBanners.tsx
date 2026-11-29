import { useState, type CSSProperties, type KeyboardEvent } from 'react'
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
// pill with a check below the others. The spotlit game has its own row (UX-11). Each essential is a chip
// you tick right on the banner, with the same few seconds of Undo as the list.
export function EssentialBanners({ groups, now, icons, onTick, onUntick }: {
  groups: EssentialGroup[]
  now: Date
  icons: Record<string, string | undefined>
  onTick: (item: DoNextItem) => Promise<string | null>
  onUntick: (taskId: string, completionIds: string[]) => void
}) {
  const { ticked, tick, undo } = useUndoableTicks(onTick, onUntick)
  const open = groups.filter((g) => g.left > 0)
  // UX-14: which game is at the front of the coverflow: the one that needs you most, until you pick another
  const [picked, setPicked] = useState<string | null>(null)
  const frontId = open.some((g) => g.gameId === picked) ? picked! : open[0]?.gameId
  const spotlit = frontId
  const finished = groups.filter((g) => g.left === 0)

  const banner = (g: EssentialGroup, front: boolean) => {
    const urgency = urgencyOf(g.dueAt.getTime() - now.getTime())
    return (
      <article
        key={g.gameId}
        data-game={g.presetId}
        data-spot={g.gameId === spotlit ? '' : undefined}
        data-urgency={urgency === 'calm' ? undefined : urgency}
        aria-label={`${g.gameName} essentials, ${g.left} left`}
        aria-hidden={front ? undefined : true}
        inert={!front}
        className="gc-ebanner relative isolate flex min-w-0 flex-col overflow-hidden rounded-2xl border border-line bg-surface"
        style={{ '--gc': `var(--color-game-${g.presetId}, var(--color-accent))` } as CSSProperties}
      >
        <RosterMotif game={g.presetId} urgency={urgency} left={(g.dueAt.getTime() - now.getTime()) / 10_800_000} />
        <div className="flex flex-1 flex-col gap-3 px-4 py-3.5">
          <div className="flex items-center gap-2 whitespace-nowrap">
            <GameIcon presetId={g.presetId} url={icons[g.gameId]} size={20} />
            <h3 className="gc-ebanner-name min-w-0 truncate text-sm font-semibold">{SHORT[g.presetId] ?? g.gameName}</h3>
            <span className="shrink-0 text-xs text-muted">{g.left} left</span>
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
      </article>
    )
  }

  // UX-14: a flat coverflow. The front game sits big in the middle with its chips; the others lean back on
  // either side, still readable, and a click (or the arrow keys) turns one to the front. It never turns on
  // its own: nothing slides away while you read it.
  const front = Math.max(0, open.findIndex((g) => g.gameId === frontId))
  const turn = (by: number) => open.length > 1 && setPicked(open[(front + by + open.length) % open.length].gameId)
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowRight') { e.preventDefault(); turn(1) }
    if (e.key === 'ArrowLeft') { e.preventDefault(); turn(-1) }
  }
  return (
    <div className="flex flex-col gap-3">
      {open.length > 0 && (
        <div className="gc-cover" role="group" aria-roledescription="carousel" aria-label="Essentials by game" onKeyDown={onKey}>
          {open.map((g, i) => {
            // Position relative to the front, wrapped so a game is never more than one step to a side
            let d = i - front
            if (d > open.length / 2) d -= open.length
            if (d < -open.length / 2) d += open.length
            const isFront = d === 0
            return (
              <div key={g.gameId} className="gc-cover-slot" data-pos={isFront ? 'front' : d < 0 ? 'left' : 'right'} style={{ '--d': d } as CSSProperties}>
                {banner(g, isFront)}
                {!isFront && (
                  <button type="button" className="gc-cover-pick" onClick={() => setPicked(g.gameId)} aria-label={`Show ${g.gameName}: ${g.left} left`} />
                )}
              </div>
            )
          })}
        </div>
      )}
      {finished.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label="Games with their essentials done">
          {finished.map((g) => {
            const undoable = g.chips.find((c) => ticked[c.item.task.id]?.completionId)
            return (
              <li key={g.gameId} className="gc-edone flex min-h-9 items-center gap-2 rounded-full border border-line bg-surface py-1 pr-2 pl-1.5 text-sm">
                <span className="gc-ebanner-check grid size-6 place-items-center rounded-full"><CheckIcon size={13} /></span>
                <GameIcon presetId={g.presetId} url={icons[g.gameId]} size={16} />
                <span>{SHORT[g.presetId] ?? g.gameName} done</span>
                {undoable && (
                  <Button size="sm" variant="link" onClick={() => undo(undoable.item.task.id)} aria-label={`Undo ${undoable.item.task.title}`}>Undo</Button>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
