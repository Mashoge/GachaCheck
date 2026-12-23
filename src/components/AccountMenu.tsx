import { useEffect, useRef, useState } from 'react'
import { GUEST_IDLE_DAYS } from '../lib/guest'
import { Button, Notice, UserIcon, useConfirm } from './ui'
import { FanNotice } from './FanNotice'

// The account menu in the top bar: your email and Sign out, which used to sit in the bar on every page.
// ACC-1: a guest sees a plain "Sign in" button instead of the person icon, and its menu says what guest
// mode means. Signing in ends guest mode, so the guest's data is deleted first (after a confirm).
export function AccountMenu({ email, guest, onSignOut, onLeaveGuest }: {
  email: string
  guest: boolean
  onSignOut: () => void
  onLeaveGuest: () => Promise<void>
}) {
  const [open, setOpen] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const confirm = useConfirm()
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !box.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', close)
    }
  }, [open])

  async function leave() {
    const ok = await confirm({
      title: 'Leave guest mode?',
      message: 'Your games, ticks and settings from guest mode are deleted. This can’t be undone.',
      confirmLabel: 'Delete and sign in',
      danger: true,
    })
    if (!ok) return
    setLeaving(true)
    setError(null)
    try {
      await onLeaveGuest()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not leave guest mode. Try again.')
      setLeaving(false)
    }
  }

  return (
    <div ref={box} className="relative">
      {guest ? (
        <Button className="min-h-11 px-4" aria-expanded={open} aria-haspopup="true" onClick={() => setOpen((o) => !o)}>
          Sign in
        </Button>
      ) : (
        <Button icon className="min-h-11 min-w-11" aria-label="Account" aria-expanded={open} aria-haspopup="true" onClick={() => setOpen((o) => !o)} title={email}>
          <UserIcon size={18} />
        </Button>
      )}
      {open && (
        <div className="absolute right-0 top-full z-50 mt-2 flex w-72 flex-col gap-3 rounded-xl border border-line bg-surface p-4 shadow-xl">
          {guest ? (
            <>
              <span className="flex flex-col gap-1">
                <span className="gc-label">Guest mode</span>
                <span className="text-sm leading-relaxed text-muted">
                  Your data stays in this browser and is deleted after {GUEST_IDLE_DAYS} days without use. Discord
                  reminders, auto-sync and pictures need an account.
                </span>
              </span>
              {error && <Notice tone="error">{error}</Notice>}
              <Button variant="primary" full disabled={leaving} onClick={() => void leave()}>
                {leaving ? 'Leaving…' : 'Sign in to an account'}
              </Button>
            </>
          ) : (
            <>
              <span className="flex flex-col gap-0.5"><span className="gc-label">Signed in as</span><span className="truncate text-sm">{email}</span></span>
              <Button full onClick={onSignOut}>Sign out</Button>
            </>
          )}
          <FanNotice className="border-t border-line pt-3" />
        </div>
      )}
    </div>
  )
}
