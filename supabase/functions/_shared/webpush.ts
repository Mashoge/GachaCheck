// G2-2: sends a Web Push message to a phone or browser, with only the standard Web Crypto API (it runs the same
// in the Supabase function and in the tests). Two standards:
//   - RFC 8291: the message is encrypted for that one device (aes128gcm), so the push service can't read it;
//   - RFC 8292 (VAPID): a signed token says the message comes from GachaCheck's own key pair.

export type PushSubscriptionKeys = { endpoint: string; p256dh: string; auth: string }
export type VapidKeys = { publicKey: string; privateKey: string; subject: string }

const enc = new TextEncoder()

export function b64url(bytes: Uint8Array): string {
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
export function fromB64url(text: string): Uint8Array {
  const s = text.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((text.length + 3) % 4)
  const bin = atob(s)
  return Uint8Array.from(bin, (c) => c.charCodeAt(0))
}
// Web Crypto wants plain buffers; newer TypeScript is strict about which kind a Uint8Array holds
const buf = (u: Uint8Array) => u as unknown as BufferSource
const concat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let i = 0
  for (const p of parts) { out.set(p, i); i += p.length }
  return out
}

async function hmac(key: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey('raw', buf(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, buf(data)))
}

/** The message body, encrypted for one device (RFC 8291, a single record). */
export async function encryptPayload(
  sub: { p256dh: string; auth: string },
  plaintext: Uint8Array,
  // For tests only: fixed values instead of random ones
  fixed?: { salt: Uint8Array; senderKeys: CryptoKeyPair },
): Promise<Uint8Array> {
  const uaPublic = fromB64url(sub.p256dh)
  const authSecret = fromB64url(sub.auth)
  if (uaPublic.length !== 65 || uaPublic[0] !== 4) throw new Error('The device key is not a P-256 public key')

  const senderKeys = fixed?.senderKeys ?? (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']))
  const asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', senderKeys.publicKey))
  const uaKey = await crypto.subtle.importKey('raw', buf(uaPublic), { name: 'ECDH', namedCurve: 'P-256' }, false, [])
  const ecdhSecret = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, senderKeys.privateKey, 256))

  // IKM = HKDF(auth_secret, ecdh_secret, "WebPush: info" 0x00 ua_public as_public, 32)
  const prkKey = await hmac(authSecret, ecdhSecret)
  const ikm = await hmac(prkKey, concat(enc.encode('WebPush: info\0'), uaPublic, asPublic, new Uint8Array([1])))

  const salt = fixed?.salt ?? crypto.getRandomValues(new Uint8Array(16))
  const prk = await hmac(salt, ikm)
  const cek = (await hmac(prk, concat(enc.encode('Content-Encoding: aes128gcm\0'), new Uint8Array([1])))).slice(0, 16)
  const nonce = (await hmac(prk, concat(enc.encode('Content-Encoding: nonce\0'), new Uint8Array([1])))).slice(0, 12)

  const key = await crypto.subtle.importKey('raw', buf(cek), { name: 'AES-GCM' }, false, ['encrypt'])
  // One record: the text, then the 0x02 "last record" delimiter
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: buf(nonce) }, key, buf(concat(plaintext, new Uint8Array([2])))))

  const recordSize = new Uint8Array(4)
  new DataView(recordSize.buffer).setUint32(0, 4096)
  return concat(salt, recordSize, new Uint8Array([asPublic.length]), asPublic, sealed)
}

/** The VAPID token for one push service (RFC 8292): signed with GachaCheck's private key, valid 12 hours. */
export async function vapidToken(endpoint: string, vapid: VapidKeys, now = new Date()): Promise<string> {
  const pub = fromB64url(vapid.publicKey)
  if (pub.length !== 65) throw new Error('VAPID_PUBLIC_KEY is not a P-256 public key')
  const jwk: JsonWebKey = {
    kty: 'EC', crv: 'P-256', d: vapid.privateKey,
    x: b64url(pub.slice(1, 33)), y: b64url(pub.slice(33, 65)), ext: false,
  }
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign'])
  const header = b64url(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })))
  const claims = b64url(enc.encode(JSON.stringify({
    aud: new URL(endpoint).origin,
    exp: Math.floor(now.getTime() / 1000) + 12 * 3600,
    sub: vapid.subject,
  })))
  // Web Crypto gives the raw r‖s signature, which is what JWT's ES256 wants
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, buf(enc.encode(`${header}.${claims}`))))
  return `${header}.${claims}.${b64url(sig)}`
}

export type PushResult = { ok: true } | { ok: false; gone: boolean; status: number; detail: string }

/**
 * Sends one message. `gone` means the device unsubscribed or the subscription expired (404/410): delete it.
 * `topic` lets a newer message replace an unread one with the same topic (e.g. one per meter).
 */
export async function sendPush(
  sub: PushSubscriptionKeys,
  message: unknown,
  vapid: VapidKeys,
  opts: { ttlSeconds?: number; topic?: string; urgency?: 'low' | 'normal' | 'high'; fetchImpl?: typeof fetch } = {},
): Promise<PushResult> {
  const body = await encryptPayload(sub, enc.encode(JSON.stringify(message)))
  const headers: Record<string, string> = {
    'Content-Encoding': 'aes128gcm',
    'Content-Type': 'application/octet-stream',
    TTL: String(opts.ttlSeconds ?? 6 * 3600),
    Urgency: opts.urgency ?? 'normal',
    Authorization: `vapid t=${await vapidToken(sub.endpoint, vapid)}, k=${vapid.publicKey}`,
  }
  // Topics are at most 32 URL-safe characters
  if (opts.topic) headers.Topic = opts.topic.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32)
  const res = await (opts.fetchImpl ?? fetch)(sub.endpoint, { method: 'POST', headers, body: buf(body) })
  if (res.status >= 200 && res.status < 300) return { ok: true }
  const detail = (await res.text().catch(() => '')).slice(0, 200)
  return { ok: false, gone: res.status === 404 || res.status === 410, status: res.status, detail }
}

/** Discord's markup made readable on a phone: mentions dropped, <t:…> times written out in my time zone. */
export function plainText(discordText: string, timeZone: string): string {
  return discordText
    .replace(/<@!?\d+>\s*/g, '')
    .replace(/<t:(\d+)(?::([a-zA-Z]))?>/g, (_, unix: string, style?: string) => {
      const d = new Date(Number(unix) * 1000)
      if (style === 'R') {
        const mins = Math.round((d.getTime() - Date.now()) / 60_000)
        if (Math.abs(mins) < 60) return mins >= 0 ? `in ${mins} min` : `${-mins} min ago`
        const hours = Math.round(mins / 60)
        return hours >= 0 ? `in ${hours} h` : `${-hours} h ago`
      }
      return new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short', hour: 'numeric', minute: '2-digit' }).format(d)
    })
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/__(.+?)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, '$1')
    .trim()
}
