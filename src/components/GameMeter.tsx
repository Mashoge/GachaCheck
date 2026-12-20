import type { CSSProperties } from 'react'
import { meterStops } from '../lib/meterStops'

// THM-4: each game's stamina meter in its own shape, on Today's cards and the game pages. The number and
// "full in…" next to it carry the meaning; the meter only shows it at a glance. Colours come from where it
// sits (the card at rest, the card awake, each game page's own look), same as the plain bar did.
//   Genshin  a thin gold thread with a diamond at each quarter, lit as you pass it (the star rides the tip);
//            when it counts dailies, one diamond per daily instead
//   WuWa     slanted cells, like a frequency gauge
//   NTE      two rows of pixel blocks; a block lights only once it's full
const SHAPE: Record<string, 'thread' | 'cells' | 'pixels'> = { genshin: 'thread', wuwa: 'cells', nte: 'pixels' }
export function GameMeter({ game, pct, steps, urgent, className = '' }: { game?: string | null; pct: number; steps?: number; urgent?: boolean; className?: string }) {
  const shape = game ? SHAPE[game] : undefined
  return (
    <span aria-hidden="true" className={`gc-meter ${className}`} data-shape={shape} style={{ '--p': `${pct}%` } as CSSProperties}>
      <i style={urgent ? { background: 'var(--color-urgent)' } : undefined} />
      {shape === 'thread' && meterStops(steps).map((s) => <b key={s} style={{ left: `${s}%` }} data-on={pct >= s ? '' : undefined} />)}
    </span>
  )
}
