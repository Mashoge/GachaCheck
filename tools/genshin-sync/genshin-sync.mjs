#!/usr/bin/env node
// STA-5: the GachaCheck Genshin sync helper. Runs on your PC (Node 18 or newer, nothing to install).
//
//   node tools/genshin-sync/genshin-sync.mjs setup        asks for your keys and saves them on this PC
//   node tools/genshin-sync/genshin-sync.mjs test         reads your HoYoLAB notes and shows them (sends nothing)
//   node tools/genshin-sync/genshin-sync.mjs run          one update: HoYoLAB -> GachaCheck
//   node tools/genshin-sync/genshin-sync.mjs schedule     updates every 15 minutes in the background (Windows)
//   node tools/genshin-sync/genshin-sync.mjs unschedule   stops the background updates
//   node tools/genshin-sync/genshin-sync.mjs status       where things are saved, and the last few updates
//   node tools/genshin-sync/genshin-sync.mjs games        which of WuWa / NTE it sees open right now (STA-8)
//   node tools/genshin-sync/genshin-sync.mjs notify-test  shows the "Played WuWa?" notification once
//
// STA-8: each run also notices when you close WuWa or NTE on this PC and asks, in a Windows notification,
// for your Waveplates / Character Pixels (those games can't be synced). It only reads program names and
// window titles, as the taskbar shows them; it never opens the games' processes or touches their files.
//
// What it does: reads your Genshin Real-Time Notes from HoYoLAB (as the HoYoLAB website does), and sends
// GachaCheck only your Resin, when it'll be full, and whether commissions are done. Your HoYoLAB cookies
// are saved in your own user folder (not in the GachaCheck folder, so never in git) and go only to HoYoLAB.
// The helper key goes only to GachaCheck. Nothing here touches the game.
import { execFileSync } from 'node:child_process'
import { appendFileSync, chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir, platform } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import {
  explainRetcode, maskSecret, notesRequest, pickCookies, readEnv, serverFor, summary, syncBody, syncFromNotes, taskCommand, taskSettingsScript, TASK_NAME,
  closedGames, DEFAULT_APP_URL, encodeCommand, playedToast, runningGames, WATCHED_GAMES, toastScript, syncDue, SYNC_MINUTES, TICK_MINUTES, exploreDue, explorationFromIndex, indexRequest,
} from './lib.mjs'

const SCRIPT = fileURLToPath(import.meta.url)
const REPO = resolve(dirname(SCRIPT), '..', '..')
const WINDOWS = platform() === 'win32'
const HOME = WINDOWS && process.env.APPDATA ? join(process.env.APPDATA, 'GachaCheck') : join(homedir(), '.config', 'gachacheck')
const CONFIG = join(HOME, 'genshin-sync.json')
const LOG = join(HOME, 'genshin-sync.log')
const PLAYED = join(HOME, 'played.json') // STA-8: which games were open at the last run
const LAST_SYNC = join(HOME, 'last-sync.json') // STA-9: when the scheduled task last read HoYoLAB
const KEEP_LOG_LINES = 300

// ---------- saved settings ----------
function loadConfig() {
  if (!existsSync(CONFIG)) throw new Error('Not set up yet. Run: node tools/genshin-sync/genshin-sync.mjs setup')
  return JSON.parse(readFileSync(CONFIG, 'utf8'))
}

function saveConfig(config) {
  mkdirSync(HOME, { recursive: true })
  writeFileSync(CONFIG, JSON.stringify(config, null, 2), { mode: 0o600 })
  try { chmodSync(CONFIG, 0o600) } catch { /* Windows: your user folder is already private to you */ }
}

function log(line) {
  const stamped = `${new Date().toISOString()}  ${line}`
  try {
    mkdirSync(HOME, { recursive: true })
    appendFileSync(LOG, stamped + '\n')
    const lines = readFileSync(LOG, 'utf8').split('\n').filter(Boolean)
    if (lines.length > KEEP_LOG_LINES) writeFileSync(LOG, lines.slice(-KEEP_LOG_LINES).join('\n') + '\n')
  } catch { /* the log is a convenience; a sync never fails because of it */ }
  return stamped
}

// ---------- asking questions (secrets aren't echoed) ----------
// One reader for the whole setup. Every line is kept until a question takes it, so answers pasted
// quickly (or piped in) are never dropped.
let reader = null
const lines = []
const waiting = []
function getReader() {
  if (reader) return reader
  reader = createInterface({ input: process.stdin, output: process.stdout, terminal: process.stdin.isTTY ?? false })
  const write = reader._writeToOutput?.bind(reader)
  if (write) {
    reader._writeToOutput = (text) => {
      if (!reader.muted) write(text)
      else if (text.includes('\n')) write('\n')
    }
  }
  reader.on('line', (line) => (waiting.length ? waiting.shift()(line) : lines.push(line)))
  reader.on('close', () => { while (waiting.length) waiting.shift()(null) })
  return reader
}

async function ask(question, { secret = false, fallback = '' } = {}) {
  const r = getReader()
  r.muted = false
  r.setPrompt(fallback ? `${question} [${secret ? maskSecret(fallback) : fallback}]: ` : `${question}: `)
  r.prompt()
  r.muted = secret // the question is on screen; what you type or paste next isn't
  const answer = lines.length ? lines.shift() : await new Promise((done) => waiting.push(done))
  r.muted = false
  if (answer === null) throw new Error('Setup stopped before it was finished. Nothing was saved.')
  if (!process.stdin.isTTY) process.stdout.write('\n')
  const text = cleanAnswer(answer)
  // A hidden answer shows nothing on screen, so say that something arrived (how much, never what)
  if (secret && text) console.log(`  (received ${text.length} characters)`)
  // A visible question must never get a helper key: it would be on screen (and in any screenshot)
  if (!secret && /gcs_[0-9a-f]{16,}/.test(text)) {
    throw new Error('That looks like your helper key, typed where it shows on screen. Treat it as seen: cancel it on the Games page, make a new one, run setup again, and paste it only at the hidden "Helper key" question. Nothing was saved.')
  }
  return text || fallback
}

/** Drops what a terminal can wrap around a paste (bracketed-paste marks, control keys) and outer spaces. */
function cleanAnswer(text) {
  return String(text).replace(/\x1b\[20[01]~/g, '').replace(/[\x00-\x1f\x7f]/g, '').trim()
}

/**
 * Windows terminals sometimes don't deliver Ctrl+V into a hidden question. If the answer came back empty,
 * offer what's on the clipboard when it looks right (shown only as its first and last 4 characters).
 */
async function orClipboard(answer, looksRight, what) {
  if (answer || !WINDOWS) return answer
  let clip = ''
  try {
    clip = cleanAnswer(execFileSync('powershell', ['-NoProfile', '-Command', 'Get-Clipboard -Raw'], { encoding: 'utf8', timeout: 10_000 }))
  } catch {
    return answer
  }
  if (!looksRight(clip)) return answer
  const yes = await ask(`Nothing was pasted. Use the ${what} on your clipboard (${maskSecret(clip)})? Y/n`)
  return /^n/i.test(yes) ? answer : clip
}

// ---------- HoYoLAB and GachaCheck ----------
async function readNotes(config) {
  const { url, headers } = notesRequest(config)
  let res
  try {
    res = await fetch(url, { headers, signal: AbortSignal.timeout(20_000) })
  } catch (e) {
    throw new Error(`Couldn't reach HoYoLAB (${e.message}). Is this PC online?`)
  }
  const body = await res.json().catch(() => null)
  if (!body) throw new Error(`HoYoLAB answered ${res.status} without data.`)
  const problem = explainRetcode(body.retcode, body.message)
  if (problem) throw new Error(problem)
  return syncFromNotes(body.data)
}

/** G2-15: exploration per region. Optional: if HoYoLAB won't give it, the rest still syncs. */
async function readExploration(config) {
  const { url, headers } = indexRequest(config)
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(20_000) })
  const body = await res.json().catch(() => null)
  if (!body) throw new Error(`HoYoLAB answered ${res.status} without data.`)
  const problem = explainRetcode(body.retcode, body.message)
  if (problem) throw new Error(problem)
  return explorationFromIndex(body.data)
}

async function sendToGachaCheck(config, sync) {
  let res
  try {
    res = await fetch(`${config.supabaseUrl.replace(/\/$/, '')}/rest/v1/rpc/sync_genshin`, {
      method: 'POST',
      headers: { apikey: config.publishableKey, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(syncBody(config.helperKey, sync)),
      signal: AbortSignal.timeout(20_000),
    })
  } catch (e) {
    throw new Error(`Couldn't reach GachaCheck (${e.message}). Is this PC online?`)
  }
  const body = await res.json().catch(() => null)
  if (!res.ok) throw new Error(`GachaCheck said no: ${body?.message ?? res.status}`)
  return body
}

// ---------- STA-8: "Played WuWa?" ----------
// "program name|window title" for each program with a window. Both come from Windows' own lists (the ones
// the taskbar uses); unlike a program's file path, they don't need to open the program's process.
function openWindows() {
  const out = execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', "Get-Process | Where-Object { $_.MainWindowTitle } | ForEach-Object { $_.ProcessName + '|' + $_.MainWindowTitle }"], { encoding: 'utf8', timeout: 30_000, windowsHide: true })
  return out.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
}

function showToast(toast) {
  execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encodeCommand(toastScript(toast))], { timeout: 30_000, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] })
}

/** Compares open games with the last run; asks about any that closed. Never stops the Genshin update. */
function watchGames(config) {
  if (!WINDOWS || config.watchGames === false) return
  const open = runningGames(openWindows(), config.gameMatch ?? {})
  let before = []
  try { before = JSON.parse(readFileSync(PLAYED, 'utf8')).open ?? [] } catch { /* first run: nothing to compare */ }
  for (const id of closedGames(before, open)) {
    showToast(playedToast(id, config.appUrl ?? DEFAULT_APP_URL))
    log(`PLAYED  ${WATCHED_GAMES.find((g) => g.id === id)?.name} closed: asked for its meter`)
  }
  mkdirSync(HOME, { recursive: true })
  writeFileSync(PLAYED, JSON.stringify({ open, at: new Date().toISOString() }))
}

function games() {
  if (!WINDOWS) return console.log('Watching for WuWa / NTE works on Windows only.')
  const config = existsSync(CONFIG) ? loadConfig() : {}
  const windows = openWindows()
  const open = runningGames(windows, config.gameMatch ?? {})
  for (const g of WATCHED_GAMES) {
    const match = config.gameMatch?.[g.id] ?? g.match
    console.log(`${g.name}: ${open.includes(g.id) ? 'open now' : 'not open'}   (looks for "${match}" in the program name or window title)`)
  }
  console.log(`\nPrograms with a window right now (name | title):\n  ${windows.join('\n  ')}`)
  console.log(config.watchGames === false ? '\nWatching is off (watchGames: false in the settings file).' : '\nWhen an open game closes, the next run asks for its meter.')
}

function notifyTest() {
  if (!WINDOWS) return console.log('Notifications are Windows-only.')
  const config = existsSync(CONFIG) ? loadConfig() : {}
  showToast(playedToast('wuwa', config.appUrl ?? DEFAULT_APP_URL))
  console.log('Shown. Click "Update" to check it opens GachaCheck with the WuWa Set box.')
}

// ---------- commands ----------
async function setup() {
  console.log('GachaCheck Genshin sync: setup')
  console.log(`Your answers are saved on this PC only, in ${CONFIG}\n`)
  const old = existsSync(CONFIG) ? loadConfig() : {}
  const env = existsSync(join(REPO, '.env.local')) ? readEnv(readFileSync(join(REPO, '.env.local'), 'utf8')) : {}

  console.log('If a question shows a value in [brackets], just press Enter to keep it.\n')
  const supabaseUrl = await ask('GachaCheck address (your VITE_SUPABASE_URL)', { fallback: old.supabaseUrl ?? env.VITE_SUPABASE_URL ?? '' })
  if (!/^https:\/\/[^\s/]+\/?$/.test(supabaseUrl)) throw new Error('The GachaCheck address looks like https://<project>.supabase.co (your VITE_SUPABASE_URL). Nothing was saved.')
  const publishableKey = await ask('GachaCheck publishable key (your VITE_SUPABASE_PUBLISHABLE_KEY)', { fallback: old.publishableKey ?? env.VITE_SUPABASE_PUBLISHABLE_KEY ?? '' })
  console.log('\nThe helper key: on the GachaCheck Games page, under Automatic updates, click "Make a helper key" and copy it.')
  const isKey = (text) => /^gcs_[0-9a-f]{64}$/.test(text)
  const typed = await ask('Helper key (gcs_…; hidden as you paste; right-click pastes too)', { secret: true, fallback: old.helperKey ?? '' })
  // A key pasted with a little extra around it still counts
  const helperKey = (await orClipboard(typed, isKey, 'helper key')).match(/gcs_[0-9a-f]{64}/)?.[0] ?? ''
  if (!isKey(helperKey)) {
    throw new Error(`That is not a helper key (got ${typed.length} characters; a key starts with gcs_ and is 68 long). Try pasting with a right-click. Nothing was saved.`)
  }

  const uid = await ask('\nYour Genshin UID (in-game, bottom right of the Paimon menu)', { fallback: old.uid ?? '' })
  if (!serverFor(uid)) throw new Error('That UID is not on HoYoLAB\'s servers (America, Europe, Asia or TW/HK/MO).')

  console.log(`
Your HoYoLAB cookies. They stay on this PC and are sent only to HoYoLAB. Never paste them anywhere else.
  1. In your browser, log in on https://www.hoyolab.com
  2. Press F12, open the Application tab (Storage in Firefox), then Cookies > https://www.hoyolab.com
  3. Copy the values of ltuid_v2 and ltoken_v2 (and ltmid_v2 if it's there).`)
  const cookies = { ...(old.cookies ?? {}) }
  const first = await orClipboard(
    await ask('ltuid_v2 (or paste a whole cookie line)', { secret: true, fallback: cookies.ltuid_v2 ?? '' }),
    (text) => Boolean(pickCookies(text).ltoken_v2),
    'HoYoLAB cookie line',
  )
  const line = pickCookies(first)
  if (line.ltuid_v2 && line.ltoken_v2) Object.assign(cookies, line)
  else {
    cookies.ltuid_v2 = first
    cookies.ltoken_v2 = await ask('ltoken_v2', { secret: true, fallback: cookies.ltoken_v2 ?? '' })
    const mid = await ask('ltmid_v2 (Enter to skip)', { secret: true, fallback: cookies.ltmid_v2 ?? '' })
    if (mid) cookies.ltmid_v2 = mid
  }
  if (!cookies.ltuid_v2 || !cookies.ltoken_v2) throw new Error('Both ltuid_v2 and ltoken_v2 are needed.')

  reader?.close()
  const config = { ...old, supabaseUrl, publishableKey, helperKey, uid, cookies } // keeps appUrl, gameMatch, watchGames
  saveConfig(config)
  console.log('\nSaved. Checking HoYoLAB…')
  const sync = await readNotes(config)
  console.log(`HoYoLAB works: ${summary(sync, {}).replace(/ \(unknown\)/, '')}`)
  console.log('\nNext: "node tools/genshin-sync/genshin-sync.mjs run" for one update, or "… schedule" for every 15 minutes.')
}

async function test() {
  const config = loadConfig()
  const sync = await readNotes(config)
  try { sync.exploration = await readExploration(config) } catch (e) { console.log(`Exploration: ${e instanceof Error ? e.message : e}`) }
  console.log(`From HoYoLAB: ${summary(sync, {}).replace(/ \(unknown\)/, '')}`)
  console.log(sync.commissions ? 'GachaCheck would tick Daily commissions.' : 'GachaCheck would not tick commissions yet.')
  console.log('Nothing was sent to GachaCheck.')
}

async function run({ scheduled = false } = {}) {
  const config = loadConfig()
  try {
    watchGames(config)
  } catch (e) {
    log(`WARN  watching for WuWa/NTE: ${e instanceof Error ? e.message : e}`)
  }
  // STA-9: the task runs every 5 minutes to catch short game sessions; HoYoLAB is still asked every 15
  let last = {}
  try { last = JSON.parse(readFileSync(LAST_SYNC, 'utf8')) ?? {} } catch { /* never synced */ }
  if (scheduled && !syncDue(last.at ?? null, new Date())) return
  const sync = await readNotes(config)
  // G2-15: exploration every few hours (and on every run by hand)
  let exploredAt = last.exploredAt ?? null
  if (!scheduled || exploreDue(exploredAt, new Date())) {
    try {
      sync.exploration = await readExploration(config)
      exploredAt = new Date().toISOString()
    } catch (e) {
      log(`WARN  exploration: ${e instanceof Error ? e.message : e}`)
    }
  }
  const result = await sendToGachaCheck(config, sync)
  mkdirSync(HOME, { recursive: true })
  writeFileSync(LAST_SYNC, JSON.stringify({ at: new Date().toISOString(), exploredAt }))
  console.log(log(`OK  ${summary(sync, result)}`))
}

function schedule() {
  if (!WINDOWS) {
    console.log('Background updates are set up for Windows. Elsewhere, add this to your crontab (crontab -e):')
    console.log(`*/15 * * * * "${process.execPath}" "${SCRIPT}" run`)
    return
  }
  loadConfig() // set up first
  const command = taskCommand(process.execPath, SCRIPT)
  execFileSync('schtasks', ['/Create', '/F', '/SC', 'MINUTE', '/MO', String(TICK_MINUTES), '/TN', TASK_NAME, '/TR', command], { stdio: 'inherit' })
  let onBattery = true
  try {
    execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', taskSettingsScript(TASK_NAME)], { stdio: 'inherit', timeout: 30_000 })
  } catch {
    onBattery = false
    console.log('Could not change the task\'s power settings, so Windows runs it only while plugged in.')
    console.log('To fix by hand: Task Scheduler → the task → Properties → Conditions → untick "Start the task only if the computer is on AC power".')
  }
  console.log(`\nScheduled "${TASK_NAME}": looks for WuWa/NTE every ${TICK_MINUTES} minutes and reads HoYoLAB every ${SYNC_MINUTES}, while you're logged in${onBattery ? ', on battery too' : ''}, with no window.`)
  console.log('Running the first update now…')
  return run()
}

function unschedule() {
  if (!WINDOWS) return console.log('Remove the genshin-sync line from your crontab (crontab -e).')
  execFileSync('schtasks', ['/Delete', '/F', '/TN', TASK_NAME], { stdio: 'inherit' })
  console.log('Background updates stopped. To cancel the helper key too, use the Games page in GachaCheck.')
}

function status() {
  console.log(`Settings: ${CONFIG}${existsSync(CONFIG) ? '' : ' (not set up yet)'}`)
  if (existsSync(CONFIG)) {
    const c = loadConfig()
    console.log(`  GachaCheck: ${c.supabaseUrl}`)
    console.log(`  Helper key: ${maskSecret(c.helperKey)}   UID: ${c.uid} (${serverFor(c.uid)})   HoYoLAB cookies: saved`)
  }
  if (WINDOWS) {
    try {
      execFileSync('schtasks', ['/Query', '/TN', TASK_NAME, '/FO', 'LIST'], { stdio: 'inherit' })
    } catch {
      console.log('Background updates: not scheduled.')
    }
  }
  console.log(`\nLog: ${LOG}`)
  if (existsSync(LOG)) console.log(readFileSync(LOG, 'utf8').trim().split('\n').slice(-8).join('\n'))
}

// `tick` is what the scheduled task runs (STA-9); `run` always updates Genshin now
const commands = { setup, test, run: () => run(), tick: () => run({ scheduled: true }), schedule, unschedule, status, games, 'notify-test': notifyTest }
const name = process.argv[2]
if (!commands[name]) {
  console.log('Usage: node tools/genshin-sync/genshin-sync.mjs <setup | test | run | schedule | unschedule | status | games | notify-test>')
  process.exit(name ? 1 : 0)
}
try {
  await commands[name]()
} catch (e) {
  const message = e instanceof Error ? e.message : String(e)
  console.error(name === 'run' ? log(`ERROR  ${message}`) : `Problem: ${message}`)
  process.exit(1)
}
