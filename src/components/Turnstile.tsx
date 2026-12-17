import { useEffect, useRef } from 'react'
import { TURNSTILE_SITE_KEY } from '../lib/guest'

// ACC-1: Cloudflare Turnstile, the bot check Supabase asks for when CAPTCHA protection is on. It runs
// only when VITE_TURNSTILE_SITE_KEY is set (the site key is public; the secret stays in Supabase), and is
// usually invisible. Each token works once, so the form asks for a fresh one after every attempt.

type TurnstileApi = {
  render: (el: HTMLElement, options: Record<string, unknown>) => string
  reset: (id: string) => void
  remove: (id: string) => void
}
declare global {
  interface Window { turnstile?: TurnstileApi }
}

const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'

let loading: Promise<TurnstileApi> | null = null
function loadTurnstile(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile)
  loading ??= new Promise((resolve, reject) => {
    const tag = document.createElement('script')
    tag.src = SCRIPT
    tag.async = true
    tag.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error('Bot check did not load')))
    tag.onerror = () => {
      loading = null
      reject(new Error('Bot check did not load. Check your connection and reload.'))
    }
    document.head.appendChild(tag)
  })
  return loading
}

/** Renders the check and reports each new token (null when it expires or fails). `resetKey` asks for a new one. */
export function Turnstile({ onToken, resetKey }: { onToken: (token: string | null) => void; resetKey: number }) {
  const box = useRef<HTMLDivElement>(null)
  const widget = useRef<string | null>(null)
  const report = useRef(onToken)
  useEffect(() => {
    report.current = onToken
  })

  useEffect(() => {
    if (!TURNSTILE_SITE_KEY) return
    let gone = false
    loadTurnstile()
      .then((api) => {
        if (gone || !box.current) return
        widget.current = api.render(box.current, {
          sitekey: TURNSTILE_SITE_KEY,
          theme: 'dark',
          size: 'flexible',
          appearance: 'interaction-only',
          callback: (token: string) => report.current(token),
          'expired-callback': () => report.current(null),
          'error-callback': () => report.current(null),
        })
      })
      .catch(() => report.current(null))
    return () => {
      gone = true
      if (widget.current) window.turnstile?.remove(widget.current)
      widget.current = null
    }
  }, [])

  useEffect(() => {
    if (resetKey > 0 && widget.current) {
      report.current(null)
      window.turnstile?.reset(widget.current)
    }
  }, [resetKey])

  if (!TURNSTILE_SITE_KEY) return null
  return <div ref={box} className="min-h-0 empty:hidden" />
}

