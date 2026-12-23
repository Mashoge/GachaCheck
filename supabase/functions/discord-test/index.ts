// SET-5: "Send a test message" on the Reminders page, so I can check Discord reminders still reach my phone
// (after changing the webhook, say). It posts one short message through the same webhook and @mention
// rules as the reminder job. Signed-in accounts only: a guest gets a plain refusal, since reminders never
// go to guests. At most one test a minute per account.
//
// Secrets (set with `supabase secrets set`, never committed): DISCORD_WEBHOOK_URL. The app calls it with
// the signed-in user's token (supabase.functions.invoke), so Supabase checks the token before this runs.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { discordBody } from '../_shared/reminders.ts'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8' } })

const lastSent = new Map<string, number>() // per warm instance; enough for one account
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

  const webhook = Deno.env.get('DISCORD_WEBHOOK_URL')
  if (!webhook) return json({ error: 'Discord is not set up yet (DISCORD_WEBHOOK_URL is missing).' }, 500)

  const token = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '')
  if (!token) return json({ error: 'Sign in first.' }, 401)
  const db = adminClient()
  const { data: who, error: whoError } = await db.auth.getUser(token)
  if (whoError || !who.user) return json({ error: 'Sign in first.' }, 401)
  if (who.user.is_anonymous) return json({ error: 'Discord reminders need an account.' }, 403)

  const last = lastSent.get(who.user.id) ?? 0
  if (Date.now() - last < GAP_MS) return json({ error: 'A test was just sent. Try again in a minute.' }, 429)

  const { data: settings } = await db.from('user_settings').select('discord_user_id').eq('user_id', who.user.id).maybeSingle()
  const res = await fetch(webhook, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(discordBody('✅ GachaCheck test: reminders can reach you here.', settings?.discord_user_id ?? null)),
  })
  if (!res.ok) return json({ error: `Discord answered ${res.status}. Check the webhook.` }, 502)
  lastSent.set(who.user.id, Date.now())
  return json({ sent: true, mentioned: !!settings?.discord_user_id })
})
