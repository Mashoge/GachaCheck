import { useEffect, useRef, useState } from 'react'
import { Button, ToggleGroup } from './ui'
import { GameIcon } from './GameIcon'
import { Check } from '../pages/game/GameParts'
import { doNextItems, type DoNextItem, type DoNextView } from '../lib/doNext'
import { DAILY_RUSH_MS, type TodayData } from '../lib/today'
import { formatDuration } from '../lib/time'

// TOD-9: "Do next" on Today. What's left across all games, soonest loss first, ticked right here
// (ticking a daily used to mean opening its game page). A tick stays on screen for a few seconds with
// Undo, so a mis-tap is one click to take back. Essentials / Everything is remembered on this device.

const SHOWN = 5
const UNDO_MS = 6000
const VIEW_KEY = 'gc-do-next-view'
const SHORT: Record<string, string> = { genshin: 'Genshin', wuwa: 'WuWa', nte: 'NTE' }

function readView(): DoNextView {
  try {
    return localStorage.getItem(VIEW_KEY) === 'essentials' ? 'essentials' : 'everything'
  } catch {
    return 'everything'
  }
}

type Ticked = { item: DoNextItem; index: number; completionId: string | null }

export function DoNext({ data, now, icons, onTick, onUntick }: {
  data: TodayData
  now: Date
  icons: Record<string, string | undefined>
  onTick: (item: DoNextItem) => Promise<string | null>
  onUntick: (taskId: string, completionIds: string[]) => void
}) {
  const [view, setView] = useState<DoNextView>(readView)
  const [open, setOpen] = useState(false)
  const [ticked, setTicked] = useState<Record<string, Ticked>>({})
  const timers = useRef(new Map<string, number>())
  useEffect(() => {
    const t = timers.current
    return () => t.forEach((id) => window.clearTimeout(id))
  }, [])

  const choose = (v: DoNextView) => {
    setView(v)
    try { localStorage.setItem(VIEW_KEY, v) } catch { /* only a convenience */ }
  }

  const items = doNextItems(data, now, view)
  // Just-ticked items stay where they were, checked, until their Undo runs out
  const shown = [...items]
  for (const t of Object.values(ticked).sort((a, b) => a.index - b.index)) {
    if (!shown.some((i) => i.task.id === t.item.task.id)) shown.splice(Math.min(t.index, shown.length), 0, t.item)
  }
  const visible = open ? shown : shown.slice(0, SHOWN)
  const hidden = shown.length - visible.length

  const forget = (taskId: string) => {
    window.clearTimeout(timers.current.get(taskId))
    timers.current.delete(taskId)
    setTicked((s) => {
      const rest = { ...s }
      delete rest[taskId]
      return rest
    })
  }

  const tick = async (item: DoNextItem, index: number) => {
    const id = item.task.id
    setTicked((s) => ({ ...s, [id]: { item, index, completionId: null } }))
    timers.current.set(id, window.setTimeout(() => forget(id), UNDO_MS))
    const completionId = await onTick(item)
    if (!completionId) return forget(id)
    setTicked((s) => (s[id] ? { ...s, [id]: { ...s[id], completionId } } : s))
  }

  const undo = (taskId: string) => {
    const t = ticked[taskId]
    if (t?.completionId) onUntick(taskId, [t.completionId])
    forget(taskId)
  }

  const everythingLeft = view === 'essentials' ? doNextItems(data, now, 'everything').length : 0

  return (
    <section aria-labelledby="do-next" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="do-next" className="gc-label">
          Do next
        </h2>
        <ToggleGroup
          label="Which tasks to show"
          shape="segmented"
          value={view}
          onChange={choose}
          options={[{ id: 'essentials', label: 'Essentials' }, { id: 'everything', label: 'Everything' }]}
        />
      </div>

      {shown.length === 0 ? (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-surface px-5 py-4 text-sm text-muted">
          {everythingLeft > 0 ? (
            <>
              <span>Essentials done.</span>
              <Button size="sm" variant="link" onClick={() => choose('everything')}>
                {everythingLeft} more in Everything
              </Button>
            </>
          ) : (
            <span>Nothing due right now.</span>
          )}
        </div>
      ) : (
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
                  className="flex min-h-12 min-w-0 flex-1 items-center gap-3 text-left disabled:cursor-default"
                >
                  <Check done={!!t} />
                  <span className={`min-w-0 flex-1 text-sm ${t ? 'text-muted line-through' : ''}`}>
                    {item.task.title}
                    {item.kind === 'weekly' && <span className="ml-2 text-xs text-muted">weekly</span>}
                  </span>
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
                      <span className="w-28">
                        <span className="sr-only">{label} {formatDuration(left)}</span>
                      </span>
                    ) : (
                      <span className="gc-tag w-28 justify-center" data-tone={left <= DAILY_RUSH_MS ? 'urgent' : undefined}>
                        {label} {formatDuration(left)}
                      </span>
                    )}
                  </>
                )}
              </li>
            )
          })}
          {(hidden > 0 || open) && shown.length > SHOWN && (
            <li className="py-2">
              <Button size="sm" variant="quiet" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
                {open ? 'Show less' : `+ ${hidden} more`}
              </Button>
            </li>
          )}
        </ul>
      )}
    </section>
  )
}
