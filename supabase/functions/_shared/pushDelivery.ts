// G2-2: reminders as phone notifications. Shared by the reminder job and the push-test function.
//
// Where a reminder goes, by the account's reminder_channel:
//   discord  as before;
//   both     Discord as before, and the devices too (a device that fails never holds Discord up);
//   push     the devices; if none is set up, none works, or the key pair isn't set, Discord instead, so a
//            reminder is never lost.
import { plainText, sendPush, type PushSubscriptionKeys, type VapidKeys } from './webpush.ts'

export type Channel = 'discord' | 'push' | 'both'
export type PushItem = { title: string; body: string; tag: string; url: string }
export type DeviceRow = PushSubscriptionKeys & { id: string; failures: number }
// The Supabase client, loosely: this file is shared with tests that pass a small stand-in
// deno-lint-ignore no-explicit-any
type Db = any // eslint-disable-line @typescript-eslint/no-explicit-any

const TITLES: Record<string, string> = {
  stamina: 'Stamina',
  nudge: 'Dailies left',
  event: 'Ending soon',
  reset: 'New day',
  timer: 'Ready',
  health: 'Something stopped working',
  test: 'GachaCheck',
}
export const MAX_PER_RUN = 4 // more than this in one run becomes one summary notification

/** The notifications for some reminders: one each, or a summary when there are many. */
export function pushItems(reminders: { kind: string; key: string; text: string }[], timeZone: string, appUrl: string | undefined): PushItem[] {
  const url = appUrl || '/'
  const items = reminders.map((r) => ({ title: TITLES[r.kind] ?? 'GachaCheck', body: plainText(r.text, timeZone).slice(0, 300), tag: r.key.slice(0, 64), url }))
  if (items.length <= MAX_PER_RUN) return items
  return [{
    title: `${items.length} reminders`,
    body: items.map((i) => i.body.split('\n')[0]).join('\n').slice(0, 500),
    tag: 'gc-summary',
    url,
  }]
}

export function vapidFromEnv(get: (k: string) => string | undefined): VapidKeys | null {
  const publicKey = get('VAPID_PUBLIC_KEY')?.trim()
  const privateKey = get('VAPID_PRIVATE_KEY')?.trim()
  const subject = get('VAPID_SUBJECT')?.trim() || 'mailto:gachacheck@example.com'
  return publicKey && privateKey ? { publicKey, privateKey, subject } : null
}

/**
 * Sends the items to every device of one account. Devices that are gone are deleted; others that fail
 * count a failure (and are dropped after 10 in a row). Returns how many devices got everything.
 */
export async function sendToDevices(db: Db, userId: string, items: PushItem[], vapid: VapidKeys, fetchImpl?: typeof fetch): Promise<{ devices: number; reached: number }> {
  const { data, error } = await db.from('push_subscriptions').select('id, endpoint, p256dh, auth, failures').eq('user_id', userId)
  if (error) throw error
  const devices = (data ?? []) as DeviceRow[]
  let reached = 0
  for (const d of devices) {
    let ok = true
    for (const item of items) {
      const r = await sendPush(d, item, vapid, { topic: item.tag, fetchImpl }).catch((err) => ({ ok: false as const, gone: false, status: 0, detail: String(err) }))
      if (r.ok) continue
      ok = false
      if (r.gone || d.failures + 1 >= 10) await db.from('push_subscriptions').delete().eq('id', d.id)
      else await db.from('push_subscriptions').update({ failures: d.failures + 1 }).eq('id', d.id)
      console.error(`Push to device ${d.id} failed (${r.status}): ${r.detail}`)
      break
    }
    if (ok) {
      reached++
      await db.from('push_subscriptions').update({ failures: 0, last_sent_at: new Date().toISOString() }).eq('id', d.id)
    }
  }
  return { devices: devices.length, reached }
}

/** Whether this message still has to go to Discord, after any push. */
export function discordStillNeeded(channel: Channel, push: { reached: number } | null): boolean {
  if (channel === 'discord' || channel === 'both') return true
  return !push || push.reached === 0
}
