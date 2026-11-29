import { useState } from 'react'
import { Button, CheckIcon } from './ui'
import { doneLines, firstShowing, type DoneLevel } from '../lib/doneMoment'
import { formatClock } from '../lib/time'

// UX-9: what Do next shows once there's nothing left in it. Calm by design: a check, a line of words and
// the next step; a short entrance the first time each day (none for reduced motion or data saver).
export function DoneMoment({ level, resetAt, more, weekliesLeft, onMore }: {
  level: DoneLevel
  resetAt: Date // the next daily reset
  more: number // tasks still in Everything (for the essentials level)
  weekliesLeft: boolean // the Week ends bar has something
  onMore: () => void
}) {
  const [fresh] = useState(() => firstShowing(level, resetAt))
  const { title, text } = doneLines(level, resetAt)
  return (
    <div role="status" className="gc-done relative flex items-center gap-4 overflow-hidden rounded-2xl border border-line bg-surface px-5 py-4" data-level={level} data-fresh={fresh ? '' : undefined}>
      <span className="gc-done-check grid size-10 shrink-0 place-items-center rounded-full">
        <CheckIcon size={20} />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p className="gc-done-title font-display text-lg font-bold leading-tight">{title}</p>
        <p className="text-sm text-muted">
          {text}
          {level === 'all' && (weekliesLeft ? ' Weeklies are still open in Week ends, below.' : ` Nothing is needed until the ${formatClock(resetAt)} reset. Go play for fun, or rest.`)}
        </p>
      </div>
      {level === 'essentials' && more > 0 && (
        <Button size="sm" variant="quiet" className="shrink-0" onClick={onMore}>
          {more} more in Everything
        </Button>
      )}
    </div>
  )
}
