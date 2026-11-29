import { CheckIcon } from './ui'
import type { RightNow } from '../lib/rightNow'

// The "Right now" headline at the top of Today (src/lib/rightNow.ts decides the words). The slanted bar
// carries the urgency: orange = act now, accent = something to do, grey = all clear. What comes after it
// is in "Coming up" (ComingUp.tsx), beside Do next.
const BAR: Record<RightNow['tone'], string> = { urgent: 'bg-urgent', soon: 'bg-accent', clear: 'bg-line' }

export function RightNowLine({ state }: { state: RightNow }) {
  return (
    // The bar leans right at the top, so the text keeps a little more room than the gap alone gives
    <section aria-labelledby="right-now" className="flex items-stretch gap-4">
      <span aria-hidden="true" className={`ml-1.5 w-1 shrink-0 -skew-x-12 ${BAR[state.tone]}`} />
      <div className="flex min-w-0 flex-col gap-1 py-0.5 pl-1">
        <h2 id="right-now" className="gc-label">Right now</h2>
        <p className={`flex items-center gap-2 font-display text-xl leading-tight font-bold sm:text-2xl ${state.tone === 'urgent' ? 'text-urgent' : 'text-ink'}`}>
          {state.tone === 'clear' && <CheckIcon size={20} />}
          {state.text}
        </p>
        <p className="text-sm text-muted">{state.detail}</p>
      </div>
    </section>
  )
}
