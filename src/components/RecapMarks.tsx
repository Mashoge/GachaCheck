import type { CSSProperties } from 'react'
import { Emblem } from './GameIcon'
import { isFull, type DayMark, type GameWeek } from '../lib/weekRecap'
import { COLOR, k } from '../lib/recapStyle'

// G2-4: each game's week in its own shape, for the recap on Today and History on the game pages
// (styles in index.css, .gc-rc-*): Genshin diamonds on a gold thread, WuWa a soundwave (one needle per day,
// height = dailies done), NTE pixel blocks (each lit pixel a quarter), dots for a game of your own.

type Level = 'full' | 'some' | 'none' | 'off'
const levelOf = (m: DayMark): Level => (!m ? 'off' : isFull(m) ? 'full' : m.done > 0 ? 'some' : 'none')
// WuWa: a week as a soundwave. One needle per day (the shape of our WuWa emblem), height = share done;
// a missed day is a quiet dot on the line. A faint echo sits behind each needle.
function Wave({ days, h = 40 }: { days: DayMark[]; h?: number }) {
  const mid = h / 2
  const step = 28
  const w = step * 7
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="overflow-visible" aria-hidden="true">
      <line x1={0} x2={w} y1={mid} y2={mid} stroke="#43c5c0" strokeOpacity={0.28} />
      {days.map((m, i) => {
        const x = 14 + i * step
        if (!m) return <circle key={i} cx={x} cy={mid} r={2} fill="none" stroke="#43c5c055" strokeDasharray="1.5 1.5" />
        if (m.done === 0) return <circle key={i} cx={x} cy={mid} r={2.2} fill="#2f4040" />
        const share = m.done / m.total
        const half = Math.max(5, share * (mid - 1))
        const needle = (hh: number, ww: number) => `M${x} ${mid - hh} L${x + ww} ${mid} L${x} ${mid + hh} L${x - ww} ${mid} Z`
        return (
          <g key={i} className="gc-rc-needle" style={k(i)}>
            <path d={needle(half * 0.62, 6)} fill="#43c5c0" opacity={0.16} transform="translate(5 0)" />
            <path d={needle(half, 3.4)} fill="#43c5c0" opacity={share >= 1 ? 1 : 0.7} style={share >= 1 ? { filter: 'drop-shadow(0 0 4px #43c5c0aa)' } : undefined} />
          </g>
        )
      })}
    </svg>
  )
}

export function Marks({ game, waveHeight }: { game: Pick<GameWeek, 'presetId' | 'days'>; waveHeight?: number }) {
  const p = game.presetId
  if (p === 'wuwa') return <Wave days={game.days} h={waveHeight} />
  if (p === 'genshin') return <span className="gc-rc-gi" aria-hidden="true">{game.days.map((m, i) => <i key={i} data-v={levelOf(m)} style={k(i)} />)}</span>
  if (p === 'nte') {
    return (
      <span className="gc-rc-nt" aria-hidden="true">
        {game.days.map((m, i) => {
          const lit = !m || m.done === 0 ? 0 : isFull(m) ? 4 : Math.min(3, Math.max(1, Math.round((m.done / m.total) * 4)))
          return (
            <i key={i} data-v={m ? undefined : 'off'}>
              {[0, 1, 2, 3].map((q) => <b key={q} data-on={q < lit ? '' : undefined} style={{ '--k': i, '--q': q } as CSSProperties} />)}
            </i>
          )
        })}
      </span>
    )
  }
  return <span className="gc-rc-dots" aria-hidden="true">{game.days.map((m, i) => <i key={i} data-v={levelOf(m)} style={k(i)} />)}</span>
}

export function Stamp({ presetId }: { presetId: string }) {
  const game = COLOR[presetId] ? presetId : 'other'
  return (
    <span className="gc-rc-stamp" data-game={game}>
      {game === 'genshin' && <Emblem presetId="genshin" size={12} />}
      {game === 'wuwa' && (
        <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
          <circle cx="7" cy="7" r="6" fill="none" stroke="#43c5c0" strokeOpacity=".5" />
          <circle cx="7" cy="7" r="3.4" fill="none" stroke="#43c5c0" />
          <path d="M7 4.6 7.9 7 7 9.4 6.1 7Z" fill="#43c5c0" />
        </svg>
      )}
      {game === 'nte' && (
        <span aria-hidden="true" className="inline-grid grid-cols-2 gap-[1.5px]">
          <b className="h-1 w-1 bg-[#1a0710]" /><b className="h-1 w-1 bg-[#1a0710]" /><b className="h-1 w-1 bg-[#1a0710]" /><b className="h-1 w-1 bg-[#1a0710]/40" />
        </span>
      )}
      Perfect week
    </span>
  )
}

