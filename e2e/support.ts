import { expect, type Page } from '@playwright/test'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'

// The local Supabase the built app talks to. The service-role key is only ever the local stack's.
const url = process.env.VITE_SUPABASE_URL ?? ''
const anonKey = process.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? ''
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? ''
if (!url || !anonKey || !serviceKey) {
  throw new Error('Set VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY and SUPABASE_SERVICE_ROLE_KEY for a local Supabase (see docs/DEVELOPING.md).')
}
if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(url)) {
  throw new Error(`End-to-end tests only run against a local Supabase, not ${url}.`)
}

const noSession = { auth: { persistSession: false, autoRefreshToken: false } }
/** Full access to the local database, for setting up past ticks and checking what was deleted. */
export const admin = createClient(url, serviceKey, noSession)
/** A fresh visitor's client, as the app's own would be. */
export const visitor = (): SupabaseClient => createClient(url, anonKey, noSession)

/** Opens the app, continues as a guest and lands on the game picker. */
export async function startAsGuest(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: 'Continue as guest' }).click()
  await expect(page.getByRole('heading', { name: 'Which games do you play?' })).toBeVisible()
}

/** The signed-in guest's user id, from the session the app keeps in this browser. */
export async function guestId(page: Page): Promise<string> {
  const id = await page.evaluate(() => {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)!
      if (key.endsWith('-auth-token')) return (JSON.parse(localStorage.getItem(key)!) as { user?: { id?: string } }).user?.id ?? null
    }
    return null
  })
  if (!id) throw new Error('No guest session in this browser')
  return id
}

/**
 * G2-2: opens the app signed in as a fresh account (not a guest), for what only accounts get. The account is
 * made with the local stack's admin key and its session put where the app keeps it.
 */
export async function startAsAccount(page: Page): Promise<string> {
  const email = `e2e-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.com`
  const password = `pw-${Math.random().toString(36).slice(2)}-A1`
  // GachaCheck only lets guests sign up (only_guest_signups), so: a guest first, then given an email,
  // which is how a guest becomes an account
  const guest = await visitor().auth.signInAnonymously()
  if (guest.error || !guest.data.user) throw guest.error ?? new Error('Could not make a test guest')
  const userId = guest.data.user.id
  const upgraded = await admin.auth.admin.updateUserById(userId, { email, password, email_confirm: true })
  if (upgraded.error) throw upgraded.error
  if (upgraded.data.user.is_anonymous) throw new Error('The test guest did not become an account')
  await admin.from('user_settings').upsert({ user_id: userId }, { onConflict: 'user_id' })
  const { data, error } = await visitor().auth.signInWithPassword({ email, password })
  if (error || !data.session) throw error ?? new Error('Could not sign the test account in')
  const key = `sb-${new URL(url).hostname.split('.')[0]}-auth-token`
  await page.addInitScript(([k, v]) => { if (!localStorage.getItem(k)) localStorage.setItem(k, v) }, [key, JSON.stringify(data.session)] as const)
  return userId
}
