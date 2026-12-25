import { useCallback, useEffect, useId, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { messageOf } from '../lib/errors'
import { supabase } from '../lib/supabase'
import { formatDuration, formatWhen } from '../lib/time'
import { useNow } from '../lib/useNow'
import { useShared } from '../lib/useShared'
import { reminderData, type GameSwitches, type Settings } from '../lib/reminderSettings'
import { GameIcon } from '../components/GameIcon'
import { buttonClass, ChevronIcon, InfoIcon, Input, Loading, Notice, PageTitle, Select, SheetRow, Switch } from '../components/ui'
import { useGameIcons } from '../lib/useGameIcons'
import { useIsGuest } from '../lib/guest'
import { PhoneNotifications } from './reminders/PhoneNotifications'

// Work days, shown Monday first. Stored as 0 = Sunday ... 6 = Saturday, like a game's weekly reset day.
const WORK_DAYS = [
  { day: 1, short: 'Mon', long: 'Monday' }, { day: 2, short: 'Tue', long: 'Tuesday' }, { day: 3, short: 'Wed', long: 'Wednesday' },
  { day: 4, short: 'Thu', long: 'Thursday' }, { day: 5, short: 'Fri', long: 'Friday' }, { day: 6, short: 'Sat', long: 'Saturday' },
  { day: 0, short: 'Sun', long: 'Sunday' },
]
const EVENT_DAY_CHOICES = [0, 1, 2, 3, 5, 7]
const STALE_AFTER_MS = 45 * 60_000 // the schedule runs every 15 minutes
const hhmm = (time: string | null) => (time ?? '').slice(0, 5)

const NO_GAMES: GameSwitches[] = []

export default function RemindersPage() {
  const guest = useIsGuest()
  const now = useNow()
  // THM-10: the shared copy (reminderSettings.ts), so this page opens at once after the first visit
  const { data, error, setError, refresh: reload } = useShared(reminderData)
  const settings = data?.settings ?? null
  const games = data?.games ?? NO_GAMES
  const loaded = data !== null || error !== null
  const icons = useGameIcons(games)
  const refresh = useCallback(() => reload().catch(() => {}), [reload])

  // The status line also refreshes every five minutes while the page is open
  useEffect(() => {
    const id = setInterval(() => void refresh(), 5 * 60_000)
    return () => clearInterval(id)
  }, [refresh])

  // Show the change straight away, save it, and reload if saving fails.
  const saveSettings = async (patch: Partial<Settings>) => {
    if (!settings) return
    reminderData.change((d) => (d.settings ? { ...d, settings: { ...d.settings, ...patch } } : d))
    const { error: err } = await supabase.from('user_settings').update(patch).eq('user_id', settings.user_id)
    if (err) {
      setError(messageOf(err))
      await refresh()
    }
  }

  const saveGame = async (id: string, patch: Partial<GameSwitches>) => {
    reminderData.change((d) => ({ ...d, games: d.games.map((g) => (g.id === id ? { ...g, ...patch } : g)) }))
    const { error: err } = await supabase.from('games').update(patch).eq('id', id)
    if (err) {
      setError(messageOf(err))
      await refresh()
    }
  }

  const lastRun = settings?.last_reminder_run_at ? new Date(settings.last_reminder_run_at) : null
  const stale = lastRun ? now.getTime() - lastRun.getTime() > STALE_AFTER_MS : false
  const quietOn = !!settings?.quiet_start && !!settings?.quiet_end
  const workOn = !!settings?.work_start && !!settings?.work_end
  const toggleWorkDay = (day: number) => {
    if (!settings) return
    const days = settings.work_days.includes(day) ? settings.work_days.filter((d) => d !== day) : [...settings.work_days, day]
    void saveSettings({ work_days: days.sort((a, b) => a - b) })
  }

  // UX-3: status is one line under the title; settings split into "when to ping you" and "when to stay
  // quiet", each row a one-line summary with an ⓘ holding the full explanation.
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <PageTitle>Reminders</PageTitle>
        {settings && !guest && (
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
            <span className="gc-tag" data-tone={stale ? 'urgent' : !lastRun ? 'rest' : undefined}>
              {stale ? 'Not checking' : lastRun ? 'Running' : 'Waiting'}
            </span>
            <span>
              {lastRun ? (
                <span title={formatWhen(lastRun, now)}>Checked {formatDuration(Math.max(60_000, now.getTime() - lastRun.getTime()))} ago</span>
              ) : (
                'First check within 15 minutes'
              )}
              {' · '}{settings.reminder_channel === 'push' ? 'Your devices' : settings.reminder_channel === 'both' ? 'Discord and your devices' : 'Discord'}, every 15 minutes{' · '}
              <span title="Every time on this page uses it">{settings.timezone}</span>
            </span>
            <DiscordTest />
          </p>
        )}
      </div>

      {/* ACC-1: the reminder job only sends for accounts, so a guest's settings here are kept but never used */}
      {guest && (
        <Notice size="md">
          Reminders need an account. You can look around and set things up, but nothing is sent while you're a
          guest.
        </Notice>
      )}

      {error && <Notice tone="error" size="md">{error}</Notice>}
      {!loaded && <Loading />}
      {loaded && !settings && !error && <Notice size="md">No settings found for this account.</Notice>}
      {settings && stale && (
        <Notice tone="error" size="md">
          Reminders may have stopped. Check that the Supabase project isn&apos;t paused and that the schedule is still active.
        </Notice>
      )}

      {settings && (
        <div className="flex flex-col gap-8">
          {/* G2-2: Discord, my devices or both. A guest gets no reminders, so it's an account's choice */}
          {!guest && <PhoneNotifications settings={settings} now={now} onChannel={(c) => void saveSettings({ reminder_channel: c })} />}
          <div className="grid items-start gap-x-6 gap-y-8 lg:grid-cols-2">
            <section aria-labelledby="ping-h" className="flex flex-col gap-3">
              <h2 id="ping-h" className="text-base font-semibold">When to ping you</h2>
              <div className="overflow-hidden rounded-2xl border border-line bg-surface">
                <SheetRow label="Evening nudge">
                  <Setting summary="Unticked dailies, once an evening" more="One message listing unticked dailies, plus endgame and events that end within 24 hours.">
                    <Switch label="Evening nudge" on={settings.nudge_enabled} onChange={(on) => void saveSettings({ nudge_enabled: on })} />
                  </Setting>
                  {settings.nudge_enabled && (
                    <div className="mt-3">
                      <TimeField id="nudge-time" label="Send at" value={hhmm(settings.nudge_time)} onChange={(v) => void saveSettings({ nudge_time: v })} />
                    </div>
                  )}
                </SheetRow>

                {/* REM-6: off by default */}
                <SheetRow label="New day">
                  <Setting summary="When a game's day resets" more="A short message naming the games that reset. A reset during quiet or work hours arrives when they end.">
                    <Switch label="New day message" on={settings.reset_message_enabled} onChange={(on) => void saveSettings({ reset_message_enabled: on })} />
                  </Setting>
                </SheetRow>

                {/* REM-8: a mention makes Discord notify you even when the channel only notifies on mentions */}
                <SheetRow label="Mention me">
                  <MentionField key={settings.discord_user_id ?? ''} value={settings.discord_user_id} onSave={(id) => void saveSettings({ discord_user_id: id })} />
                </SheetRow>

                <SheetRow label="Events">
                  <Setting stack summary="Before an event ends" more="One message per event, with your progress note. Events marked as done are skipped.">
                    <label htmlFor="event-days" className="sr-only">Event reminder</label>
                    <Select
                      id="event-days"
                      value={settings.event_reminder_days}
                      onChange={(e) => void saveSettings({ event_reminder_days: Number(e.target.value) })}
                    >
                      {(EVENT_DAY_CHOICES.includes(settings.event_reminder_days) ? EVENT_DAY_CHOICES : [...EVENT_DAY_CHOICES, settings.event_reminder_days]).map((n) => (
                        <option key={n} value={n}>
                          {n === 0 ? 'Never' : n === 1 ? '1 day before' : `${n} days before`}
                        </option>
                      ))}
                    </Select>
                  </Setting>
                </SheetRow>

                <SheetRow label="Stamina">
                  <Setting summary="When a meter is nearly full" more="Sent once per fill-up, when a meter reaches 90% or the number you set for it in Games.">
                    <Link to="/games" className={buttonClass({ variant: 'link', size: 'sm' })}>
                      Levels <ChevronIcon size={14} />
                    </Link>
                  </Setting>
                </SheetRow>
              </div>
            </section>

            <section aria-labelledby="quiet-h" className="flex flex-col gap-3">
              <h2 id="quiet-h" className="text-base font-semibold">When to stay quiet</h2>
              <div className="overflow-hidden rounded-2xl border border-line bg-surface">
                <SheetRow label="Quiet hours">
                  <Setting summary="Pings wait until morning" more="Stamina pings and event reminders wait until quiet hours end. If a meter would fill during them, you get one ping 30 minutes before they start instead. The evening nudge is not affected.">
                    <Switch
                      label="Quiet hours"
                      on={quietOn}
                      onChange={(on) => void saveSettings(on ? { quiet_start: '23:00', quiet_end: '07:00' } : { quiet_start: null, quiet_end: null })}
                    />
                  </Setting>
                  {quietOn && (
                    <div className="mt-3 flex flex-wrap gap-x-6 gap-y-3">
                      <TimeField id="quiet-start" label="From" value={hhmm(settings.quiet_start)} onChange={(v) => void saveSettings({ quiet_start: v })} />
                      <TimeField id="quiet-end" label="Until" value={hhmm(settings.quiet_end)} onChange={(v) => void saveSettings({ quiet_end: v })} />
                    </div>
                  )}
                </SheetRow>

                {/* SUP-4: work hours behave like quiet hours, on the days picked here */}
                <SheetRow label="Work hours">
                  <Setting summary="Pings wait until work ends" more="Like quiet hours, on the days you pick: pings wait until work ends, and a meter that would fill during work is pinged 30 minutes before it starts.">
                    <Switch
                      label="Work hours"
                      on={workOn}
                      onChange={(on) => void saveSettings(on ? { work_start: '09:00', work_end: '18:00' } : { work_start: null, work_end: null })}
                    />
                  </Setting>
                  {workOn && (
                    <div className="mt-3 flex flex-col gap-3">
                      <div className="flex flex-wrap gap-x-6 gap-y-3">
                        <TimeField id="work-start" label="From" value={hhmm(settings.work_start)} onChange={(v) => void saveSettings({ work_start: v })} />
                        <TimeField id="work-end" label="Until" value={hhmm(settings.work_end)} onChange={(v) => void saveSettings({ work_end: v })} />
                      </div>
                      <div role="group" aria-label="Work days" className="flex flex-wrap gap-2 pl-1">
                        {WORK_DAYS.map((d) => (
                          <button
                            key={d.day}
                            type="button"
                            aria-pressed={settings.work_days.includes(d.day)}
                            aria-label={d.long}
                            onClick={() => toggleWorkDay(d.day)}
                            className="gc-chip"
                          >
                            <span>{d.short}</span>
                          </button>
                        ))}
                      </div>
                      {settings.work_days.length === 0 && <Notice>No days picked, so work hours never apply.</Notice>}
                      <p className="text-xs text-muted">A shift that runs past midnight counts as the day it starts on.</p>
                    </div>
                  )}
                </SheetRow>
              </div>
            </section>
          </div>

            <section aria-labelledby="per-game-h" className="flex flex-col gap-3">
              <h2 id="per-game-h" className="text-base font-semibold">Per game</h2>
              {games.length === 0 ? (
                <Notice>No games added yet.</Notice>
              ) : (
                <div className="overflow-hidden rounded-2xl border border-line bg-surface">
                  {/* Column headings once; each row's switches carry their full name for screen readers */}
                  <div aria-hidden="true" className={`${GAME_GRID} border-b border-line px-4 py-2 sm:px-5`}>
                    <span />
                    <span className="gc-label">Nudge</span>
                    <span className="gc-label">Stamina</span>
                    <span className="gc-label">Events</span>
                  </div>
                  <ul>
                    {games.map((g) => (
                      <li key={g.id} className={`${GAME_GRID} border-t border-line px-4 py-3 first:border-t-0 sm:px-5`}>
                        <span className="flex min-w-0 items-center gap-3">
                          <GameIcon presetId={g.preset_id} url={icons[g.id]} size={28} />
                          <span className="truncate text-sm font-semibold">{g.name}</span>
                        </span>
                        <Switch label={`${g.name} in the evening nudge`} on={g.notify_nudge} onChange={(on) => void saveGame(g.id, { notify_nudge: on })} />
                        <Switch label={`${g.name} stamina pings`} on={g.notify_stamina} onChange={(on) => void saveGame(g.id, { notify_stamina: on })} />
                        <Switch label={`${g.name} event reminders`} on={g.notify_events} onChange={(on) => void saveGame(g.id, { notify_events: on })} />
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
        </div>
      )}
    </div>
  )
}

const GAME_GRID = 'grid grid-cols-[minmax(0,1fr)_repeat(3,4.5rem)] items-center gap-x-2'

/** UX-3: a setting's one-line summary, with its control on the right (with `stack`, below it on a phone).
 * The ⓘ opens the full explanation underneath; it's a button, so it works by tap and keyboard too. */
function Setting({ summary, more, stack = false, children }: { summary: string; more: string; stack?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  return (
    <div className="flex flex-col gap-2">
      <div className={`flex items-center justify-between gap-x-4 gap-y-3 ${stack ? 'max-sm:flex-col max-sm:items-start' : ''}`}>
        <p className="flex items-center gap-1.5 text-sm">
          <span>{summary}</span>
          <button
            type="button"
            aria-expanded={open}
            aria-controls={id}
            aria-label={open ? 'Hide details' : 'More about this'}
            title={more}
            onClick={() => setOpen((o) => !o)}
            className="inline-grid size-6 place-items-center rounded-full text-muted hover:text-ink focus-visible:outline-2"
          >
            <InfoIcon size={15} />
          </button>
        </p>
        <div className="flex shrink-0 items-center">{children}</div>
      </div>
      {open && (
        <p id={id} className="text-sm text-muted">
          {more}
        </p>
      )}
    </div>
  )
}

const DISCORD_ID = /^[0-9]{17,20}$/

/** REM-8: your Discord user ID. Saved when it looks right (Enter or leaving the box); empty turns mentions off.
 * Keyed on the saved value, so a change from another device starts a fresh draft. */
function MentionField({ value, onSave }: { value: string | null; onSave: (id: string | null) => void }) {
  const [draft, setDraft] = useState(value ?? '')
  const [problem, setProblem] = useState<string | null>(null)

  const save = () => {
    const id = draft.replace(/\D/g, '') // a pasted "<@123…>" or spaces still work
    if (id === (value ?? '')) return setProblem(null)
    if (id && !DISCORD_ID.test(id)) return setProblem('A Discord user ID is a number of 17 to 20 digits.')
    setProblem(null)
    setDraft(id)
    onSave(id || null)
  }

  return (
    <div className="flex flex-col gap-3">
      <Setting
        summary="@mention you so your phone buzzes"
        more="Every message @mentions you, so Discord notifies your phone even if the channel only notifies on mentions. Only you are pinged. To get your ID: Discord settings → Advanced → Developer Mode on, then right-click (or long-press) your name → Copy User ID."
      >
        {null}
      </Setting>
      <form
        className="flex flex-wrap items-center gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          save()
        }}
      >
        <label htmlFor="discord-id" className="gc-label">User ID</label>
        <Input
          id="discord-id"
          inputMode="numeric"
          autoComplete="off"
          placeholder="Off"
          value={draft}
          aria-invalid={problem ? true : undefined}
          aria-describedby={problem ? 'discord-id-problem' : undefined}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={save}
          className="w-56 max-w-full"
        />
        {value && <span className="gc-tag">On</span>}
      </form>
      {problem && <p id="discord-id-problem" className="text-xs text-urgent">{problem}</p>}
    </div>
  )
}

function TimeField({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (value: string) => void }) {
  return (
    <div className="flex items-center gap-3">
      <label htmlFor={id} className="gc-label">{label}</label>
      <Input
        id={id}
        type="time"
        value={value}
        onChange={(e) => {
          if (/^\d{2}:\d{2}$/.test(e.target.value)) onChange(e.target.value)
        }}
      />
    </div>
  )
}

/** SET-5: sends one test message through the reminder webhook (discord-test function), so you can check
 *  Discord still reaches your phone. Accounts only; at most one a minute. */
function DiscordTest() {
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | string>('idle')
  async function send() {
    setState('sending')
    const { data, error } = await supabase.functions.invoke('discord-test', { method: 'POST' })
    if (!error && data?.sent) return setState('sent')
    let message = 'Could not send the test. Try again.'
    try {
      const body = await (error as { context?: Response }).context?.json()
      if (body?.error) message = body.error
    } catch { /* keep the plain message */ }
    setState(message)
  }
  const label = state === 'sending' ? 'Sending…' : state === 'sent' ? 'Sent: check Discord' : 'Send a test message'
  const problem = state !== 'idle' && state !== 'sending' && state !== 'sent' ? state : null
  return (
    <span className="inline-flex items-center gap-2">
      {' · '}
      <button
        type="button"
        disabled={state === 'sending'}
        onClick={() => void send()}
        className="min-h-11 text-ink underline underline-offset-4 disabled:opacity-60"
      >
        {label}
      </button>
      {problem && <span role="status" className="text-urgent">{problem}</span>}
    </span>
  )
}
