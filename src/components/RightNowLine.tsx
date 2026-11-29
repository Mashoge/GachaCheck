import { Link } from 'react-router'
import { CheckIcon } from './ui'
import { GameIcon } from './GameIcon'
import { formatDuration } from '../lib/time'
import type { RightNow } from '../lib/rightNow'

// The "Right now" headline at the top of Today (src/lib/rightNow.ts decides the words). The slanted bar
// carries the urgency: orange = act now, accent = something to do, grey = all clear.
// TOD-11: under it, "Coming up": the next few things within a day from any game, all visible at once
// (not slides: a busy glance should never miss the second thing). Each opens its game, or Events.
const BAR: Record<RightNow['tone'], string> = { urgent: 'bg-urgent', soon: 'bg-accent', clear: 'bg-line' }

/** `icons`: each game's own icon, by preset (genshin, wuwa, nte) */
export function RightNowLine({ state, now, icons }: { state: RightNow; now: Date; icons: Record<string, string | undefined> }) {
  return (
    <section aria-labelledby="right-now" className="flex items-stretch gap-3">
      <span aria-hidden="true" className={`w-1 shrink-0 -skew-x-12 ${BAR[state.tone]}`} />
      <div className="flex min-w-0 flex-col gap-1 py-0.5">
        <h2 id="right-now" className="gc-label">Right now</h2>
        <p className={`flex items-center gap-2 font-display text-xl leading-tight font-bold sm:text-2xl ${state.tone === 'urgent' ? 'text-urgent' : 'text-ink'}`}>
          {state.tone === 'clear' && <CheckIcon size={20} />}
          {state.text}
        </p>
        <p className="text-sm text-muted">{state.detail}</p>
        {state.comingUp.length > 0 && (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span className="gc-label mr-1">Coming up</span>
            <ul aria-label="Coming up within a day" className="contents">
              {state.comingUp.map((c) => (
                <li key={c.key}>
                  <Link
                    to={c.kind === 'event' ? '/events' : `/game/${c.presetId}`}
                    className="flex min-h-9 items-center gap-2 rounded-full border border-line bg-surface/70 py-1 pr-1.5 pl-2.5 text-sm hover:border-muted"
                  >
                    <GameIcon presetId={c.presetId} url={icons[c.presetId]} size={16} />
                    <span>{c.text}</span>
                    <span className="gc-tag" data-tone={c.urgent ? 'urgent' : undefined}>{formatDuration(c.at.getTime() - now.getTime())}</span>
                  </Link>
                </li>
              ))}
              {state.moreComingUp > 0 && <li className="text-xs text-muted">+{state.moreComingUp} more</li>}
            </ul>
          </div>
        )}
      </div>
    </section>
  )
}
