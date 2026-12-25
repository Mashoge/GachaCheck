import { beforeEach, describe, expect, it } from 'vitest'
import { applyQueue, enqueue, flushQueue, forgetDevice, isNetworkError, OfflineError, offlineState, readCopy, readQueue, saveCopy, type QueuedOp } from './offline'

// A stand-in for this device's storage
const store = new Map<string, string>()
globalThis.localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(),
  key: () => null,
  length: 0,
} as Storage

const U = 'user-1'
const tick = (tempId: string, taskId = 't1'): QueuedOp => ({ kind: 'tick', id: `op-${tempId}`, taskId, periodStart: '2026-12-25T20:00:00.000Z', at: '2026-12-25T21:00:00.000Z', tempId, custom: false })

beforeEach(() => { store.clear(); offlineState.set({ waiting: 0, offline: false, failed: null }) })

describe('isNetworkError', () => {
  it('tells "no connection" from a refusal', () => {
    expect(isNetworkError(new TypeError('Failed to fetch'))).toBe(true)
    expect(isNetworkError({ message: 'TypeError: Load failed', code: '' })).toBe(true)
    expect(isNetworkError(new OfflineError())).toBe(true)
    expect(isNetworkError({ message: 'new row violates row-level security policy', code: '42501' })).toBe(false)
  })
})

describe('the queue', () => {
  it('keeps changes in order on this device, and the badge knows how many wait', () => {
    enqueue(U, tick('temp-1'))
    enqueue(U, tick('temp-2', 't2'))
    expect(readQueue(U).map((o) => o.id)).toEqual(['op-temp-1', 'op-temp-2'])
    expect(offlineState.get().waiting).toBe(2)
  })

  it('an untick of a tick still waiting just cancels it', () => {
    enqueue(U, tick('temp-1'))
    enqueue(U, { kind: 'untick', id: 'u', taskId: 't1', ids: ['temp-1'] })
    expect(readQueue(U)).toEqual([])
  })

  it('an untick only cancels a waiting tick of its own task', () => {
    enqueue(U, tick('temp-same', 't1'))
    enqueue(U, tick('temp-same', 't2'))
    enqueue(U, { kind: 'untick', id: 'u', taskId: 't1', ids: ['temp-same'] })
    expect(readQueue(U).map((o) => o.kind === 'tick' && o.taskId)).toEqual(['t2'])
  })

  it('an untick of a saved tick waits to delete it on the server', () => {
    enqueue(U, { kind: 'untick', id: 'u', taskId: 't1', ids: ['server-9', 'temp-old'] })
    expect(readQueue(U)).toEqual([{ kind: 'untick', id: 'u', taskId: 't1', ids: ['server-9'] }])
  })

  it('a newer stamina value replaces the waiting one for that meter', () => {
    enqueue(U, { kind: 'meter', id: 'a', meterId: 'm', value: 100, at: '2026-12-25T20:00:00Z' })
    enqueue(U, { kind: 'meter', id: 'b', meterId: 'm', value: 40, at: '2026-12-25T20:30:00Z' })
    expect(readQueue(U).map((o) => o.id)).toEqual(['b'])
  })
})

describe('applyQueue', () => {
  it('puts waiting ticks, unticks and newer stamina on top of a copy, without doubling up', () => {
    const data = {
      games: [{ id: 'g', stamina_meters: [{ id: 'm', current_value: 150, value_recorded_at: '2026-12-25T19:00:00Z' }] }],
      completions: new Map([['t1', [{ id: 'server-9', at: '2026-12-25T18:00:00Z' }]]]),
      events: [],
    }
    const ops: QueuedOp[] = [
      { kind: 'untick', id: 'u', taskId: 't1', ids: ['server-9'] },
      tick('temp-1', 't2'),
      { kind: 'meter', id: 'm1', meterId: 'm', value: 30, at: '2026-12-25T20:00:00Z' },
    ]
    const once = applyQueue(data, ops)
    const twice = applyQueue(once, ops)
    expect(twice.completions.get('t1')).toEqual([])
    expect(twice.completions.get('t2')).toEqual([{ id: 'temp-1', at: '2026-12-25T21:00:00.000Z' }])
    expect(twice.games[0].stamina_meters[0]).toMatchObject({ current_value: 30, value_recorded_at: '2026-12-25T20:00:00Z' })
    expect(twice.events).toEqual([])
  })

  it('keeps a stamina value set later than the waiting one', () => {
    const data = { games: [{ stamina_meters: [{ id: 'm', current_value: 10, value_recorded_at: '2026-12-25T22:00:00Z' }] }], completions: new Map() }
    const out = applyQueue(data, [{ kind: 'meter', id: 'x', meterId: 'm', value: 99, at: '2026-12-25T20:00:00Z' }])
    expect(out.games[0].stamina_meters[0].current_value).toBe(10)
  })
})

describe('the saved copy', () => {
  it('saves and reads back the data, Map included, and forgets it on sign-out', () => {
    saveCopy(U, { games: [{ id: 'g' }], completions: new Map([['t1', [{ id: 'c', at: 'x' }]]]), events: [{ id: 'e' }] })
    const copy = readCopy<{ id: string }, { id: string }>(U)
    expect(copy?.completions.get('t1')).toEqual([{ id: 'c', at: 'x' }])
    expect(copy?.games).toEqual([{ id: 'g' }])
    enqueue(U, tick('temp-1'))
    forgetDevice(U)
    expect(readCopy(U)).toBeNull()
    expect(readQueue(U)).toEqual([])
  })
})

describe('flushQueue', () => {
  const sent: string[] = []
  const ok = { tick: async (o: Extract<QueuedOp, { kind: 'tick' }>) => { sent.push(o.id); return 'ok' as const }, untick: async () => {}, meter: async () => {} }
  beforeEach(() => { sent.length = 0 })

  it('sends everything in order and empties the queue', async () => {
    enqueue(U, tick('temp-1')); enqueue(U, tick('temp-2', 't2'))
    expect(await flushQueue(U, ok)).toEqual({ sent: 2, dropped: [], stopped: false })
    expect(sent).toEqual(['op-temp-1', 'op-temp-2'])
    expect(readQueue(U)).toEqual([])
  })

  it('stops when the connection drops again, keeping the rest', async () => {
    enqueue(U, tick('temp-1')); enqueue(U, tick('temp-2', 't2'))
    const flaky = { ...ok, tick: async (o: Extract<QueuedOp, { kind: 'tick' }>) => { if (o.id === 'op-temp-2') throw new TypeError('Failed to fetch'); return 'ok' as const } }
    expect(await flushQueue(U, flaky)).toEqual({ sent: 1, dropped: [], stopped: true })
    expect(readQueue(U).map((o) => o.id)).toEqual(['op-temp-2'])
  })

  it('keeps everything while the sign-in can\'t be renewed, instead of sending it without an account', async () => {
    enqueue(U, tick('temp-1'))
    expect(await flushQueue(U, { ...ok, tick: async () => { throw new OfflineError() } })).toEqual({ sent: 0, dropped: [], stopped: true })
    expect(readQueue(U)).toHaveLength(1)
  })

  it('drops a change the server refuses and carries on', async () => {
    enqueue(U, tick('temp-1')); enqueue(U, tick('temp-2', 't2'))
    const picky = { ...ok, tick: async (o: Extract<QueuedOp, { kind: 'tick' }>) => { if (o.id === 'op-temp-1') throw { message: 'That task was deleted', code: '23503' }; return 'ok' as const } }
    expect(await flushQueue(U, picky)).toEqual({ sent: 1, dropped: ['That task was deleted'], stopped: false })
    expect(readQueue(U)).toEqual([])
  })
})
