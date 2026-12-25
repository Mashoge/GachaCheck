import { createECDH, randomBytes } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { discordStillNeeded, MAX_PER_RUN, pushItems, sendToDevices, vapidFromEnv } from '../supabase/functions/_shared/pushDelivery.ts'
import { b64url } from '../supabase/functions/_shared/webpush.ts'

const r = (kind: string, n: number) => ({ kind, key: `${kind}:${n}`, text: `**Reminder ${n}**\nmore` })

describe('pushItems', () => {
  it('one notification per reminder, titled by kind, in plain text', () => {
    expect(pushItems([r('stamina', 1)], 'Asia/Manila', 'https://gacha-check.vercel.app')).toEqual([
      { title: 'Stamina', body: 'Reminder 1\nmore', tag: 'stamina:1', url: 'https://gacha-check.vercel.app' },
    ])
  })
  it('many at once become one summary', () => {
    const items = pushItems(Array.from({ length: MAX_PER_RUN + 1 }, (_, i) => r('event', i)), 'Asia/Manila', undefined)
    expect(items).toHaveLength(1)
    expect(items[0].title).toBe('5 reminders')
    expect(items[0].body.split('\n')).toHaveLength(5)
  })
})

describe('where a reminder goes', () => {
  it('Discord when it is a channel, or when no device got it', () => {
    expect(discordStillNeeded('discord', null)).toBe(true)
    expect(discordStillNeeded('both', { reached: 2 })).toBe(true)
    expect(discordStillNeeded('push', { reached: 1 })).toBe(false)
    expect(discordStillNeeded('push', { reached: 0 })).toBe(true)
    expect(discordStillNeeded('push', null)).toBe(true)
  })
  it('needs both halves of the key pair', () => {
    expect(vapidFromEnv(() => undefined)).toBeNull()
    expect(vapidFromEnv((k) => ({ VAPID_PUBLIC_KEY: 'p', VAPID_PRIVATE_KEY: 's' } as Record<string, string>)[k])).toMatchObject({ subject: 'mailto:gachacheck@example.com' })
  })
})

describe('sendToDevices', () => {
  // A stand-in for the database, recording what the job did to each device
  function fakeDb(devices: { id: string; failures: number }[]) {
    const done: string[] = []
    const keys = devices.map((d) => {
      const ecdh = createECDH('prime256v1'); ecdh.generateKeys()
      return { ...d, endpoint: `https://push.example/${d.id}`, p256dh: b64url(ecdh.getPublicKey()), auth: b64url(randomBytes(16)) }
    })
    const db = {
      from: () => ({
        select: () => ({ eq: async () => ({ data: keys, error: null }) }),
        delete: () => ({ eq: async (_: string, id: string) => { done.push(`delete ${id}`) } }),
        update: (v: { failures: number }) => ({ eq: async (_: string, id: string) => { done.push(`update ${id} failures=${v.failures}`) } }),
      }),
    }
    return { db, done }
  }
  const vapid = async () => {
    const k = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign'])
    return { publicKey: b64url(new Uint8Array(await crypto.subtle.exportKey('raw', k.publicKey))), privateKey: (await crypto.subtle.exportKey('jwk', k.privateKey)).d!, subject: 'mailto:a@b.c' }
  }

  it('reaches working devices, deletes gone ones and counts failures on the rest', async () => {
    const { db, done } = fakeDb([{ id: 'ok', failures: 3 }, { id: 'gone', failures: 0 }, { id: 'flaky', failures: 1 }])
    const answers: Record<string, number> = { ok: 201, gone: 410, flaky: 500 }
    const fetchImpl = (async (url: string) => new Response(null, { status: answers[url.split('/').pop()!] })) as unknown as typeof fetch
    const res = await sendToDevices(db, 'u', [{ title: 'T', body: 'B', tag: 't', url: '/' }], await vapid(), fetchImpl)
    expect(res).toEqual({ devices: 3, reached: 1 })
    expect(done).toEqual(['update ok failures=0', 'delete gone', 'update flaky failures=2'])
  })
})
