import { useState } from 'react'
import { Button, CheckIcon, ToggleGroup } from './ui'
import { DoneMoment } from './DoneMoment'
import { GameIcon } from './GameIcon'
import { Check } from '../pages/game/GameParts'
import { doNextItems, essentialGroups, type DoNextItem, type DoNextView } from '../lib/doNext'
import { EssentialBanners } from './EssentialBanners'
import type { TodayData } from '../lib/today'
import { WeekMarks } from './WeekMarks'
import { DeadlineTag } from './DeadlineTag'
import { formatDuration } from '../lib/time'
import { useUndoableTicks } from '../lib/useUndoableTicks'
import { SHORT } from '../lib/doNext'

// TOD-9: "Do next" on Today. What's left across all games, soonest loss first, ticked right here
// (ticking a daily used to mean opening its game page). A tick stays on screen for a few seconds with
// Undo, so a mis-tap is one click to take back. Essentials / Everything is remembered on this device.

const SHOWN = 5
const VIEW_KEY = 'gc-do-next-view'

function readView(): DoNextView {
  try {
    return localStorage.getItem(VIEW_KEY) === 'essentials' ? 'essentials' : 'everything'
  } catch {
    return 'everything'
  }
}

export function DoNext({ data, now, icons, done, total, nextResetAt, weekliesLeft, onTick, onUntick }: {
  data: TodayData
  now: Date
  icons: Record<string, string | undefined>
  done: number // UX-4: daily progress across games lives here, in Do next's header
  total: number
  nextResetAt: Date | null // UX-9: the soonest daily reset of a game not resting
  weekliesLeft: boolean
  onTick: (item: DoNextItem) => Promise<string | null>
  onUntick: (taskId: string, completionIds: string[]) => void
}) {
  const [view, setView] = useState<DoNextView>(readView)
  const [open, setOpen] = useState(false)
  const { ticked, tick, undo, withTicked } = useUndoableTicks(onTick, onUntick)

  const choose = (v: DoNextView) => {
    setView(v)
    try { localStorage.setItem(VIEW_KEY, v) } catch { /* only a convenience */ }
  }

  const shown = withTicked(doNextItems(data, now, view))
  const visible = open ? shown : shown.slice(0, SHOWN)
  const hidden = shown.length - visible.length

  // UX-10: Essentials shows as one banner per game
  const groups = view === 'essentials' ? essentialGroups(data, now) : []
  const everythingLeft = view === 'essentials' ? doNextItems(data, now, 'everything').length : 0
  // UX-9: in Everything, a quiet note once the essentials are done and only optional things are left
  // and once every daily is done while something with a deadline (an endgame mode) is still left
  const dailiesDone = shown.length > 0 && total > 0 && done >= total && Object.keys(ticked).length === 0
  const essentialsDone = view === 'everything' && shown.length > 0 && doNextItems(data, now, 'essentials').length === 0 && Object.keys(ticked).length === 0

  return (
    <section aria-labelledby="do-next" className="flex flex-col gap-3">
      <div className="flex min-h-11 flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <h2 id="do-next" className="gc-label">Do next</h2>
          {total > 0 && (
            <>
              <span className="shrink-0 text-xs text-muted tabular-nums">{done} of {total} dailies</span>
              <div
                role="progressbar"
                aria-label="Dailies done across all games"
                aria-valuemin={0}
                aria-valuemax={total}
                aria-valuenow={done}
                className="gc-slant-bar w-full max-w-40"
              >
                <i aria-hidden="true" style={{ width: `${Math.round((done / total) * 100)}%` }} />
              </div>
            </>
          )}
        </div>
        <ToggleGroup
          label="Which tasks to show"
          shape="segmented"
          value={view}
          onChange={choose}
          options={[{ id: 'essentials', label: 'Essentials' }, { id: 'everything', label: 'Everything' }]}
        />
      </div>

      {view === 'essentials' && groups.length > 0 && everythingLeft > 0 ? (
        <EssentialBanners groups={groups} now={now} icons={icons} more={everythingLeft} onMore={() => choose('everything')} onTick={onTick} onUntick={onUntick} />
      ) : shown.length === 0 ? (
        nextResetAt && (everythingLeft > 0 || (total > 0 && done >= total)) ? (
          <DoneMoment
            level={everythingLeft > 0 ? 'essentials' : 'all'}
            resetAt={nextResetAt}
            more={everythingLeft}
            weekliesLeft={weekliesLeft}
            onMore={() => choose('everything')}
          />
        ) : (
          <div className="rounded-2xl border border-line bg-surface px-5 py-4 text-sm text-muted">Nothing due right now.</div>
        )
      ) : (
        <>
        {(dailiesDone || essentialsDone) && (
          <p className="flex items-center gap-2 text-sm text-muted">
            <span className={dailiesDone ? 'text-[#4fd18b]' : 'text-accent'}><CheckIcon size={14} /></span>
            {dailiesDone ? 'All dailies done · only deadlines are left below' : 'Essentials done · everything below is optional'}
          </p>
        )}
        <ul className="flex flex-col rounded-2xl border border-line bg-surface px-4">
          {visible.map((item, index) => {
            const t = ticked[item.task.id]
            const left = item.dueAt.getTime() - now.getTime()
            const label = item.kind === 'endgame' ? 'Ends' : 'Reset'
            // The deadline once per run of rows that share it, not on every row
            const prev = visible[index - 1]
            const sameAsAbove = !!prev && prev.dueAt.getTime() === item.dueAt.getTime() && (prev.kind === 'endgame') === (item.kind === 'endgame')
            return (
              <li key={item.task.id} className="flex min-h-12 items-center gap-3 border-b border-line last:border-0">
                <button
                  type="button"
                  aria-pressed={!!t}
                  disabled={!!t}
                  onClick={() => void tick(item, index)}
                  data-game={item.presetId}
                  className="flex min-h-12 min-w-0 flex-1 items-center gap-3 text-left disabled:cursor-default"
                >
                  <Check done={!!t} />
                  <span className={`min-w-0 flex-1 text-sm ${t ? 'text-muted line-through' : ''}`}>
                    {item.task.title}
                    {item.kind === 'weekly' && <span className="ml-2 text-xs text-muted">weekly</span>}
                    {item.counted && !t && (
                      <span className="mt-0.5 block">
                        <span className="gc-pace-word" data-level={item.counted.level}>
                          {item.counted.level === 'last' ? 'Last chance today' : 'No days to spare'}
                        </span>
                      </span>
                    )}
                  </span>
                  {item.counted && (
                    <WeekMarks
                      presetId={item.presetId}
                      count={item.counted.count + (t ? 1 : 0)}
                      target={item.counted.target}
                      level={t ? 'calm' : item.counted.level}
                      label={item.counted.level === 'last' ? 'last chance today' : 'no days to spare'}
                      scale={1.1}
                    />
                  )}
                </button>
                {t ? (
                  <Button size="sm" variant="link" onClick={() => undo(item.task.id)} aria-label={`Undo ${item.task.title}`}>Undo</Button>
                ) : (
                  <>
                    <span className="hidden items-center gap-1.5 text-xs text-muted sm:flex">
                      <GameIcon presetId={item.presetId} url={icons[item.gameId]} size={16} />
                      {SHORT[item.presetId] ?? item.gameName}
                    </span>
                    {sameAsAbove ? (
                      <span className="min-w-28">
                        <span className="sr-only">{label} {formatDuration(left)}</span>
                      </span>
                    ) : (
                      <DeadlineTag at={item.dueAt} now={now} prefix={label} className="min-w-28 text-center" />
                    )}
                  </>
                )}
              </li>
            )
          })}
          {/* UX-5: Essentials says how much Everything still holds, one tap away */}
          {view === 'essentials' && everythingLeft > shown.length && hidden === 0 && (
            <li className="py-2">
              <Button size="sm" variant="quiet" onClick={() => choose('everything')}>
                {everythingLeft - shown.length} more in Everything
              </Button>
            </li>
          )}
          {(hidden > 0 || open) && shown.length > SHOWN && (
            <li className="py-2">
              <Button size="sm" variant="quiet" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
                {open ? 'Show less' : `+ ${hidden} more`}
              </Button>
            </li>
          )}
        </ul>
        </>
      )}
    </section>
  )
}
