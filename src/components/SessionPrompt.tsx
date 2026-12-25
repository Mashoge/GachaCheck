import { useState } from 'react'
import { GameIcon } from './GameIcon'
import { Button } from './ui'
import { activitiesFor, type PlaySession } from '../lib/sessions'
import { formatClock } from '../lib/time'

// G2-12, part 2: asked once on Today after a session is over: "What did you do?" A few chips for that game,
// then Save, or Not now (which saves the session with nothing ticked, so it isn't asked again).

export type AskedSession = { gameId: string; presetId: string | null; name: string; start: Date; end: Date }

export function SessionPrompt({ session, icon, onAnswer, error }: {
  session: AskedSession
  icon?: string
  onAnswer: (s: PlaySession) => void
  error: string | null
}) {
  const [picked, setPicked] = useState<string[]>([])
  const chips = activitiesFor(session.presetId)
  const span = session.end.getTime() - session.start.getTime() < 5 * 60_000
    ? formatClock(session.start)
    : `${formatClock(session.start)} – ${formatClock(session.end)}`
  const answer = (activities: string[]) =>
    onAnswer({ game_id: session.gameId, started_at: session.start.toISOString(), ended_at: session.end.toISOString(), activities })
  const toggle = (c: string) => setPicked((p) => (p.includes(c) ? p.filter((x) => x !== c) : [...p, c]))

  return (
    <section aria-labelledby="session-ask" className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-4">
      <div className="flex items-center gap-3">
        <GameIcon presetId={session.presetId ?? session.gameId} url={icon} size={24} />
        <div className="flex min-w-0 flex-col">
          <h2 id="session-ask" className="font-display text-base font-semibold">What did you do in {session.name}?</h2>
          <span className="text-xs text-muted">Your session around {span}. It helps GachaCheck learn your routine.</span>
        </div>
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="What you did">
        {chips.map((c) => (
          <button key={c} type="button" className="gc-ask-chip" aria-pressed={picked.includes(c)} onClick={() => toggle(c)}>{c}</button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" disabled={picked.length === 0} onClick={() => answer(picked)}>Save</Button>
        <Button size="sm" variant="quiet" onClick={() => answer([])}>Not now</Button>
        {error && <span className="text-xs text-urgent" role="alert">{error}</span>}
      </div>
    </section>
  )
}
