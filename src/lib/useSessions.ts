// G2-12, part 2: my answered play sessions (and, for Today, the last day's stamina log to spot sessions in),
// read once and again when I come back to the app.
import { useCallback, useEffect, useState } from 'react'
import { loadStaminaLog, type LogRow } from './playHistory'
import { loadPlaySessions, savePlaySession, type PlaySession } from './sessions'
import { useRefreshOnFocus } from './useRefreshOnFocus'
import { messageOf } from './errors'

const SESSION_DAYS = 120

export function useSessions(meterIds: string[], withLog: boolean) {
  const key = meterIds.join(',')
  const [sessions, setSessions] = useState<PlaySession[] | null>(null)
  const [log, setLog] = useState<LogRow[]>([])
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const now = new Date()
    const [s, l] = await Promise.all([
      loadPlaySessions(new Date(now.getTime() - SESSION_DAYS * 86_400_000)),
      withLog && key ? loadStaminaLog(key.split(','), now, 2) : Promise.resolve([]),
    ])
    return { s, l }
  }, [key, withLog])

  useEffect(() => {
    let live = true
    load().then(({ s, l }) => { if (live) { setSessions(s); setLog(l) } }).catch(() => { /* tried again on focus */ })
    return () => { live = false }
  }, [load])
  useRefreshOnFocus(useCallback(async () => {
    try { const { s, l } = await load(); setSessions(s); setLog(l) } catch { /* keep what's shown */ }
  }, [load]))

  /** Shown straight away, then saved; taken back if saving fails. */
  const save = useCallback(async (session: PlaySession) => {
    setError(null)
    setSessions((was) => [...(was ?? []).filter((s) => !(s.game_id === session.game_id && s.started_at === session.started_at)), session])
    try {
      await savePlaySession(session)
    } catch (err) {
      setSessions((was) => (was ?? []).filter((s) => s !== session))
      setError(messageOf(err))
    }
  }, [])

  return { sessions, log, save, error }
}
