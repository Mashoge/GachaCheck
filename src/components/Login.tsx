import { useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import { GUEST_IDLE_DAYS, TURNSTILE_SITE_KEY } from '../lib/guest'
import { Button, Card, Field, Input, Notice, PageTitle } from './ui'
import { Turnstile } from './Turnstile'

export default function Login() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<'account' | 'guest' | null>(null)
  // ACC-1: with CAPTCHA protection on, Supabase wants a fresh bot-check token for every sign-in
  const [token, setToken] = useState<string | null>(null)
  const [resetKey, setResetKey] = useState(0)
  const waiting = !!TURNSTILE_SITE_KEY && !token

  async function run(kind: 'account' | 'guest') {
    setBusy(kind)
    setError(null)
    const options = token ? { captchaToken: token } : undefined
    const { error } = kind === 'account'
      ? await supabase.auth.signInWithPassword({ email, password, options })
      : await supabase.auth.signInAnonymously({ options })
    if (error) {
      setError(kind === 'guest' && /anonymous/i.test(error.message) ? 'Guest mode is turned off right now. Sign in instead.' : error.message)
      setResetKey((k) => k + 1) // a token works once
    }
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

        <Button type="submit" variant="primary" size="lg" full disabled={busy !== null || waiting}>
          {busy === 'account' ? 'Signing in…' : 'Sign in'}
        </Button>

        <div className="flex items-center gap-3 text-xs text-muted" aria-hidden="true">
          <span className="h-px flex-1 bg-line" />or<span className="h-px flex-1 bg-line" />
        </div>

        <Button size="lg" full disabled={busy !== null || waiting} onClick={() => void run('guest')}>
          {busy === 'guest' ? 'Starting…' : 'Continue as guest'}
        </Button>
        <p className="text-center text-xs leading-relaxed text-muted">
          No account needed. Guest data stays with this browser and is deleted after {GUEST_IDLE_DAYS} days without
          use. Discord reminders, auto-sync and pictures are for accounts only.
        </p>

        <Turnstile onToken={setToken} resetKey={resetKey} />
      </Card>
    </main>
  )
}
