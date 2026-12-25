import { useState } from 'react'
import type { GameStory } from '../../data/story'
import { STORY_PANEL_ID, type GameStoryState } from './useGameStory'
import { amountChars, explorationSummary, formatAmount, matchExploration, nextStep, parseAmount, partKey, ratioOf, storyFromHoyolab, trackFor, type Amount, type StoryRow, type TrackNode } from '../../lib/story'
import { formatDuration, formatWhen } from '../../lib/time'
import type { EventRow } from '../../lib/today'
import { Button, cx } from '../../components/ui'
import { Panel } from './GameParts'

/**
 * STO-2: your place in the story next to the reset times in the page header ("Story Act V"), so it's seen
 * without scrolling. A tap brings the panel into view. Before you've answered the invite it says "Set up",
 * so the invite can be found too.
 */
export function StoryJump({ state }: { state: GameStoryState }) {
  const { story, row } = state
  // Still loading, or "Not for this game": nothing. Never answered: "Set up", which leads to the invite.
  if (!story || row === undefined || row?.status === 'off') return null
  const track = row ? trackFor(story, row.step_key) : null
  const now = track?.now ?? null
  const newer = row && track?.caughtUp ? storyFromHoyolab(story, row.step_key, row.hoyolab).unknown : null
  const value = !track ? 'Set up' : newer ? 'New act' : track.caughtUp ? 'Caught up' : !now ? 'Not started' : now.minor ? 'Segue' : `${story.stepWord} ${now.label}`
  const go = () => {
    const el = document.getElementById(STORY_PANEL_ID)
    if (!el) return
    const calm = document.documentElement.hasAttribute('data-saver') || window.matchMedia('(prefers-reduced-motion: reduce)').matches
    el.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' })
    el.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true })
  }
  return (
    <button type="button" onClick={go} className="gc-story-jump flex items-baseline gap-2" title={now ? `Now: ${now.name}` : undefined}>
      <span className="gc-label">Story</span>
      <span className="gc-stat-num font-display text-base font-semibold">{value}</span>
    </button>
  )
}

/**
 * STO-1: where you are in the game's story, and how much you've explored. It asks once (the invite);
 * "Not for this game" hides it. One tap moves you to the next step; "Change" lets you pick any step and
 * type the exploration numbers, which only you know: none of the games share them.
 */
export default function StoryPanel({ state, presetId, events, now }: { state: GameStoryState; presetId: string; events: EventRow[]; now: Date }) {
  const { story, row, save } = state
  const [editing, setEditing] = useState(false)
  const error = state.error

  if (!story || row === undefined) return null

  if (row?.status === 'off') {
    return (
      <p className="flex items-center justify-end gap-2 text-xs text-muted">
        Story hidden for this game
        <Button size="sm" variant="link" onClick={() => save({ ...row, status: 'on' })}>Show</Button>
      </p>
    )
  }

  if (!row) {
    return (
      <Panel label="Story" id={STORY_PANEL_ID}>
        <div className="flex flex-col gap-3 py-4">
          <p className="text-sm">Keep your place in the story and how much of each {presetId === 'nte' ? 'index' : 'region'} you've explored?</p>
          <p className="text-xs text-muted">Pick where you are once. After that it's one tap each time you finish an act.</p>
          {error && <p className="text-xs text-urgent">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" className="gc-btn" onClick={() => { save({ status: 'on', step_key: null, exploration: {} }); setEditing(true) }}>
              Pick where I am
            </Button>
            <Button size="sm" variant="quiet" onClick={() => save({ status: 'off', step_key: null, exploration: {} })}>Not for this game</Button>
          </div>
        </div>
      </Panel>
    )
  }

  const track = trackFor(story, row.step_key)
  // G2-15: an act HoYoLAB shows you on that isn't in this list yet (a new version): shown as "Now" once
  // you're caught up, so the panel keeps up before the list does
  const newer = storyFromHoyolab(story, row.step_key, row.hoyolab).unknown
  const ahead = track.caughtUp && newer
  const storyAt = row.hoyolab?.story_at ? new Date(row.hoyolab.story_at) : null
  const bonus = story.bonus && track.now && story.bonus.steps.includes(track.now.key)
    ? events.find((e) => story.bonus!.event.test(e.name))
    : undefined

  return (
    <Panel
      label="Story"
      id={STORY_PANEL_ID}
      className="gc-story"
      aside={
        <>
          <span className="hidden text-xs text-muted sm:inline">{track.chapter.title}</span>
          <Button size="sm" variant="quiet" aria-pressed={editing} onClick={() => setEditing(!editing)}>{editing ? 'Done' : 'Change'}</Button>
        </>
      }
    >
      <div className="py-4">
        <ol className="gc-story-track" aria-label={track.chapter.title} data-editing={editing || undefined}>
          {track.nodes.map((n) => (
            <StoryNode key={n.key} node={n} editing={editing} onPick={(key) => save({ ...row, step_key: key })} />
          ))}
          {/* A newest chapter with only a few acts so far: the rest of the line leads to what's still to come */}
          {track.chapter === story.chapters[story.chapters.length - 1] && track.nodes.length < 4 && (
            <li className="gc-story-later" aria-hidden="true">
              <span className="gc-story-dot" />
              <span className="gc-story-num">Later</span>
            </li>
          )}
        </ol>

        <div className="mt-4 flex items-end justify-between gap-3">
          <div className="min-w-0">
            <p className="gc-label">{ahead ? 'Now' : track.caughtUp ? 'Caught up' : track.notStarted ? 'Not started' : 'Now'}</p>
            <p className="gc-story-name font-display text-lg font-semibold leading-snug">
              {ahead ? newer.title : track.now?.name ?? (track.caughtUp ? 'New acts will appear here' : 'Still on earlier chapters')}
            </p>
            {ahead && newer.num && <p className="gc-story-meta mt-0.5 text-xs">{newer.num}, new in this version</p>}
            {bonus && (
              <p className="gc-story-meta mt-0.5 text-xs" title={`Ends ${formatWhen(new Date(bonus.ends_at), now)}`}>
                Bonus rewards end in {formatDuration(new Date(bonus.ends_at).getTime() - now.getTime())}
              </p>
            )}
            {storyAt && !editing && (
              <p className="mt-1 text-xs text-muted" title={formatWhen(storyAt, now)}>
                Kept up from HoYoLAB, {formatDuration(Math.max(60_000, now.getTime() - storyAt.getTime()))} ago
              </p>
            )}
            {editing && <p className="mt-1 text-xs text-muted">Tap the step you're on now.</p>}
          </div>
          {!track.caughtUp && !editing && (
            <Button size="sm" className="gc-btn shrink-0" onClick={() => save({ ...row, step_key: nextStep(story, row.step_key) })}>
              {track.notStarted ? 'Started it' : 'Finished it'}
            </Button>
          )}
          {editing && !track.notStarted && (
            <Button size="sm" variant="quiet" className="shrink-0" onClick={() => save({ ...row, step_key: null })}>Not started yet</Button>
          )}
        </div>
        {error && <p className="mt-2 text-xs text-urgent">{error}</p>}
      </div>

      <Explore story={story} row={row} editing={editing} now={now} onSave={(exploration) => save({ ...row, exploration })} />
      <p className="sr-only" aria-live="polite">{track.now ? `Now: ${track.now.name}` : ''}</p>
    </Panel>
  )
}

function StoryNode({ node, editing, onPick }: { node: TrackNode; editing: boolean; onPick: (key: string) => void }) {
  const title = node.steps.map((s) => s.name).join(' · ')
  const dot = (
    <span className="gc-story-dot">
      {node.steps.length > 1 && (
        <span className="gc-story-parts">{node.steps.map((s, i) => <i key={s.key} data-on={i < node.partsDone || undefined} />)}</span>
      )}
    </span>
  )
  return (
    <li data-state={node.state} data-minor={node.minor || undefined} title={title}>
      {editing ? (
        node.steps.length > 1 ? (
          // A group: one small button per chapter inside it
          <span className="gc-story-pick">
            {node.steps.map((s, i) => (
              <button key={s.key} type="button" aria-label={`I'm on ${s.name}`} title={s.name} data-on={i < node.partsDone || undefined} data-now={node.state === 'now' && i === node.partsDone ? true : undefined} onClick={() => onPick(s.key)} />
            ))}
          </span>
        ) : (
          <button type="button" className="gc-story-hit" aria-label={`I'm on ${node.steps[0].name}`} onClick={() => onPick(node.steps[0].key)}>{dot}</button>
        )
      ) : dot}
      {!node.minor && <span className="gc-story-num">{node.label}</span>}
    </li>
  )
}

function Explore({ story, row, editing, now, onSave }: { story: GameStory; row: StoryRow; editing: boolean; now: Date; onSave: (next: StoryRow['exploration']) => void }) {
  const values = row.exploration
  // G2-15: the regions HoYoLAB reports are kept to its numbers, so they aren't typed in
  const synced = new Set(Object.keys(row.hoyolab?.exploration ? matchExploration(story, row.hoyolab.exploration) : {}))
  const exploredAt = synced.size > 0 && row.hoyolab?.explored_at ? new Date(row.hoyolab.explored_at) : null
  const { open, done, unset } = explorationSummary(story, values)
  const set = (key: string, a: Amount | null) => {
    const next = { ...values }
    if (a) next[key] = a
    else delete next[key]
    onSave(next)
  }

  if (editing) {
    return (
      <div className="-mx-4 border-t border-line px-4 py-3">
        <p className="gc-label mb-1">{story.exploreLabel}</p>
        <p className="mb-2 text-xs text-muted">
          As the game shows it: 86, 86% or 77/91. Leave empty to skip.{synced.size > 0 && ' Regions from HoYoLAB update by themselves.'}
        </p>
        <ul className="flex flex-col gap-2">
          {story.explore.map((item) => (
            <li key={item.name}>
              <AmountField label={item.name} value={values[item.name]} locked={synced.has(item.name)} onSave={(a) => set(item.name, a)} />
              {/* The breakdown only for a region you're still exploring: a finished one needs none */}
              {item.parts && values[item.name] && ratioOf(values[item.name]) < 1 && (
                <ul className="gc-story-sub mt-1.5 ml-1 flex flex-col gap-1.5 border-l pl-3">
                  {item.parts.map((p) => (
                    <li key={p}><AmountField small label={p} value={values[partKey(item.name, p)]} onSave={(a) => set(partKey(item.name, p), a)} /></li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      </div>
    )
  }

  if (open.length === 0 && done.length === 0) return null // nothing typed in yet: "Change" is where it starts

  return (
    <div className="-mx-4 border-t border-line px-4 py-3">
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <p className="gc-label">{story.exploreLabel}</p>
        {exploredAt
          ? <span className="text-xs text-muted" title={formatWhen(exploredAt, now)}>From HoYoLAB, {formatDuration(Math.max(60_000, now.getTime() - exploredAt.getTime()))} ago{unset > 0 && `, ${unset} not set`}</span>
          : unset > 0 && <span className="text-xs text-muted">{unset} not set</span>}
      </div>
      <ul className="flex flex-col gap-2.5">
        {open.map(({ name, amount }) => {
          const item = story.explore.find((e) => e.name === name)
          const parts = (item?.parts ?? []).map((p) => ({ p, a: values[partKey(name, p)] })).filter((x) => x.a)
          return (
            <li key={name}>
              <Bar label={name} amount={amount} />
              {parts.length > 0 && (
                <ul className="gc-story-sub mt-2 ml-1 flex flex-col gap-1.5 border-l pl-3">
                  {parts.map(({ p, a }) => (
                    <li key={p} className="flex items-center justify-between text-xs">
                      <span className="text-muted">{p}</span>
                      <span className="tabular-nums" data-full={ratioOf(a!) >= 1 || undefined}>{formatAmount(a!)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          )
        })}
        {/* Finished ones stay listed, quieter, after what's still open */}
        {done.map(({ name, amount }) => (
          <li key={name} className="gc-story-done"><Bar label={name} amount={amount} /></li>
        ))}
      </ul>
    </div>
  )
}

function Bar({ label, amount }: { label: string; amount: Amount }) {
  return (
    <div className="flex items-center gap-3 text-sm">
      <span className="w-32 shrink-0 truncate">{label}</span>
      <span className="gc-meter h-1.5 flex-1 overflow-hidden rounded-full" aria-hidden="true">
        <i className="block h-full rounded-full" style={{ width: `${Math.round(ratioOf(amount) * 100)}%` }} />
      </span>
      <span className="gc-count w-12 text-right font-display text-sm tabular-nums">{formatAmount(amount)}</span>
    </div>
  )
}

/** A label and a small box; saves on Enter or when you leave it, and says so if it can't read the number. */
function AmountField({ label, value, onSave, small, locked }: { label: string; value?: Amount; onSave: (a: Amount | null) => void; small?: boolean; locked?: boolean }) {
  const shown = value ? formatAmount(value) : ''
  const [text, setText] = useState(shown)
  const [bad, setBad] = useState(false)
  const commit = () => {
    if (text.trim() === shown) return setBad(false)
    const a = parseAmount(text)
    if (a === undefined) return setBad(true)
    setBad(false)
    onSave(a)
  }
  // G2-15: a region HoYoLAB reports isn't typed in; its number is shown as it came
  if (locked) {
    return (
      <p className={cx('flex items-center justify-between gap-3', small ? 'text-xs text-muted' : 'text-sm')}>
        <span className="min-w-0 truncate">{label}</span>
        <span className="flex h-8 items-center gap-2 tabular-nums">
          <span className="text-xs text-muted">HoYoLAB</span>
          <span className="w-12 text-right">{shown || '—'}</span>
        </span>
      </p>
    )
  }
  return (
    <>
    <label className={cx('flex items-center justify-between gap-3', small ? 'text-xs text-muted' : 'text-sm')}>
      <span className="min-w-0 truncate">{label}</span>
      <input
        inputMode="decimal"
        value={text}
        placeholder="—"
        aria-invalid={bad || undefined}
        maxLength={9}
        onChange={(e) => { setText(amountChars(e.target.value)); setBad(false) }}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        className={cx('gc-story-input w-20 rounded-md border border-line bg-transparent px-2 text-right tabular-nums text-ink', small ? 'h-7' : 'h-8', bad && 'border-urgent')}
      />
    </label>
    {bad && <p role="alert" className="mt-1 text-right text-xs text-urgent">Use 0–100, or a count like 77/91</p>}
    </>
  )
}
