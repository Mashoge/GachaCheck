// Discord reminders. A schedule calls this every 15 minutes.
//
//   POST /functions/v1/remind            sends what is due and records it in notify_log
//   POST /functions/v1/remind?dry=1      sends nothing; returns what it would send
//   POST /functions/v1/remind?dry=1&at=2026-11-12T13:05:00Z   dry run as if it were that time
//
// Every call needs the header  x-cron-secret: <CRON_SECRET>.
// Secrets (set with `supabase secrets set`, never committed): CRON_SECRET, DISCORD_WEBHOOK_URL.
// Optional setting: APP_URL (the address of the app) adds an "Open GachaCheck" link to each message.
// Once a day it also reads Genshin's announcement feed and adds new events (see _shared/genshinFeed.ts),
// and deletes your pictures of events that ended over a day ago (EVT-15, _shared/eventPictures.ts).
// A dry run shows what the feed would add and which pictures would go, without changing anything.
// REM-8: with a Discord user ID in your settings, every message @mentions you (only you).

import { createClient } from 'npm:@supabase/supabase-js@2'
import {
  buildReminders, discordBody, inQuietHours, inWorkHours, isHeld, lastNudgeTime, toMessages, whatsLeft, withoutRepeatedEvents,
  type Completions, type Reminder, type ReminderEvent, type ReminderGame, type ReminderSettings,
} from '../_shared/reminders.ts'
import { meterStates } from '../_shared/stamina.ts'
import { endgameCycleUpdates, type CatalogCycle, type CycleGame } from '../_shared/endgameCycles.ts'
import { FEED_REGIONS, feedUrl, laterEndDate, pickFeedEvents, type FeedResult } from '../_shared/genshinFeed.ts'
import { endedPictures, type CatalogEventPicture, type OwnEventPicture } from '../_shared/eventPictures.ts'
import { discordStillNeeded, pushItems, sendToDevices, vapidFromEnv, type Channel } from '../_shared/pushDelivery.ts'
import { collectorProblems, feedProblems, helperProblems, type CollectorRun, type HealthProblem } from '../_shared/health.ts'

const IMPORT_EVERY_MS = 20 * 3_600_000 // about once a day; a failed read is retried on the next run

type Db = ReturnType<typeof adminClient>
type FeedGame = ReminderGame & { user_id: string; preset_id: string | null; server: string | null; created_at?: string }

// One read per region per run, shared by every user on that server
const feedCache = new Map<string, Promise<unknown>>()
function readFeed(region: string) {
  if (!feedCache.has(region)) {
    feedCache.set(
      region,
      fetch(feedUrl(region), { signal: AbortSignal.timeout(8000) }).then((res) => {
        if (!res.ok) throw new Error(`Genshin feed answered ${res.status}`)
        return res.json()
      }),
    )
  }
  return feedCache.get(region)!
}

// What the feed has for this user's Genshin game, or why there is nothing to read
async function genshinFeedFor(games: FeedGame[], now: Date): Promise<{ game: FeedGame; result: FeedResult } | { skip: string }> {
  const game = games.find((g) => g.preset_id === 'genshin')
  if (!game) return { skip: 'no Genshin game' }
  const region = FEED_REGIONS[game.server ?? '']
  if (!region) return { skip: `the feed is only set up for the Asia server (this game is on "${game.server}")` }
  return { game, result: pickFeedEvents(await readFeed(region), now, game.timezone) }
}

// Adds new events (each notice once; hidden or edited ones are left alone) and the Stygian Onslaught date
async function importGenshin(db: Db, userId: string, game: FeedGame, result: FeedResult) {
  let added = 0
  if (result.events.length > 0) {
    const { data, error } = await db
      .from('events')
      .upsert(
        result.events.map((e) => ({
          user_id: userId, game_id: game.id, name: e.name, ends_at: e.endsAt, source: 'genshin_feed', external_id: e.externalId,
          image_url: e.imageUrl,
        })),
        { onConflict: 'user_id,external_id', ignoreDuplicates: true },
      )
      .select('id')
    if (error) throw error
    added = data.length

    // EVT-16: events added before the art arrived get their banner once (only where none is set yet)
    for (const e of result.events) {
      if (!e.imageUrl) continue
      const { error: artError } = await db
        .from('events')
        .update({ image_url: e.imageUrl })
        .eq('user_id', userId)
        .eq('external_id', e.externalId)
        .is('image_url', null)
      if (artError) throw artError
    }
  }

  let stygian: string | null = null
  const task = game.tasks.find((t) => t.preset_key === 'stygian')
  if (result.stygian && task) {
    const current = task.cycle_ends_at
    if (laterEndDate(current, result.stygian.endsAt) !== current) {
      const { error } = await db
        .from('tasks')
        .update({ cycle_ends_at: result.stygian.endsAt, ...(result.stygian.startDay ? { cycle_anchor: result.stygian.startDay } : {}) })
        .eq('id', task.id)
      if (error) throw error
      stygian = result.stygian.endsAt
    }
  }
  return { added, stygian }
}

const PICTURE_BUCKET = 'character-art' // EVT-11: event pictures live with the character pictures

// EVT-15: this user's pictures of events that ended over a day ago. With `apply`, the files are removed
// first and then the paths cleared, so a failure never leaves a row pointing at a missing file for long
// (and the event has ended anyway, so nothing shows it).
async function cleanEndedPictures(db: Db, userId: string, now: Date, apply: boolean) {
  const [ownRes, marksRes] = await Promise.all([
    db.from('events').select('id, ends_at, picture_path').eq('user_id', userId).not('picture_path', 'is', null).lt('ends_at', now.toISOString()),
    db.from('user_event_state').select('event_id, picture_path, catalog_events(ends_local, time_basis, utc_offset_minutes)').eq('user_id', userId).not('picture_path', 'is', null),
  ])
  if (ownRes.error) throw ownRes.error
  if (marksRes.error) throw marksRes.error
  const ended = endedPictures(ownRes.data as OwnEventPicture[], marksRes.data as unknown as CatalogEventPicture[], now)
  if (!apply || ended.paths.length === 0) return { pictures: ended.paths.length }

  const { error: removeError } = await db.storage.from(PICTURE_BUCKET).remove(ended.paths)
  if (removeError) throw removeError
  if (ended.ownIds.length > 0) {
    const { error } = await db.from('events').update({ picture_path: null }).in('id', ended.ownIds)
    if (error) throw error
  }
  if (ended.catalogEventIds.length > 0) {
    const { error } = await db.from('user_event_state').update({ picture_path: null }).eq('user_id', userId).in('event_id', ended.catalogEventIds)
    if (error) throw error
  }
  return { pictures: ended.paths.length }
}

const GAME_COLUMNS =
  'id, user_id, name, preset_id, created_at, server, timezone, daily_reset_time, weekly_reset_day, notify_nudge, notify_stamina, notify_events, skipped_until, ' +
  'tasks(id, title, preset_key, frequency, category, hidden, optional, archived, weekly_target, monthly_day, cycle_anchor, cycle_days, cycle_ends_at, skipped_until), ' +
  'stamina_meters(id, name, cap, minutes_per_point, fills_when_full_of, current_value, value_recorded_at, confirmed_at, ping_at), ' +
  'game_timers(id, key, ready_at, value, max)'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body, null, 2), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } })

function adminClient() {
  const url = Deno.env.get('SUPABASE_URL')
  const keys = Deno.env.get('SUPABASE_SECRET_KEYS')
  const key = (keys ? JSON.parse(keys)['default'] : undefined) ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !key) throw new Error('Supabase URL or server key is missing from the function environment')
  return createClient(url, key, { auth: { persistSession: false } })
}

async function sendToDiscord(webhook: string, content: string, discordUserId?: string | null) {
  const res = await fetch(webhook, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(discordBody(content, discordUserId)),
  })
  if (!res.ok) throw new Error(`Discord answered ${res.status}`)
}

Deno.serve(async (req) => {
  feedCache.clear() // a warm instance must not reuse yesterday's feed
  const secret = Deno.env.get('CRON_SECRET')
  if (!secret) return json({ error: 'CRON_SECRET is not set' }, 500)
  if (req.headers.get('x-cron-secret') !== secret) return json({ error: 'Not allowed' }, 401)

  const params = new URL(req.url).searchParams
  const dry = params.get('dry') === '1'
  const at = dry ? params.get('at') : null // a pretend time is only allowed in a dry run
  const now = at ? new Date(at) : new Date()
  if (Number.isNaN(now.getTime())) return json({ error: 'Bad "at" time' }, 400)

  const webhook = Deno.env.get('DISCORD_WEBHOOK_URL')
  const appUrl = Deno.env.get('APP_URL')?.trim()
  const vapid = vapidFromEnv((k) => Deno.env.get(k)) // G2-2: phone notifications, once the key pair is set
  if (!dry && !webhook) return json({ error: 'DISCORD_WEBHOOK_URL is not set' }, 500)

  try {
    const db = adminClient()
    const since = new Date(now.getTime() - 62 * 86_400_000).toISOString()
    const [settingsRes, gamesRes, completionsRes, eventsRes] = await Promise.all([
      db.from('user_settings').select('user_id, timezone, nudge_enabled, nudge_time, quiet_start, quiet_end, work_start, work_end, work_days, event_reminder_days, reset_message_enabled, discord_user_id, last_event_import_at, reminder_channel'),
      db.from('games').select(GAME_COLUMNS).order('sort_order'),
      db.from('completions').select('task_id, completed_at').gte('completed_at', since),
      // user_events = each user's own events plus the shared catalog events for their games (hidden ones left out)
      db.from('user_events').select('id, origin, user_id, game_id, name, starts_at, ends_at, note, remind, completed_at').gt('ends_at', now.toISOString()).is('completed_at', null),
    ])
    if (settingsRes.error) throw settingsRes.error
    // ACC-1: reminders only go to accounts. Guests share the one Discord webhook's channel otherwise.
    const { data: accountRows, error: accountsError } = await db.rpc('account_user_ids')
    if (accountsError) throw accountsError
    const accounts = new Set((accountRows ?? []) as string[])

    // G2-7: what the failure alerts look at. A problem reading these never stops the reminders.
    let health: { runs: CollectorRun[]; keys: { user_id: string; last_used_at: string | null }[]; admins: Set<string> } | null = null
    try {
      const [runsRes, keysRes, adminsRes] = await Promise.all([
        db.from('collector_runs').select('source, ok, found, note, at').gte('at', new Date(now.getTime() - 14 * 86_400_000).toISOString()),
        db.from('sync_keys').select('user_id, last_used_at'),
        db.from('app_admins').select('user_id'),
      ])
      for (const r of [runsRes, keysRes, adminsRes]) if (r.error) throw r.error
      const admins = new Set(((adminsRes.data ?? []) as { user_id: string }[]).map((a) => a.user_id).filter((id) => accounts.has(id)))
      health = {
        runs: (runsRes.data ?? []) as CollectorRun[],
        keys: (keysRes.data ?? []) as { user_id: string; last_used_at: string | null }[],
        // The collector belongs to whoever runs the app; with no admin set, every account hears about it
        admins: admins.size > 0 ? admins : accounts,
      }
    } catch (err) {
      console.error('Could not read what the failure alerts need (skipped this run):', err)
    }
    const healthFor = (userId: string, lastImport: string | null, games: FeedGame[]): HealthProblem[] => {
      if (!health || !accounts.has(userId)) return []
      const genshin = games.find((g) => g.preset_id === 'genshin')
      return [
        ...(health.admins.has(userId) ? collectorProblems(health.runs, now) : []),
        ...helperProblems(userId, health.keys.filter((k) => k.user_id === userId).map((k) => k.last_used_at), now),
        ...feedProblems(userId, !!genshin, lastImport, genshin?.created_at ?? null, now),
      ]
    }
    if (gamesRes.error) throw gamesRes.error
    if (completionsRes.error) throw completionsRes.error
    if (eventsRes.error) throw eventsRes.error

    // EVT-10: confirmed endgame cycles from the shared catalog (e.g. WuWa Endstate Matrix from the Patch Notes)
    const { data: cycleRows, error: cyclesError } = await db
      .from('catalog_events')
      .select('game, server_scope, task_preset_key, ends_local, time_basis, utc_offset_minutes')
      .eq('status', 'confirmed')
      .eq('kind', 'endgame_cycle')
      .not('ends_local', 'is', null)
    if (cyclesError) throw cyclesError
    const cycles = (cycleRows ?? []) as CatalogCycle[]
    // A catalog event is shared, so its id is the same for every user. The "already sent" key is
    // built from the id, so the user is added to it here; own events keep the keys they always had.
    const allEvents = (eventsRes.data as unknown as (ReminderEvent & { user_id: string; origin: string })[]).map((e) =>
      e.origin === 'catalog' ? { ...e, id: `${e.id}:${e.user_id}` } : e,
    )

    const allGames = gamesRes.data as unknown as FeedGame[]
    const completions: Completions = new Map()
    for (const c of completionsRes.data as { task_id: string; completed_at: string }[]) {
      const list = completions.get(c.task_id) ?? []
      list.push(c.completed_at)
      completions.set(c.task_id, list)
    }

    // ACC-1: guests unused for 7 days go, with everything they made. A failure here never stops reminders.
    let idleGuestsDeleted: number | string = 0
    if (!dry) {
      const { data: removed, error: removeError } = await db.rpc('delete_idle_guests')
      idleGuestsDeleted = removeError ? `failed: ${removeError.message}` : (removed as number)
    }

    const report = []
    for (const settings of settingsRes.data as (ReminderSettings & { last_event_import_at: string | null })[]) {
      // One user's problem must not stop the others.
      try {
        const games = allGames.filter((g) => g.user_id === settings.user_id)

        // EVT-10: fill in endgame end dates from the catalog before the reminders are built, so tonight's
        // nudge already uses them. A dry run only reports them.
        const cycleUpdates = endgameCycleUpdates(cycles, games as unknown as CycleGame[], now)
        for (const u of cycleUpdates) {
          if (!dry) {
            const { error } = await db
              .from('tasks')
              .update({ cycle_ends_at: u.cycle_ends_at, ...(u.cycle_anchor ? { cycle_anchor: u.cycle_anchor } : {}) })
              .eq('id', u.taskId)
            if (error) throw error
          }
          const task = games.find((g) => g.id === u.gameId)?.tasks.find((t) => t.id === u.taskId)
          if (task) {
            task.cycle_ends_at = u.cycle_ends_at
            if (u.cycle_anchor) task.cycle_anchor = u.cycle_anchor
          }
        }
        const events = allEvents.filter((e) => e.user_id === settings.user_id)
        const due = accounts.has(settings.user_id) ? buildReminders(settings, games, completions, now, events) : []

        if (dry) {
          // What the Genshin import would add right now (nothing is saved)
          let feed: unknown
          try {
            const read = await genshinFeedFor(games, now)
            feed = 'skip' in read
              ? { skipped: read.skip }
              : {
                  // Events already added (or hidden) are skipped by the real import
                  eventsInFeed: read.result.events.map((e) => `${e.name} (ends ${e.endsAt})`),
                  stygianEndsAt: read.result.stygian?.endsAt ?? null,
                  skippedByRules: read.result.skipped.map((s) => `${s.name}: ${s.reason}`),
                  lastImport: settings.last_event_import_at,
                }
          } catch (err) {
            feed = { error: err instanceof Error ? err.message : String(err) }
          }

          const sent = new Set<string>()
          if (due.length > 0) {
            const { data, error } = await db.from('notify_log').select('dedupe_key').in('dedupe_key', due.map((r) => r.key))
            if (error) throw error
            for (const row of data) sent.add(row.dedupe_key)
          }
          report.push({
            wouldSend: due.filter((r) => !sent.has(r.key)).map((r) => ({ kind: r.kind, text: r.text })),
            alreadySent: due.filter((r) => sent.has(r.key)).map((r) => r.kind),
            status: {
              lastNudgeTime: lastNudgeTime(settings, now).toISOString(),
              nudgeEnabled: settings.nudge_enabled,
              quietHoursNow: inQuietHours(settings, now),
              workHoursNow: inWorkHours(settings, now),
              meters: games.flatMap((g) =>
                meterStates(g.stamina_meters, now).filter((m) => !m.isOverflow).map((m) => `${g.name}: ${m.name} ${m.value}/${m.cap}`),
              ),
              left: whatsLeft(games, completions, now, events).map((g) => ({
                game: g.game,
                dailies: g.dailies,
                weeklies: g.weeklies,
                endgame: g.endgame.map((e) => `${e.title} (ends ${e.endsAt.toISOString()})`),
                events: g.events.map((e) => `${e.name} (ends ${e.endsAt.toISOString()})`),
              })),
              openEvents: events.length,
              resetMessage: settings.reset_message_enabled ?? false,
              mentions: settings.discord_user_id ? 'on' : 'off',
              channel: (settings as { reminder_channel?: string }).reminder_channel ?? 'discord',
              phoneNotifications: vapid ? 'key pair set' : 'VAPID keys not set',
              endedPictures: await cleanEndedPictures(db, settings.user_id, now, false).catch((err) => ({ error: err instanceof Error ? err.message : String(err) })),
              genshinFeed: feed,
              endgameDates: cycleUpdates.map((u) => `${u.presetKey}: ends ${u.cycle_ends_at}${u.cycle_anchor ? ` (from ${u.cycle_anchor})` : ''}`),
              health: healthFor(settings.user_id, settings.last_event_import_at, games).map((p) => p.text),
            },
          })
          continue
        }

        // Claim each reminder in notify_log first; a key that is already there is skipped,
        // so two overlapping runs can never send the same reminder twice.
        const fresh: Reminder[] = []
        for (const r of due) {
          const { data, error } = await db
            .from('notify_log')
            .upsert({ user_id: settings.user_id, kind: r.kind, dedupe_key: r.key }, { onConflict: 'dedupe_key', ignoreDuplicates: true })
            .select('id')
          if (error) throw error
          if (data.length > 0) fresh.push(r)
        }

        // G2-2: my devices first (when they're one of my channels), then Discord when it's still needed
        const channel = ((settings as { reminder_channel?: string }).reminder_channel ?? 'discord') as Channel
        const toDevices = async (items: { kind: string; key: string; text: string }[]) => {
          if (channel === 'discord' || !vapid || items.length === 0) return null
          try {
            return await sendToDevices(db, settings.user_id, pushItems(items, settings.timezone, appUrl), vapid)
          } catch (err) {
            console.error('Phone notifications failed (Discord gets them if it has to):', err)
            return null
          }
        }

        let sentCount = 0
        const toSend = withoutRepeatedEvents(fresh, settings, games, completions, now, events)
        const pushed = await toDevices(toSend)
        for (const message of discordStillNeeded(channel, pushed) ? toMessages(toSend) : []) {
          try {
            // <…> keeps Discord from adding a large link preview
            await sendToDiscord(webhook!, appUrl ? `${message.content}\n\n[Open GachaCheck](<${appUrl}>)` : message.content, settings.discord_user_id)
            sentCount += message.keys.length
          } catch (err) {
            // Not delivered: release the claim so the next run tries again.
            await db.from('notify_log').delete().in('dedupe_key', message.keys)
            throw err
          }
        }
        if (!discordStillNeeded(channel, pushed)) sentCount += toSend.length
        // G2-7: something broken, once per problem, held like any reminder in quiet or work hours.
        // A problem here never blocks anything else.
        let alerts = 0
        try {
          const problems = isHeld(settings, now) ? [] : healthFor(settings.user_id, settings.last_event_import_at, games)
          const freshProblems: HealthProblem[] = []
          for (const p of problems) {
            const { data, error } = await db
              .from('notify_log')
              .upsert({ user_id: settings.user_id, kind: 'health', dedupe_key: p.key }, { onConflict: 'dedupe_key', ignoreDuplicates: true })
              .select('id')
            if (error) throw error
            if (data.length > 0) freshProblems.push(p)
          }
          if (freshProblems.length > 0) {
            try {
              const pushedAlerts = await toDevices(freshProblems.map((p) => ({ kind: 'health', key: p.key, text: p.text })))
              if (discordStillNeeded(channel, pushedAlerts)) await sendToDiscord(webhook!, freshProblems.map((p) => p.text).join('\n\n'), settings.discord_user_id)
              alerts = freshProblems.length
            } catch (err) {
              await db.from('notify_log').delete().in('dedupe_key', freshProblems.map((p) => p.key))
              throw err
            }
          }
        } catch (err) {
          console.error('Failure alerts could not be sent (will retry next run):', err)
        }

        // Genshin events, about once a day. A problem here never blocks the reminders above.
        let imported: unknown = null
        let cleaned: unknown = null
        const lastImport = settings.last_event_import_at ? new Date(settings.last_event_import_at).getTime() : 0
        if (now.getTime() - lastImport >= IMPORT_EVERY_MS) {
          try {
            const read = await genshinFeedFor(games, now)
            if ('skip' in read) imported = { skipped: read.skip }
            else imported = await importGenshin(db, settings.user_id, read.game, read.result)
            const { error } = await db.from('user_settings').update({ last_event_import_at: now.toISOString() }).eq('user_id', settings.user_id)
            if (error) throw error
          } catch (err) {
            console.error('Genshin event import failed (will retry next run):', err)
            imported = { error: err instanceof Error ? err.message : String(err) }
          }
          // EVT-15, on the same daily rhythm. A problem here is retried tomorrow and never blocks anything.
          try {
            cleaned = await cleanEndedPictures(db, settings.user_id, now, true)
          } catch (err) {
            console.error('Removing pictures of ended events failed (will retry tomorrow):', err)
            cleaned = { error: err instanceof Error ? err.message : String(err) }
          }
        }

        report.push({ due: due.length, sent: sentCount, ...(alerts ? { alerts } : {}), ...(imported ? { genshinImport: imported } : {}), ...(cleaned ? { endedPictures: cleaned } : {}) })

        // Shown on the Reminders page as "Last checked"
        const { error: stampError } = await db.from('user_settings').update({ last_reminder_run_at: now.toISOString() }).eq('user_id', settings.user_id)
        if (stampError) console.error('Could not save the last-checked time:', stampError.message)
      } catch (err) {
        console.error('Reminder run failed for one user:', err)
        report.push({ error: err instanceof Error ? err.message : String(err) })
      }
    }

    console.log(`remind ${dry ? '(dry run) ' : ''}at ${now.toISOString()}: ${JSON.stringify(dry ? report.length : report)}`)
    return json({ dryRun: dry, now: now.toISOString(), users: report, idleGuestsDeleted })
  } catch (err) {
    console.error('Reminder run failed:', err)
    const message = err instanceof Error ? err.message : (err as { message?: string })?.message ?? String(err)
    return json({ error: message }, 500)
  }
})
