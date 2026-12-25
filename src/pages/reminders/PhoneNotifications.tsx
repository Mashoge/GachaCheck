import { useCallback, useEffect, useState } from 'react'
import { Button, Notice, ToggleGroup } from '../../components/ui'
import { messageOf } from '../../lib/errors'
import { formatDuration } from '../../lib/time'
import type { Settings } from '../../lib/reminderSettings'
import { loadDevices, pushSupport, removeDevice, sendTestPush, thisDeviceEndpoint, turnOffHere, turnOnHere, type Device } from '../../lib/push'

// G2-2: where reminders go (Discord, my devices or both), turning notifications on for this device, and
// the devices that have them.

type Channel = Settings['reminder_channel']
const CHANNELS: { id: Channel; label: string }[] = [
  { id: 'discord', label: 'Discord' },
  { id: 'push', label: 'My devices' },
  { id: 'both', label: 'Both' },
]

const WHY_NOT: Record<string, string> = {
  'not-set-up': 'Phone notifications aren\'t set up on this GachaCheck yet (its VAPID key is missing).',
  'dev-build': 'Notifications only work in the built app, not in the development server.',
  'no-browser-support': 'This browser can\'t show notifications from websites. Chrome on Android or a desktop browser can.',
  'needs-install': 'On an iPhone, add GachaCheck to the Home Screen first (Share, then Add to Home Screen), and turn notifications on from there.',
}

export function PhoneNotifications({ settings, onChannel, now }: { settings: Settings; onChannel: (c: Channel) => void; now: Date }) {
  const support = pushSupport()
  const [devices, setDevices] = useState<Device[] | null>(null)
  const [here, setHere] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)

  const reload = useCallback(async () => {
    try {
      const [list, endpoint] = await Promise.all([loadDevices(), thisDeviceEndpoint().catch(() => null)])
      setDevices(list)
      setHere(endpoint && list.some((d) => d.endpoint === endpoint) ? endpoint : null)
    } catch (err) {
      setMessage({ tone: 'error', text: messageOf(err) })
    }
  }, [])
  useEffect(() => {
    let live = true
    Promise.all([loadDevices(), thisDeviceEndpoint().catch(() => null)])
      .then(([list, endpoint]) => {
        if (!live) return
        setDevices(list)
        setHere(endpoint && list.some((d) => d.endpoint === endpoint) ? endpoint : null)
      })
      .catch((err) => live && setMessage({ tone: 'error', text: messageOf(err) }))
    return () => { live = false }
  }, [])

  const run = async (what: string, fn: () => Promise<string | void>) => {
    setBusy(what)
    setMessage(null)
    try {
      const ok = await fn()
      if (ok) setMessage({ tone: 'ok', text: ok })
      await reload()
    } catch (err) {
      setMessage({ tone: 'error', text: messageOf(err) })
    } finally {
      setBusy(null)
    }
  }

  const noDevices = devices !== null && devices.length === 0
  return (
    <section aria-labelledby="where-h" className="flex flex-col gap-3">
      <h2 id="where-h" className="text-base font-semibold">Where reminders go</h2>
      <div className="flex flex-col gap-4 rounded-2xl border border-line bg-surface p-4 sm:p-5">
        <div className="flex flex-col gap-2">
          <ToggleGroup label="Send reminders to" shape="segmented" options={CHANNELS} value={settings.reminder_channel} onChange={onChannel} className="self-start whitespace-nowrap" />
          <p className="text-xs text-muted">
            {settings.reminder_channel === 'discord'
              ? 'Reminders go to your Discord channel, as before.'
              : settings.reminder_channel === 'push'
                ? 'Reminders show as notifications on your devices. If none can get them, they go to Discord instead, so nothing is lost.'
                : 'Reminders go to Discord and show as notifications on your devices.'}
          </p>
          {settings.reminder_channel !== 'discord' && noDevices && (
            <p className="text-xs text-urgent">
              {settings.reminder_channel === 'push'
                ? 'No device has notifications on yet, so everything still goes to Discord.'
                : 'No device has notifications on yet, so only Discord gets them for now.'}
            </p>
          )}
        </div>

        <div className="flex flex-col gap-2 border-t border-line pt-4">
          {support !== 'ok' ? (
            <Notice>{WHY_NOT[support]}</Notice>
          ) : here ? (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm">Notifications are on for this device.</p>
              <Button size="sm" variant="quiet" disabled={!!busy} onClick={() => void run('off', async () => { await turnOffHere() })}>
                {busy === 'off' ? 'Turning off…' : 'Turn off here'}
              </Button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm">Get reminders as notifications on this device.</p>
              <Button size="sm" variant="secondary" disabled={!!busy} onClick={() => void run('on', async () => { await turnOnHere(); return 'Notifications are on for this device.' })}>
                {busy === 'on' ? 'Turning on…' : 'Turn on for this device'}
              </Button>
            </div>
          )}

          {devices && devices.length > 0 && (
            <ul className="flex flex-col">
              {devices.map((d) => (
                <li key={d.id} className="flex items-center justify-between gap-3 border-t border-line py-2 first:border-t-0">
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate text-sm">{d.label}{d.endpoint === here ? ' (this one)' : ''}</span>
                    <span className="text-xs text-muted">
                      {d.last_sent_at ? `Last notified ${formatDuration(Math.max(60_000, now.getTime() - Date.parse(d.last_sent_at)))} ago` : 'Nothing sent yet'}
                    </span>
                  </span>
                  <Button size="sm" variant="quiet" aria-label={`Remove ${d.label}`} disabled={!!busy} onClick={() => void run(`rm-${d.id}`, async () => {
                    if (d.endpoint === here) await turnOffHere()
                    else await removeDevice(d.id)
                  })}>
                    Remove
                  </Button>
                </li>
              ))}
            </ul>
          )}

          {devices && devices.length > 0 && (
            <button type="button" disabled={!!busy} className="min-h-11 self-start text-sm text-ink underline underline-offset-4 disabled:opacity-60"
              onClick={() => void run('test', async () => {
                const r = await sendTestPush()
                return r.sent === r.devices ? `Sent to ${r.sent === 1 ? 'your device' : `all ${r.sent} devices`}.` : `Sent to ${r.sent} of ${r.devices} devices. The others may need turning on again.`
              })}>
              {busy === 'test' ? 'Sending…' : 'Send a test notification'}
            </button>
          )}
          {message && <p role="status" className={`text-sm ${message.tone === 'error' ? 'text-urgent' : 'text-muted'}`}>{message.text}</p>}
        </div>
      </div>
    </section>
  )
}
