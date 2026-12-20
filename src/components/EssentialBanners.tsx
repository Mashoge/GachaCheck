import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { Button, CheckIcon } from './ui'
import { GameIcon } from './GameIcon'
import { WeekMarks } from './WeekMarks'
import { DeadlineTag } from './DeadlineTag'
import { SHORT, type DoNextItem, type EssentialGroup } from '../lib/doNext'
import { useUndoableTicks } from '../lib/useUndoableTicks'
import { urgencyOf } from '../lib/urgency'
import { doneLines } from '../lib/doneMoment'
import { formatClock, formatDuration } from '../lib/time'

// UX-16: Essentials as one tall card per game, side by side, always in the same order as the game cards
// below. Everything is visible and tickable at once (no coverflow). A game whose essentials are all ticked
// turns into a "Done!" card; when every game is done, the three cards close into one message that says
// you're free to get on with your day, and how much optional stuff is left in Everything.
// UX-17: a row is a toggle (tap a ticked one to untick it), so rows carry no Undo of their own; the
// "Done!" card has the one Undo, for a few seconds. When every game is done the three cards fuse: the
// outer two slide into the middle one, which becomes the message (UX-18).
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
  const allDone = groups.every((g) => g.left === 0)
  // UX-18: the fuse plays every time the last essential is ticked while you watch, a moment after the last
  // "Done!" shows; opening the page with everything already done goes straight to the message. The Undo
  // for that last tick moves onto the message, so nothing waits for it.
  //   cards → (1.2s) fusing → (0.7s) merged
  const [phase, setPhase] = useState<'cards' | 'fusing' | 'merged'>(() => (allDone ? 'merged' : 'cards'))
  const [fromHeight, setFromHeight] = useState<number | null>(null)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!allDone) {
      // Unticked again (here, on a game page or another device): back to the cards
      const id = window.setTimeout(() => setPhase('cards'), 0)
      return () => window.clearTimeout(id)
    }
    if (phase === 'merged') return
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.hasAttribute('data-saver')
    if (phase === 'cards') {
      const id = window.setTimeout(() => setPhase(still ? 'merged' : 'fusing'), still ? 0 : 1200)
      return () => window.clearTimeout(id)
    }
    const id = window.setTimeout(() => {
      setFromHeight(box.current?.offsetHeight ?? null)
      setPhase('merged')
    }, 700)
    return () => window.clearTimeout(id)
  }, [allDone, phase])

  const lastTick = groups.flatMap((g) => g.chips).find((c) => ticked[c.item.task.id]?.completionId)
  if (allDone && phase === 'merged') {
    return (
      <AllEssentialsDone
        groups={groups}
        icons={icons}
        more={more}
        onMore={onMore}
        fromHeight={fromHeight}
        onUndo={lastTick ? () => undo(lastTick.item.task.id) : undefined}
      />
    )
  }

  const untick = (c: EssentialGroup['chips'][number]) => {
    const t = ticked[c.item.task.id]
    if (t) return undo(c.item.task.id)
    if (c.completionIds.length > 0) onUntick(c.item.task.id, c.completionIds)
  }

  return (
    <div ref={box} className="gc-ecols grid gap-3 sm:grid-cols-3" data-fusing={allDone && phase === 'fusing' ? '' : undefined}>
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
            className="gc-ecol relative isolate flex min-h-56 min-w-0 flex-col rounded-2xl border border-line bg-surface"
            style={{ '--gc': `var(--color-game-${g.presetId}, var(--color-accent))` } as CSSProperties}
          >
            {/* UX-19/20: a to-do slip in the style of each game's own to-do menu (the game cards below keep the
                world motifs): Genshin a handbook page, WuWa frosted activity rows, NTE a black guide with a
                participation track. Original shapes only; no game icons or art */}
            {g.presetId === 'nte' && <span aria-hidden="true" className="gc-ecol-graffiti">DAILY</span>}
            <SlipFastener game={g.presetId} />
            <div className="flex items-center gap-2.5 px-4 pt-4">
              <GameIcon presetId={g.presetId} url={icons[g.gameId]} size={22} />
              <div className="flex min-w-0 flex-1 flex-col">
                <h3 className="gc-ecol-title truncate font-semibold leading-tight">{SHORT[g.presetId] ?? g.gameName}</h3>
                {!done && urgency === 'calm' && (
                  <span className="text-xs text-muted">Resets in {formatDuration(g.dueAt.getTime() - now.getTime())}</span>
                )}
              </div>
              {!done && <span className="gc-ecol-count shrink-0 tabular-nums">{g.chips.length - g.left}<span>/{g.chips.length}</span></span>}
            </div>
            {/* Near the reset the tag gets its own line under the name, so it never runs into the count */}
            {!done && urgency !== 'calm' && (
              <div className="pl-12 pr-4 pt-1.5"><DeadlineTag at={g.dueAt} now={now} prefix="Reset in" /></div>
            )}
            {done ? (
              // The game's "Done!": a check, and Undo while the last tick can still be taken back
              <div className="gc-ecol-done flex flex-1 flex-col items-center justify-center gap-2 px-4 pb-5 text-center">
                <span className="gc-ecol-seal grid size-12 place-items-center rounded-full"><CheckIcon size={24} /></span>
                <p className="gc-ecol-banner font-display text-xl font-bold">{DONE_WORD[g.presetId] ?? 'Done!'}</p>
                <p className="text-xs text-muted">Essentials secured · reset at {formatClock(g.dueAt)}</p>
                {undoable && (
                  <Button size="sm" variant="link" onClick={() => undo(undoable.item.task.id)} aria-label={`Undo ${undoable.item.task.title}`}>Undo</Button>
                )}
              </div>
            ) : (
              <>
                <ul className="flex flex-1 flex-col px-2 pt-3 pb-2">
                  {g.chips.map((c, index) => {
                    const t = ticked[c.item.task.id]
                    const isDone = c.done || !!t
                    return (
                      <li key={c.item.task.id} className="flex items-center border-t border-line/60 first:border-t-0">
                        <button
                          type="button"
                          aria-pressed={isDone}
                          disabled={c.item.kind === 'endgame' && isDone}
                          onClick={() => (isDone ? untick(c) : void tick(c.item, index))}
                          title={isDone ? 'Tap again to untick' : undefined}
                          className="gc-echip flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-lg px-2.5 py-2 text-left text-sm disabled:cursor-default"
                          data-done={isDone ? '' : undefined}
                        >
                          <span className="gc-echip-box grid size-4 shrink-0 place-items-center border">{isDone && <CheckIcon size={12} />}</span>
                          <span className="min-w-0 flex-1">
                            <span className="gc-echip-title">{c.item.task.title}</span>
                            {c.item.kind === 'endgame' && <span className="block text-xs text-muted">ends in {formatDuration(c.item.dueAt.getTime() - now.getTime())}</span>}
                            {/* The card is narrow: the week's stars and the word go on their own line under the title */}
                            {c.item.counted && (
                              <span className="gc-echip-week mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                                <WeekMarks
                                  presetId={c.item.presetId}
                                  count={c.item.counted.count + (t ? 1 : 0)}
                                  target={c.item.counted.target}
                                  level={isDone ? 'calm' : c.item.counted.level}
                                  label={isDone ? 'done today' : c.item.counted.level === 'last' ? 'last chance today' : 'no days to spare'}
                                  scale={0.85}
                                />
                                {!isDone && (
                                  <span className="gc-pace-word whitespace-nowrap" data-level={c.item.counted.level}>{c.item.counted.level === 'last' ? 'Last chance today' : 'No days to spare'}</span>
                                )}
                              </span>
                            )}
                          </span>
                          {isDone && g.presetId !== 'genshin' && <span className="gc-echip-state shrink-0 text-[11px] font-semibold">{g.presetId === 'nte' ? 'Fulfilled' : 'Claimed'}</span>}
                        </button>
                      </li>
                    )
                  })}
                </ul>
                <Track done={g.chips.length - g.left} total={g.chips.length} />
              </>
            )}
          </article>
        )
      })}
    </div>
  )
}

/** The three cards closed into one: shown once with a little merge the first time each game day. */
function AllEssentialsDone({ groups, icons, more, onMore, fromHeight, onUndo }: {
  groups: EssentialGroup[]
  icons: Record<string, string | undefined>
  more: number
  onMore: () => void
  fromHeight: number | null // the cards' height, when it fused just now: the box shrinks from it smoothly
  onUndo?: () => void // takes back the tick that finished everything, for a few seconds
}) {
  const resetAt = new Date(Math.min(...groups.map((g) => g.dueAt.getTime())))
  const { title, text } = doneLines('essentials', resetAt)
  const fresh = fromHeight !== null
  const ref = useRef<HTMLDivElement>(null)
  // Start at the cards' height and glide to the message's own height, so nothing below jumps
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || fromHeight === null) return
    const to = el.offsetHeight
    // Side by side, the message grows out of the middle card: it starts clipped to the middle third
    const sideBySide = window.matchMedia('(min-width: 40rem)').matches
    el.style.height = `${fromHeight}px`
    if (sideBySide) el.style.clipPath = 'inset(0 33.6% 0 33.6% round 1rem)'
    el.getBoundingClientRect() // apply the start before gliding
    el.style.transition = 'height 0.5s cubic-bezier(0.2, 0, 0, 1), clip-path 0.5s cubic-bezier(0.2, 0, 0, 1)'
    el.style.height = `${to}px`
    if (sideBySide) el.style.clipPath = 'inset(0 0 0 0 round 1rem)'
    const done = (e: TransitionEvent) => {
      if (e.propertyName !== 'height') return
      el.style.height = ''; el.style.transition = ''; el.style.clipPath = ''
    }
    el.addEventListener('transitionend', done)
    return () => el.removeEventListener('transitionend', done)
  }, [fromHeight])
  return (
    <div ref={ref} role="status" className="gc-eall gc-done relative overflow-hidden rounded-2xl border px-5 py-5" data-level="all" data-fresh={fresh ? '' : undefined}>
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
        {onUndo && (
          <Button size="sm" variant="link" className="shrink-0" onClick={onUndo}>Undo</Button>
        )}
        {more > 0 && (
          <Button size="sm" variant="secondary" className="shrink-0" onClick={onMore}>
            {more} optional {more === 1 ? 'task' : 'tasks'} in Everything
          </Button>
        )}
      </div>
    </div>
  )
}

// What the finished slip says, in each game's own words for it
const DONE_WORD: Record<string, string> = { genshin: 'Secured', wuwa: 'Complete', nte: 'Fulfilled' }

/** UX-20: progress as a track with a node per essential, the way all three games show daily progress
 * (Genshin's stage nodes, WuWa's activity milestones, NTE's participation track); styled per game in CSS */
function Track({ done, total }: { done: number; total: number }) {
  return (
    <div className="gc-etrack mx-4 mb-4 mt-auto" role="img" aria-label={`${done} of ${total} done`}>
      <span className="gc-etrack-line"><i style={{ width: `${total > 1 ? (Math.min(done, total - 1) / (total - 1)) * 100 : done ? 100 : 0}%` }} /></span>
      {Array.from({ length: total }, (_, i) => (
        <span key={i} className="gc-etrack-node" data-on={i < done ? '' : undefined} style={{ left: `${total > 1 ? (i / (total - 1)) * 100 : 50}%` }}>
          {i < done && <CheckIcon size={9} />}
        </span>
      ))}
    </div>
  )
}

/** UX-23: what holds each slip up, from its game's world (original shapes, not game art): Genshin a brass
 * pin on a guild notice, WuWa a podcast clamp with a resonance light, NTE strips of tape on a city flyer */
function SlipFastener({ game }: { game: string }) {
  if (game === 'genshin') {
    return (
      <svg viewBox="0 0 30 30" className="gc-fasten gc-fasten-pin" aria-hidden="true">
        {/* A pushpin seen from the front, pressed into the notice: shadow, rim, domed head, a small star */}
        <ellipse cx="17" cy="19" rx="10" ry="8" className="gc-fasten-shadow" />
        <circle cx="15" cy="15" r="11" className="gc-fasten-collar" />
        <circle cx="15" cy="14" r="8.5" className="gc-fasten-head" />
        <path d="M15 9 L16.2 12.8 L20 14 L16.2 15.2 L15 19 L13.8 15.2 L10 14 L13.8 12.8 Z" className="gc-fasten-mark" />
      </svg>
    )
  }
  if (game === 'wuwa') {
    return (
      <svg viewBox="0 0 64 22" className="gc-fasten gc-fasten-clamp" aria-hidden="true">
        <rect x="2" y="9" width="60" height="11" rx="2" className="gc-fasten-plate" />
        <rect x="14" y="2" width="36" height="9" rx="2" className="gc-fasten-hinge" />
        <path d="M32 9.5 L35.5 14.5 L32 19.5 L28.5 14.5 Z" className="gc-fasten-light" />
        <path d="M8 14.5 H22 M42 14.5 H56" className="gc-fasten-groove" />
      </svg>
    )
  }
  if (game === 'nte') {
    return (
      <>
        <span aria-hidden="true" className="gc-fasten gc-fasten-tape" data-side="left" />
        <span aria-hidden="true" className="gc-fasten gc-fasten-tape" data-side="right" />
      </>
    )
  }
  return null
}
