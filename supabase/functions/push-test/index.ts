// G2-2: "Send a test notification" on the Reminders page, so I can check phone notifications reach this
// device (and my other ones). Signed-in accounts only, at most one test a minute.
//
// Secrets (set with `supabase secrets set`, never committed): VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY and
// VAPID_SUBJECT (a mailto: address push services can reach if something goes wrong).
import { createClient } from 'npm:@supabase/supabase-js@2'
import { sendToDevices, vapidFromEnv } from '../_shared/pushDelivery.ts'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8' } })

const lastSent = new Map<string, number>()
const GAP_MS = 60_000

function adminClient() {
  const url = Deno.env.get('SUPABASE_URL')
  const keys = Deno.env.get('SUPABASE_SECRET_KEYS')
  const key = (keys ? JSON.parse(keys)['default'] : undefined) ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !key) throw new Error('Supabase URL or server key is missing from the function environment')
  return createClient(url, key, { auth: { persistSession: false } })
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405)

  const vapid = vapidFromEnv((k) => Deno.env.get(k))
  if (!vapid) return json({ error: 'Phone notifications are not set up yet (the VAPID keys are missing).' }, 500)

  const token = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '')
  if (!token) return json({ error: 'Sign in first.' }, 401)
  const db = adminClient()
  const { data: who, error: whoError } = await db.auth.getUser(token)
  if (whoError || !who.user) return json({ error: 'Sign in first.' }, 401)
  if (who.user.is_anonymous) return json({ error: 'Phone notifications need an account.' }, 403)

  const last = lastSent.get(who.user.id) ?? 0
  if (Date.now() - last < GAP_MS) return json({ error: 'A test was just sent. Try again in a minute.' }, 429)

  const result = await sendToDevices(db, who.user.id, [{
    title: 'GachaCheck', body: '✅ Notifications work on this device.', tag: 'gc-test', url: Deno.env.get('APP_URL')?.trim() || '/',
  }], vapid)
  if (result.devices === 0) return json({ error: 'No device has notifications on yet.' }, 404)
  lastSent.set(who.user.id, Date.now())
  return json({ sent: result.reached, devices: result.devices })
})
