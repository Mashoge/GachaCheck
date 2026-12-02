import type { CSSProperties } from 'react'
import type { Urgency } from '../lib/urgency'

// The game's own motif behind its Today card. Original shapes in each game's spirit (not the games' own
// emblems): Genshin a constellation around a crescent orbit, WuWa resonance rings, NTE a pixel-block city.
// UX-6: one motif per game that changes as the daily reset nears (while dailies are left), in the same
// steps as the tags (urgency.ts), so it stays recognisably the same thing:
//   Genshin  calm: faint stars · 3h: an orbit sweeps, stars brighten · last hour: lines break, stars go out
//   WuWa     calm: slow ripples · 3h: a second source, closer rings, interference · last hour: rings warp, fast
//   NTE      calm: a quiet skyline · 3h: blocks glitch with colour fringes · last hour: the city loses its
//            signal: the lights go out and the towers break up block by block, a band of it torn sideways;
//            the tallest tower keeps its light to the end
// `left`: the share of the last 3 hours still left (1 → 0). Motion lives in index.css and stops for
// reduced motion and data saver.
export function RosterMotif({ game, urgency = 'calm', left = 1 }: { game: string | null; urgency?: Urgency; left?: number }) {
  if (game === 'genshin') return <Constellation urgency={urgency} left={left} />
  if (game === 'wuwa') return <Resonance urgency={urgency} />
  if (game === 'nte') return <Skyline urgency={urgency} left={left} />
  return null
}

// Genshin: one deliberate star chart, straight lines only (no loops): a kite with two wings around a bright
// focal star at the top. Urgency changes how it behaves, never how much there is:
//   calm: faint gold · 3h: amber, a light travels along the lines · last hour: the lines break into
//   fragments and the outer stars go out one by one, red; the focal star stays lit to the end
const STARS: [number, number][] = [
  [50, 32], // 0 focal star (below the stamina tag)
  [32, 46], // 1 left shoulder
  [68, 46], // 2 right shoulder
  [50, 58], // 3 heart
  [14, 62], // 4 left wing
  [86, 62], // 5 right wing
  [50, 80], // 6 tail
]
const LINES: [number, number][] = [[0, 1], [0, 2], [1, 3], [2, 3], [1, 4], [2, 5], [3, 6], [0, 3]]
// The order the stars go out in the last hour: the wings first, the focal star never
const OUT_ORDER = [4, 5, 6, 1, 2, 3]
const sparkle = (x: number, y: number, s: number) =>
  `M${x} ${y - s} L${x + s * 0.28} ${y - s * 0.28} L${x + s} ${y} L${x + s * 0.28} ${y + s * 0.28} L${x} ${y + s} L${x - s * 0.28} ${y + s * 0.28} L${x - s} ${y} L${x - s * 0.28} ${y - s * 0.28} Z`

function Constellation({ urgency, left }: { urgency: Urgency; left: number }) {
  // In the last hour, one outer star goes out per tenth of the hour gone
  const gone = urgency === 'last' ? Math.min(OUT_ORDER.length, Math.floor((1 - Math.min(1, left * 3)) * 10)) : 0
  const out = new Set(OUT_ORDER.slice(0, gone))
  const broken = urgency === 'last'
  // The path the light runs along: wing to wing over the top, the inner V, then down the middle
  const chain = [[4, 1, 0, 2, 5], [1, 3, 2], [0, 3, 6]].map((run) => run.map((k, j) => `${j ? 'L' : 'M'}${STARS[k][0]} ${STARS[k][1]}`).join(' ')).join(' ')
  return (
    <svg viewBox="0 0 100 100" className="gc-roster-motif gc-motif-genshin" aria-hidden="true">
      {LINES.map(([a, b], i) => {
        const [x1, y1] = STARS[a]
        const [x2, y2] = STARS[b]
        // A line whose star has gone out fades with it
        const dim = out.has(a) || out.has(b)
        return (
          <line
            key={i}
            x1={x1} y1={y1} x2={x2} y2={y2}
            strokeWidth="0.9"
            strokeDasharray={broken ? `${4 + (i % 3) * 2} ${2.5 + (i % 2) * 2}` : undefined}
            className={dim ? 'gc-line-out' : undefined}
          />
        )
      })}
      {/* From three hours out, a light runs along the chart */}
      {urgency !== 'calm' && <path d={chain} className="gc-travel" pathLength={100} strokeWidth="2" />}
      {STARS.map(([x, y], i) => (
        <path key={i} d={sparkle(x, y, i === 0 ? 6 : i === 3 ? 3.4 : 2.6)} className={out.has(i) ? 'gc-star-out' : 'gc-star'} />
      ))}
    </svg>
  )
}

/** WuWa's diamond node (a square on its point) */
const diamond = (x: number, y: number, r: number) => `M${x} ${y - r} L${x + r} ${y} L${x} ${y + r} L${x - r} ${y} Z`

// Frequency is the ring spacing: 4 rings when calm, 7 at three hours, 10 in the last hour
const RINGS: Record<Urgency, number> = { calm: 4, soon: 7, last: 10 }

function Resonance({ urgency }: { urgency: Urgency }) {
  const n = RINGS[urgency]
  const source = (cx: number, cy: number, max: number, count: number, nodes: boolean) =>
    Array.from({ length: count }, (_, i) => {
      const r = (max * (i + 1)) / count
      return (
        <g key={i}>
          {/* Each ring lights up in turn, outwards, so the ripple travels. In the last hour the rings stay
              circles but break into arcs, as if the resonance is fracturing */}
          <circle
            cx={cx}
            cy={cy}
            r={r}
            className="gc-ring"
            style={{ '--i': i, '--n': count } as CSSProperties}
            strokeDasharray={urgency === 'last' ? `${(r * 0.9).toFixed(1)} ${(2 + (i % 3) * 1.6).toFixed(1)}` : undefined}
            strokeDashoffset={urgency === 'last' ? i * 5 : undefined}
          />
          {/* Diamond nodes ride every other ring, left and right */}
          {nodes && i % 2 === 1 && (
            <>
              <path d={diamond(cx + r, cy, 1.5)} className="gc-core" />
              <path d={diamond(cx - r, cy, 1.5)} className="gc-core" />
            </>
          )}
        </g>
      )
    })
  return (
    <svg viewBox="0 0 100 100" className="gc-roster-motif gc-motif-wuwa" aria-hidden="true">
      {source(64, 52, 44, n, true)}
      {/* From three hours out a second source joins, and the two sets of rings interfere */}
      {urgency !== 'calm' && source(28, 76, 30, Math.round(n * 0.7), false)}
      {/* The core: a diamond within a diamond */}
      <path d={diamond(64, 52, 7)} strokeWidth="1.2" />
      <path d={diamond(64, 52, 3.2)} className="gc-core" />
    </svg>
  )
}

// Building heights in blocks, left to right
const TOWERS = [3, 5, 2, 7, 4, 9, 3, 6, 5, 2, 8, 4]

// The order towers lose their signal in the last hour (the tallest, 5, keeps it to the end)
const DARK_ORDER = [0, 11, 2, 9, 4, 7, 1, 10, 6, 8, 3]

function Skyline({ urgency, left }: { urgency: Urgency; left: number }) {
  const last = urgency === 'last'
  // Share of the last hour gone, 0 → 1
  const gone = last ? Math.max(0, Math.min(1, 1 - left * 3)) : 0
  // Towers that have lost their signal so far: one more every ~5½ minutes
  const dark = new Set(DARK_ORDER.slice(0, Math.floor(gone * DARK_ORDER.length)))
  // Which towers glitch: none when calm, every fourth at three hours, every other in the last hour
  const glitches = (i: number) => (urgency === 'soon' ? i % 4 === 1 : last ? i % 2 === 1 && !dark.has(i) : false)
  const city = (fringe?: 'a' | 'b') =>
    TOWERS.map((h, i) => {
      // A tower without signal keeps its bottom third solid; the rest is broken, dashed blocks
      const solid = dark.has(i) ? Math.max(1, Math.ceil(h / 3)) : h
      return (
        <g key={i} className={glitches(i) ? 'gc-glitch' : undefined} style={{ '--i': i } as CSSProperties}>
          {Array.from({ length: h }, (_, j) => {
            const broken = j >= solid
            if (broken && fringe) return null
            // In the last hour the top block of a glitching tower has broken loose
            const loose = last && glitches(i) && j === h - 1
            const lit = !fringe && !dark.has(i) && (i * 7 + j * 3) % 5 === 0
            return (
              <rect
                key={j}
                x={4 + i * 8 + (loose ? 3 : 0)}
                y={88 - (j + 1) * 7 - (loose ? 5 : 0)}
                width="6"
                height="6"
                className={broken ? 'gc-pixel-lost' : lit ? 'gc-pixel-on' : undefined}
              />
            )
          })}
        </g>
      )
    })
  return (
    <svg viewBox="0 0 100 100" className="gc-roster-motif gc-motif-nte" aria-hidden="true">
      <defs>
        {/* The torn band: a strip of the city, from halfway through the last hour */}
        <clipPath id="gc-nte-tear"><rect x="0" y="46" width="100" height="10" /></clipPath>
      </defs>
      {/* From three hours out, colour fringes split off the city, wider in the last hour */}
      {urgency !== 'calm' && <g className="gc-fringe gc-fringe-a">{city('a')}</g>}
      {urgency !== 'calm' && <g className="gc-fringe gc-fringe-b">{city('b')}</g>}
      <g>{city()}</g>
      {gone >= 0.5 && <g className="gc-tear" clipPath="url(#gc-nte-tear)">{city()}</g>}
      <path d="M0 89 H100" strokeWidth="0.8" strokeDasharray={last ? '7 2 3 2' : undefined} />
    </svg>
  )
}
