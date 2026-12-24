// STA-5: the parts of the Genshin sync helper that don't touch the network or your files, so they can be
// tested (lib.test.mjs). The helper itself is genshin-sync.mjs.
import { createHash } from 'node:crypto'

// HoYoLAB's Real-Time Notes for Genshin, on the overseas (HoYoLAB) servers
export const NOTES_URL = 'https://bbs-api-os.hoyolab.com/game_record/genshin/api/dailyNote'
/** G2-15: the Battle Chronicle summary, which has exploration per region. */
export const INDEX_URL = 'https://bbs-api-os.hoyolab.com/game_record/genshin/api/index'
// The request signature the HoYoLAB website uses (overseas), as used by open-source tools such as
// genshin.py. HoYoLAB can change it; if it does, requests are refused and the helper says so.
export const DS_SALT = '6s25p5ox5y14umn1p61aqyyvbvvl3lrt'
export const TASK_NAME = 'GachaCheck Genshin sync'

/** The HoYoLAB server for a Genshin UID: the digits before the last eight say which region it's on. */
export function serverFor(uid) {
  const text = String(uid ?? '').trim()
  if (!/^\d{9,10}$/.test(text)) return null
  return { 6: 'os_usa', 7: 'os_euro', 8: 'os_asia', 18: 'os_asia', 9: 'os_cht' }[text.slice(0, -8)] ?? null
}

/** The DS header: "<seconds>,<6 random letters>,<md5 of salt, time and letters>". */
export function dynamicSecret(seconds = Math.floor(Date.now() / 1000), letters = randomLetters()) {
  const hash = createHash('md5').update(`salt=${DS_SALT}&t=${seconds}&r=${letters}`).digest('hex')
  return `${seconds},${letters},${hash}`
}

function randomLetters(n = 6) {
  const abc = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ'
  return Array.from({ length: n }, () => abc[Math.floor(Math.random() * abc.length)]).join('')
}

/**
 * Reads the HoYoLAB cookies you paste in setup: either the three values one by one, or a whole cookie
 * line ("ltuid_v2=…; ltoken_v2=…"). Only these three are kept; anything else in the line is dropped.
 */
export function pickCookies(text) {
  const out = {}
  for (const part of String(text ?? '').split(';')) {
    const i = part.indexOf('=')
    if (i < 0) continue
    const name = part.slice(0, i).trim()
    const value = part.slice(i + 1).trim()
    if (['ltuid_v2', 'ltoken_v2', 'ltmid_v2'].includes(name) && value) out[name] = value
  }
  return out
}

export function cookieHeader({ ltuid_v2, ltoken_v2, ltmid_v2 }) {
  return [`ltuid_v2=${ltuid_v2}`, `ltoken_v2=${ltoken_v2}`, ltmid_v2 ? `ltmid_v2=${ltmid_v2}` : null].filter(Boolean).join('; ')
}

/** The request for your notes: address and headers, signed like the HoYoLAB website. */
export function notesRequest(config, seconds, letters) {
  return recordRequest(NOTES_URL, config, seconds, letters)
}

/** G2-15: the request for your Battle Chronicle summary (exploration), signed the same way. */
export function indexRequest(config, seconds, letters) {
  return recordRequest(INDEX_URL, config, seconds, letters)
}

function recordRequest(base, config, seconds, letters) {
  const url = `${base}?role_id=${encodeURIComponent(config.uid)}&server=${serverFor(config.uid)}`
  return {
    url,
    headers: {
      Cookie: cookieHeader(config.cookies),
      DS: dynamicSecret(seconds, letters),
      'x-rpc-app_version': '1.5.0',
      'x-rpc-client_type': '5',
      'x-rpc-language': 'en-us',
      Origin: 'https://act.hoyolab.com',
      Referer: 'https://act.hoyolab.com/',
      Accept: 'application/json',
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36',
    },
  }
}

/**
 * What GachaCheck needs from your notes: Resin, seconds until it's full, and whether commissions are done
 * (all finished and the bonus claimed from Katheryne). Newer notes also carry a daily_task block; it's
 * used when the older fields are missing. G2-14 adds weekly boss discounts, Realm Currency, expeditions and
 * the Parametric Transformer; any of those HoYoLAB leaves out is sent as nothing (null) and left alone.
 */
export function syncFromNotes(data) {
  const resin = Number(data?.current_resin)
  if (!Number.isInteger(resin) || resin < 0) throw new Error('HoYoLAB sent notes without a Resin number.')
  const fullIn = Math.max(0, Math.round(Number(data?.resin_recovery_time ?? 0)) || 0)
  const task = data?.daily_task ?? {}
  const finished = Number(data?.finished_task_num ?? task.finished_num ?? 0)
  const total = Number(data?.total_task_num ?? task.total_num ?? 0)
  const claimed = Boolean(data?.is_extra_task_reward_received ?? task.is_extra_task_reward_received)
  return {
    resin, maxResin: Number(data?.max_resin) || null, fullIn, finished, total, claimed,
    commissions: total > 0 && finished >= total && claimed,
    ...extrasFromNotes(data),
    story: storyFromNotes(data),
  }
}

/**
 * G2-15: your Archon Quests as the notes show them (the ones in progress, with their act and title), and
 * whether every main quest is done. Null when the notes don't have them or Archon Quests aren't open yet.
 */
export function storyFromNotes(data) {
  const p = data?.archon_quest_progress
  if (!p || typeof p !== 'object' || p.is_open_archon_quest === false) return null
  const text = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '')
  const quests = (Array.isArray(p.list) ? p.list : []).slice(0, 20)
    .map((q) => ({ num: text(q?.chapter_num, 80), title: text(q?.chapter_title, 120), status: text(q?.status, 40) }))
    .filter((q) => q.title)
  return { quests, all_main_done: Boolean(p.is_finish_all_mainline) }
}

/**
 * G2-15: exploration per region from the Battle Chronicle summary, as percents with one decimal
 * (HoYoLAB sends tenths: 890 is 89.0%). Only the regions themselves, not their parts.
 */
export function explorationFromIndex(data) {
  const list = Array.isArray(data?.world_explorations) ? data.world_explorations : []
  const out = {}
  for (const r of list) {
    if (r?.parent_id || typeof r?.name !== 'string' || !r.name.trim()) continue
    const n = Number(r.exploration_percentage)
    if (!Number.isFinite(n) || n < 0) continue
    if (Object.keys(out).length >= 30) break
    out[r.name.trim().slice(0, 60)] = Math.min(100, Math.round(n) / 10)
  }
  return Object.keys(out).length > 0 ? out : null
}

const whole = (v) => {
  const n = Number(v)
  return v !== null && v !== undefined && v !== '' && Number.isFinite(n) && n >= 0 ? Math.round(n) : null
}

/** G2-14: the weekly boss discounts, Realm Currency, expeditions and the Transformer, as the sync takes them. */
export function extrasFromNotes(data) {
  const realmMax = whole(data?.max_home_coin)
  const realm = realmMax ? whole(data?.current_home_coin) : null // 0 max = Serenitea Pot not unlocked
  const trips = Array.isArray(data?.expeditions) ? data.expeditions : null
  const left = trips ? trips.filter((e) => e?.status !== 'Finished').map((e) => whole(e?.remained_time) ?? 0) : []
  const t = data?.transformer
  const tr = t?.recovery_time
  return {
    bossesLeft: whole(data?.remain_resin_discount_num),
    bossesLimit: whole(data?.resin_discount_num_limit),
    realm,
    realmMax: realm === null ? null : realmMax,
    realmFullIn: realm === null ? null : whole(data?.home_coin_recovery_time) ?? 0,
    expeditionsOut: trips ? trips.length : whole(data?.current_expedition_num),
    expeditionsMax: whole(data?.max_expedition_num),
    expeditionsBack: trips ? trips.length - left.length : null,
    expeditionsIn: trips ? Math.max(0, ...left) : null,
    // Not unlocked: null. Ready: 0. Otherwise the seconds left (HoYoLAB gives days, hours, minutes, seconds)
    transformerIn: !t || t.obtained === false ? null
      : tr?.reached ? 0
        : ((whole(tr?.Day) ?? 0) * 86400 + (whole(tr?.Hour) ?? 0) * 3600 + (whole(tr?.Minute) ?? 0) * 60 + (whole(tr?.Second) ?? 0)),
  }
}

/** The body for GachaCheck's sync_genshin, from syncFromNotes. */
export function syncBody(helperKey, sync) {
  return {
    p_key: helperKey, p_resin: sync.resin, p_full_in: sync.fullIn, p_commissions: sync.commissions,
    p_bosses_left: sync.bossesLeft ?? null, p_bosses_limit: sync.bossesLimit ?? null,
    p_realm: sync.realm ?? null, p_realm_max: sync.realmMax ?? null, p_realm_full_in: sync.realmFullIn ?? null,
    p_expeditions_out: sync.expeditionsOut ?? null, p_expeditions_max: sync.expeditionsMax ?? null,
    p_expeditions_back: sync.expeditionsBack ?? null, p_expeditions_in: sync.expeditionsIn ?? null,
    p_transformer_in: sync.transformerIn ?? null,
    // G2-15: only when there's something, so a GachaCheck without them yet still takes the rest
    ...(sync.story ? { p_story: sync.story } : {}),
    ...(sync.exploration ? { p_exploration: sync.exploration } : {}),
  }
}

/** HoYoLAB's answer codes, in words, with what to do. */
export function explainRetcode(retcode, message = '') {
  switch (retcode) {
    case 0:
      return null
    case -100:
    case -101:
    case 10001:
      return 'HoYoLAB says you are not logged in: your cookies have expired. Log in on hoyolab.com again, then run setup again with the new cookies.'
    case 10102:
      return 'Real-Time Notes are turned off. On hoyolab.com, open your Battle Chronicle settings and turn on Real-Time Notes for Genshin.'
    case 1034:
    case 5003:
    case 10035:
    case 10041:
      return 'HoYoLAB wants a check that you are human. Open hoyolab.com in your browser and view your Real-Time Notes once; the helper will try again in 15 minutes.'
    case 10101:
    case -110:
      return 'HoYoLAB says too many requests. The helper will try again in 15 minutes.'
    case 1008:
      return 'HoYoLAB could not find that Genshin UID on this account. Run setup again and check the UID.'
    case -10001:
    case -10002:
      return `HoYoLAB refused the request (${message || retcode}). Its request signing may have changed; the helper needs an update.`
    default:
      return `HoYoLAB answered with code ${retcode}${message ? `: ${message}` : ''}.`
  }
}

/** One line for the log and the console, with no secrets in it. */
export function summary(sync, result) {
  const commissions = { ticked: 'ticked', already: 'already ticked', not_done: 'not done yet', no_task: 'no task to tick' }[result?.commissions] ?? 'unknown'
  if (result?.skipped === 'too_soon') return 'Skipped: the last update was less than a minute ago.'
  const parts = [`Resin ${sync.resin}${sync.maxResin ? `/${sync.maxResin}` : ''}, full in ${duration(sync.fullIn)}`,
    `commissions ${sync.finished}/${sync.total}${sync.claimed ? ', bonus claimed' : ''} (${commissions})`]
  if (sync.bossesLeft != null) {
    const bosses = { ticked: 'ticked', already: 'already ticked', no_task: 'no task to tick' }[result?.bosses]
    parts.push(`boss discounts left ${sync.bossesLeft}${sync.bossesLimit != null ? `/${sync.bossesLimit}` : ''}${bosses ? ` (${bosses})` : ''}`)
  }
  if (sync.realm != null) parts.push(`Realm Currency ${sync.realm}/${sync.realmMax}, full in ${duration(sync.realmFullIn)}`)
  if (sync.expeditionsOut != null) {
    parts.push(sync.expeditionsOut === 0 ? 'no expeditions out'
      : `expeditions ${sync.expeditionsBack ?? 0}/${sync.expeditionsOut} back${sync.expeditionsIn ? `, all in ${duration(sync.expeditionsIn).replace(' (full)', '')}` : ''}`)
  }
  if (sync.transformerIn != null) parts.push(sync.transformerIn === 0 ? 'Transformer ready' : `Transformer in ${duration(sync.transformerIn)}`)
  if (sync.story) {
    const now = sync.story.quests.find((q) => !/finish|not.?open|lock/i.test(q.status))
    parts.push(now ? `story ${now.num ? `${now.num}, ` : ''}${now.title}` : sync.story.all_main_done ? 'story caught up' : 'no Archon Quest in progress')
  }
  if (sync.exploration) {
    const n = Object.keys(sync.exploration).length
    parts.push(`exploration of ${n} region${n === 1 ? '' : 's'}`)
  }
  return `${parts.join('; ')}.`
}

export function duration(seconds) {
  if (!seconds) return 'now (full)'
  if (seconds >= 86400) return `${Math.floor(seconds / 86400)}d ${Math.floor((seconds % 86400) / 3600)}h`
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  return h ? `${h}h ${m}m` : `${m}m`
}

/** VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY from the repo's .env.local, so setup can offer them. */
export function readEnv(text) {
  const out = {}
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const m = /^\s*(VITE_SUPABASE_URL|VITE_SUPABASE_PUBLISHABLE_KEY)\s*=\s*"?([^"\s#]+)"?/.exec(line)
    if (m) out[m[1]] = m[2]
  }
  return out
}

/** The Windows scheduled task's command: Node run hidden (conhost --headless), so no window pops up. */
export function taskCommand(nodePath, scriptPath) {
  const command = `conhost.exe --headless "${nodePath}" "${scriptPath}" tick`
  if (command.length > 261) throw new Error('The folder paths are too long for a Windows scheduled task (261 characters at most). Move the GachaCheck folder to a shorter path.')
  return command
}

/**
 * PowerShell that sets the scheduled task's conditions, which schtasks can't: run on battery too (Windows
 * otherwise starts it only on AC power and stops it when the charger comes out), catch up after sleep,
 * never two at once, and stop a stuck run after 5 minutes.
 */
export function taskSettingsScript(taskName) {
  if (!/^[\w .-]+$/.test(taskName)) throw new Error(`Unexpected task name: ${taskName}`)
  return [
    '$s = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable',
    '-MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 5);',
    `Set-ScheduledTask -TaskName '${taskName}' -Settings $s | Out-Null`,
  ].join(' ')
}

export function maskSecret(value) {
  const text = String(value ?? '')
  return text.length <= 8 ? '****' : `${text.slice(0, 4)}…${text.slice(-4)}`
}

// ---------- STA-8: "Played WuWa?" after you close WuWa or NTE on this PC ----------
// WuWa and NTE can't be synced (no HoYoLAB-style service for them outside China), so GachaCheck estimates
// from the last value you set. The best moment to set it is right after playing. Each run looks at which
// game programs are open; when one that was open has closed, a Windows notification asks you to update the
// meter, and opens GachaCheck with that game's Set box ready. It only looks at program names and window
// titles (what the taskbar shows): it never opens the game's process, reads its memory or touches its files.

export const DEFAULT_APP_URL = 'https://gacha-check.vercel.app'

// `programs`: the game's own program names, as checked on a real PC (the window titles alone are shared
// with the launchers: WuWa's launcher is "launcher_main|Wuthering Waves", NTE's "NTEGlobalGame|NTE")
export const WATCHED_GAMES = [
  { id: 'wuwa', name: 'Wuthering Waves', short: 'WuWa', meter: 'Waveplates', match: 'wuthering waves', programs: ['client-win64-shipping'] },
  { id: 'nte', name: 'Neverness to Everness', short: 'NTE', meter: 'Character Pixels', match: 'neverness', programs: ['htgame'] },
]

// Launchers and helpers stay open without playing, so they don't count
const NOT_THE_GAME = /launcher|unins|crash|report|updat|setup|helper|^nteglobalgame$/i

/**
 * Which watched games are open. `windows` are "program name|window title" lines, as Windows lists them for the
 * taskbar. A game counts when its name or title holds the game's text (`gameMatch` in config can replace it).
 */
export function runningGames(windows, overrides = {}, games = WATCHED_GAMES) {
  const open = new Set()
  for (const line of windows) {
    const [program = '', title = ''] = String(line).split('|')
    if (NOT_THE_GAME.test(program.trim()) || NOT_THE_GAME.test(title)) continue
    const name = program.trim().toLowerCase()
    const text = `${program} ${title}`.toLowerCase()
    for (const g of games) {
      const match = String(overrides[g.id] ?? g.match).toLowerCase()
      if ((g.programs ?? []).includes(name) || (match && text.includes(match))) open.add(g.id)
    }
  }
  return games.filter((g) => open.has(g.id)).map((g) => g.id)
}

/** Games that were open last time and aren't now. */
export function closedGames(before, now) {
  return (before ?? []).filter((id) => !now.includes(id))
}

const xmlEscape = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** The notification for a game you just closed: opens GachaCheck's Today page with its Set box. */
export function playedToast(gameId, appUrl = DEFAULT_APP_URL) {
  const g = WATCHED_GAMES.find((x) => x.id === gameId)
  if (!g) throw new Error(`Unknown game: ${gameId}`)
  return {
    title: `Played ${g.short}? Update ${g.meter}`,
    body: `Enter what ${g.name} shows now, so GachaCheck's estimate stays right.`,
    url: `${appUrl.replace(/\/$/, '')}/?set=${g.id}`,
  }
}

/** Windows PowerShell that shows a notification; a click (or "Update") opens the link in your browser. */
export function toastScript({ title, body, url }) {
  const xml =
    `<toast activationType="protocol" launch="${xmlEscape(url)}" scenario="reminder">` +
    `<visual><binding template="ToastGeneric"><text>${xmlEscape(title)}</text><text>${xmlEscape(body)}</text></binding></visual>` +
    `<actions><action content="Update" activationType="protocol" arguments="${xmlEscape(url)}"/>` +
    `<action content="Later" activationType="system" arguments="dismiss"/></actions></toast>`
  const quoted = `'${xml.replace(/'/g, "''")}'` // a PowerShell single-quoted string
  return [
    "$ErrorActionPreference = 'Stop'",
    "$ProgressPreference = 'SilentlyContinue'", // no "Preparing modules" noise in the terminal
    '[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null',
    '[Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime] | Out-Null',
    '$xml = New-Object Windows.Data.Xml.Dom.XmlDocument',
    `$xml.LoadXml(${quoted})`,
    '$toast = New-Object Windows.UI.Notifications.ToastNotification $xml',
    "[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe').Show($toast)",
  ].join('\n')
}

/** For powershell -EncodedCommand: no quoting problems, whatever the text holds. */
export function encodeCommand(script) {
  return Buffer.from(script, 'utf16le').toString('base64')
}

/** The scheduled task looks for games every 5 minutes, but asks HoYoLAB only every 15 (STA-9). */
export const TICK_MINUTES = 5
export const SYNC_MINUTES = 15

/** G2-15: exploration changes slowly (and HoYoLAB updates it about hourly), so it's read every 3 hours. */
export const EXPLORE_HOURS = 3

export function exploreDue(lastIso, now) {
  const last = lastIso ? Date.parse(lastIso) : NaN
  return Number.isNaN(last) || now.getTime() - last >= EXPLORE_HOURS * 3600_000 - 5 * 60_000
}

/** Whether a scheduled tick should also read HoYoLAB: when the last read is 15 minutes old (a little early is fine). */
export function syncDue(lastSyncIso, now) {
  const last = lastSyncIso ? Date.parse(lastSyncIso) : NaN
  return Number.isNaN(last) || now.getTime() - last >= (SYNC_MINUTES - 1) * 60_000
}
