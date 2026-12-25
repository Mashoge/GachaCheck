import { useEffect, ViewTransition, type ReactNode } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router'
import { supabase } from '../lib/supabase'
import { Button, EventsIcon, GamesIcon, RemindersIcon, TodayIcon, useConfirm } from './ui'
import type { usePwaInstall } from '../lib/usePwaInstall'
import { useDataSaver } from '../lib/dataSaver'
import { forgetPictureLinks } from '../lib/characterImages'
import { pageTransitionClass } from '../lib/pageTransition'
import { usePageLoading } from '../lib/pageLoading'
import { forgetAppData } from '../lib/appData'
import { LoadingCurtain } from './LoadingCurtain'
import { AccountMenu } from './AccountMenu'
import { OfflineBadge } from './OfflineBadge'
import { offlineState } from '../lib/offline'
import { liveSession } from '../lib/deviceSession'
import { syncOfflineQueue } from '../lib/today'
import { turnOffHere } from '../lib/push'
import { watchTicks } from '../lib/tickMoment'
import { leaveGuestMode, useIsGuest } from '../lib/guest'

type NavItem = { to: string; label: string; icon: ReactNode }

const NAV: NavItem[] = [
  { to: '/', label: 'Today', icon: <TodayIcon size={22} /> },
  { to: '/events', label: 'Events', icon: <EventsIcon size={22} /> },
  { to: '/games', label: 'Games', icon: <GamesIcon size={22} /> },
  { to: '/reminders', label: 'Reminders', icon: <RemindersIcon size={22} /> },
]

export default function AppShell({ email, pwaInstall }: { email: string; pwaInstall: ReturnType<typeof usePwaInstall> }) {
  const { pathname } = useLocation()
  const { canInstall, install, status } = pwaInstall
  const dataSaver = useDataSaver()
  const guest = useIsGuest()
  const confirm = useConfirm()

  const cantSignOut = () => confirm({
    title: 'Couldn\'t sign out', message: 'GachaCheck couldn\'t reach the server. Try again when you\'re back online.',
    confirmLabel: 'OK', cancelLabel: 'Close',
  })
  const signOut = async () => {
    if (!(await liveSession().catch(() => null))) return void cantSignOut()
    // G2-3: signing out clears this device, so send what's waiting first, and ask if some can't be sent
    await syncOfflineQueue().catch(() => {})
    const { waiting } = offlineState.get()
    if (waiting > 0 && !(await confirm({
      title: `Sign out and lose ${waiting === 1 ? 'a change' : `${waiting} changes`}?`,
      message: 'You made changes offline that aren\'t saved yet. Signing out now removes them from this device.',
      confirmLabel: 'Sign out anyway', cancelLabel: 'Stay signed in', danger: true,
    }))) return
    // G2-2: a signed-out device gets no more notifications (not worth holding the sign-out up for)
    await Promise.race([turnOffHere().catch(() => {}), new Promise((r) => setTimeout(r, 3_000))])
    const { error } = await supabase.auth.signOut()
    if (error) return void cantSignOut()
    forgetPictureLinks()
    forgetAppData()
  }

  // THM-7: index.css turns decoration off under html[data-saver]
  // THM-5: the small tick moment in each game's style, for every tick list in the app
  useEffect(() => watchTicks(), [])
  useEffect(() => {
    document.documentElement.toggleAttribute('data-saver', dataSaver.on)
  }, [dataSaver.on])

  // THM-10: game pages open with their flourish, and any page that is loading gets the loading screen
  const pageLoading = usePageLoading()

  // Game pages belong to Today
  const isActive = (to: string) =>
    to === '/' ? pathname === '/' || pathname.startsWith('/game/') : pathname.startsWith(to)

  return (
    <div className="min-h-screen">
      {/* THM-9: the page backdrop (index.css) */}
      <div aria-hidden="true" className="gc-backdrop" />
      <header className="gc-shell-top relative z-40 border-b border-line bg-surface/85 pt-[env(safe-area-inset-top)]">
        <div className="mx-auto flex max-w-6xl flex-wrap 2xl:max-w-7xl items-center justify-between gap-3 px-5 py-3">
          <div className="flex items-center gap-7">
            <span className="font-display text-xl font-bold">GachaCheck</span>
            <nav aria-label="Main" className="hidden gap-1 md:flex">
              {NAV.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  aria-current={isActive(item.to) ? 'page' : undefined}
                  className={`rounded-lg px-3.5 py-2.5 text-sm font-medium transition-colors ${
                    isActive(item.to) ? 'bg-active text-accent' : 'text-muted hover:text-ink'
                  }`}
                >
                  {item.label}
                </NavLink>
              ))}
            </nav>
          </div>
          <div className="flex items-center gap-2 text-sm sm:gap-3">
            {canInstall && (
              <Button variant="primary" size="md" className="min-h-11" onClick={() => void install()}>
                Install
              </Button>
            )}
            <OfflineBadge />
            <AccountMenu
              email={email}
              guest={guest}
              onSignOut={() => void signOut()}
              onLeaveGuest={async () => { await leaveGuestMode(); forgetPictureLinks(); forgetAppData() }}
            />
            <span className="sr-only" role="status" aria-live="polite">{status}</span>
          </div>
        </div>
      </header>

      {/* Room for the bottom bar, plus the iPhone home line */}
      <main className="mx-auto w-full min-w-0 max-w-6xl 2xl:max-w-7xl px-4 pb-[calc(7rem+env(safe-area-inset-bottom))] pt-6 md:px-5 md:pb-12">
        {/* THM-10: navigating animates only the page, in the entrance of the page you are going to. The
            header, bottom bar and backdrop stay put. Router navigations run in React Transitions, which is
            what lets <ViewTransition> animate them; ticking a task and other updates switch instantly. */}
        <ViewTransition default={pageTransitionClass(pathname)}>
          <div>
            <Outlet />
          </div>
        </ViewTransition>
      </main>
      <LoadingCurtain pathname={pathname} loading={pageLoading} />

      <nav aria-label="Main" className="gc-shell-bottom fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t border-line bg-surface px-2 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-1.5 md:hidden">
        {NAV.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            aria-current={isActive(item.to) ? 'page' : undefined}
            className={`flex min-h-13 flex-col items-center justify-center gap-1 rounded-lg text-xs ${
              isActive(item.to) ? 'font-semibold text-accent' : 'font-medium text-muted'
            }`}
          >
            {item.icon}
            {item.label}
          </NavLink>
        ))}
      </nav>
    </div>
  )
}
