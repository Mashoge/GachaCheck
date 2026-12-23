import { useRef, useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import { GUEST_IDLE_DAYS, TURNSTILE_SITE_KEY } from '../lib/guest'
import { Button, Card, Field, Input, Notice, PageTitle } from './ui'
import { Turnstile } from './Turnstile'
import { FanNotice } from './FanNotice'

export default function Login() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<'account' | 'guest' | null>(null)
  // ACC-1: with CAPTCHA protection on, Supabase wants a fresh bot-check token for every sign-in
  // The check runs in the background while the screen is open, so the buttons work straight away; a tap
  // before it finishes just waits for it ("Checking…").
  const token = useRef<string | null>(null)
  const waiters = useRef<((token: string | null) => void)[]>([])
  const [resetKey, setResetKey] = useState(0)
  const [checking, setChecking] = useState(false)

  function onToken(next: string | null) {
    token.current = next
    if (next) for (const resolve of waiters.current.splice(0)) resolve(next)
  }

  function nextToken(): Promise<string | null> {
    if (!TURNSTILE_SITE_KEY || token.current) return Promise.resolve(token.current)
    return new Promise((resolve) => {
      waiters.current.push(resolve)
      setTimeout(() => resolve(null), 20_000) // never hang: give up after 20 s
    })
  }

  async function run(kind: 'account' | 'guest') {
    setBusy(kind)
    setError(null)
    if (TURNSTILE_SITE_KEY && !token.current) setChecking(true)
    const captchaToken = await nextToken()
    setChecking(false)
    if (TURNSTILE_SITE_KEY && !captchaToken) {
      setError('The bot check did not finish. Check your connection (or turn off a blocker for this site) and try again.')
      setResetKey((k) => k + 1)
      setBusy(null)
      return
    }
    token.current = null // a token works once
    const options = captchaToken ? { captchaToken } : undefined
    const { error } = kind === 'account'
      ? await supabase.auth.signInWithPassword({ email, password, options })
      : await supabase.auth.signInAnonymously({ options })
    if (error) {
      setError(kind === 'guest' && /anonymous/i.test(error.message) ? 'Guest mode is turned off right now. Sign in instead.' : error.message)
    }
    setResetKey((k) => k + 1) // fetch a fresh token for the next try
    setBusy(null)
  }

  return (
    <main className="relative grid min-h-screen place-items-center px-5">
      <div aria-hidden="true" className="gc-backdrop" />
      <Card
        as="form"
        padding="none"
        onSubmit={(e: FormEvent) => {
          e.preventDefault()
          void run('account')
        }}
        className="relative z-10 w-full max-w-sm space-y-4 p-6"
      >
        <div className="space-y-1">
          <PageTitle size="md">GachaCheck</PageTitle>
          <p className="text-sm text-muted">Dailies, stamina and events for Genshin, WuWa and NTE.</p>
        </div>

        <Field id="email" label="Email">
          <Input size="lg" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>

        <Field id="password" label="Password">
          <Input size="lg" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>

        {error && <Notice tone="error">{error}</Notice>}

        <Button type="submit" variant="primary" size="lg" full disabled={busy !== null}>
          {busy === 'account' ? (checking ? 'Checking…' : 'Signing in…') : 'Sign in'}
        </Button>

        <div className="flex items-center gap-3 text-xs text-muted" aria-hidden="true">
          <span className="h-px flex-1 bg-line" />or<span className="h-px flex-1 bg-line" />
        </div>

        <Button size="lg" full disabled={busy !== null} onClick={() => void run('guest')}>
          {busy === 'guest' ? (checking ? 'Checking…' : 'Starting…') : 'Continue as guest'}
        </Button>
        <p className="text-center text-xs leading-relaxed text-muted">
          No account needed. Guest data stays with this browser and is deleted after {GUEST_IDLE_DAYS} days without
          use. Discord reminders, auto-sync and pictures are for accounts only.
        </p>

        <Turnstile onToken={onToken} resetKey={resetKey} />
        <FanNotice className="border-t border-line pt-4 text-center" />
      </Card>
    </main>
  )
}
