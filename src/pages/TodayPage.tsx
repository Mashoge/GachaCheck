import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import SpendPrompt from '../components/SpendPrompt'
import { MeterQuick } from '../components/MeterQuick'
import { DEFAULT_SPENDS, spendButtons } from '../data/presets'
import { Button, Card, CheckIcon, Loading, Notice, PageTitle, RestIcon, TagLegend } from '../components/ui'
import { buildToday, clockOf, dailiesLeft, leftByReset, useTodayData } from '../lib/today'
import { dailyPeriod, formatClock, formatDuration } from '../lib/time'
import { useBulkUndo } from '../components/bulkUndo/useBulkUndo'
import { useNow } from '../lib/useNow'
import { TodayCard } from '../components/TodayCard'
import { useGameFonts } from '../lib/gameFonts'
import { useCharacterImages } from '../lib/useCharacterImages'
import { useMedia } from '../lib/useMedia'
import { useDataSaver } from '../lib/dataSaver'
import { useGameIcons } from '../lib/useGameIcons'
import { useEvenRows } from '../lib/useEvenRows'
import { rightNow } from '../lib/rightNow'
import { RightNowLine } from '../components/RightNowLine'
import { DoNext } from '../components/DoNext'

// Small colour cue per game; the only game-specific colour in the neutral look.
const DOT: Record<string, string> = { genshin: 'bg-game-genshin', wuwa: 'bg-game-wuwa', nte: 'bg-game-nte' }
const dot = (presetId: string) => DOT[presetId] ?? 'bg-muted'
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
  const leftOverall = progress ? progress.total - progress.done : 0
  // What's left, split by when it resets: games can reset at different hours (NTE an hour after
  // Genshin and WuWa in Asia), so one "next reset" would only be true for some of them
  const resets = today ? leftByReset(today.cards) : []
  const until = (at: Date) => formatDuration(at.getTime() - now.getTime())
  const leftLabel = leftOverall === 0
    ? 'All done today'
    : resets.length <= 1
      ? `${leftOverall} left${resets[0] ? ` · reset in ${until(resets[0].at)}` : ''}`
      : resets.map((r, i) => `${r.left}${i === 0 ? ' left' : ''} in ${until(r.at)}`).join(' · ')

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <PageTitle>Today</PageTitle>
          <span className="text-sm text-muted">
            {now.toLocaleDateString([], { weekday: 'long' })} · {formatClock(now)}
          </span>
        </div>
        {headline && <RightNowLine state={headline} />}
        {data && (
          <DoNext
            data={data}
            now={now}
            icons={icons}
            done={progress?.done ?? 0}
            total={progress?.total ?? 0}
            onTick={(item) => addCompletion(item.task.id, item.periodStart)}
            onUntick={(taskId, ids) => void removeCompletions(taskId, ids)}
          />
        )}
        {progress && progress.total > 0 && (
          <section aria-labelledby="overall-daily-progress" className="flex flex-col gap-1">
            <h2 id="overall-daily-progress" className="gc-label">Daily progress</h2>
            <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
              <span className="font-display text-3xl leading-none font-bold tabular-nums">
                {progress.done}
                <span className="ml-1.5 font-sans text-sm font-semibold text-muted">of {progress.total} done</span>
              </span>
              <span className="gc-tag">{leftLabel}</span>
            </div>
            <div
              role="progressbar"
              aria-label="Daily progress across all games"
              aria-valuemin={0}
              aria-valuemax={progress.total}
              aria-valuenow={progress.done}
              aria-valuetext={`${progress.done} of ${progress.total} daily tasks done`}
              className="gc-slant-bar mt-2"
            >
              <i aria-hidden="true" style={{ width: `${Math.round((progress.done / progress.total) * 100)}%` }} />
            </div>
          </section>
        )}
      </header>

      {loading && <Loading>Loading your games…</Loading>}
      {error && <Notice tone="error" size="md">{error}</Notice>}

      {today && (
        <div className="flex flex-col gap-6">
          {/* Your games come first on wider screens; on a phone the short attention list comes first */}
          <section aria-labelledby="g-h" className="flex flex-col gap-2.5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <h2 id="g-h" className="text-base font-semibold">Your games</h2>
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

          <section aria-labelledby="na-h" className="flex flex-col gap-2.5 max-md:order-first">
            <div className="flex items-baseline justify-between">
              <h2 id="na-h" className="text-base font-semibold">Needs attention</h2>
              <span className="text-xs text-muted">Next 24 hours</span>
            </div>
            {today.attention.length === 0 ? (
              <Card as="p" padding="md" className="text-sm text-muted">
                Nothing urgent. You're all caught up.
              </Card>
            ) : (
              <Card as="ul" padding="none" className="overflow-hidden">
                {today.attention.map((item, i) => {
                  const ms = item.at.getTime() - now.getTime()
                  return (
                    <li key={item.key} className={i > 0 ? 'border-t border-line' : ''}>
                      <Link to={`/game/${item.presetId}`} className="flex min-h-13 items-center gap-3 px-4 py-2 hover:bg-raised">
                        <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${dot(item.presetId)}`} />
                        <span className="flex min-w-0 flex-1 flex-col md:flex-row md:items-center md:gap-4">
                          <span className="text-sm font-medium">{item.title}</span>
                          <span className="text-xs text-muted md:ml-auto md:w-48 md:text-sm">{item.gameName}</span>
                        </span>
                        <span className="shrink-0 md:w-24 md:text-right">
                          <span className="gc-tag" data-tone={item.urgent || ms <= 0 ? 'urgent' : undefined}>{formatDuration(ms)}</span>
                        </span>
                      </Link>
                    </li>
                  )
                })}
              </Card>
            )}
          </section>
        </div>
      )}
    </div>
  )
}
