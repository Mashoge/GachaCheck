import { createECDH, createPublicKey, randomBytes, verify } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import * as eceModule from 'http_ece'
import { b64url, encryptPayload, fromB64url, plainText, sendPush, vapidToken } from '../supabase/functions/_shared/webpush.ts'

const ece = ((eceModule as { default?: unknown }).default ?? eceModule) as { decrypt: (b: Buffer, o: object) => Buffer }

// A pretend phone: its own key pair and auth secret, like a browser's PushSubscription
function device() {
  const ecdh = createECDH('prime256v1')
  ecdh.generateKeys()
  const auth = randomBytes(16)
  return { ecdh, auth, sub: { endpoint: 'https://fcm.googleapis.com/fcm/send/abc123', p256dh: b64url(ecdh.getPublicKey()), auth: b64url(auth) } }
}

// GachaCheck's VAPID pair, as `npx web-push generate-vapid-keys` would give it
async function vapidPair() {
  const keys = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
  const jwk = await crypto.subtle.exportKey('jwk', keys.privateKey)
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', keys.publicKey))
  return { publicKey: b64url(raw), privateKey: jwk.d!, subject: 'mailto:owner@example.com' }
}

describe('Web Push encryption (RFC 8291)', () => {
  it('only that device can read the message', async () => {
    const d = device()
    const text = JSON.stringify({ title: 'GachaCheck', body: 'Resin is full' })
    const sealed = await encryptPayload(d.sub, new TextEncoder().encode(text))
    const opened = ece.decrypt(Buffer.from(sealed), { version: 'aes128gcm', privateKey: d.ecdh, authSecret: d.auth })
    expect(opened.toString()).toBe(text)

    const other = device()
    expect(() => ece.decrypt(Buffer.from(sealed), { version: 'aes128gcm', privateKey: other.ecdh, authSecret: other.auth })).toThrow()
  })

  it('refuses a device key that is not a P-256 public key', async () => {
    await expect(encryptPayload({ p256dh: b64url(new Uint8Array(10)), auth: b64url(new Uint8Array(16)) }, new Uint8Array(1))).rejects.toThrow()
  })
})

describe('VAPID (RFC 8292)', () => {
  it('signs a token for the push service that checks out with the public key', async () => {
    const vapid = await vapidPair()
    const now = new Date('2026-12-25T12:00:00Z')
    const token = await vapidToken('https://fcm.googleapis.com/fcm/send/abc123', vapid, now)
    const [h, c, s] = token.split('.')
    expect(JSON.parse(Buffer.from(fromB64url(c)).toString())).toEqual({ aud: 'https://fcm.googleapis.com', exp: Math.floor(now.getTime() / 1000) + 43200, sub: 'mailto:owner@example.com' })

    const pub = fromB64url(vapid.publicKey)
    const key = createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: b64url(pub.slice(1, 33)), y: b64url(pub.slice(33)) }, format: 'jwk' })
    const ok = verify('sha256', Buffer.from(`${h}.${c}`), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(fromB64url(s)))
    expect(ok).toBe(true)
  })
})

describe('sendPush', () => {
  it('posts the encrypted message with the headers push services need', async () => {
    const d = device()
    const vapid = await vapidPair()
    let seen: { url: string; init: RequestInit } | null = null
    const fakeFetch = (async (url: string, init: RequestInit) => { seen = { url, init }; return new Response(null, { status: 201 }) }) as unknown as typeof fetch
    expect(await sendPush(d.sub, { title: 'Hi' }, vapid, { topic: 'stamina:resin 1', fetchImpl: fakeFetch })).toEqual({ ok: true })
    const headers = seen!.init.headers as Record<string, string>
    expect(seen!.url).toBe(d.sub.endpoint)
    expect(headers['Content-Encoding']).toBe('aes128gcm')
    expect(headers.Topic).toBe('staminaresin1')
    expect(headers.Authorization).toMatch(new RegExp(`^vapid t=[\\w-]+\\.[\\w-]+\\.[\\w-]+, k=${vapid.publicKey}$`))
    const opened = ece.decrypt(Buffer.from(seen!.init.body as Uint8Array), { version: 'aes128gcm', privateKey: d.ecdh, authSecret: d.auth })
    expect(JSON.parse(opened.toString())).toEqual({ title: 'Hi' })
  })

  it('says when a device is gone, so its subscription gets deleted', async () => {
    const d = device()
    const vapid = await vapidPair()
    const gone = (async () => new Response('expired', { status: 410 })) as unknown as typeof fetch
    expect(await sendPush(d.sub, {}, vapid, { fetchImpl: gone })).toEqual({ ok: false, gone: true, status: 410, detail: 'expired' })
  })
})

describe('plainText', () => {
  it('turns Discord markup into text for a notification', () => {
    const t = Math.floor(Date.parse('2026-12-25T12:30:00Z') / 1000)
    expect(plainText(`<@123456789> **Original Resin** is full at <t:${t}:f>. Run \`test\``, 'Asia/Manila')).toBe('Original Resin is full at Fri 8:30 PM. Run test')
  })
})
