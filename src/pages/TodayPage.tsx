import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import SpendPrompt from '../components/SpendPrompt'
import { MeterQuick } from '../components/MeterQuick'
import { DEFAULT_SPENDS, spendButtons } from '../data/presets'
import { Button, CheckIcon, Loading, Notice, PageTitle, RestIcon, TagLegend } from '../components/ui'
import { buildToday, clockOf, dailiesLeft, useTodayData } from '../lib/today'
import { dailyPeriod, formatClock } from '../lib/time'
import { useBulkUndo } from '../components/bulkUndo/useBulkUndo'
import { useNow } from '../lib/useNow'
import { TodayCard } from '../components/TodayCard'
import { WeekEnds } from '../components/WeekEnds'
import { WeekRecap } from '../components/WeekRecap'
import { ComingUp } from '../components/ComingUp'
import { doNextItems, weekEndGroups } from '../lib/doNext'
import { pulseTarget } from '../lib/urgency'
import { PulseContext } from '../lib/pulse'
import { useGameFonts } from '../lib/gameFonts'
import { useCharacterImages } from '../lib/useCharacterImages'
import { useMedia } from '../lib/useMedia'
import { useDataSaver } from '../lib/dataSaver'
import { useGameIcons } from '../lib/useGameIcons'
import { useEvenRows } from '../lib/useEvenRows'
import { rightNow } from '../lib/rightNow'
import { RightNowLine } from '../components/RightNowLine'
import { DoNext } from '../components/DoNext'
import { GamePicker } from '../components/GamePicker'
import { SessionPrompt } from '../components/SessionPrompt'
import { useSessions } from '../lib/useSessions'
import { offPattern, sessionToAsk } from '../lib/sessions'
import { clockLabel, learnRoutine, MIN_ROUTINE_DAYS, minutesOfDay } from '../lib/routine'

// STA-7: how long a spend from a Today card can be undone
const UNDO_MS = 8000

export default function TodayPage() {
  const { data, error, loading, addCompletion, removeCompletions, setMeterValue, setSkipped } = useTodayData()
  const now = useNow()
  const today = data ? buildToday(data, now) : null
  // LTR-8: your own pictures for the roster cards. Only where a card can be hovered (phones only see them
  // for a moment while pressing) and never with Data saver (THM-7), so those devices download nothing.
  const canHover = useMedia('(hover: hover) and (pointer: fine)')
  const dataSaver = useDataSaver()
  const { images: characterImages } = useCharacterImages(canHover && !dataSaver.on)
  // LTR-8: your game icons (tiny, and they identify the game, so shown everywhere, Data saver included)
  const icons = useGameIcons(data?.games ?? [])
  // THM-8: each game's own numerals when its card wakes; only where cards can be hovered, never with Data saver
  useGameFonts(canHover && !dataSaver.on)

  // Bulk undo state lives above the route switch, so it survives navigation between tabs.
  const { batches, begin, complete, dismiss, dismissPrompt } = useBulkUndo()

  // STA-7: spend or set a meter from its card. `setting` is the card whose Set box is open; `spent` is what
  // each card just spent (and its value before), while it can still be undone.
  const [setting, setSetting] = useState<string | null>(null)
  const [spent, setSpent] = useState<Record<string, { amount: number; before: number; at: number }>>({})
  const undoTimers = useRef(new Map<string, number>())
  const spendCount = useRef(0) // tells one spend from the next, so an old timer can't clear a newer one
  useEffect(() => {
    const timers = undoTimers.current
    return () => timers.forEach((t) => window.clearTimeout(t))
  }, [])
  const forget = (cardId: string, at?: number) => {
    window.clearTimeout(undoTimers.current.get(cardId))
    setSpent((s) => {
      if (!s[cardId] || (at !== undefined && s[cardId].at !== at)) return s
      const rest = { ...s }
      delete rest[cardId]
      return rest
    })
  }
  const spend = (cardId: string, amount: number) => {
    const game = data?.games.find((g) => g.id === cardId)
    const meter = today?.cards.find((c) => c.id === cardId)?.meter
    if (!game || !meter) return
    void setMeterValue(game, meter.id, Math.max(0, meter.value - amount))
    const at = ++spendCount.current
    window.clearTimeout(undoTimers.current.get(cardId))
    setSpent((s) => ({ ...s, [cardId]: { amount, before: meter.value, at } }))
    undoTimers.current.set(cardId, window.setTimeout(() => forget(cardId, at), UNDO_MS))
  }
  const undoSpend = (cardId: string) => {
    const game = data?.games.find((g) => g.id === cardId)
    const meter = today?.cards.find((c) => c.id === cardId)?.meter
    const last = spent[cardId]
    if (!game || !meter || !last) return
    void setMeterValue(game, meter.id, last.before)
    forget(cardId)
  }

  const tickAll = async (gameId: string, meterId: string | null) => {
    const game = data?.games.find((g) => g.id === gameId)
    if (!game || !data) return
    const tasks = dailiesLeft(game, data, now)
    if (tasks.length === 0) return
    const operationId = begin(gameId, tasks.length, meterId)
    const start = dailyPeriod(clockOf(game), now).start // these are all plain dailies
    const results = await Promise.all(tasks.map(async (task) => ({
      taskId: task.id,
      completionId: await addCompletion(task.id, start),
    })))
    complete(gameId, operationId, results.filter((entry): entry is { taskId: string; completionId: string } => !!entry.completionId))
  }

  const undoAll = async (gameId: string) => {
    const batch = batches[gameId]
    if (!batch || batch.status !== 'ready') return
    const results = await Promise.all(batch.entries.map((entry) => removeCompletions(entry.taskId, [entry.completionId])))
    if (results.every(Boolean)) dismiss(gameId, batch.operationId)

  }

  // Cards side by side keep their rows in line even when a game's name wraps (THM-12)
  const cardGrid = useRef<HTMLDivElement>(null)
  useEvenRows(cardGrid, '[data-name-row]', today?.cards.length ?? 0)

  const progress = today?.dailyProgress
  const headline = today ? rightNow(today.cards, today.attention, now) : null

  // G2-12: ask what I did in my last session, once it's over, and note a game I'd usually have started by now
  const meterIds = (data?.games ?? []).flatMap((g) => g.stamina_meters.map((m) => m.id))
  const { sessions, log, save: saveSession, error: sessionError } = useSessions(meterIds, true)
  const minute = Math.floor(now.getTime() / 60_000)
  const askSession = useMemo(() => {
    if (!data || !sessions) return null
    return sessionToAsk(data.games.map((g) => ({
      gameId: g.id, presetId: g.preset_id, name: g.name,
      ticks: g.tasks.flatMap((t) => (data.completions.get(t.id) ?? []).map((c) => new Date(c.at))),
      log: log.filter((r) => g.stamina_meters.some((m) => m.id === r.meter_id)),
    })), sessions, new Date(minute * 60_000))
  }, [data, sessions, log, minute])
  const hour = Math.floor(minute / 60)
  const routines = useMemo(() => (data ? data.games.map((g) => ({ g, r: learnRoutine(g.tasks, data.completions, clockOf(g), new Date(hour * 3_600_000)) })) : []), [data, hour])
  const usualNote = today && data ? offPattern(routines.map(({ g, r }) => {
    const card = today.cards.find((c) => c.id === g.id)
    const dayStart = dailyPeriod(clockOf(g), now).start.getTime()
    return {
      name: g.name,
      usualStart: r.days >= MIN_ROUTINE_DAYS && r.steps.length >= 2 ? r.steps[0].minutes : null,
      tickedToday: g.tasks.some((t) => (data.completions.get(t.id) ?? []).some((c) => Date.parse(c.at) >= dayStart)),
      resting: card?.skipped ?? false,
      dailiesLeft: card ? card.dailyTotal - card.dailyDone : 0,
    }
  }), minutesOfDay(now)) : null

  // From the PC helper's "Played WuWa?" notification: /?set=wuwa opens that game's Set box once the data is in
  // (the box focuses itself, which scrolls it into view); the link is then tidied away
  const [params, setParams] = useSearchParams()
  const setFor = params.get('set')
  const [handledSet, setHandledSet] = useState<string | null>(null)
  if (setFor && today && handledSet !== setFor) {
    setHandledSet(setFor)
    const card = today.cards.find((c) => c.presetId === setFor && c.meter)
    if (card) setSetting(card.id)
  }
  useEffect(() => {
    if (!setFor || handledSet !== setFor) return
    setParams((p) => { p.delete('set'); return p }, { replace: true })
  }, [setFor, handledSet, setParams])
  const presetIcons = Object.fromEntries((data?.games ?? []).map((g) => [g.preset_id ?? g.id, icons[g.id]]))
  // UX-4: Coming up and Week ends sit beside Do next on a wide screen, when either has something to show
  const weekEnds = data ? weekEndGroups(data, now) : []
  // UX-9: the soonest daily reset among games not resting (what the done message points to)
  const awakeCards = today?.cards.filter((c) => !c.skipped) ?? []
  const nextResetAt = awakeCards.length > 0 ? new Date(Math.min(...awakeCards.map((c) => c.resetAt.getTime()))) : null
  const side = (headline?.comingUp.length ?? 0) > 0 || weekEnds.length > 0
  // UX-5: the one deadline on the page that pulses: the closest, in its last hour
  const pulseAt = data
    ? pulseTarget([...doNextItems(data, now, 'everything').map((i) => i.dueAt), ...(headline?.comingUp.map((c) => c.at) ?? []), ...weekEnds.map((g) => g.dueAt)], now)
    : null

  // ACC-1: with no games, Today asks which games you play. It stays after the first Add (each added card
  // links to its game's page) until "Go to Today".
  const [picking, setPicking] = useState(false)
  if (data && data.games.length === 0 && !picking) setPicking(true)
  const showPicker = !!data && picking

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <PageTitle>Today</PageTitle>
          <span className="text-sm text-muted">
            {now.toLocaleDateString([], { weekday: 'long' })} · {formatClock(now)}
          </span>
        </div>
        {headline && !showPicker && <RightNowLine state={headline} />}
        {usualNote && !showPicker && (
          <p className="gc-usual-note text-sm text-muted">
            No {usualNote.name} yet today. You usually start around {clockLabel(usualNote.usualStart)}.
          </p>
        )}
      </header>

      {/* UX-4: one home for each thing. Daily progress lives in Do next's header; reset times in its rows */}
      {showPicker && data && (
        <GamePicker addedIds={new Set(data.games.map((g) => g.preset_id ?? g.id))} onDone={() => setPicking(false)} />
      )}

      {data && !showPicker && (
        <PulseContext.Provider value={pulseAt}>
        <div className={`grid items-start gap-x-6 gap-y-6 ${side ? 'lg:grid-cols-[minmax(0,1fr)_360px]' : ''}`}>
          {/* UX-13: the left column is what you do; the right column is what's coming (Coming up, and Week
              ends on the last day of the week) */}
          <div className="flex min-w-0 flex-col gap-6">
            {askSession && (
              <SessionPrompt
                key={`${askSession.gameId}:${askSession.start.getTime()}`}
                session={askSession}
                icon={icons[askSession.gameId]}
                onAnswer={(s) => void saveSession(s)}
                error={sessionError}
              />
            )}
            <DoNext
              data={data}
              now={now}
              icons={icons}
              done={progress?.done ?? 0}
              total={progress?.total ?? 0}
              nextResetAt={nextResetAt}
              weekliesLeft={weekEnds.length > 0}
              onTick={(item) => addCompletion(item.task.id, item.periodStart)}
              onUntick={(taskId, ids) => void removeCompletions(taskId, ids)}
            />
          </div>
          {side && (
            <div className="flex min-w-0 flex-col gap-6">
              {headline && <ComingUp state={headline} now={now} icons={presetIcons} />}
              <WeekEnds
                data={data}
                now={now}
                icons={icons}
                onTick={(item) => addCompletion(item.task.id, item.periodStart)}
                onUntick={(taskId, ids) => void removeCompletions(taskId, ids)}
              />
            </div>
          )}
        </div>
        </PulseContext.Provider>
      )}

      {loading && <Loading>Loading your games…</Loading>}
      {error && <Notice tone="error" size="md">{error}</Notice>}

      {today && !showPicker && (
        <div className="flex flex-col gap-6">
          {/* TOD-10: Needs attention is gone: Right now, Do next and Week ends say the same, higher up */}
          <section aria-labelledby="g-h" className="flex flex-col gap-2.5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <h2 id="g-h" className="gc-label">Your games</h2>
              {/* THM-12: the key to the stamina tag's icon */}
              {today.cards.some((c) => c.meter && !c.skipped) && <TagLegend icons={['full']} />}
            </div>
            {today.cards.length === 0 && (
              <p className="text-muted">
                No games yet. <Link to="/games" className="inline-flex min-h-11 items-center text-accent underline">Add one</Link>.
              </p>
            )}
            <div ref={cardGrid} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {today.cards.map((card) => {
                const left = card.dailyTotal - card.dailyDone
                const game = data?.games.find((g) => g.id === card.id)
                const toTick = game && data ? dailiesLeft(game, data, now).length : 0
                const mine = batches[card.id] ?? null
                const saving = mine?.status === 'saving'
                // Quick actions sit in the card's footer, outside the link: tapping around them never opens
                // the game. "All dailies done" ticks the rest; "Skip today" rests the game until its reset (TOD-7).
                const footer = mine ? (
                  <Button variant="link" size="sm" onClick={() => void undoAll(card.id)} disabled={saving}>
                    {saving ? 'Saving…' : `Undo (${mine.entries.length})`}
                  </Button>
                ) : card.skipped ? (
                  <>
                    <span className="text-xs text-muted">Resting until reset · no reminders</span>
                    {game && (
                      <Button size="sm" className="gc-main ml-auto" onClick={() => void setSkipped(game, false)} aria-label={`Undo skip for ${card.name}`}>
                        Undo skip
                      </Button>
                    )}
                  </>
                ) : (
                  <>
                    {toTick > 1 ? (
                      <Button size="sm" className="gc-main" onClick={() => void tickAll(card.id, card.meter?.id ?? null)}>
                        <CheckIcon size={14} />
                        All {toTick} dailies done
                      </Button>
                    ) : left === 0 && card.dailyTotal > 0 ? (
                      <span className="flex items-center gap-1.5 text-sm text-muted"><CheckIcon size={14} />All dailies done</span>
                    ) : null}
                    {game && left > 0 && (
                      <Button variant="quiet" size="sm" icon className="ml-auto" onClick={() => void setSkipped(game, true)} aria-label={`Rest ${card.name} today`} title="Rest today: no reminders until the reset">
                        <RestIcon size={16} />
                      </Button>
                    )}
                  </>
                )
                const after = mine?.promptVisible && card.meter ? (
                  <SpendPrompt
                    meter={card.meter}
                    onSave={(v) => {
                      if (game) void setMeterValue(game, card.meter!.id, v)
                      dismissPrompt(card.id, mine.operationId)
                    }}
                    onSkip={() => dismissPrompt(card.id, mine.operationId)}
                  />
                ) : setting === card.id && card.meter ? (
                  // STA-7: "Set": what the game shows now, filled in with the current number
                  <SpendPrompt
                    meter={card.meter}
                    initial={card.meter.value}
                    skipLabel="Cancel"
                    onSave={(v) => {
                      if (game) void setMeterValue(game, card.meter!.id, v)
                      forget(card.id)
                      setSetting(null)
                    }}
                    onSkip={() => setSetting(null)}
                  />
                ) : null
                const row = game?.stamina_meters.find((x) => x.id === card.meter?.id)
                const meterActions = card.meter ? (
                  <MeterQuick
                    meter={card.meter}
                    spends={row ? spendButtons(row) : DEFAULT_SPENDS}
                    now={now}
                    undo={spent[card.id]?.amount ?? null}
                    onSpend={(n) => spend(card.id, n)}
                    onSet={() => setSetting(card.id)}
                    onUndo={() => undoSpend(card.id)}
                  />
                ) : null
                return (
                  <TodayCard
                    key={card.id}
                    card={card}
                    now={now}
                    iconUrl={icons[card.id]}
                    images={characterImages[card.id] ?? []}
                    footer={footer}
                    after={after}
                    meterActions={meterActions}
                  />
                )
              })}
            </div>
          </section>

          {/* G2-4: last week's recap, for three days after the weekly reset */}
          {data && <WeekRecap data={data} now={now} icons={icons} />}
        </div>
      )}
    </div>
  )
}
