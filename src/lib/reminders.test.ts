import { describe, expect, it } from 'vitest'
import {
  buildReminders, discordBody, earlyStaminaReminders, timerReminders, eventReminders, inQuietHours, inWorkHours, nudgeReminder, rankLeft, resetMessages, staminaReminders, toMessages, whatsLeft, withoutRepeatedEvents,
  type Completions, type ReminderEvent, type ReminderGame, type ReminderSettings, type ReminderTask,
} from '../../supabase/functions/_shared/reminders.ts'

const at = (iso: string) => new Date(iso)
const NINE_PM = at('2026-11-12T21:00:00+08:00') // Thursday, Manila

const settings: ReminderSettings = { user_id: 'u1', timezone: 'Asia/Manila', nudge_enabled: true, nudge_time: '21:00:00' }

const task = (id: string, extra: Partial<ReminderTask> = {}): ReminderTask => ({
  id, title: id, frequency: 'daily', category: 'routine', hidden: false, optional: false, archived: false,
  weekly_target: null, monthly_day: null, cycle_anchor: null, cycle_days: null, cycle_ends_at: null, ...extra,
})

const game = (extra: Partial<ReminderGame> = {}): ReminderGame => ({
  id: 'g1', name: 'Wuthering Waves', timezone: 'Etc/GMT-8', daily_reset_time: '04:00:00', weekly_reset_day: 1,
  notify_nudge: true, notify_stamina: true, skipped_until: null, tasks: [], stamina_meters: [], ...extra,
})

// Waveplates: 240 cap, 1 per 6 minutes
const waveplates = (value: number, recordedAt: string) => ({
  id: 'wp', name: 'Waveplates', cap: 240, minutes_per_point: 6, fills_when_full_of: null,
  current_value: value, value_recorded_at: recordedAt,
})

const ticks = (entries: Record<string, string[]>): Completions => new Map(Object.entries(entries))

describe('stamina ping', () => {
  const recorded = '2026-11-12T12:00:00+08:00'

  it('stays quiet below 90% of the cap', () => {
    // 200 at noon → 215 at 1:30 PM (216 is the 90% mark)
    const g = game({ stamina_meters: [waveplates(200, recorded)] })
    expect(staminaReminders([g], at('2026-11-12T13:30:00+08:00'))).toEqual([])
  })

  it('pings once the meter reaches 90%, with the time it fills', () => {
    const g = game({ stamina_meters: [waveplates(200, recorded)] })
    const [r] = staminaReminders([g], at('2026-11-12T13:36:00+08:00'))
    expect(r.kind).toBe('stamina')
    expect(r.text).toContain('Waveplates are at 216/240')
    const fullAt = Math.floor(at('2026-11-12T16:00:00+08:00').getTime() / 1000)
    expect(r.text).toContain(`<t:${fullAt}:R>`)
  })

  it('keeps the same key for the whole fill-up, so it is sent once', () => {
    const g = game({ stamina_meters: [waveplates(200, recorded)] })
    const early = staminaReminders([g], at('2026-11-12T13:36:00+08:00'))[0]
    const late = staminaReminders([g], at('2026-11-12T20:00:00+08:00'))[0]
    expect(late.key).toBe(early.key)
    expect(late.text).toContain('Waveplates are full (240/240)')
  })

  it('gets a new key after a new value is entered', () => {
    const a = staminaReminders([game({ stamina_meters: [waveplates(230, recorded)] })], NINE_PM)[0]
    const b = staminaReminders([game({ stamina_meters: [waveplates(230, '2026-11-12T20:00:00+08:00')] })], NINE_PM)[0]
    expect(b.key).not.toBe(a.key)
  })

  it('respects the per-game switch and a skipped game', () => {
    const meters = [waveplates(240, recorded)]
    expect(staminaReminders([game({ stamina_meters: meters, notify_stamina: false })], NINE_PM)).toEqual([])
    expect(staminaReminders([game({ stamina_meters: meters, skipped_until: '2026-11-13T04:00:00+08:00' })], NINE_PM)).toEqual([])
    expect(staminaReminders([game({ stamina_meters: meters, skipped_until: '2026-11-12T04:00:00+08:00' })], NINE_PM)).toHaveLength(1)
  })

  it('ignores overflow meters such as Waveplate Crystals', () => {
    const crystals = { id: 'cr', name: 'Waveplate Crystals', cap: 480, minutes_per_point: 12, fills_when_full_of: 'wp', current_value: 480, value_recorded_at: recorded }
    const out = staminaReminders([game({ stamina_meters: [waveplates(100, '2026-11-12T20:00:00+08:00'), crystals] })], NINE_PM)
    expect(out).toEqual([])
  })
})

describe("what's left", () => {
  const tasks = [
    task('Daily activity'),
    task('Spend Waveplates'),
    task('Check mail', { optional: true }),
    task('Hidden one', { hidden: true }),
    task('Old one', { archived: true }),
    task('Weekly bosses', { frequency: 'weekly' }),
  ]

  it('lists unticked dailies only; optional, hidden, archived and weekly tasks are left out', () => {
    const [g] = whatsLeft([game({ tasks })], ticks({}), NINE_PM)
    expect(g.dailies).toEqual(['Daily activity', 'Spend Waveplates'])
    expect(g.resetAt).toEqual(at('2026-11-13T04:00:00+08:00'))
  })

  it('a tick from before the 4:00 AM reset does not count for today', () => {
    const done = ticks({ 'Daily activity': ['2026-11-12T03:30:00+08:00'], 'Spend Waveplates': ['2026-11-12T08:00:00+08:00'] })
    expect(whatsLeft([game({ tasks })], done, NINE_PM)[0].dailies).toEqual(['Daily activity'])
  })

  it('a game with everything done is left out', () => {
    const done = ticks({ 'Daily activity': ['2026-11-12T08:00:00+08:00'], 'Spend Waveplates': ['2026-11-12T08:00:00+08:00'] })
    expect(whatsLeft([game({ tasks })], done, NINE_PM)).toEqual([])
  })

  it('includes endgame that is not cleared and ends within 24 hours', () => {
    const soon = task('Endstate Matrix', { category: 'endgame', frequency: 'dated', cycle_ends_at: '2026-11-13T04:00:00' })
    const later = task('Tower of Adversity', { category: 'endgame', frequency: 'interval', cycle_anchor: '2026-09-14', cycle_days: 28 })
    const [g] = whatsLeft([game({ tasks: [soon, later] })], ticks({}), NINE_PM)
    expect(g.dailies).toEqual([])
    expect(g.endgame).toEqual([{ title: 'Endstate Matrix', endsAt: at('2026-11-13T04:00:00+08:00') }])
    expect(g.events).toEqual([])
    expect(g.weeklies).toEqual([])
  })

  it('leaves out endgame that is already cleared this cycle', () => {
    const soon = task('Endstate Matrix', { category: 'endgame', frequency: 'dated', cycle_ends_at: '2026-11-13T04:00:00' })
    expect(whatsLeft([game({ tasks: [soon] })], ticks({ 'Endstate Matrix': ['2026-11-10T20:00:00+08:00'] }), NINE_PM)).toEqual([])
  })

  it('respects the per-game switch and a skipped game', () => {
    const t = [task('Daily activity')]
    expect(whatsLeft([game({ tasks: t, notify_nudge: false })], ticks({}), NINE_PM)).toEqual([])
    expect(whatsLeft([game({ tasks: t, skipped_until: '2026-11-13T04:00:00+08:00' })], ticks({}), NINE_PM)).toEqual([])
  })

  it('leaves out a task skipped for this cycle, and brings it back after (SUP-5)', () => {
    const skipped = task('Weekly boss', { skipped_until: '2026-11-13T04:00:00+08:00' })
    const [g] = whatsLeft([game({ tasks: [task('Daily activity'), skipped] })], ticks({}), NINE_PM)
    expect(g.dailies).toEqual(['Daily activity'])
    const boss = task('Endstate Matrix', { category: 'endgame', frequency: 'dated', cycle_ends_at: '2026-11-13T04:00:00', skipped_until: '2026-11-13T04:00:00+08:00' })
    expect(whatsLeft([game({ tasks: [boss] })], ticks({}), NINE_PM)).toEqual([])
    expect(whatsLeft([game({ tasks: [task('Daily activity', { skipped_until: '2026-11-12T04:00:00+08:00' })] })], ticks({}), NINE_PM)[0].dailies).toEqual(['Daily activity'])
  })
})

describe('evening nudge', () => {
  const games = [game({ tasks: [task('Daily activity')] })]

  it('is not sent before the chosen time', () => {
    expect(nudgeReminder(settings, games, ticks({}), at('2026-11-12T20:59:00+08:00'))).toBeNull()
  })

  it('is sent from 9:00 PM, and a late run can still send it for 3 hours', () => {
    const first = nudgeReminder(settings, games, ticks({}), NINE_PM)!
    const late = nudgeReminder(settings, games, ticks({}), at('2026-11-12T23:59:00+08:00'))!
    expect(first.text).toContain('**Wuthering Waves**')
    expect(first.text).toContain('- Daily activity')
    expect(late.key).toBe(first.key) // same key → sent once per evening
    expect(nudgeReminder(settings, games, ticks({}), at('2026-11-13T00:00:00+08:00'))).toBeNull()
  })

  it('has a new key the next evening', () => {
    const a = nudgeReminder(settings, games, ticks({}), NINE_PM)!
    const b = nudgeReminder(settings, games, ticks({}), at('2026-11-13T21:00:00+08:00'))!
    expect(b.key).not.toBe(a.key)
  })

  it('is not sent when nothing is left or when it is switched off', () => {
    expect(nudgeReminder(settings, games, ticks({ 'Daily activity': ['2026-11-12T10:00:00+08:00'] }), NINE_PM)).toBeNull()
    expect(nudgeReminder({ ...settings, nudge_enabled: false }, games, ticks({}), NINE_PM)).toBeNull()
  })

  it('uses the user timezone for the nudge time', () => {
    const tokyo = { ...settings, timezone: 'Asia/Tokyo' } // 9 PM Tokyo = 8 PM Manila
    expect(nudgeReminder(tokyo, games, ticks({}), at('2026-11-12T20:00:00+08:00'))).not.toBeNull()
  })
})

describe('quiet hours', () => {
  const quiet = { ...settings, quiet_start: '23:00:00', quiet_end: '07:00:00' } // 11 PM to 7 AM, across midnight

  it('are off when no times are set', () => {
    expect(inQuietHours(settings, at('2026-11-13T02:00:00+08:00'))).toBe(false)
    expect(inQuietHours({ ...settings, quiet_start: '23:00', quiet_end: null }, at('2026-11-13T02:00:00+08:00'))).toBe(false)
  })

  it('cover the night across midnight, and stop at the end time', () => {
    expect(inQuietHours(quiet, at('2026-11-12T22:59:00+08:00'))).toBe(false)
    expect(inQuietHours(quiet, at('2026-11-12T23:00:00+08:00'))).toBe(true)
    expect(inQuietHours(quiet, at('2026-11-13T02:00:00+08:00'))).toBe(true)
    expect(inQuietHours(quiet, at('2026-11-13T06:59:00+08:00'))).toBe(true)
    expect(inQuietHours(quiet, at('2026-11-13T07:00:00+08:00'))).toBe(false)
    expect(inQuietHours(quiet, at('2026-11-13T15:00:00+08:00'))).toBe(false)
  })

  it('also work for a window inside one day', () => {
    const work = { ...settings, quiet_start: '09:00', quiet_end: '17:00' }
    expect(inQuietHours(work, at('2026-11-12T08:59:00+08:00'))).toBe(false)
    expect(inQuietHours(work, at('2026-11-12T12:00:00+08:00'))).toBe(true)
    expect(inQuietHours(work, at('2026-11-12T17:00:00+08:00'))).toBe(false)
  })

  it('hold a stamina ping during the night and send it in the morning', () => {
    // Waveplates fill at 2:00 AM
    const g = game({ stamina_meters: [waveplates(230, '2026-11-13T01:00:00+08:00')] })
    expect(buildReminders(quiet, [g], ticks({}), at('2026-11-13T02:00:00+08:00'))).toEqual([])
    const morning = buildReminders(quiet, [g], ticks({}), at('2026-11-13T07:00:00+08:00'))
    expect(morning.map((r) => r.kind)).toEqual(['stamina'])
    expect(morning[0].text).toContain('Waveplates are full (240/240)')
  })

  it('do not hold the evening nudge', () => {
    const early = { ...settings, quiet_start: '20:00', quiet_end: '07:00' }
    const g = game({ tasks: [task('Daily activity')] })
    expect(buildReminders(early, [g], ticks({}), NINE_PM).map((r) => r.kind)).toEqual(['nudge'])
  })
})

describe('event reminders', () => {
  // Ends Nov 20, 3:59 AM. With 2 days' notice the reminder is due from Nov 18, 3:59 AM.
  const event = (extra: Partial<ReminderEvent> = {}): ReminderEvent => ({
    id: 'e1', game_id: 'g1', name: 'Overdash Club', starts_at: null, ends_at: '2026-11-20T03:59:00+08:00',
    note: null, remind: true, completed_at: null, ...extra,
  })
  const games = [game()]
  const twoDays = { ...settings, event_reminder_days: 2 }
  const BEFORE = at('2026-11-18T03:00:00+08:00')
  const DUE = at('2026-11-18T04:00:00+08:00')

  it('stays quiet until 2 days before the end, then reminds once with the same key', () => {
    expect(eventReminders(twoDays, games, [event()], BEFORE)).toEqual([])
    const [first] = eventReminders(twoDays, games, [event()], DUE)
    const [later] = eventReminders(twoDays, games, [event()], at('2026-11-19T20:00:00+08:00'))
    expect(first.kind).toBe('event')
    expect(first.text).toContain('**Wuthering Waves**: Overdash Club ends')
    expect(later.key).toBe(first.key)
  })

  it('includes the progress note', () => {
    const [r] = eventReminders(twoDays, games, [event({ note: '3 of 5 stages' })], DUE)
    expect(r.text).toContain('Progress: 3 of 5 stages')
  })

  it('uses the number of days from settings; 0 turns it off', () => {
    expect(eventReminders({ ...settings, event_reminder_days: 5 }, games, [event()], at('2026-11-15T04:00:00+08:00'))).toHaveLength(1)
    expect(eventReminders({ ...settings, event_reminder_days: 0 }, games, [event()], DUE)).toEqual([])
  })

  it('skips events that are done, ended, not started, or have reminders off', () => {
    expect(eventReminders(twoDays, games, [event({ completed_at: '2026-11-17T10:00:00+08:00' })], DUE)).toEqual([])
    expect(eventReminders(twoDays, games, [event()], at('2026-11-20T04:00:00+08:00'))).toEqual([])
    expect(eventReminders(twoDays, games, [event({ starts_at: '2026-11-19T10:00:00+08:00' })], DUE)).toEqual([])
    expect(eventReminders(twoDays, games, [event({ remind: false })], DUE)).toEqual([])
  })

  it('respects the per-game Events switch', () => {
    expect(eventReminders(twoDays, [game({ notify_events: false })], [event()], DUE)).toEqual([])
  })

  it('gets a new key when the end date is moved', () => {
    const [a] = eventReminders(twoDays, games, [event()], DUE)
    const [b] = eventReminders(twoDays, games, [event({ ends_at: '2026-11-20T10:00:00+08:00' })], at('2026-11-18T12:00:00+08:00'))
    expect(b.key).not.toBe(a.key)
  })

  it('is held during quiet hours, like stamina pings', () => {
    const quiet = { ...twoDays, quiet_start: '23:00', quiet_end: '07:00' }
    expect(buildReminders(quiet, games, ticks({}), DUE, [event()])).toEqual([])
    expect(buildReminders(quiet, games, ticks({}), at('2026-11-18T07:00:00+08:00'), [event()]).map((r) => r.kind)).toEqual(['event'])
  })

  it('adds events ending within 24 hours to the evening nudge', () => {
    const soon = event({ ends_at: '2026-11-13T03:59:00+08:00' })
    const [g] = whatsLeft(games, ticks({}), NINE_PM, [soon, event()])
    expect(g.events).toEqual([{ name: 'Overdash Club', endsAt: at('2026-11-13T03:59:00+08:00') }])
    expect(nudgeReminder(settings, games, ticks({}), NINE_PM, [soon])!.text).toContain('- **Wuthering Waves**: Event: Overdash Club ends')
  })
})

describe('putting it together', () => {
  it('returns stamina pings and the nudge in one list', () => {
    const g = game({ tasks: [task('Daily activity')], stamina_meters: [waveplates(240, '2026-11-12T12:00:00+08:00')] })
    expect(buildReminders(settings, [g], ticks({}), NINE_PM).map((r) => r.kind)).toEqual(['stamina', 'nudge'])
  })

  it('groups reminders into Discord messages under the size limit', () => {
    const r = (key: string, len: number) => ({ kind: 'stamina' as const, key, text: 'x'.repeat(len) })
    const messages = toMessages([r('a', 800), r('b', 800), r('c', 800), r('d', 3000)])
    expect(messages.map((m) => m.keys)).toEqual([['a', 'b'], ['c'], ['d']])
    expect(messages.every((m) => m.content.length <= 1900)).toBe(true)
  })
})

describe('endgame that has not opened yet', () => {
  it('is left out of the nudge until it opens', () => {
    // Endstate Matrix opens Nov 19 and ends Nov 20 at 04:00 (a short cycle, to fall inside 24 hours)
    const t = task('Endstate Matrix', { category: 'endgame', frequency: 'dated', cycle_ends_at: '2026-11-20T04:00', cycle_anchor: '2026-11-19' })
    expect(whatsLeft([game({ tasks: [t] })], ticks({}), at('2026-11-19T03:00:00+08:00'))).toEqual([])
    expect(whatsLeft([game({ tasks: [t] })], ticks({}), at('2026-11-19T21:00:00+08:00'))[0].endgame).toHaveLength(1)
  })
})

describe('weeklies in the evening nudge', () => {
  // Weekly reset is Monday 4:00 AM. Sunday Nov 15, 9 PM is the last evening; Thursday Nov 12 is not.
  const SUNDAY_9PM = at('2026-11-15T21:00:00+08:00')
  const weeklyTasks = [
    task('Weekly bosses', { frequency: 'weekly' }),
    task('Reputation bounties', { frequency: 'weekly' }),
    task('Enhanced Echo drops', { frequency: 'weekly', weekly_target: 5 }),
    task('Shop', { frequency: 'weekly', optional: true }),
    task('Hidden weekly', { frequency: 'weekly', hidden: true }),
  ]

  it('are not listed earlier in the week', () => {
    expect(whatsLeft([game({ tasks: weeklyTasks })], ticks({}), NINE_PM)).toEqual([])
  })

  it('are listed on the last evening, with counts for weekly targets', () => {
    const done = ticks({ 'Reputation bounties': ['2026-11-10T20:00:00+08:00'], 'Enhanced Echo drops': ['2026-11-10T20:00:00+08:00', '2026-11-11T20:00:00+08:00'] })
    const [g] = whatsLeft([game({ tasks: weeklyTasks })], done, SUNDAY_9PM)
    expect(g.weeklies).toEqual(['Weekly bosses', 'Enhanced Echo drops (2 of 5)'])
  })

  it('a tick from last week does not count', () => {
    const lastWeek = ticks({ 'Weekly bosses': ['2026-11-08T20:00:00+08:00'] }) // Sunday before the Nov 9 reset
    const [g] = whatsLeft([game({ tasks: [weeklyTasks[0]] })], lastWeek, SUNDAY_9PM)
    expect(g.weeklies).toEqual(['Weekly bosses'])
  })

  it('appear in the nudge text', () => {
    const r = nudgeReminder(settings, [game({ tasks: weeklyTasks })], ticks({}), SUNDAY_9PM)!
    expect(r.text).toContain('- **Wuthering Waves**: Weekly: Weekly bosses, resets')
    expect(r.text).toContain('- **Wuthering Waves**: Weekly: Enhanced Echo drops (0 of 5), resets')
  })
})

describe('an event is not listed twice in one message', () => {
  const soon = (): ReminderEvent => ({
    id: 'e1', game_id: 'g1', name: 'Overdash Club', starts_at: null, ends_at: '2026-11-13T03:59:00+08:00',
    note: null, remind: true, completed_at: null,
  })
  const games = [game({ tasks: [task('Daily activity')] })]
  const oneDay = { ...settings, event_reminder_days: 1 }

  it('the nudge leaves out an event whose own reminder goes out now', () => {
    const due = buildReminders(oneDay, games, ticks({}), NINE_PM, [soon()])
    expect(due.map((r) => r.kind)).toEqual(['event', 'nudge'])
    const sent = withoutRepeatedEvents(due, oneDay, games, ticks({}), NINE_PM, [soon()])
    expect(sent.find((r) => r.kind === 'nudge')!.text).not.toContain('Overdash Club')
    expect(sent.find((r) => r.kind === 'event')!.text).toContain('Overdash Club')
  })

  it('keeps the event in the nudge when its reminder was sent on an earlier day', () => {
    const due = buildReminders(oneDay, games, ticks({}), NINE_PM, [soon()])
    const onlyNudge = due.filter((r) => r.kind === 'nudge') // the event reminder was already in notify_log
    const sent = withoutRepeatedEvents(onlyNudge, oneDay, games, ticks({}), NINE_PM, [soon()])
    expect(sent[0].text).toContain('- **Wuthering Waves**: Event: Overdash Club ends')
  })

  it('drops the nudge if the event was the only thing in it', () => {
    const nothingElse = [game({ tasks: [] })]
    const due = buildReminders(oneDay, nothingElse, ticks({}), NINE_PM, [soon()])
    expect(withoutRepeatedEvents(due, oneDay, nothingElse, ticks({}), NINE_PM, [soon()]).map((r) => r.kind)).toEqual(['event'])
  })
})

describe('the nudge is ranked (TSK-8)', () => {
  // Two games: NTE resets at 05:00, WuWa at 04:00 (both UTC+8). It is Sunday 9 PM, the last evening of the week.
  const SUNDAY_9PM = at('2026-11-15T21:00:00+08:00')
  const nte = game({
    id: 'g-nte', name: 'NTE', daily_reset_time: '05:00',
    tasks: [task('Café Fons'), task('Witch fortune'), task('Check mail', { optional: true })],
  })
  const wuwa = game({
    id: 'g-ww', name: 'WuWa',
    tasks: [
      task('Daily activity'),
      task('Weekly bosses', { frequency: 'weekly' }),
      task('Shop', { frequency: 'weekly', optional: true }),
      task('Endstate Matrix', { category: 'endgame', frequency: 'dated', cycle_ends_at: '2026-11-16T02:00' }),
    ],
  })
  const ending: ReminderEvent = {
    id: 'ev-pixel', game_id: 'g-nte', name: 'Pixel Surge', starts_at: null, ends_at: '2026-11-15T23:30:00+08:00', note: null, remind: true, completed_at: null,
  }

  it("puts what expires before tomorrow first, across games, soonest first", () => {
    const { dontMiss } = rankLeft(whatsLeft([nte, wuwa], ticks({}), SUNDAY_9PM, [ending]))
    expect(dontMiss.map((l) => `${l.game}: ${l.text.split(',')[0].replace(/ ends.*| not cleared.*/, '')}`)).toEqual([
      'NTE: Event: Pixel Surge', // 11:30 PM
      'WuWa: Endstate Matrix', // 2:00 AM
      'WuWa: Weekly: Weekly bosses', // 4:00 AM weekly reset
    ])
  })

  it('lists dailies by game, the game whose reset comes first at the top', () => {
    const { dailies } = rankLeft(whatsLeft([nte, wuwa], ticks({}), SUNDAY_9PM, [ending]))
    expect(dailies.map((g) => [g.game, g.dailies])).toEqual([
      ['WuWa', ['Daily activity']], // resets 4:00
      ['NTE', ['Café Fons', 'Witch fortune']], // resets 5:00
    ])
  })

  it('writes "Don\'t miss" before "Dailies", and optional tasks never appear', () => {
    const text = nudgeReminder(settings, [nte, wuwa], ticks({}), SUNDAY_9PM, [ending])!.text
    expect(text.indexOf("**Don't miss**")).toBeGreaterThan(0)
    expect(text.indexOf("**Don't miss**")).toBeLessThan(text.indexOf('**Dailies**'))
    expect(text).toContain('- **NTE**: Event: Pixel Surge ends')
    expect(text).not.toContain('Check mail')
    expect(text).not.toContain('Shop')
  })

  it('leaves out a section that would be empty', () => {
    const onlyDailies = nudgeReminder(settings, [nte], ticks({}), NINE_PM)!.text
    expect(onlyDailies).not.toContain("Don't miss")
    expect(onlyDailies).toContain('**Dailies**')
    const doneDailies = ticks({ 'Daily activity': ['2026-11-15T10:00:00+08:00'] })
    const onlyUrgent = nudgeReminder(settings, [wuwa], doneDailies, SUNDAY_9PM)!.text
    expect(onlyUrgent).toContain("**Don't miss**")
    expect(onlyUrgent).not.toContain('**Dailies**')
  })
})

describe('work hours (SUP-4)', () => {
  // Nov 12 2026 is a Thursday, Nov 13 a Friday, Nov 14 a Saturday (Manila)
  const work = { ...settings, work_start: '09:00', work_end: '18:00', work_days: [1, 2, 3, 4, 5] }

  it('hold pings on work days only', () => {
    expect(inWorkHours(work, at('2026-11-12T12:00:00+08:00'))).toBe(true)
    expect(inWorkHours(work, at('2026-11-12T18:00:00+08:00'))).toBe(false)
    expect(inWorkHours(work, at('2026-11-14T12:00:00+08:00'))).toBe(false) // Saturday
  })

  it('follow the days you pick', () => {
    const saturdays = { ...work, work_days: [6] }
    expect(inWorkHours(saturdays, at('2026-11-14T12:00:00+08:00'))).toBe(true)
    expect(inWorkHours(saturdays, at('2026-11-12T12:00:00+08:00'))).toBe(false)
  })

  it('count a night shift as the day it starts on', () => {
    const fridayNights = { ...settings, work_start: '22:00', work_end: '06:00', work_days: [5] }
    expect(inWorkHours(fridayNights, at('2026-11-14T02:00:00+08:00'))).toBe(true) // began Friday 10 PM
    expect(inWorkHours(fridayNights, at('2026-11-13T02:00:00+08:00'))).toBe(false) // began Thursday
  })

  it('are off when no times are set, and hold event reminders too', () => {
    expect(inWorkHours(settings, at('2026-11-12T12:00:00+08:00'))).toBe(false)
    const ev: ReminderEvent = { id: 'e1', game_id: 'g1', name: 'Overdash Club', starts_at: null, ends_at: '2026-11-13T20:00:00+08:00', note: null, remind: true, completed_at: null }
    const noon = at('2026-11-12T12:00:00+08:00')
    expect(eventReminders(work, [game()], [ev], noon)).toHaveLength(1)
    expect(buildReminders({ ...work, nudge_enabled: false }, [game()], ticks({}), noon, [ev])).toEqual([])
  })
})

describe('early stamina ping before a window (SUP-4)', () => {
  const quiet = { ...settings, quiet_start: '23:00', quiet_end: '07:00' }
  // 200 Waveplates at 10 PM: full at 2:00 AM, inside quiet hours
  const fillsAt2am = () => game({ stamina_meters: [waveplates(200, '2026-11-12T22:00:00+08:00')] })

  it('pings within the 30 minutes before quiet hours, if the meter would fill during them', () => {
    const [r] = earlyStaminaReminders(quiet, [fillsAt2am()], at('2026-11-12T22:35:00+08:00'))
    expect(r.text).toContain('Waveplates are at 205/240 and will be full at <t:')
    expect(r.text).toContain('during your quiet hours')
    // The same key as the ordinary ping, so the meter is pinged once per fill-up
    expect(r.key).toBe(`stamina:wp:${new Date('2026-11-12T22:00:00+08:00').toISOString()}`)
  })

  it('does not ping earlier than 30 minutes before, or for a meter that fills outside the window', () => {
    expect(earlyStaminaReminders(quiet, [fillsAt2am()], at('2026-11-12T22:25:00+08:00'))).toEqual([])
    const fillsBefore = game({ stamina_meters: [waveplates(235, '2026-11-12T22:20:00+08:00')] }) // full 10:50 PM
    expect(earlyStaminaReminders(quiet, [fillsBefore], at('2026-11-12T22:35:00+08:00'))).toEqual([])
    const fillsAfter = game({ stamina_meters: [waveplates(150, '2026-11-12T22:00:00+08:00')] }) // full 7:00 AM
    expect(earlyStaminaReminders(quiet, [fillsAfter], at('2026-11-12T22:35:00+08:00'))).toEqual([])
  })

  it('replaces the ordinary 90% ping in the same run, so only one message goes out', () => {
    // 230 at 10:35 PM: already over 90%, full at 11:35 PM inside quiet hours
    const g = game({ stamina_meters: [waveplates(230, '2026-11-12T22:35:00+08:00')] })
    const sent = buildReminders({ ...quiet, nudge_enabled: false }, [g], ticks({}), at('2026-11-12T22:40:00+08:00'))
    expect(sent).toHaveLength(1)
    expect(sent[0].text).toContain('during your quiet hours')
  })

  it('works before work hours too, on work days only', () => {
    const work = { ...settings, nudge_enabled: false, work_start: '09:00', work_end: '18:00', work_days: [1, 2, 3, 4, 5] }
    const meter = (day: string) => game({ stamina_meters: [waveplates(220, `${day}T08:00:00+08:00`)] }) // full 10:00 AM
    const friday = buildReminders(work, [meter('2026-11-13')], ticks({}), at('2026-11-13T08:40:00+08:00'))
    expect(friday[0].text).toContain('during your work hours')
    const saturday = buildReminders(work, [meter('2026-11-14')], ticks({}), at('2026-11-14T08:40:00+08:00'))
    expect(saturday[0].text).not.toContain('work hours')
  })

  it('leaves a skipped game alone', () => {
    const g = { ...fillsAt2am(), skipped_until: '2026-11-13T04:00:00+08:00' }
    expect(earlyStaminaReminders(quiet, [g], at('2026-11-12T22:35:00+08:00'))).toEqual([])
  })
})

describe('stamina threshold per meter (SUP-3)', () => {
  // Waveplates, 240 cap, 1 per 6 min. 190 recorded at noon.
  const meter = (ping_at: number | null, value = 190) => ({ ...waveplates(value, '2026-11-12T12:00:00+08:00'), ping_at })

  it('pings at the threshold you set, not at 90%', () => {
    const g = game({ stamina_meters: [meter(200)] })
    expect(staminaReminders([g], at('2026-11-12T12:54:00+08:00'))).toEqual([]) // 199
    const [r] = staminaReminders([g], at('2026-11-12T13:00:00+08:00')) // 200
    expect(r.text).toContain('Waveplates are at 200/240')
  })

  it('without a threshold, still pings at 90% (216 of 240)', () => {
    const g = game({ stamina_meters: [meter(null)] })
    expect(staminaReminders([g], at('2026-11-12T14:30:00+08:00'))).toEqual([]) // 215
    expect(staminaReminders([g], at('2026-11-12T14:36:00+08:00'))).toHaveLength(1) // 216
  })

  it('pings once per fill-up, the same key whichever threshold fired', () => {
    const g = game({ stamina_meters: [meter(200)] })
    const [a] = staminaReminders([g], at('2026-11-12T13:00:00+08:00'))
    const [b] = staminaReminders([g], at('2026-11-12T16:00:00+08:00'))
    expect(a.key).toBe(b.key)
  })
})

describe('new day message (REM-6)', () => {
  const on: ReminderSettings = { ...settings, reset_message_enabled: true }
  const wuwa = game() // resets 04:00 UTC+8, weekly on Monday
  const nte = game({ id: 'g2', name: 'Neverness to Everness', daily_reset_time: '05:00:00' })
  const genshin = game({ id: 'g3', name: 'Genshin Impact' })
  const FRI_6AM = at('2026-11-13T06:00:00+08:00')

  it('is off by default', () => {
    expect(resetMessages(settings, [wuwa], FRI_6AM)).toEqual([])
  })

  it('names the games that reset together in one message, one message per reset time, earliest first', () => {
    const out = resetMessages(on, [wuwa, nte, genshin], FRI_6AM)
    expect(out.map((r) => r.kind)).toEqual(['reset', 'reset'])
    expect(out[0].text).toContain('- Wuthering Waves\n- Genshin Impact')
    expect(out[0].text).toContain(`<t:${Math.floor(at('2026-11-13T04:00:00+08:00').getTime() / 1000)}:t>`)
    expect(out[1].text).toContain('- Neverness to Everness')
    expect(out[0].key).toBe(`reset:u1:${at('2026-11-13T04:00:00+08:00').toISOString()}`)
  })

  it('keeps its key all day, so it is sent once, and stops after 12 hours', () => {
    const early = resetMessages(on, [wuwa], at('2026-11-13T04:05:00+08:00'))[0]
    const late = resetMessages(on, [wuwa], at('2026-11-13T15:55:00+08:00'))[0]
    expect(late.key).toBe(early.key)
    expect(resetMessages(on, [wuwa], at('2026-11-13T16:00:00+08:00'))).toEqual([])
  })

  it('says when a new week starts too', () => {
    const [r] = resetMessages(on, [wuwa], at('2026-11-16T05:00:00+08:00')) // Monday
    expect(r.text).toContain('- Wuthering Waves (new week too)')
  })

  it('waits for quiet hours to end', () => {
    const quiet: ReminderSettings = { ...on, quiet_start: '23:00:00', quiet_end: '07:00:00' }
    expect(buildReminders(quiet, [wuwa], ticks({}), FRI_6AM).filter((r) => r.kind === 'reset')).toEqual([])
    expect(buildReminders(quiet, [wuwa], ticks({}), at('2026-11-13T07:00:00+08:00')).filter((r) => r.kind === 'reset')).toHaveLength(1)
  })
})

describe('mentions (REM-8)', () => {
  it('pings only the user whose ID is set', () => {
    expect(discordBody('Hi', '123456789012345678')).toEqual({
      content: '<@123456789012345678> Hi',
      allowed_mentions: { parse: [], users: ['123456789012345678'] },
    })
  })

  it('pings no one without a valid ID', () => {
    for (const id of [null, undefined, '', '@everyone', '12345']) {
      expect(discordBody('Hi', id)).toEqual({ content: 'Hi', allowed_mentions: { parse: [] } })
    }
  })
})

describe('estimated meters in pings', () => {
  it('says "should be" and when it was last set, for an old value', () => {
    const g = game({ stamina_meters: [{ id: 'm1', name: 'Waveplates', cap: 240, minutes_per_point: 6, fills_when_full_of: null, current_value: 240, value_recorded_at: '2026-11-11T12:00:00+08:00' }] })
    const [r] = staminaReminders([g], NINE_PM)
    expect(r.text).toContain('Waveplates should be full (240/240).')
    expect(r.text).toContain(`Estimate: last set <t:${Math.floor(new Date('2026-11-11T12:00:00+08:00').getTime() / 1000)}:R>`)
  })

  it('stays plain for a fresh value', () => {
    const g = game({ stamina_meters: [{ id: 'm1', name: 'Waveplates', cap: 240, minutes_per_point: 6, fills_when_full_of: null, current_value: 240, value_recorded_at: '2026-11-12T20:30:00+08:00' }] })
    const [r] = staminaReminders([g], NINE_PM)
    expect(r.text).toBe('**Wuthering Waves**: Waveplates are full (240/240).')
  })
})

describe('expedition and Transformer pings (G2-14)', () => {
  const now = at('2026-11-12T15:00:00+08:00')
  const genshin = (timers: ReminderGame['game_timers'], extra: Partial<ReminderGame> = {}) =>
    game({ id: 'gi', name: 'Genshin Impact', game_timers: timers, ...extra })
  const back = { id: 't1', key: 'expeditions', ready_at: '2026-11-12T14:30:00+08:00', value: 5, max: 5 }
  const transformer = { id: 't2', key: 'transformer', ready_at: '2026-11-12T14:59:00+08:00', value: null, max: null }

  it('pings once per ready time when expeditions are back and the Transformer is ready', () => {
    const r = timerReminders([genshin([back, transformer])], now)
    expect(r.map((x) => x.text)).toEqual([
      '**Genshin Impact**: all 5 expeditions are back. Collect them and send them out again.',
      '**Genshin Impact**: the Parametric Transformer is ready to use.',
    ])
    expect(r[0].key).toBe(`timer:t1:${new Date(back.ready_at).toISOString()}`)
  })

  it('waits until ready, and stays quiet for something ready long ago or with none out', () => {
    expect(timerReminders([genshin([{ ...back, ready_at: '2026-11-12T16:00:00+08:00' }])], now)).toEqual([])
    expect(timerReminders([genshin([{ ...back, ready_at: '2026-11-11T09:00:00+08:00' }])], now)).toEqual([])
    expect(timerReminders([genshin([{ ...back, ready_at: null, max: 0 }])], now)).toEqual([])
  })

  it('follows the game\'s Stamina switch and rest days, and waits out quiet hours', () => {
    expect(timerReminders([genshin([back], { notify_stamina: false })], now)).toEqual([])
    expect(timerReminders([genshin([back], { skipped_until: '2026-11-13T04:00:00+08:00' })], now)).toEqual([])
    const quiet = { ...settings, quiet_start: '14:00:00', quiet_end: '16:00:00' }
    expect(buildReminders(quiet, [genshin([back])], ticks({}), now).filter((r) => r.kind === 'timer')).toEqual([])
    expect(buildReminders(settings, [genshin([back])], ticks({}), now).filter((r) => r.kind === 'timer')).toHaveLength(1)
  })
})
