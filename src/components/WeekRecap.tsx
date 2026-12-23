import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { GameIcon, Emblem } from './GameIcon'
import { Button } from './ui'
import { clockOf, type TodayData } from '../lib/today'
import { buildWeekRecap, isFull, recapVisible, recapWeekKey, weekRange, type DayMark, type GameWeek, type WeekRecap as Recap } from '../lib/weekRecap'
import { useDataSaver } from '../lib/dataSaver'

// G2-4: "Last week" on Today. Shows from the weekly reset for three days, until you hide it for that week.
// Each game draws its week in its own shape (index.css, .gc-rc-*). The opening moment (bars grow, the
// number counts up, each game's marks light up, any Perfect week stamp lands) plays once per week, never
// with reduced motion or Data saver. Add ?recap to the address to see it on any day.

const COLOR: Record<string, string> = { genshin: '#d8b26a', wuwa: '#43c5c0', nte: '#f65b9e' }
const GHOST: Record<string, string> = { genshin: 'COMMISSIONS', wuwa: 'RESONANCE', nte: 'DAILY' }
const HIDDEN_KEY = 'gachacheck.recap.hidden'
const PLAYED_KEY = 'gachacheck.recap.played'

const read = (key: string) => {
  try { return localStorage.getItem(key) } catch { return null }
}
const write = (key: string, value: string) => {
  try { localStorage.setItem(key, value) } catch { /* not remembered on this device */ }
}

type Level = 'full' | 'some' | 'none' | 'off'
const levelOf = (m: DayMark): Level => (!m ? 'off' : isFull(m) ? 'full' : m.done > 0 ? 'some' : 'none')
const k = (i: number) => ({ '--k': i }) as CSSProperties

function dayLabel(m: DayMark, day: string) {
  if (!m) return `${day} no dailies yet`
  return isFull(m) ? `${day} all done` : m.done === 0 ? `${day} none done` : `${day} ${m.done} of ${m.total}`
}

// WuWa: a week as a soundwave. One needle per day (the shape of our WuWa emblem), height = share done;
// a missed day is a quiet dot on the line. A faint echo sits behind each needle.
function Wave({ days }: { days: DayMark[] }) {
  const h = 40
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

function Marks({ game }: { game: GameWeek }) {
  const p = game.presetId
  if (p === 'wuwa') return <Wave days={game.days} />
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

// Day initials under the marks, spaced to sit under each shape
const DAY_SLOT: Record<string, { w: number; gap: number; pad: number }> = {
  genshin: { w: 16, gap: 14, pad: 4 },
  wuwa: { w: 28, gap: 0, pad: 0 },
  nte: { w: 20, gap: 6, pad: 0 },
}

function Stamp({ presetId }: { presetId: string }) {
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

function Bars({ recap }: { recap: Recap }) {
  const weeks = recap.totals.map((t, i) => ({ t, label: ['3 wk ago', '2 wk ago', 'Last week'][i] }))
  const shown = weeks.filter((w) => w.t)
  if (shown.length < 2) return null
  const max = Math.max(...shown.map((w) => w.t!.done), 1)
  return (
    <div className="flex flex-col items-end gap-2">
      <div className="flex items-end gap-3" role="img" aria-label={shown.map((w) => `${w.label}: ${w.t!.done} dailies`).join(', ')}>
        {weeks.map(({ t, label }, i) => {
          const last = i === 2
          return (
            <div key={label} className="flex w-14 flex-col items-center gap-1.5" aria-hidden="true">
              <span className={`text-xs font-semibold ${last ? 'text-ink' : 'text-muted'}`}>{t ? t.done : '–'}</span>
              <span className="gc-rc-bar flex w-full flex-col-reverse overflow-hidden rounded-md" style={{ opacity: last ? 1 : 0.35, ...k(i) }}>
                {t && t.byGame.map((v, g) => (
                  <span key={g} style={{ height: (v / max) * 110, background: COLOR[recap.games[g]?.presetId] ?? 'var(--color-accent)' }} />
                ))}
              </span>
              <span className="text-[11px] text-muted">{label}</span>
            </div>
          )
        })}
      </div>
      <span className="flex gap-3 text-[11px] text-muted" aria-hidden="true">
        {recap.games.filter((g) => g.countedDays > 0).map((g) => (
          <span key={g.gameId} className="flex items-center gap-1">
            <i className="h-2 w-2 rounded-sm" style={{ background: COLOR[g.presetId] ?? 'var(--color-accent)' }} />{g.name}
          </span>
        ))}
      </span>
    </div>
  )
}

// Counts up to the week's total during the opening moment
function useCountUp(to: number, play: boolean) {
  const [n, setN] = useState(0)
  useEffect(() => {
    if (!play) return
    let raf = 0
    const start = performance.now()
    const step = () => {
      const p = Math.min(1, (performance.now() - start) / 1000)
      setN(Math.round(to * (1 - Math.pow(1 - p, 3))))
      if (p < 1) raf = requestAnimationFrame(step)
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [to, play])
  return play ? n : to
}

export function WeekRecap({ data, now, icons }: { data: TodayData; now: Date; icons: Record<string, string | undefined> }) {
  const force = typeof location !== 'undefined' && new URLSearchParams(location.search).has('recap')
  const clock = data.games[0] ? clockOf(data.games[0]) : null
  const key = clock ? recapWeekKey(clock, now) : ''
  const [hidden, setHidden] = useState(() => read(HIDDEN_KEY))
  // Rebuilt when the data changes or the week turns over, not every minute
  const recap = useMemo(() => buildWeekRecap(data, now), [data, key]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!clock || !recap || !recapVisible(clock, now, hidden, force)) return null
  return (
    <RecapCard
      key={key}
      recap={recap}
      tz={data.games[0].timezone}
      weekKey={key}
      force={force}
      icons={icons}
      onHide={() => { write(HIDDEN_KEY, key); setHidden(key) }}
    />
  )
}

function RecapCard({ recap, tz, weekKey, force, icons, onHide }: {
  recap: Recap
  tz: string
  weekKey: string
  force: boolean
  icons: Record<string, string | undefined>
  onHide: () => void
}) {
  const dataSaver = useDataSaver().on
  // The opening moment plays the first time this week's recap is seen on this device
  const [play] = useState(() => {
    const still = dataSaver || window.matchMedia('(prefers-reduced-motion: reduce)').matches
    return !still && (read(PLAYED_KEY) !== weekKey || force)
  })
  useEffect(() => write(PLAYED_KEY, weekKey), [weekKey])
  const count = useCountUp(recap.done, play)

  const weekday = (d: Date) => new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: tz }).format(d)
  const initial = (d: Date) => new Intl.DateTimeFormat('en-US', { weekday: 'narrow', timeZone: tz }).format(d)

  return (
    <section aria-labelledby="recap-h" className="flex flex-col gap-3">
      <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-3">
        <h2 id="recap-h" className="gc-label">Last week</h2>
        <span className="flex items-center gap-1 text-xs text-muted">
          {weekRange(recap.weekStart, recap.weekEnd, tz)} ·
          <Button variant="link" size="sm" onClick={onHide}>Hide until next week</Button>
        </span>
      </div>
      <div className="overflow-hidden rounded-2xl border border-line bg-surface" data-play={play ? '' : undefined}>
        <div className="flex flex-wrap items-end justify-between gap-6 border-b border-line p-5 sm:p-6">
          <div className="flex flex-col gap-3">
            {recap.label && <span className="gc-rc-chip gc-rc-in self-start" style={{ '--d': '1.1s' } as CSSProperties}>✦ {recap.label}</span>}
            <p className="flex items-baseline gap-3">
              <span className="gc-rc-big" aria-hidden="true">{count}</span>
              <span className="font-display text-2xl font-semibold text-muted" aria-hidden="true">/ {recap.total} dailies</span>
              <span className="sr-only">{recap.done} of {recap.total} dailies done</span>
            </p>
            <p className="gc-rc-in max-w-sm text-sm text-muted" style={{ '--d': '0.9s' } as CSSProperties}>{recap.summary}</p>
          </div>
          <Bars recap={recap} />
        </div>
        <ul className="flex flex-col">
          {recap.games.filter((g) => g.countedDays > 0).map((g) => {
            const slot = DAY_SLOT[g.presetId] ?? { w: 14, gap: 10, pad: 0 }
            const color = COLOR[g.presetId] ?? 'var(--color-accent)'
            return (
              <li key={g.gameId} className="gc-rc-row grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-3 border-b border-line px-5 py-4 last:border-0 sm:grid-cols-[auto_8rem_auto_1fr] sm:px-6" style={{ '--g': color } as CSSProperties}>
                {GHOST[g.presetId] && <span className="gc-rc-ghost" aria-hidden="true">{GHOST[g.presetId]}</span>}
                <GameIcon presetId={g.presetId} url={icons[g.gameId]} size={34} />
                <span className="flex flex-col">
                  <span className="text-sm font-semibold">{g.name}</span>
                  <span className="text-xs" style={{ color }}>{g.fullDays} of {g.countedDays} days</span>
                </span>
                {g.perfect && <span className="col-start-2 row-start-2 sm:hidden"><Stamp presetId={g.presetId} /></span>}
                <span className="col-span-2 flex flex-col gap-1.5 sm:col-span-1" role="img" aria-label={g.days.map((m, i) => dayLabel(m, weekday(g.dayStarts[i]))).join(', ')}>
                  <Marks game={g} />
                  <span className="gc-rc-days" aria-hidden="true" style={{ gap: slot.gap, paddingLeft: slot.pad }}>
                    {g.dayStarts.map((d, i) => <span key={i} style={{ width: slot.w }}>{initial(d)}</span>)}
                  </span>
                </span>
                <span className="col-span-2 flex flex-col items-start gap-0.5 sm:col-span-1">
                  {g.weeklyTotal > 0 && <span className="text-sm">Weeklies {g.weeklyDone} of {g.weeklyTotal}</span>}
                  <span className="text-xs text-muted">{g.note}</span>
                </span>
                {g.perfect && <span className="hidden sm:contents"><Stamp presetId={g.presetId} /></span>}
              </li>
            )
          })}
        </ul>
        {recap.insight && (
          <p className="gc-rc-in flex items-start gap-2.5 border-t border-line px-5 py-3.5 text-sm text-muted sm:px-6" style={{ '--d': '1.8s' } as CSSProperties}>
            <span className="mt-0.5 shrink-0" style={{ color: COLOR[recap.insight.presetId] ?? 'var(--color-accent)' }}>
              <Emblem presetId={recap.insight.presetId} size={16} />
            </span>
            {recap.insight.text}
          </p>
        )}
      </div>
    </section>
  )
}
