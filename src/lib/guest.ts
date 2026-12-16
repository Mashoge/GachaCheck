import { createContext, useContext } from 'react'
import { supabase } from './supabase'

// ACC-1: guest mode. A guest is a Supabase anonymous account: no email or password, only this browser
// holds its session, and it is deleted after 7 days without use (or when the guest leaves).

export const GUEST_IDLE_DAYS = 7

/** Cloudflare Turnstile's public site key (Supabase's CAPTCHA protection). Empty = no bot check. */
export const TURNSTILE_SITE_KEY: string = import.meta.env.VITE_TURNSTILE_SITE_KEY ?? ''

export const GuestContext = createContext(false)

/** True while the person is using the app as a guest. */
export function useIsGuest(): boolean {
  return useContext(GuestContext)
}

/** Checked before anything guests can't do (pictures, helper keys), so they get a plain message. */
export async function requireAccount(what: string): Promise<void> {
  const { data } = await supabase.auth.getSession()
  if (data.session?.user.is_anonymous) throw new Error(`${what} need an account. Sign in to use them.`)
}

/** Ends guest mode: deletes the guest and everything it made, then signs out. */
export async function leaveGuestMode(): Promise<void> {
  const { error } = await supabase.rpc('leave_guest')
  if (error) throw error
  await supabase.auth.signOut({ scope: 'local' })
}
