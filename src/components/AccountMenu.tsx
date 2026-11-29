import { useEffect, useRef, useState } from 'react'
import { Button, UserIcon } from './ui'

// The account menu in the top bar: your email and Sign out, which used to sit in the bar on every page.
export function AccountMenu({ email, onSignOut }: { email: string; onSignOut: () => void }) {
  const [open, setOpen] = useState(false)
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
  return (
    <div ref={box} className="relative">
      <Button icon className="min-h-11 min-w-11" aria-label="Account" aria-expanded={open} aria-haspopup="true" onClick={() => setOpen((o) => !o)} title={email}>
        <UserIcon size={18} />
      </Button>
      {open && (
        <div className="absolute right-0 top-full z-50 mt-2 flex w-64 flex-col gap-3 rounded-xl border border-line bg-surface p-4 shadow-xl">
          <span className="flex flex-col gap-0.5"><span className="gc-label">Signed in as</span><span className="truncate text-sm">{email}</span></span>
          <Button full onClick={onSignOut}>Sign out</Button>
        </div>
      )}
    </div>
  )
}
