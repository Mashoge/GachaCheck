// G2-2: phone notifications on this device. Chrome on Android (and desktop browsers) can get them straight
// from the website; an iPhone needs GachaCheck added to the Home Screen first (iOS 16.4 or later).
import { supabase } from './supabase'

export const VAPID_PUBLIC_KEY = (import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined)?.trim() || null

export type Device = { id: string; label: string; endpoint: string; created_at: string; last_sent_at: string | null }

export type PushSupport = 'ok' | 'not-set-up' | 'no-browser-support' | 'needs-install' | 'dev-build'

export function pushSupport(): PushSupport {
  if (!VAPID_PUBLIC_KEY) return 'not-set-up'
  if (!import.meta.env.PROD) return 'dev-build' // the service worker only runs in the built app
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent)
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone
  if (ios && !standalone) return 'needs-install'
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'no-browser-support'
  return 'ok'
}

const fromB64url = (text: string) => {
  const s = text.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((text.length + 3) % 4)
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
}

/** A name for this device, from its browser: "Chrome on Android", say. */
export function deviceLabel(ua = navigator.userAgent): string {
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iPhone' : /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'this device'
  const browser = /Edg\//.test(ua) ? 'Edge' : /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'A browser'
  return `${browser} on ${os}`
}

export async function thisDeviceEndpoint(): Promise<string | null> {
  if (pushSupport() !== 'ok') return null
  const reg = await navigator.serviceWorker.getRegistration()
  return (await reg?.pushManager.getSubscription())?.endpoint ?? null
}

/** Asks this browser for permission, subscribes it and saves the subscription for the reminder job. */
export async function turnOnHere(): Promise<void> {
  if (pushSupport() !== 'ok' || !VAPID_PUBLIC_KEY) throw new Error('Notifications aren\'t available here.')
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') {
    throw new Error(permission === 'denied'
      ? 'Notifications are blocked for GachaCheck. Allow them in the browser\'s site settings, then try again.'
      : 'Notifications weren\'t allowed. Try again and choose Allow.')
  }
  const reg = await navigator.serviceWorker.ready
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: fromB64url(VAPID_PUBLIC_KEY) }))
  const json = sub.toJSON()
  if (!json.endpoint || !json.keys?.p256dh || !json.keys.auth) throw new Error('The browser gave an incomplete subscription.')
  const { error } = await supabase.from('push_subscriptions').insert({ endpoint: json.endpoint, p256dh: json.keys.p256dh, auth: json.keys.auth, label: deviceLabel() })
  if (error && error.code !== '23505') throw error // already saved for this account: fine
}

/** Turns this device off: unsubscribes it and removes it from the account. */
export async function turnOffHere(): Promise<void> {
  const reg = await navigator.serviceWorker.getRegistration()
  const sub = await reg?.pushManager.getSubscription()
  if (!sub) return
  await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint)
  await sub.unsubscribe()
}

export async function loadDevices(): Promise<Device[]> {
  const { data, error } = await supabase.from('push_subscriptions').select('id, label, endpoint, created_at, last_sent_at').order('created_at')
  if (error) throw error
  return data ?? []
}

export async function removeDevice(id: string): Promise<void> {
  const { error } = await supabase.from('push_subscriptions').delete().eq('id', id)
  if (error) throw error
}

/** Sends a test notification to every device of this account (push-test function). */
export async function sendTestPush(): Promise<{ sent: number; devices: number }> {
  const { data, error } = await supabase.functions.invoke('push-test', { method: 'POST' })
  if (!error && data) return data
  let message = 'Could not send the test. Try again.'
  try {
    const body = await (error as { context?: Response }).context?.json()
    if (body?.error) message = body.error
  } catch { /* keep the plain message */ }
  throw new Error(message)
}
