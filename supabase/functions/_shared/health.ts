// G2-7: is anything quietly broken? Checked by the reminder job every run, sent once per problem.
//
//   - the event collector (GitHub Actions) stopped reporting, failed twice in a row, or read the patch notes
//     twice without finding a single event in them (a changed page format);
//   - the Genshin helper on my PC stopped syncing (an expired HoYoLAB cookie, or the task got turned off);
//   - the daily Genshin event import hasn't worked for a few days.
//
// Pure functions: the reminder job reads the rows and sends what comes back.

const HOUR = 3_600_000
const DAY = 24 * HOUR

/** The collector runs twice a day; a day and a half of silence means it stopped (GitHub pauses scheduled
 * workflows after 60 days without commits). */
export const COLLECTOR_SILENT_MS = 36 * HOUR
/** The helper only runs while the PC is on, so a couple of days off is normal. */
export const HELPER_SILENT_MS = 3 * DAY
/** Past this, a stopped helper is taken as retired rather than broken. */
export const HELPER_FORGOTTEN_MS = 30 * DAY
/** The Genshin import runs about once a day and retries every run until it works. */
export const FEED_SILENT_MS = 3 * DAY

export const COLLECTOR_NAMES: Record<string, string> = { wuwa: 'WuWa', nte: 'NTE' }

/** One collector run, as the collector reported it. `found` is null when there was nothing current to read. */
export type CollectorRun = { source: string; ok: boolean; found: number | null; note: string | null; at: string }

export type HealthProblem = { key: string; text: string }

const unix = (d: Date) => Math.floor(d.getTime() / 1000)
const when = (iso: string) => `<t:${unix(new Date(iso))}:f>` // Discord shows it in my own time zone

/** Problems with the event collector. Runs for every source, newest first or not. */
export function collectorProblems(runs: CollectorRun[], now: Date): HealthProblem[] {
  const problems: HealthProblem[] = []
  const bySource = new Map<string, CollectorRun[]>()
  for (const r of runs) bySource.set(r.source, [...(bySource.get(r.source) ?? []), r])

  for (const [source, list] of bySource) {
    const name = COLLECTOR_NAMES[source] ?? source
    const sorted = [...list].sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    const latest = sorted[0]

    if (now.getTime() - Date.parse(latest.at) > COLLECTOR_SILENT_MS) {
      problems.push({
        key: `health:collector-silent:${source}:${latest.at}`,
        text: `⚠️ The ${name} event collector hasn't run since ${when(latest.at)}. GitHub pauses scheduled runs after 60 days ` +
          'without a commit: open the repo on GitHub, then Actions › Collect events › Enable workflow (or push any commit).',
      })
      continue // the older runs don't say anything new
    }

    // A streak counts from the run where it started, so each streak is sent once however long it lasts
    const failing = streak(sorted, (r) => !r.ok)
    if (failing.length >= 2) {
      const first = failing[failing.length - 1]
      problems.push({
        key: `health:collector-failing:${source}:${first.at}`,
        text: `⚠️ The ${name} event collector failed ${failing.length} runs in a row` +
          (latest.note ? `: ${latest.note}` : '.') + ' Its log is in the repo on GitHub, under Actions › Collect events.',
      })
      continue
    }

    const empty = streak(sorted, (r) => r.ok && r.found === 0)
    if (empty.length >= 2) {
      const first = empty[empty.length - 1]
      problems.push({
        key: `health:collector-empty:${source}:${first.at}`,
        text: `⚠️ The ${name} event collector read the patch notes ${empty.length} runs in a row and found no events in them. ` +
          'The page format may have changed, so new events could be missing.',
      })
    }
  }
  return problems
}

/** The newest runs while `match` holds, newest first (runs with nothing current to read are skipped over). */
function streak(sorted: CollectorRun[], match: (r: CollectorRun) => boolean): CollectorRun[] {
  const out: CollectorRun[] = []
  for (const r of sorted) {
    if (r.ok && r.found === null) continue // no current article: says nothing either way
    if (!match(r)) break
    out.push(r)
  }
  return out
}

/** The Genshin helper on the PC: its keys' last syncs. */
export function helperProblems(userId: string, lastSyncs: (string | null)[], now: Date): HealthProblem[] {
  const times = lastSyncs.filter((t): t is string => !!t).map((t) => Date.parse(t))
  if (times.length === 0) return []
  const last = Math.max(...times)
  const age = now.getTime() - last
  if (age <= HELPER_SILENT_MS || age > HELPER_FORGOTTEN_MS) return []
  const at = new Date(last).toISOString()
  return [{
    key: `health:helper-silent:${userId}:${at}`,
    text: `⚠️ The Genshin helper hasn't synced since ${when(at)}. If your PC has been on, your HoYoLAB sign-in may have ` +
      'expired: run `node tools/genshin-sync/genshin-sync.mjs test` on your PC to see why.',
  }]
}

/** The daily Genshin event import (from HoYoverse's own feed). */
export function feedProblems(userId: string, hasGenshin: boolean, lastImport: string | null, accountSince: string | null, now: Date): HealthProblem[] {
  if (!hasGenshin) return []
  // Never imported yet: only a problem once the account is old enough to have tried for a while
  const since = lastImport ?? accountSince
  if (!since || now.getTime() - Date.parse(since) <= FEED_SILENT_MS) return []
  return [{
    key: `health:feed-silent:${userId}:${lastImport ?? 'never'}`,
    text: lastImport
      ? `⚠️ Genshin events haven't been imported since ${when(lastImport)}. HoYoverse's feed may have moved or changed; ` +
        'new Genshin events won\'t show up until it\'s fixed.'
      : '⚠️ Genshin events have never been imported for your account. HoYoverse\'s feed may have moved or changed.',
  }]
}
