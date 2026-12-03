import { useRef, useState, type KeyboardEvent } from 'react'
import { Button, ChevronIcon, ExternalIcon, buttonClass, cx } from '../../components/ui'
import { DeadlineTag } from '../../components/DeadlineTag'
import { RosterMotif } from '../../components/RosterMotif'
import { formatDuration, formatWhen } from '../../lib/time'
import { clockDown, urgencyOf } from '../../lib/urgency'
import { galleryStart, serverName } from '../../lib/eventGallery'
import { SHORT } from '../../lib/doNext'
import type { GameEvent } from '../../lib/events'
import type { Game } from '../../lib/today'
import { artCredit } from '../../../supabase/functions/_shared/officialArt.ts'

// UX-25: "Now running" on Events, after the user's own sketch: one slanted block of slices, each event in
// its own game's colours. The selected slice shows the event's picture whole (never cropped: it sits in the
// largest rectangle that fits inside the slant, and a darkened, blurred copy of it fills the cut corners)
// with the details and buttons under it. The others show their name upright and their countdown.
// Wide screens: 4 or 5 slices in a row, the arrows (or ← →) move the selection and the row follows it.
// Phones and tablets: the selected event on top and the rest as slanted bands under it, all of them shown.
// Hover only lightens a slice; a click or tap selects it.

type Props = {
  events: GameEvent[] // galleryEvents(): running, to-do first
  games: Game[]
  pictures: Record<string, string | undefined>
  now: Date
  wide: boolean
  /** Room for 5 slices in a row rather than 4 */
  roomy: boolean
  selectedId: string | null
  onSelect: (id: string) => void
  onEdit: (event: GameEvent) => void
  onDone: (event: GameEvent, done: boolean) => void
}

export function EventGallery({ events, games, pictures, now, wide, roomy, selectedId, onSelect, onEdit, onDone }: Props) {
  const index = Math.max(0, events.findIndex((e) => e.id === selectedId))
  const size = roomy ? 5 : 4
  // The row moves only when the selection would leave it
  const [start, setStart] = useState(0)
  const shownStart = galleryStart(events.length, index, size, start)
  // Remember where the row now starts (React's pattern for state that follows other values, set while rendering)
  if (shownStart !== start) setStart(shownStart)
  const stage = useRef<HTMLDivElement>(null)

  if (events.length === 0) return null
  const selected = events[index]
  const move = (by: number) => {
    const next = Math.min(Math.max(index + by, 0), events.length - 1)
    if (next !== index) onSelect(events[next].id)
  }
  const onKey = (e: KeyboardEvent) => {
    const back = wide ? 'ArrowLeft' : 'ArrowUp'
    const forward = wide ? 'ArrowRight' : 'ArrowDown'
    if (e.key === back || e.key === forward) {
      e.preventDefault()
      move(e.key === forward ? 1 : -1)
      // Keep the keyboard on the gallery as the selection moves
      requestAnimationFrame(() => stage.current?.querySelector<HTMLElement>('[data-sel] .gc-gs-focus')?.focus())
    }
  }
  const gameOf = (e: GameEvent) => games.find((g) => g.id === e.game_id)
  const shown = wide ? events.slice(shownStart, shownStart + size) : events
  const open = events.filter((e) => !e.completed_at).length

  return (
    <section aria-labelledby="now-running" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <h2 id="now-running" className="gc-label">
          Now running · {open}
          <span className="ml-2 normal-case tracking-normal text-muted">ending soonest first</span>
        </h2>
        {wide && events.length > size && (
          <div className="flex gap-1">
            <button type="button" className="gc-ring-arrow" onClick={() => move(-1)} disabled={index === 0} aria-label="Previous event">
              <span className="rotate-180"><ChevronIcon size={16} /></span>
            </button>
            <button type="button" className="gc-ring-arrow" onClick={() => move(1)} disabled={index === events.length - 1} aria-label="Next event">
              <ChevronIcon size={16} />
            </button>
          </div>
        )}
      </div>
      <div
        ref={stage}
        className="gc-gal"
        data-wide={wide ? '' : undefined}
        role="group"
        aria-roledescription="carousel"
        aria-label="Events running now"
        onKeyDown={onKey}
      >
        {shown.map((e) =>
          e.id === selected.id ? (
            <Selected
              key={e.id}
              event={e}
              game={gameOf(e)}
              picture={pictures[e.id]}
              now={now}
              onEdit={() => onEdit(e)}
              onDone={(done) => onDone(e, done)}
            />
          ) : (
            <Slice key={e.id} event={e} game={gameOf(e)} picture={pictures[e.id]} now={now} onSelect={() => onSelect(e.id)} />
          ),
        )}
      </div>
    </section>
  )
}

/** A picture, or the game's own motif when there is none (or it fails to load). */
function useArt(url: string | undefined) {
  const [broken, setBroken] = useState<string | null>(null)
  return { url: url && url !== broken ? url : undefined, fail: () => setBroken(url ?? null) }
}

function Slice({ event, game, picture, now, onSelect }: {
  event: GameEvent
  game: Game | undefined
  picture: string | undefined
  now: Date
  onSelect: () => void
}) {
  const art = useArt(picture)
  const presetId = game?.preset_id ?? ''
  const done = !!event.completed_at
  return (
    <button
      type="button"
      className="gc-gs"
      data-game={presetId}
      data-done={done ? '' : undefined}
      tabIndex={-1}
      onClick={onSelect}
      aria-label={`Show ${event.name}${done ? ', done' : ''}`}
    >
      <span aria-hidden="true" className="gc-gs-back">
        {art.url ? <img src={art.url} alt="" referrerPolicy="no-referrer" onError={art.fail} /> : <RosterMotif game={presetId} />}
      </span>
      <span aria-hidden="true" className="gc-gs-mark" />
      <span className="gc-gs-label">
        <span className="gc-gs-name">{event.name}</span>
        {done ? <span className="gc-gs-done">Done ✓</span> : <DeadlineTag at={new Date(event.ends_at)} now={now} still className="gc-gs-tag" />}
      </span>
    </button>
  )
}

function Selected({ event, game, picture, now, onEdit, onDone }: {
  event: GameEvent
  game: Game | undefined
  picture: string | undefined
  now: Date
  onEdit: () => void
  onDone: (done: boolean) => void
}) {
  const art = useArt(picture)
  const presetId = game?.preset_id ?? ''
  const done = !!event.completed_at
  const credit = art.url && art.url === event.image_url ? artCredit(art.url) : null
  const server = serverName(presetId, game?.server)
  const ms = new Date(event.ends_at).getTime() - now.getTime()
  const left = urgencyOf(ms) === 'last' ? clockDown(ms) : formatDuration(ms)
  return (
    <div className="gc-gs" data-sel="" data-game={presetId} data-done={done ? '' : undefined}>
      <div aria-hidden="true" className="gc-gs-art">
        {art.url ? (
          <>
            <img className="gc-gs-fill" src={art.url} alt="" referrerPolicy="no-referrer" />
            <img className="gc-gs-banner" src={art.url} alt="" referrerPolicy="no-referrer" onError={art.fail} />
          </>
        ) : (
          <RosterMotif game={presetId} />
        )}
      </div>
      <p className="gc-gs-head">
        <span aria-hidden="true" className="gc-gs-mark" />
        <span className="gc-gs-game">{SHORT[presetId] ?? game?.name ?? 'Event'}{server && ` · ${server} server`}</span>
        {credit && <span className="gc-gs-credit">Art · {credit}</span>}
      </p>
      <div className="gc-gs-info">
        <div className="min-w-0">
          {/* Focus lands here when the selection moves by keyboard */}
          <h3 tabIndex={0} className="gc-gs-focus gc-gs-title">{event.name}</h3>
          <p className="gc-gs-when">
            Ends {formatWhen(new Date(event.ends_at), now)}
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
  )
}
