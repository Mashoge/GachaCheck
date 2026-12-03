import { useCallback, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'
import { messageOf } from '../lib/errors'
import {
  addEvent, addEvents, deleteEvent, eventsData, hideEvent, removeEventPicture, restoreEvent, setEventDone, setEventPicture,
  setShowWebEvents, updateEvent, type EventInput, type GameEvent,
} from '../lib/events'
import { useDataSaver } from '../lib/dataSaver'
import { useEventPictures } from '../lib/useEventPictures'
import { shownPictures } from '../lib/eventArt'
import { hiddenFromEvent, hiddenMatch, toHiddenEvents, type HiddenEvent } from '../lib/hiddenEvents'
import { formatWhen } from '../lib/time'
import { useTodayData, type Game } from '../lib/today'
import { SHORT_NAMES } from '../lib/useGames'
import EventImport from './EventImport'
import { useNow } from '../lib/useNow'
import { useShared } from '../lib/useShared'
import { Timeline } from './events/EventDisplay'
import { EventGallery } from './events/EventGallery'
import { galleryEvents } from '../lib/eventGallery'
import { EventDetails } from './events/EventDetails'
import { EventForm } from './events/EventForm'
import { GameIcon } from '../components/GameIcon'
import { Button, Card, ChevronIcon, Loading, Notice, PageTitle, Switch, IconTag, ToggleGroup, cx } from '../components/ui'
import { useGameIcons } from '../lib/useGameIcons'
import { useMedia } from '../lib/useMedia'

// EVT-14: wide enough for the details panel to sit beside the path; narrower screens get a sheet instead
const WIDE = '(min-width: 1024px)'
const ROOMY = '(min-width: 1280px)'
const FILTER_KEY = 'gachacheck.events.filter'
const shortName = (game: Game) => SHORT_NAMES[game.preset_id ?? ''] ?? game.name

const readFilter = () => {
  try {
    return localStorage.getItem(FILTER_KEY) ?? 'all'
  } catch {
    return 'all'
  }
}

export default function EventsPage() {
  const now = useNow()
  const { data, error: gamesError, loading } = useTodayData()
  const games = data?.games ?? []
  const icons = useGameIcons(games)

  // THM-10: the shared copy of the event lists (events.ts), so this page opens at once after the first visit
  const { data: bundle, error, setError, refresh: reload } = useShared(eventsData)
  const events = bundle?.events ?? null
  const showWeb = bundle?.showWeb ?? true
  const hiddenRows = bundle?.hidden ?? null // 'failed' = the rest of the page still works, only the hidden list is missing
  const [filter, setFilter] = useState(readFilter)
  const [form, setForm] = useState<{ mode: 'add' } | { mode: 'import' } | { mode: 'edit'; event: GameEvent } | null>(null)
  // EVT-14: the event whose details are open (its id, so the details follow the latest copy of it)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const wide = useMedia(WIDE)
  const roomy = useMedia(ROOMY)
  // UX-25: the event shown big in Now running (the first to end, until you pick another)
  const [featuredId, setFeaturedId] = useState<string | null>(null)
  const galleryRef = useRef<HTMLDivElement>(null)
  const [showHidden, setShowHidden] = useState(false)
  const [justHidden, setJustHidden] = useState<HiddenEvent | null>(null)
  const refresh = useCallback(() => reload().catch(() => {}), [reload])
  // EVT-11: your own event pictures (not loaded with Data saver); EVT-16: official art where you have none
  const saver = useDataSaver()
  const ownPictures = useEventPictures(events ?? [], !saver.on)
  const pictures = useMemo(() => shownPictures(events ?? [], ownPictures, !saver.on), [events, ownPictures, saver.on])
  // The event being edited, as it is now in the list (a picture just added shows its new state)
  const editingEvent = form?.mode === 'edit' ? ((events ?? []).find((e) => e.id === form.event.id) ?? form.event) : null

  const chooseFilter = (value: string) => {
    setFilter(value)
    try {
      localStorage.setItem(FILTER_KEY, value)
    } catch {
      // The choice just isn't remembered on this device
    }
  }

  // Run a change, then reload the list. Returns false if it failed (the form stays open).
  const run = async (change: () => Promise<void>) => {
    try {
      await change()
      await refresh()
      return true
    } catch (err) {
      setError(messageOf(err))
      return false
    }
  }

  const gameOf = (e: GameEvent) => games.find((g) => g.id === e.game_id)
  const activeFilter = filter !== 'all' && games.some((g) => g.id === filter) ? filter : 'all'
  const shownGames = activeFilter === 'all' ? games : games.filter((g) => g.id === activeFilter)

  // EVT-14: every event that hasn't ended, done or not, all on the path (done ones faded)
  const live = (events ?? []).filter((e) => new Date(e.ends_at) > now && (activeFilter === 'all' || e.game_id === activeFilter))
  // The details close by themselves if their event ends, is hidden or is filtered out
  const selected = selectedId ? (live.find((e) => e.id === selectedId) ?? null) : null
  const running = galleryEvents(live, now)
  const featured = running.find((e) => e.id === featuredId) ?? running[0] ?? null
  // A running event opens in Now running (its picture and details are there); one still to come opens its details
  const openEvent = (e: GameEvent) => {
    if (running.some((r) => r.id === e.id)) {
      setSelectedId(null)
      setFeaturedId(e.id)
      galleryRef.current?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'nearest' })
    } else {
      setSelectedId((id) => (id === e.id && wide ? null : e.id))
    }
  }

  const hidden = hiddenRows && hiddenRows !== 'failed' ? toHiddenEvents(hiddenRows, games, showWeb, now) : []
  const shownHidden = hidden.filter((e) => activeFilter === 'all' || e.game_id === activeFilter)

  // Every official event on the list, for spotting a new event that would be taken for a copy of a hidden one
  const visibleCatalog = (events ?? []).flatMap((e) =>
    e.origin === 'catalog' && e.catalog_event_id ? [{ catalogId: e.catalog_event_id, game_id: e.game_id, name: e.name, ends_at: e.ends_at }] : [],
  )
  const findHidden = (input: EventInput) => hiddenMatch(input, visibleCatalog, hidden)

  const restore = async (event: HiddenEvent) => {
    const ok = await run(() => restoreEvent(event))
    if (ok && justHidden?.key === event.key) setJustHidden(null)
    return ok
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <PageTitle>Events</PageTitle>
          <p className="text-sm text-muted">Each one counts down here, on Today and in your reminders.</p>
        </div>
        {games.length > 0 && !form && (
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => setForm({ mode: 'import' })}>
              Import list
            </Button>
            <Button variant="primary" onClick={() => setForm({ mode: 'add' })}>
              Add event
            </Button>
          </div>
        )}
      </div>

      {(error || gamesError) && <Notice tone="error" size="md">{error ?? gamesError}</Notice>}
      {(loading || events === null) && !error && !gamesError && <Loading />}
      {data && games.length === 0 && (
        <p className="text-muted">
          Add a game first. <Link to="/games" className="text-accent underline">Manage games</Link>
        </p>
      )}

      {form?.mode === 'import' && games.length > 0 && (
        <EventImport
          games={games}
          existing={events ?? []}
          defaultGameId={activeFilter !== 'all' ? activeFilter : games[0].id}
          now={now}
          onCancel={() => setForm(null)}
          onImport={async (inputs) => {
            const ok = await run(() => addEvents(inputs))
            if (ok) setForm(null)
            return ok
          }}
        />
      )}

      {form && form.mode !== 'import' && games.length > 0 && (
        <EventForm
          key={form.mode === 'edit' ? form.event.id : 'new'}
          games={games}
          editing={editingEvent}
          pictureUrl={editingEvent ? ownPictures[editingEvent.id] : undefined}
          onPicture={editingEvent ? (file) => run(() => (file ? setEventPicture(editingEvent, file) : removeEventPicture(editingEvent))) : undefined}
          defaultGameId={activeFilter !== 'all' ? activeFilter : games[0].id}
          now={now}
          onCancel={() => setForm(null)}
          onSave={async (input, keepOpen) => {
            const editing = form.mode === 'edit' ? form.event : null
            const ok = await run(() => (editing ? updateEvent(editing, input) : addEvent(input)))
            if (ok && !keepOpen) setForm(null)
            return ok
          }}
          onDelete={async (event) => {
            // Only events you typed in yourself are deleted; imported and official ones are hidden
            const manual = event.source === 'manual'
            if (!(await run(() => (manual ? deleteEvent(event) : hideEvent(event))))) return
            setForm(null)
            setJustHidden(manual ? null : hiddenFromEvent(event))
          }}
          findHidden={findHidden}
          onRestore={restore}
        />
      )}

      {/* Right after hiding: a way straight back. Kept until dismissed, so there is no timer to race. */}
      <div aria-live="polite">
        {justHidden && !form && (
          <Card padding="md" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <span className="min-w-0 flex-1">
              Hid “{justHidden.name}”. You can restore it later from “Show hidden” at the bottom of this page.
            </span>
            <Button variant="link" size="sm" onClick={() => void restore(justHidden)}>
              Undo
            </Button>
            <Button variant="quiet" size="sm" onClick={() => setJustHidden(null)}>
              Dismiss
            </Button>
          </Card>
        )}
      </div>

      {/* The game filter, and the web events switch. Web events are played in a browser, outside the game,
          so they can be switched off as a group; the switch covers every game, so whether it shows must not
          depend on the game filter. */}
      {(games.length > 1 || (events !== null && (!showWeb || events.some((e) => e.kind === 'web_event')))) && (
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
          {games.length > 1 ? (
            <ToggleGroup
              label="Show events for"
              shape="slant"
              value={activeFilter}
              onChange={chooseFilter}
              options={[{ id: 'all', label: 'All' }, ...games.map((g) => ({ id: g.id, label: shortName(g) }))]}
            />
          ) : <span />}
          {events !== null && (!showWeb || events.some((e) => e.kind === 'web_event')) && (
            <div className="flex items-center gap-3">
              <span aria-hidden="true" className="gc-label">Web events · all games</span>
              <Switch
                label="Show web events (all games)"
                on={showWeb}
                onChange={(next) => {
                  eventsData.change((b) => ({ ...b, showWeb: next }))
                  void run(() => setShowWebEvents(next))
                }}
              />
            </div>
          )}
        </div>
      )}

      {events !== null && data && games.length > 0 && (
        <>
          {live.length === 0 && (
            <p className="rounded-2xl border border-dashed border-line px-4 py-3 text-sm text-muted">
              No events to track{activeFilter === 'all' ? '' : ' for this game'}. Add one with the end date the game shows, and it will count down here, on Today
              and in your reminders.
            </p>
          )}

          <div ref={galleryRef} className="scroll-mt-6">
            <EventGallery
              events={running}
              games={games}
              pictures={pictures}
              now={now}
              wide={wide}
              roomy={roomy}
              selectedId={featured?.id ?? null}
              onSelect={setFeaturedId}
              onEdit={(e) => setForm({ mode: 'edit', event: e })}
              onDone={(e, done) => void run(() => setEventDone(e, done))}
            />
          </div>

          {/* EVT-14: the path is the page. Clicking an event opens its details: beside the path on a wide
              screen, as a sheet from the bottom on a narrower one. */}
          <div className={cx('gc-eventsbody', selected && wide && 'gc-eventsbody-split')}>
            <Timeline
              games={shownGames}
              events={live}
              icons={icons}
              pictures={pictures}
              now={now}
              selectedId={selected?.id}
              onOpen={openEvent}
            />
            {selected && (
              <EventDetails
                event={selected}
                game={gameOf(selected)}
                iconUrl={icons[selected.game_id]}
                pictureUrl={pictures[selected.id]}
                now={now}
                docked={wide}
                onClose={() => setSelectedId(null)}
                onEdit={() => {
                  setSelectedId(null)
                  setForm({ mode: 'edit', event: selected })
                }}
                onDone={(isDone) => void run(() => setEventDone(selected, isDone))}
              />
            )}
          </div>

          {shownHidden.length > 0 && (
            <div className="flex flex-col gap-3">
              <Button size="sm" className="self-start" onClick={() => setShowHidden(!showHidden)} aria-expanded={showHidden}>
                {showHidden ? 'Collapse' : 'Show'} hidden ({shownHidden.length})
                <span className={cx('transition-transform', showHidden && 'rotate-90')}><ChevronIcon size={14} /></span>
              </Button>
              {showHidden && (
                <>
                  <Card as="ul" padding="none" aria-label="Hidden events" className="overflow-hidden">
                    {shownHidden.map((h, i) => {
                      const game = games.find((g) => g.id === h.game_id)
                      return (
                        <li key={h.key} className={cx('flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3', i > 0 && 'border-t border-line')}>
                          <span className="flex min-w-0 flex-1 items-center gap-3">
                            <GameIcon presetId={game?.preset_id ?? null} url={icons[h.game_id]} size={24} />
                            <span className="flex min-w-0 flex-col">
                            <span className="text-sm font-medium">{h.name}</span>
                            <span className="text-xs text-muted">
                              {game ? shortName(game) : 'Unknown game'} · Ends {formatWhen(new Date(h.ends_at), now)}
                            </span>
                            </span>
                          </span>
                          <span className="flex items-center gap-1.5">
                            <IconTag icon={h.origin === 'catalog' ? 'official' : 'imported'} tone="rest" />
                            {h.kind === 'web_event' && <IconTag icon="web" tone="rest" />}
                          </span>
                          <Button size="sm" onClick={() => void restore(h)} aria-label={`Restore ${h.name}`}>
                            Restore
                          </Button>
                        </li>
                      )
                    })}
                  </Card>
                  <p className="text-xs text-muted">
                    Hidden events don't count down or send reminders. Restoring one brings back its done mark and note.
                  </p>
                </>
              )}
            </div>
          )}
          {hiddenRows === 'failed' && <Notice>Hidden events couldn't be loaded right now. The rest of the list is up to date.</Notice>}
        </>
      )}
    </div>
  )
}
