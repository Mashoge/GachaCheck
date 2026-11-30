import { Link } from 'react-router'
import { GameIcon } from './GameIcon'
import { DeadlineTag } from './DeadlineTag'
import type { RightNow } from '../lib/rightNow'

// TOD-11: "Coming up" beside Do next: the next few things within a day that the Right now sentence
// doesn't name (an event ending, a meter filling, an endgame reset), from any game, all visible at once.
// Each opens its game, or Events. `icons`: each game's own icon, by preset (genshin, wuwa, nte).
export function ComingUp({ state, now, icons }: { state: RightNow; now: Date; icons: Record<string, string | undefined> }) {
  if (state.comingUp.length === 0) return null
  return (
    <section aria-labelledby="coming-up" className="flex flex-col gap-3">
      <div className="flex min-h-11 items-center">
        <h2 id="coming-up" className="gc-label">Coming up</h2>
      </div>
      <ul className="flex flex-col rounded-2xl border border-line bg-surface px-4">
        {state.comingUp.map((c) => (
          <li key={c.key} className="border-b border-line last:border-0">
            <Link to={c.kind === 'event' ? '/events' : `/game/${c.presetId}`} className="flex min-h-12 items-center gap-3 hover:text-ink">
              <GameIcon presetId={c.presetId} url={icons[c.presetId]} size={20} />
              {/* UX-19: one line per row; "est." sits by the time it qualifies, not mid-sentence */}
              <span className="min-w-0 flex-1 truncate text-sm" title={c.text}>{c.text}</span>
              {c.estimate && <span className="shrink-0 text-xs text-muted" title="Estimated from the last value you set">est.</span>}
              <DeadlineTag at={c.at} now={now} className="shrink-0" />
            </Link>
          </li>
        ))}
        {state.moreComingUp > 0 && <li className="py-2 text-xs text-muted">+{state.moreComingUp} more</li>}
      </ul>
    </section>
  )
}
