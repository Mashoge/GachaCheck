import { useState, type CSSProperties } from 'react'
import { Link } from 'react-router'
import { PRESETS, type GamePreset } from '../data/presets'
import { addGameFromPreset } from '../lib/games'
import { refreshAfterGamesChanged } from '../lib/appData'
import { presetSummary, serverForTimeZone } from '../lib/gamePicker'
import { messageOf } from '../lib/errors'
import { Emblem, GameIcon } from './GameIcon'
import { Button, CheckIcon, Notice, Select } from './ui'

// ACC-1: what an empty Today shows (new accounts and guests). One card per game in its own colours: what
// adding it sets up, a server guessed from the time zone, and Add. Everything else (hiding tasks, your
// own tasks, stamina pings) is set up later on the game's page and on Games. The screen stays until
// "Go to Today", so each added card can point to its game's page.
const TONE: Record<string, string> = {
  genshin: 'var(--color-game-genshin)',
  wuwa: 'var(--color-game-wuwa)',
  nte: 'var(--color-game-nte)',
}

export function GamePicker({ addedIds, onDone }: { addedIds: Set<string>; onDone: () => void }) {
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const [servers, setServers] = useState<Record<string, string>>(() =>
    Object.fromEntries(PRESETS.map((p) => [p.id, serverForTimeZone(p, timeZone)])),
  )
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const left = PRESETS.filter((p) => !addedIds.has(p.id))

  async function add(list: GamePreset[]) {
    setBusy(list.length > 1 ? 'all' : list[0].id)
    setError(null)
    try {
      let order = addedIds.size
      for (const preset of list) await addGameFromPreset(preset, servers[preset.id], order++)
      await refreshAfterGamesChanged()
    } catch (err) {
      setError(messageOf(err))
      await refreshAfterGamesChanged().catch(() => {}) // some may have been added
    } finally {
      setBusy(null)
    }
  }

  return (
    <section aria-labelledby="pick-h" className="flex flex-col gap-5">
      <div className="flex flex-col gap-1.5">
        <span className="gc-label">Get started</span>
        <h2 id="pick-h" className="text-2xl font-bold">Which games do you play?</h2>
        <p className="max-w-2xl text-muted">
          Add a game and its dailies, weeklies, stamina timers and resets are set up for you. You can hide tasks
          you don't do, or add your own, on the game's page.
        </p>
      </div>

      {error && <Notice tone="error">{error}</Notice>}

      <div className="grid gap-4 md:grid-cols-3">
        {PRESETS.map((preset) => {
          const added = addedIds.has(preset.id)
          const { line, endgame } = presetSummary(preset)
          return (
            <article
              key={preset.id}
              style={{ '--pick': TONE[preset.id] ?? 'var(--color-accent)' } as CSSProperties}
              className="gc-pick relative flex min-h-64 flex-col overflow-hidden rounded-2xl border p-5"
            >
              <Emblem presetId={preset.id} size={200} className="gc-pick-mark" />
              <div className="relative flex flex-1 flex-col gap-3">
                <GameIcon presetId={preset.id} size={48} />
                <div className="flex flex-col gap-1">
                  <h3 className="text-lg font-bold">{preset.name}</h3>
                  <p className="text-sm text-muted">{line}</p>
                  {endgame.length > 0 && <p className="text-sm text-muted">{endgame.join(', ')}</p>}
                </div>
                <div className="mt-auto flex items-end gap-2 pt-2">
                  {added ? (
                    <p className="flex min-h-11 flex-1 flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                      <span className="inline-flex items-center gap-1.5 font-semibold" style={{ color: 'var(--pick)' }}>
                        <CheckIcon size={16} /> Added
                      </span>
                      <Link to={`/game/${preset.id}`} className="inline-flex min-h-11 items-center text-ink underline underline-offset-4">
                        Customise tasks →
                      </Link>
                    </p>
                  ) : (
                    <>
                      <label className="flex min-w-0 flex-1 flex-col gap-1">
                        <span className="text-xs text-muted">Server</span>
                        <Select
                          value={servers[preset.id]}
                          disabled={busy !== null}
                          onChange={(e) => setServers((s) => ({ ...s, [preset.id]: e.target.value }))}
                        >
                          {preset.servers.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                        </Select>
                      </label>
                      <button
                        type="button"
                        disabled={busy !== null}
                        onClick={() => void add([preset])}
                        className="gc-pick-add min-h-11 shrink-0 rounded-lg px-5 font-semibold disabled:opacity-60"
                      >
                        {busy === preset.id ? 'Adding…' : 'Add'}
                      </button>
                    </>
                  )}
                </div>
              </div>
            </article>
          )
        })}
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {left.length > 1 && (
          <Button variant="primary" size="lg" disabled={busy !== null} onClick={() => void add(left)}>
            {busy === 'all' ? 'Adding…' : left.length === PRESETS.length ? 'Add all three' : `Add the other ${left.length}`}
          </Button>
        )}
        {addedIds.size > 0 && (
          <Button size="lg" disabled={busy !== null} onClick={onDone}>Go to Today</Button>
        )}
        <span className="text-sm text-muted">Servers are guessed from your time zone. Change them any time on Games.</span>
      </div>
    </section>
  )
}
