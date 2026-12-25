// G2-3: a bad signal never loses a tick.
//
// - Today's data (shared by Today, the game pages and Events) is saved on this device after every load and
//   change. When GachaCheck can't reach the server, it opens from that saved copy instead.
// - Ticks, unticks and stamina values made while offline wait in a queue on this device and are sent, in
//   order, as soon as the connection is back (and whenever the app is opened or focused).
// - What wins when the same thing changed somewhere else meanwhile:
//     a tick that's already there (ticked on another device too) counts once;
//     an untick removes the tick, wherever it was made;
//     for stamina, the newest value wins (a value set later on another device is kept).
// - The service worker (public/sw.js) keeps the app itself, so it opens with no signal at all.

export type QueuedOp =
  | { kind: 'tick'; id: string; taskId: string; periodStart: string; at: string; tempId: string; custom: boolean }
  | { kind: 'untick'; id: string; taskId: string; ids: string[] }
  | { kind: 'meter'; id: string; meterId: string; value: number; at: string }

export type Completion = { id: string; at: string }
type Snapshot<G, E> = { v: 1; savedAt: string; games: G[]; completions: [string, Completion[]][]; events: E[] }

const QUEUE_KEY = (user: string) => `gc:offline-queue:${user}`
const COPY_KEY = (user: string) => `gc:offline-copy:${user}`

// ---------- What counts as "offline" ----------

/** Signed in on this device, but the server can't be used right now. */
export class OfflineError extends Error {
  constructor() {
    super('No connection right now.')
    this.name = 'OfflineError'
  }
}

/** A request that never reached the server (no signal, DNS, the server unreachable), as opposed to one it refused. */
export function isNetworkError(err: unknown): boolean {
  if (err instanceof OfflineError) return true
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true
  const message = err instanceof Error ? err.message : typeof err === 'object' && err && 'message' in err ? String((err as { message: unknown }).message) : String(err)
  return /failed to fetch|networkerror|load failed|network request failed|fetch failed|err_internet_disconnected|err_network/i.test(message)
}

// ---------- A tiny store for the badge ----------

export type OfflineState = { offline: boolean; waiting: number; syncing: boolean; failed: string | null; savedAt: string | null }
let state: OfflineState = { offline: false, waiting: 0, syncing: false, failed: null, savedAt: null }
const listeners = new Set<() => void>()
export const offlineState = {
  get: () => state,
  subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn) } },
  set(patch: Partial<OfflineState>) {
    const next = { ...state, ...patch }
    if (Object.keys(next).every((k) => next[k as keyof OfflineState] === state[k as keyof OfflineState])) return
    state = next
    for (const fn of listeners) fn()
  },
}

// ---------- The queue (this device only) ----------

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}
function write(key: string, value: unknown) {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Storage full or blocked: the change still shows, it just won't survive closing the app
  }
}

export function readQueue(user: string): QueuedOp[] {
  return read<QueuedOp[]>(QUEUE_KEY(user), [])
}
export function writeQueue(user: string, ops: QueuedOp[]) {
  write(QUEUE_KEY(user), ops.length ? ops : null)
  offlineState.set({ waiting: ops.length })
}

/**
 * Adds a change to the queue. An untick of a tick that is still waiting cancels that tick instead (it never
 * reached the server, so there's nothing to delete there); a newer stamina value for the same meter replaces
 * the waiting one.
 */
export function enqueue(user: string, op: QueuedOp) {
  let ops = readQueue(user)
  if (op.kind === 'untick') {
    const waitingTicks = ops.filter((o): o is Extract<QueuedOp, { kind: 'tick' }> => o.kind === 'tick' && o.taskId === op.taskId && op.ids.includes(o.tempId))
    ops = ops.filter((o) => !waitingTicks.includes(o as Extract<QueuedOp, { kind: 'tick' }>))
    const serverIds = op.ids.filter((id) => !waitingTicks.some((t) => t.tempId === id) && !id.startsWith('temp-'))
    if (serverIds.length > 0) ops.push({ ...op, ids: serverIds })
  } else if (op.kind === 'meter') {
    ops = ops.filter((o) => !(o.kind === 'meter' && o.meterId === op.meterId))
    ops.push(op)
  } else {
    ops.push(op)
  }
  writeQueue(user, ops)
}

/** The waiting changes put on top of some data (after a load, so they don't flicker away before they're sent). */
type MeterLike = { id: string; current_value: number; value_recorded_at: string }
export function applyQueue<D extends { games: { stamina_meters: MeterLike[] }[]; completions: Map<string, Completion[]> }>(data: D, ops: QueuedOp[]): D {
  const completions = new Map(data.completions)
  let games = data.games
  for (const op of ops) {
    if (op.kind === 'tick') {
      const list = completions.get(op.taskId) ?? []
      if (!list.some((c) => c.id === op.tempId)) completions.set(op.taskId, [...list, { id: op.tempId, at: op.at }])
    } else if (op.kind === 'untick') {
      completions.set(op.taskId, (completions.get(op.taskId) ?? []).filter((c) => !op.ids.includes(c.id)))
    } else {
      games = games.map((g) => ({
        ...g,
        stamina_meters: g.stamina_meters.map((m) =>
          m.id === op.meterId && Date.parse(m.value_recorded_at) < Date.parse(op.at) ? { ...m, current_value: op.value, value_recorded_at: op.at } : m),
      }))
    }
  }
  return { ...data, games, completions }
}

// ---------- The saved copy (this device only) ----------

export function saveCopy<G, E>(user: string, data: { games: G[]; completions: Map<string, Completion[]>; events: E[] }) {
  const snap: Snapshot<G, E> = { v: 1, savedAt: new Date().toISOString(), games: data.games, completions: [...data.completions], events: data.events }
  write(COPY_KEY(user), snap)
}

export function readCopy<G, E>(user: string): { games: G[]; completions: Map<string, Completion[]>; events: E[]; savedAt: string } | null {
  const snap = read<Snapshot<G, E> | null>(COPY_KEY(user), null)
  if (!snap || snap.v !== 1) return null
  return { games: snap.games, completions: new Map(snap.completions), events: snap.events, savedAt: snap.savedAt }
}

/** On sign-out: nothing of this account stays on the device. */
export function forgetDevice(user: string) {
  write(COPY_KEY(user), null)
  write(QUEUE_KEY(user), null)
  offlineState.set({ waiting: 0, offline: false, failed: null, savedAt: null })
}

// ---------- Sending the queue ----------

export type Sender = {
  tick: (op: Extract<QueuedOp, { kind: 'tick' }>) => Promise<'ok' | 'duplicate'>
  untick: (op: Extract<QueuedOp, { kind: 'untick' }>) => Promise<void>
  meter: (op: Extract<QueuedOp, { kind: 'meter' }>) => Promise<void>
}

/**
 * Sends waiting changes in order. Stops at the first one that can't reach the server (the rest wait for the
 * next try); one the server refuses is dropped and reported, so a single bad change can't block the queue.
 */
export async function flushQueue(user: string, send: Sender): Promise<{ sent: number; dropped: string[]; stopped: boolean }> {
  const dropped: string[] = []
  let sent = 0
  for (;;) {
    const [op] = readQueue(user)
    if (!op) return { sent, dropped, stopped: false }
    try {
      if (op.kind === 'tick') await send.tick(op)
      else if (op.kind === 'untick') await send.untick(op)
      else await send.meter(op)
      sent++
    } catch (err) {
      if (isNetworkError(err)) return { sent, dropped, stopped: true }
      dropped.push(err instanceof Error ? err.message : String((err as { message?: string })?.message ?? err))
    }
    // Remove it only now, and by id: a change queued while this one was sending stays in place
    writeQueue(user, readQueue(user).filter((o) => o.id !== op.id))
  }
}

export const opId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
