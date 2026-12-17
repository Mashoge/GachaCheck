import { useState } from 'react'
import { Button, ChevronIcon } from './ui'
import { GameIcon } from './GameIcon'
import { Check } from '../pages/game/GameParts'
import { SHORT, weekEndGroups, type DoNextItem, type WeekEndGroup } from '../lib/doNext'
import { formatDuration } from '../lib/time'
import { useUndoableTicks } from '../lib/useUndoableTicks'
import { urgencyOf } from '../lib/urgency'
import { DeadlineTag } from './DeadlineTag'
import type { TodayData } from '../lib/today'

// TOD-10: "Week ends" on Today. Only on the last day before a weekly reset (otherwise nothing renders):
// one line per game with weeklies left, opened to tick them right here, with the same Undo as Do next.

export function WeekEnds({ data, now, icons, onTick, onUntick }: {
  data: TodayData
  now: Date
  icons: Record<string, string | undefined>
  onTick: (item: DoNextItem) => Promise<string | null>
  onUntick: (taskId: string, completionIds: string[]) => void
}) {
  const [openId, setOpenId] = useState<string | null>(null)
  const { ticked, tick, undo, withTicked } = useUndoableTicks(onTick, onUntick)

  const groups: WeekEndGroup[] = weekEndGroups(data, now)
  // A game whose last weekly was just ticked stays until its Undo runs out
  for (const t of Object.values(ticked)) {
    if (!groups.some((g) => g.gameId === t.item.gameId)) {
      groups.push({ gameId: t.item.gameId, presetId: t.item.presetId, gameName: t.item.gameName, dueAt: t.item.dueAt, items: [] })
    }
  }
  if (groups.length === 0) return null
  const soonest = Math.min(...groups.map((g) => g.dueAt.getTime()))

  return (
    <section aria-labelledby="week-ends" className="flex flex-col gap-3">
      <div className="flex min-h-11 flex-wrap items-center justify-between gap-3">
        <h2 id="week-ends" className="gc-label">Week ends</h2>
        <span className="flex items-center gap-2 text-xs text-muted">
          Weeklies reset{urgencyOf(soonest - now.getTime()) === 'calm' ? ` in ${formatDuration(soonest - now.getTime())}` : <DeadlineTag at={new Date(soonest)} now={now} still />}
        </span>
      </div>
      <ul className="flex flex-col rounded-2xl border border-line bg-surface px-4">
        {groups.map((g) => {
          const items = withTicked(g.items, (i) => i.gameId === g.gameId)
          const left = items.filter((i) => !ticked[i.task.id]).length
          const open = openId === g.gameId
          const panel = `week-ends-${g.gameId}`
          return (
            <li key={g.gameId} className="border-b border-line last:border-0">
              <button
                type="button"
                aria-expanded={open}
                aria-controls={panel}
                onClick={() => setOpenId(open ? null : g.gameId)}
                className="flex min-h-12 w-full items-center gap-3 text-left"
              >
                <GameIcon presetId={g.presetId} url={icons[g.gameId]} size={20} />
                <span className="min-w-0 flex-1 text-sm font-semibold">{SHORT[g.presetId] ?? g.gameName}</span>
                <span className="gc-tag">{left === 0 ? 'All done' : `${left} left`}</span>
                {/* The header says when the soonest reset is; a row says its own only when it's later (NTE) */}
                {g.dueAt.getTime() - soonest > 60_000 && (
                  <span className="text-xs text-muted">{formatDuration(g.dueAt.getTime() - now.getTime())}</span>
                )}
                <span aria-hidden="true" className={`text-muted transition-transform ${open ? 'rotate-90' : ''}`}>
                  <ChevronIcon size={16} />
                </span>
              </button>
              {open && (
                <ul id={panel} aria-label={`${g.gameName} weeklies left`} className="mb-2 flex flex-col border-t border-line pl-2">
                  {items.map((item, index) => {
                    const t = ticked[item.task.id]
                    return (
                      <li key={item.task.id} className="flex min-h-11 items-center gap-3 border-b border-line last:border-0">
                        <button
                          type="button"
                          aria-pressed={!!t}
                          disabled={!!t}
                          onClick={() => void tick(item, index)}
                  data-game={item.presetId}
                          className="flex min-h-11 min-w-0 flex-1 items-center gap-3 text-left disabled:cursor-default"
                        >
                          <Check done={!!t} />
                          <span className={`min-w-0 flex-1 text-sm ${t ? 'text-muted line-through' : ''}`}>{item.task.title}</span>
                        </button>
                        {t && (
                          <Button size="sm" variant="link" onClick={() => undo(item.task.id)} aria-label={`Undo ${item.task.title}`}>Undo</Button>
                        )}
                      </li>
                    )
                  })}
                </ul>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
