import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { GameIcon, Emblem } from './GameIcon'
import { Marks, Stamp } from './RecapMarks'
import { COLOR, DAY_SLOT, GHOST, dayLabel, k } from '../lib/recapStyle'
import { Button } from './ui'
import { clockOf, type TodayData } from '../lib/today'
import { weeklyPeriod } from '../lib/time'
import { buildWeekRecap, recapVisible, recapWeekKey, weekRange, type WeekRecap as Recap } from '../lib/weekRecap'
import { useDataSaver } from '../lib/dataSaver'

// G2-4: "Last week" on Today. Shows from the weekly reset for three days. Hiding it leaves a slim line
// that says so, with Show to bring it back; the next week's recap shows as usual.
// Each game draws its week in its own shape (index.css, .gc-rc-*). The opening moment (bars grow, the
// number counts up, each game's marks light up, any Perfect week stamp lands) plays once per week, never
// with reduced motion or Data saver. Add ?recap to the address to see it on any day.

const HIDDEN_KEY = 'gachacheck.recap.hidden'
const PLAYED_KEY = 'gachacheck.recap.played'

const read = (key: string) => {
  try { return localStorage.getItem(key) } catch { return null }
}
const write = (key: string, value: string) => {
  try { localStorage.setItem(key, value) } catch { /* not remembered on this device */ }
}
const remove = (key: string) => {
  try { localStorage.removeItem(key) } catch { /* nothing to forget */ }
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
  if (!clock || !recap || !recapVisible(clock, now, null, force)) return null
  const tz = data.games[0].timezone

  // Hidden for this week: a slim line says so, with a way back
  if (hidden === key) {
    const next = new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: tz }).format(weeklyPeriod(clock, now).end!)
    return (
      <section aria-label="Last week, hidden" className="flex min-h-11 items-center justify-between gap-3 rounded-2xl border border-dashed border-line px-4 py-2">
        <span className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-3">
          <span className="gc-label">Last week</span>
          <span className="text-xs text-muted">Hidden. A new recap comes after {next}’s reset.</span>
        </span>
        <Button variant="link" size="sm" onClick={() => { remove(HIDDEN_KEY); setHidden(null) }}>Show</Button>
      </section>
    )
  }
  return (
    <RecapCard
      key={key}
      recap={recap}
      tz={tz}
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
