import { useEffect, useRef, useState } from 'react'
import type { PaceLevel } from '../lib/doNext'

/**
 * TOD-11: a counted weekly's days, drawn in the game's own language rather than as a gauge:
 *   Genshin: a small constellation of four-point stars (the reward is a constellation), the same star shape
 *            as the card's star chart. Each day done lights a star and draws the line to it.
 *   WuWa:    resonance rings, a diamond core once done.   NTE: pixel blocks.
 * Each mark is one day counted this week (a count, not a weekday). The next one is lit in the alert colour
 * when it can't be skipped today: amber with no days to spare, red on the last chance, where it flickers
 * slowly like a star about to go out. Marks the week can no longer reach are dashed; ones still possible
 * stay outlined. When a day is counted the new star lights up and its line draws in, once. All motion is
 * off with reduced motion or Data saver (index.css). A small "4/5" follows, so nobody has to count stars.
 * With onActivate the marks are the button that opens Adjust. Original drawing.
 */
const H = 16
const STEP = 20
const GAP_END = 6 // just past a lit star's points (5.4)
const RISE = [9, 4, 10, 5, 8, 3, 9] // a constellation, not a ruler: each star a little higher or lower

const star = (x: number, y: number, s: number) =>
  `M${x} ${y - s} L${x + s * 0.28} ${y - s * 0.28} L${x + s} ${y} L${x + s * 0.28} ${y + s * 0.28} L${x} ${y + s} L${x - s * 0.28} ${y + s * 0.28} L${x - s} ${y} L${x - s * 0.28} ${y - s * 0.28} Z`
const diamond = (x: number, y: number, s: number) => `M${x} ${y - s} L${x + s} ${y} L${x} ${y + s} L${x - s} ${y} Z`

export function WeekMarks({ presetId, count, target, level, label, lost = 0, scale = 1.3, onActivate, pressed }: {
  presetId: string
  count: number
  target: number
  level: PaceLevel
  label: string
  /** Marks the week can no longer reach (the last ones), drawn dashed */
  lost?: number
  scale?: number
  /** Makes the marks a button (the game page: opens Adjust) */
  onActivate?: () => void
  pressed?: boolean
}) {
  const n = Math.max(1, Math.min(target, RISE.length))
  const shown = Math.min(count, n)
  const genshin = presetId === 'genshin'
  const needs = level === 'tight' || level === 'last'

  // The star that was just counted lights up once (not on the first render, and not when one is taken back)
  const prev = useRef(shown)
  const [fresh, setFresh] = useState<number | null>(null)
  useEffect(() => {
    const grew = shown > prev.current
    prev.current = shown
    if (!grew) return
    const on = window.setTimeout(() => setFresh(shown - 1), 0)
    const off = window.setTimeout(() => setFresh(null), 1200)
    return () => { window.clearTimeout(on); window.clearTimeout(off) }
  }, [shown])

  const pts = Array.from({ length: n }, (_, i) => ({ x: 7 + i * STEP, y: genshin ? RISE[i] : H / 2 }))
  const w = 14 + (n - 1) * STEP
  const stateOf = (i: number) => (i < shown ? 'lit' : i === shown && needs ? 'need' : i >= n - lost ? 'out' : 'open')
  const said = `${shown} of ${target} days this week${label ? `, ${label}` : ''}`

  const drawing = (
    <>
      <svg viewBox={`0 0 ${w} ${H}`} width={w * scale} height={H * scale} aria-hidden="true">
        {genshin && pts.slice(1).map((p, i) => {
          // The line stops short of both stars, so it never runs through a hollow star or over one blooming in
          const a = pts[i]
          const len = Math.hypot(p.x - a.x, p.y - a.y)
          const ux = (p.x - a.x) / len
          const uy = (p.y - a.y) / len
          return (
          <line
            key={`l${i}`}
            x1={a.x + ux * GAP_END} y1={a.y + uy * GAP_END} x2={p.x - ux * GAP_END} y2={p.y - uy * GAP_END}
            pathLength={1}
            data-mark={i + 1 < shown ? 'lit' : 'open'}
            data-fresh={fresh === i + 1 || undefined}
          />
          )
        })}
        {pts.map((p, i) => {
          const s = stateOf(i)
          const isFresh = fresh === i || undefined
          if (genshin) return <path key={i} d={star(p.x, p.y, s === 'lit' ? 5.4 : 4.6)} data-mark={s} data-fresh={isFresh} style={{ transformOrigin: `${p.x}px ${p.y}px` }} />
          if (presetId === 'wuwa') {
            return (
              <g key={i} data-mark={s} data-fresh={isFresh} style={{ transformOrigin: `${p.x}px ${p.y}px` }}>
                <circle cx={p.x} cy={p.y} r={5} />
                {s === 'lit' && <path d={diamond(p.x, p.y, 2.2)} className="gc-mark-core" />}
              </g>
            )
          }
          return <rect key={i} x={p.x - 4.5} y={p.y - 4.5} width={9} height={9} rx={presetId === 'nte' ? 1.5 : 4.5} data-mark={s} data-fresh={isFresh} style={{ transformOrigin: `${p.x}px ${p.y}px` }} />
        })}
      </svg>
      <span className="gc-marks-count" aria-hidden="true">{shown}<small>/{target}</small></span>
    </>
  )

  if (onActivate) {
    return (
      <button type="button" className="gc-marks gc-marks-btn" data-game={presetId} data-level={level} onClick={onActivate} aria-pressed={pressed} aria-label={`${said}. Adjust`} title="Adjust the days counted">
        {drawing}
      </button>
    )
  }
  return (
    <span className="gc-marks" data-game={presetId} data-level={level} role="img" aria-label={said}>
      {drawing}
    </span>
  )
}
