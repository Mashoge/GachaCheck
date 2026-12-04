import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type SyntheticEvent } from 'react'
import { Button, ChevronIcon, ExternalIcon, buttonClass, cx } from '../../components/ui'
import { DeadlineTag } from '../../components/DeadlineTag'
import { RosterMotif } from '../../components/RosterMotif'
import { formatDuration, formatWhen } from '../../lib/time'
import { clockDown, urgencyOf } from '../../lib/urgency'
import { galleryPage, serverName } from '../../lib/eventGallery'
import { SHORT } from '../../lib/doNext'
import type { GameEvent } from '../../lib/events'
import type { Game } from '../../lib/today'
import { artCredit } from '../../../supabase/functions/_shared/officialArt.ts'

// UX-25: "Now running" on Events, after the user's sketch: one slanted block of slices, each event in its own
// game's colours. At rest every slice is the same width, its picture blurred, with the name and countdown.
// Hovering (or tabbing to) one peeks: it grows a little, the picture comes into focus, the end date shows.
// Clicking opens it: the picture whole (never cropped: it sits in the largest rectangle inside the slant, a
// blurred copy fills the corners) with the details and buttons under it; the others shrink to strips.
// Clicking the picture again (or Esc) closes it. ‹ › show the next set of events.
// Phones and tablets: slanted bands; tapping one opens it in place.

type Props = {
  events: GameEvent[] // galleryEvents(): running, to-do first
  games: Game[]
  pictures: Record<string, string | undefined>
  now: Date
  wide: boolean
  /** Room for 5 slices in a row rather than 4 */
  roomy: boolean
  openId: string | null
  onOpen: (id: string | null) => void
  onEdit: (event: GameEvent) => void
  onDone: (event: GameEvent, done: boolean) => void
}

const reduceMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

export function EventGallery({ events, games, pictures, now, wide, roomy, openId, onOpen, onEdit, onDone }: Props) {
  const size = wide ? (roomy ? 5 : 4) : Math.max(events.length, 1)
  const [page, setPage] = useState(0)
  // Opening an event from elsewhere (the timeline) shows the set it is in
  const openIndex = events.findIndex((e) => e.id === openId)
  const wanted = galleryPage(events.length, size, page, openIndex)
  if (wanted !== page) setPage(wanted)
  // A page turn slides the old set out and the new one in (-1 back, 1 forward)
  const [turn, setTurn] = useState<{ dir: -1 | 1; phase: 'leave' | 'enter' } | null>(null)
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  useEffect(() => {
    if (turn?.phase !== 'enter') return
    const frame = requestAnimationFrame(() => requestAnimationFrame(() => setTurn(null)))
    return () => cancelAnimationFrame(frame)
  }, [turn])

  if (events.length === 0) return null
  const pages = Math.ceil(events.length / size)
  const first = page * size
  const shown = events.slice(first, first + size)
  const open = shown.find((e) => e.id === openId) ?? null

  const turnPage = (dir: -1 | 1) => {
    const next = page + dir
    if (next < 0 || next >= pages) return
    onOpen(null)
    if (reduceMotion()) return setPage(next)
    setTurn({ dir, phase: 'leave' })
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => {
      setPage(next)
      setTurn({ dir, phase: 'enter' })
    }, 140)
  }
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && open) {
      e.stopPropagation()
      const id = open.id
      onOpen(null)
      requestAnimationFrame(() => document.getElementById(`gc-gs-${id}`)?.focus())
    }
  }
  const gameOf = (e: GameEvent) => games.find((g) => g.id === e.game_id)
  const todo = events.filter((e) => !e.completed_at).length

  return (
    <section aria-labelledby="now-running" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <h2 id="now-running" className="gc-label">
          Now running · {todo}
          <span className="ml-2 normal-case tracking-normal text-muted">ending soonest first</span>
        </h2>
        {wide && pages > 1 && (
          <div className="flex items-center gap-2">
            <span className="text-xs tabular-nums text-muted">
              {first + 1}–{first + shown.length} of {events.length}
            </span>
            <button type="button" className="gc-ring-arrow" onClick={() => turnPage(-1)} disabled={page === 0} aria-label="Previous events">
              <span className="rotate-180"><ChevronIcon size={16} /></span>
            </button>
            <button type="button" className="gc-ring-arrow" onClick={() => turnPage(1)} disabled={page === pages - 1} aria-label="Next events">
              <ChevronIcon size={16} />
            </button>
          </div>
        )}
      </div>
      <div
        className="gc-gal"
        data-wide={wide ? '' : undefined}
        data-open={open ? '' : undefined}
        data-turn={turn?.phase}
        style={turn ? ({ '--dir': turn.dir } as CSSProperties) : undefined}
        role="group"
        aria-label="Events running now"
        onKeyDown={onKey}
      >
        {shown.map((e) => (
          <Slice
            key={e.id}
            event={e}
            game={gameOf(e)}
            picture={pictures[e.id]}
            now={now}
            open={e.id === open?.id}
            onToggle={() => onOpen(e.id === open?.id ? null : e.id)}
            onEdit={() => onEdit(e)}
            onDone={(done) => onDone(e, done)}
          />
        ))}
        {/* A short last set keeps the same slice widths; the rest of the row stays empty */}
        {wide && shown.length < size && <span aria-hidden="true" className="gc-gs-spare" style={{ '--n': size - shown.length } as CSSProperties} />}
      </div>
    </section>
  )
}

/**
 * A picture that falls back to the game's motif when there is none or it fails; `ready` once it has loaded.
 * `tall`: a poster taller than it is wide-ish (WuWa's Event Preview posters, EVT-18), shown from its top,
 * where the title art is, instead of whole.
 */
function useArt(url: string | undefined) {
  const [broken, setBroken] = useState<string | null>(null)
  const [loaded, setLoaded] = useState<{ url: string; tall: boolean } | null>(null)
  const ok = url && url !== broken ? url : undefined
  const ready = !!ok && loaded?.url === ok
  return {
    url: ok,
    ready,
    tall: ready && !!loaded?.tall,
    fail: () => setBroken(url ?? null),
    load: (e: SyntheticEvent<HTMLImageElement>) => {
      const { naturalWidth: w, naturalHeight: h } = e.currentTarget
      if (url) setLoaded({ url, tall: w > 0 && h > w * 0.75 })
    },
  }
}

function Slice({ event, game, picture, now, open, onToggle, onEdit, onDone }: {
  event: GameEvent
  game: Game | undefined
  picture: string | undefined
  now: Date
  open: boolean
  onToggle: () => void
  onEdit: () => void
  onDone: (done: boolean) => void
}) {
  const art = useArt(picture)
  const presetId = game?.preset_id ?? ''
  const done = !!event.completed_at
  // The credit only shows once the publisher's picture is actually on screen
  const credit = art.ready && art.url === event.image_url ? artCredit(art.url) : null
  const server = serverName(presetId, game?.server)
  const ends = new Date(event.ends_at)
  const ms = ends.getTime() - now.getTime()
  const left = urgencyOf(ms) === 'last' ? clockDown(ms) : formatDuration(ms)
  const motif = (
    <span className="gc-gs-motif">
      <RosterMotif game={presetId} />
    </span>
  )
  return (
    <div className="gc-gs" data-game={presetId} data-open={open ? '' : undefined} data-done={done ? '' : undefined} data-tall={art.tall ? '' : undefined}>
      {/* At rest: the picture blurred, the name and countdown */}
      <span aria-hidden="true" className="gc-gs-back">
        {art.url ? <img src={art.url} alt="" referrerPolicy="no-referrer" onError={art.fail} onLoad={art.load} /> : motif}
      </span>
      <span aria-hidden="true" className="gc-gs-mark gc-gs-top" />
      <span aria-hidden="true" className="gc-gs-label">
        <span className="gc-gs-name">{event.name}</span>
        <span className="gc-gs-peek">Ends {formatWhen(ends, now)}</span>
        {done ? <span className="gc-gs-done">Done ✓</span> : <DeadlineTag at={ends} now={now} still className="gc-gs-tag" />}
      </span>
      {/* The whole slice opens it; the open picture closes it */}
      <button
        type="button"
        id={`gc-gs-${event.id}`}
        className="gc-gs-hit"
        aria-expanded={open}
        aria-label={open ? `Close ${event.name}` : `${event.name}${done ? ', done' : `, ends in ${left}`}`}
        title={open ? 'Click the picture to close' : undefined}
        onClick={onToggle}
      />
      {/* Open: the picture whole, the details and buttons */}
      <div className="gc-gs-open">
        <div aria-hidden="true" className="gc-gs-art">
          {art.url ? (
            <>
              <img className="gc-gs-fill" src={art.url} alt="" referrerPolicy="no-referrer" />
              <img className="gc-gs-banner" src={art.url} alt="" referrerPolicy="no-referrer" />
            </>
          ) : (
            motif
          )}
        </div>
        <p className="gc-gs-head">
          <span aria-hidden="true" className="gc-gs-mark" />
          <span className="gc-gs-game">{SHORT[presetId] ?? game?.name ?? 'Event'}{server && ` · ${server} server`}</span>
          {credit && <span className="gc-gs-credit">Art · {credit}</span>}
        </p>
        <div className="gc-gs-info">
          <div className="min-w-0">
            <h3 className="gc-gs-title">{event.name}</h3>
            <p className="gc-gs-when">
              Ends {formatWhen(ends, now)}
              {!event.remind && ' · no reminder'}
            </p>
          </div>
          <p className="gc-gs-count">
            {done ? (
              <strong>Done ✓</strong>
            ) : (
              <>
                <small>Ends in</small>
                <strong>{left}</strong>
              </>
            )}
          </p>
          <div className="gc-gs-acts">
            {event.official_url && (
              <a href={event.official_url} target="_blank" rel="noreferrer" className={cx(buttonClass({ variant: 'link', size: 'sm' }), 'gc-gs-link')}>
                Event page <ExternalIcon size={13} />
              </a>
            )}
            <Button size="sm" variant="quiet" className="gc-gs-ghost" onClick={onEdit} aria-label={`Edit ${event.name}`}>
              Edit
            </Button>
            <Button size="sm" variant="secondary" className="gc-gs-main" onClick={() => onDone(!done)} aria-label={`${done ? 'Not done' : 'Mark done'}: ${event.name}`}>
              {done ? 'Not done' : 'Mark done'}
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}
