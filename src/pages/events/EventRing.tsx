import { useState, type CSSProperties, type KeyboardEvent } from 'react'
import { ChevronIcon } from '../../components/ui'
import { GameIcon } from '../../components/GameIcon'
import { RosterMotif } from '../../components/RosterMotif'
import { DeadlineTag } from '../../components/DeadlineTag'
import { SHORT } from '../../lib/doNext'
import type { GameEvent } from '../../lib/events'
import type { Game } from '../../lib/today'

// UX-15: "Now running" on Events: the events running now on a 3D ring, soonest to end at the front. A
// showcase to browse (unlike Today, where nothing may be hidden): the cards behind lean away and dim. Turn
// it with the arrows, the arrow keys, or by clicking a card; the front card opens the event's details.
// It never spins on its own; for reduced motion it turns without gliding.
const RADIUS = 430 // px: how far the cards stand from the ring's centre

export function EventRing({ events, games, icons, pictures, now, onOpen }: {
  events: GameEvent[]
  games: Game[]
  icons: Record<string, string | undefined>
  pictures: Record<string, string | undefined>
  now: Date
  onOpen: (event: GameEvent) => void
}) {
  const allRunning = events
    .filter((e) => !e.completed_at && (!e.starts_at || new Date(e.starts_at) <= now) && new Date(e.ends_at) > now)
    .sort((a, b) => new Date(a.ends_at).getTime() - new Date(b.ends_at).getTime())
  // The ring holds the 10 ending soonest; the heading counts them all (the timeline below lists every one)
  const running = allRunning.slice(0, 10)
  const [front, setFront] = useState(0)
  if (running.length < 3) return null // a ring needs a few cards; the path below shows them all anyway
  const n = running.length
  const at = ((front % n) + n) % n
  const turn = (by: number) => setFront((f) => f + by)
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowRight') { e.preventDefault(); turn(1) }
    if (e.key === 'ArrowLeft') { e.preventDefault(); turn(-1) }
  }

  return (
    <section aria-labelledby="now-running" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <h2 id="now-running" className="gc-label">
          Now running · {allRunning.length}
          {allRunning.length > n && <span className="ml-2 normal-case tracking-normal text-muted">· {n} ending soonest on the ring</span>}
        </h2>
        <div className="flex gap-1">
          <button type="button" className="gc-ring-arrow" onClick={() => turn(-1)} aria-label="Previous event"><span className="rotate-180"><ChevronIcon size={16} /></span></button>
          <button type="button" className="gc-ring-arrow" onClick={() => turn(1)} aria-label="Next event"><ChevronIcon size={16} /></button>
        </div>
      </div>
      <div className="gc-ring-stage" role="group" aria-roledescription="carousel" aria-label="Events running now" onKeyDown={onKey}>
        {running.map((e, i) => {
          // The card's angle on the ring relative to the front (-180..180), in turns of 360/n
          let steps = i - at
          if (steps > n / 2) steps -= n
          if (steps < -n / 2) steps += n
          const a = (steps * 2 * Math.PI) / n
          const depth = (Math.cos(a) + 1) / 2 // 1 at the front, 0 at the back
          const isFront = steps === 0
          const game = games.find((g) => g.id === e.game_id)
          const presetId = game?.preset_id ?? ''
          const picture = pictures[e.id]
          const style = {
            // Cards turn only partly with the ring, so the ones behind still face you (smaller, higher, dimmer, like
            // the back of a ring seen from slightly above)
            transform: `translateX(${Math.sin(a) * RADIUS}px) translateY(${(1 - depth) * -46}px) translateZ(${(Math.cos(a) - 1) * RADIUS * 0.9}px) rotateY(${Math.sin(a) * 34}deg)`,
            // Solid cards (no see-through), darker the further back they stand
            filter: `brightness(${0.35 + 0.65 * depth ** 1.2})`,
            zIndex: Math.round(depth * 100),
            '--gc': `var(--color-game-${presetId}, var(--color-accent))`,
          } as CSSProperties
          return (
            <button
              key={e.id}
              type="button"
              className="gc-ring-card"
              data-game={presetId}
              data-front={isFront ? '' : undefined}
              style={style}
              tabIndex={isFront ? 0 : -1}
              aria-label={isFront ? `Open ${e.name}` : `Turn to ${e.name}`}
              onClick={() => (isFront ? onOpen(e) : setFront((f) => f + steps))}
            >
              {picture ? <img src={picture} alt="" className="gc-ring-pic" referrerPolicy="no-referrer" /> : <RosterMotif game={presetId} />}
              <span className="gc-ring-info">
                <span className="flex items-center gap-1.5 text-xs text-muted">
                  <GameIcon presetId={presetId} url={icons[e.game_id]} size={14} />
                  {SHORT[presetId] ?? game?.name}
                </span>
                <span className="font-display text-base leading-tight font-semibold">{e.name}</span>
                <DeadlineTag at={new Date(e.ends_at)} now={now} prefix="Ends in" still />
              </span>
            </button>
          )
        })}
        <span aria-hidden="true" className="gc-ring-base" />
      </div>
    </section>
  )
}
