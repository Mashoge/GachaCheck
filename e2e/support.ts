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
