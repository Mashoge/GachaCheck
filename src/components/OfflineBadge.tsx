import { useSyncExternalStore } from 'react'
import { offlineState } from '../lib/offline'

// G2-3: in the header while GachaCheck is offline or has changes waiting to be sent. Nothing shows otherwise.
export function OfflineBadge() {
  const s = useSyncExternalStore(offlineState.subscribe, offlineState.get)
  if (s.failed) {
    return (
      <button type="button" className="gc-offline" data-tone="failed" title={s.failed} onClick={() => offlineState.set({ failed: null })}>
        Not saved <span aria-hidden="true">×</span><span className="sr-only">: {s.failed}. Dismiss</span>
      </button>
    )
  }
  if (!s.offline && s.waiting === 0) return null
  const label = s.syncing
    ? `Saving ${s.waiting}…`
    : s.offline
      ? s.waiting > 0 ? `Offline · ${s.waiting} waiting` : 'Offline'
      : `${s.waiting} waiting`
  const title = s.offline
    ? `No connection. ${s.savedAt ? `Showing what was saved on this device at ${new Date(s.savedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}. ` : ''}Ticks and stamina you change now are sent when you're back online.`
    : 'Sending the changes you made offline.'
  // On a phone the header is narrow: the short form, with the full one for screen readers
  const short = s.syncing ? `Saving ${s.waiting}` : s.offline ? (s.waiting > 0 ? `Offline ${s.waiting}` : 'Offline') : `${s.waiting} waiting`
  return (
    <span className="gc-offline" data-tone={s.offline ? 'offline' : 'syncing'} title={title} role="status">
      <span className="sm:hidden" aria-hidden="true">{short}</span>
      <span className="sr-only sm:not-sr-only">{label}</span>
    </span>
  )
}
