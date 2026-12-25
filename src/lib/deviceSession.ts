// G2-3: who is signed in on this device, when the server can't be asked. A sign-in token lasts an hour; after
// that the auth library needs the network to renew it, and without one it says "no session", which would show
// the login screen (and hide the saved copy) exactly when I'm offline. The sign-in itself is still on this
// device, so that's what decides who I am; only a real sign-out removes it.
import type { Session } from '@supabase/supabase-js'
import { OfflineError } from './offline'
import { supabase } from './supabase'

// Where supabase-js keeps the session by default
const STORAGE_KEY = `sb-${new URL(import.meta.env.VITE_SUPABASE_URL).hostname.split('.')[0]}-auth-token`

/** The sign-in kept on this device, even if its token has expired. Null once signed out. */
export function storedSession(): Session | null {
  try {
    const s = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as Session | null
    return s?.access_token && s.refresh_token && s.user?.id ? s : null
  } catch {
    return null
  }
}

const RENEW_WAIT_MS = 8_000 // the library itself keeps trying for about 30 seconds

/**
 * A session the server will accept right now. Call it before any change: with an expired token that can't be
 * renewed, supabase-js sends the request without an account, and the change is refused or quietly does nothing.
 * Throws OfflineError when I'm signed in but it can't be renewed yet.
 */
export async function liveSession(): Promise<Session> {
  if (storedSession() && navigator.onLine === false) throw new OfflineError()
  let timer: ReturnType<typeof setTimeout> | undefined
  const session = await Promise.race([
    supabase.auth.getSession().then(({ data }) => data.session),
    new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), RENEW_WAIT_MS) }),
  ]).finally(() => clearTimeout(timer))
  if (session) return session
  if (storedSession()) throw new OfflineError()
  throw new Error('Signed out. Please sign in again.')
}
