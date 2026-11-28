// The "Right now" headline at the top of Today: one sentence that answers "do I need to do anything now?".
// The most pressing thing wins, in four steps:
//   1. urgent: a meter is full (being wasted), or caps within an hour
//   2. urgent: a deadline within 3 hours: a reset with dailies left, an endgame mode or an event ending
//   3. soon:   dailies left, nothing close
//   4. clear:  nothing left; says when something will next need you
// A meter whose value is old (WuWa and NTE have no sync) is an estimate, and the words say so:
// "Waveplates should be full · estimate, last set 1d 4h ago".
// Games resting today (TOD-7) are left out, like everywhere else. Pure, so it is unit-tested; the same sentence
// is meant for notifications and widgets later.

import { staleFor } from './stamina'
import { formatClock, formatDuration, formatWhen } from './time'
import { DAILY_RUSH_MS, type AttentionItem, type GameCard } from './today'

export const CAP_SOON_MS = 3_600_000 // a meter capping within an hour counts as urgent

export type RightNow = { tone: 'urgent' | 'soon' | 'clear'; text: string; detail: string }

type Item = {
  kind: 'full' | 'cap' | 'dailies' | 'endgame' | 'event'
  at: Date
  gameName: string
  short: string
  subject: string // meter, mode or event name
  count: number // dailies left
  stale: number | null // full/cap: how old the meter's value is, when it is only an estimate
}

const SHORT: Record<string, string> = { genshin: 'Genshin', wuwa: 'WuWa', nte: 'NTE' }
const plural = (name: string) => name.endsWith('s')
const verb = (i: Item, sure: string) => (i.stale !== null ? 'should' + (sure === 'is' || sure === 'are' ? ' be' : ` ${sure.replace(/s$/, '')}`) : sure)
const estimate = (i: Item) => (i.stale !== null ? `estimate, last set ${formatDuration(i.stale)} ago` : null)

const dailies = (n: number, game = '') => `${n}${game ? ` ${game}` : ''} ${n === 1 ? 'daily' : 'dailies'}`

/** The leading sentence for an item. */
function headline(item: Item, now: Date): string {
  const left = formatDuration(item.at.getTime() - now.getTime())
  switch (item.kind) {
    case 'full': return `${item.subject} ${verb(item, plural(item.subject) ? 'are' : 'is')} full`
    case 'cap': return `${item.subject} ${verb(item, plural(item.subject) ? 'cap' : 'caps')} in ${left}`
    case 'dailies': return `Last ${left} for ${dailies(item.count, item.short)}`
    case 'endgame': return `${item.subject} resets in ${left}`
    case 'event': return `${item.subject} ends in ${left}`
  }
}

/** The same item as a short follow-up ("then …", "next: …"). */
function followUp(item: Item, now: Date): string {
  const when = formatWhen(item.at, now)
  switch (item.kind) {
    case 'full': return `${item.short} ${item.subject} ${verb(item, plural(item.subject) ? 'are' : 'is')} full`
    case 'cap': return `${item.short} ${item.subject} ${verb(item, plural(item.subject) ? 'cap' : 'caps')} at ${when}`
    case 'dailies': return `${dailies(item.count, item.short)} before the ${formatClock(item.at)} reset`
    case 'endgame': return `${item.subject} resets ${when}`
    case 'event': return `${item.subject} ends ${when}`
  }
}

export function rightNow(cards: GameCard[], attention: AttentionItem[], now: Date): RightNow | null {
  if (cards.length === 0) return null
  const resting = new Set(cards.filter((c) => c.skipped).map((c) => c.presetId))
  // A meter that only fills once its main meter is full (WuWa's Waveplate Crystals) adds nothing while the
  // main meter is full too: "Waveplates are full" already says it.
  const coveredOverflow = new Set(cards.filter((c) => c.meter?.full && c.overflow).map((c) => `${c.presetId}:${c.overflow!.name}`))
  const t = now.getTime()

  const items: Item[] = []
  for (const a of attention) {
    if (resting.has(a.presetId)) continue
    const short = SHORT[a.presetId] ?? a.gameName
    const card = cards.find((c) => c.presetId === a.presetId)
    const stale = a.kind === 'full' && card?.meter ? staleFor(card.meter, now) : null
    const base = { at: a.at, gameName: a.gameName, short, subject: a.subject ?? a.title, count: a.count ?? 0, stale }
    if (a.kind === 'full') {
      if (!coveredOverflow.has(`${a.presetId}:${base.subject}`)) items.push({ ...base, kind: 'full' })
    }
    else if (a.kind === 'dailies') items.push({ ...base, kind: 'dailies' })
    else if (a.kind === 'endgame') items.push({ ...base, kind: 'endgame' })
    else if (a.kind === 'event') items.push({ ...base, kind: 'event' })
  }
  // Main meters still filling (from the cards, so a meter below its ping level still counts for "next")
  for (const c of cards) {
    if (c.skipped || !c.meter || c.meter.full || !c.meter.fullAt) continue
    items.push({ kind: 'cap', at: c.meter.fullAt, gameName: c.name, short: SHORT[c.presetId] ?? c.name, subject: c.meter.name, count: 0, stale: staleFor(c.meter, now) })
  }

  const ms = (i: Item) => i.at.getTime() - t
  const urgent = items
    .filter((i) =>
      i.kind === 'full' ||
      (i.kind === 'cap' && ms(i) <= CAP_SOON_MS) ||
      ((i.kind === 'dailies' || i.kind === 'endgame' || i.kind === 'event') && ms(i) <= DAILY_RUSH_MS))
    .sort((a, b) => a.at.getTime() - b.at.getTime())

  // Several full meters lead together: "Character Pixels and Waveplates are full"
  const full = urgent.filter((i) => i.kind === 'full')
  if (full.length > 1) {
    const rest = urgent.filter((i) => i.kind !== 'full')
    const more = rest.length > 1 ? ` (+${rest.length - 1} more)` : ''
    const games = [...new Set(full.map((i) => i.short))].join(' · ')
    const guessed = [...new Set(full.filter((i) => i.stale !== null).map((i) => i.short))]
    const be = guessed.length === full.length ? 'should be' : 'are'
    return {
      tone: 'urgent',
      text: full.length === 2 ? `${full[0].subject} and ${full[1].subject} ${be} full` : `${full.length} meters ${be} full`,
      detail: [
        // "NTE · WuWa estimates" when all are guesses; "WuWa estimated" when only some are
        `${full.length === 2 ? games : full.map((i) => `${i.short} ${i.subject}`).join(', ')}${guessed.length === full.length ? ' estimates' : ''}`,
        guessed.length > 0 && guessed.length < full.length ? `${guessed.join(' and ')} estimated` : null,
        rest[0] ? `then ${followUp(rest[0], now)}${more}` : 'nothing else is close',
      ].filter(Boolean).join(' · '),
    }
  }

  if (urgent.length > 0) {
    const [first, second] = urgent
    const more = urgent.length > 2 ? ` (+${urgent.length - 2} more)` : ''
    return {
      tone: 'urgent',
      text: headline(first, now),
      detail: [first.gameName, estimate(first), second ? `then ${followUp(second, now)}${more}` : 'nothing else is close'].filter(Boolean).join(' · '),
    }
  }

  const upcoming = items.filter((i) => i.kind !== 'dailies' && ms(i) > 0).sort((a, b) => a.at.getTime() - b.at.getTime())
  const next = upcoming[0]
  const left = items.filter((i) => i.kind === 'dailies').reduce((n, i) => n + i.count, 0)

  if (left > 0) {
    return {
      tone: 'soon',
      text: `${dailies(left)} left today`,
      detail: next ? `Nothing urgent · next: ${followUp(next, now)}` : 'Nothing urgent',
    }
  }

  const hadDailies = cards.some((c) => !c.skipped && c.dailyTotal > 0)
  const start = hadDailies ? 'Dailies done' : 'Nothing to do'
  if (!next) return { tone: 'clear', text: 'All clear', detail: `${start} · nothing coming up` }
  return {
    tone: 'clear',
    text: `All clear until ${formatWhen(next.at, now)}`,
    detail: `${start} · next: ${next.kind === 'cap' ? `${next.short} ${next.subject} ${verb(next, plural(next.subject) ? 'cap' : 'caps')}${next.stale !== null ? ' (estimate)' : ''}` : followUp(next, now)}`,
  }
}
