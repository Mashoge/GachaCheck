import { useContext } from 'react'
import { HourglassIcon } from './ui'
import { formatDuration } from '../lib/time'
import { useNow } from '../lib/useNow'
import { PulseContext } from '../lib/pulse'
import { clockDown, urgencyOf } from '../lib/urgency'

// UX-5: a deadline tag that warms up as it nears: calm, then orange with an hourglass (3h), then hot with a
// live mm:ss countdown (last hour). The one closest deadline on the page also pulses gently; the pulse
// stays still for anyone whose device asks for reduced motion (index.css).
// `still`: never pulses (a second tag for the same deadline, like the Week ends header beside Do next's)
export function DeadlineTag({ at, now, prefix, className = '', still = false }: { at: Date; now: Date; prefix?: string; className?: string; still?: boolean }) {
  const urgency = urgencyOf(at.getTime() - now.getTime())
  // Only a tag in its last hour ticks every second; the rest follow the page's clock
  const tick = useNow(urgency === 'last' ? 1000 : 3_600_000)
  const t = urgency === 'last' && tick > now ? tick : now
  const ms = at.getTime() - t.getTime()
  const pulseAt = useContext(PulseContext)
  const pulse = !still && pulseAt === at.getTime() && urgency === 'last'
  const text = urgency === 'last' ? clockDown(ms) : formatDuration(ms)
  const tag = (
    <span
      className={`gc-tag tabular-nums ${className}`}
      data-tone={urgency === 'last' ? 'last' : urgency === 'soon' ? 'urgent' : undefined}
    >
      {urgency !== 'calm' && <HourglassIcon size={11} />}
      {prefix && `${prefix} `}
      {text}
    </span>
  )
  return pulse ? <span className="gc-pulse">{tag}</span> : tag
}
