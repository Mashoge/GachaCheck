# Developing GachaCheck

How the parts fit, how to run it, and the rules that keep the data right. What GachaCheck is and does:
the [README](../README.md).

## How it fits together

| Part | Where | Job |
|---|---|---|
| Web app (installable PWA) | `src/` | Today, game pages, Events, Games, Reminders. Vite, React, TypeScript, Tailwind. |
| Game presets | `src/data/presets.ts` | Servers, resets, stamina meters and tasks per game. Existing games sync when a preset version goes up. |
| Database | `supabase/migrations/` | Supabase Postgres with row-level security: your games, tasks, ticks and settings are yours only; the official event catalog is shared and read-only. |
| Reminders | `supabase/functions/remind/` | Called every 15 minutes; posts due reminders to Discord (with an @mention of you, if your Discord user ID is set on the Reminders page), adds new Genshin events from the official feed once a day, and deletes your pictures of events that ended over a day ago. |
| Event catalog | `supabase/functions/ingest/` | Receives official WuWa and NTE event dates from the collector. See its [README](../supabase/functions/ingest/README.md). |
| Collector | `collector/` | Python. Reads official patch notes and sends what it finds to `ingest`. See its [README](../collector/README.md). |
| PC helper | `tools/genshin-sync/` | Node, on Windows. Reads Genshin's Real-Time Notes from HoYoLAB every 15 minutes, and asks "Played WuWa?" or "Played NTE?" when either game closes. See its [README](../tools/genshin-sync/README.md). |

## Run the app locally

Needs Node.js 24 (the version CI uses) and a Supabase project.

```powershell
npm install
```

Create `.env.local` in the project root. It is ignored by git (`*.local`), so keys never get committed:

```
VITE_SUPABASE_URL=https://<project>.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=<publishable key>
```

Only the publishable key belongs here. Secret keys never go into the web app.

Optional: `VITE_TURNSTILE_SITE_KEY=<site key>` turns on the Cloudflare Turnstile bot check on the sign-in
screen. Add it (also in Vercel's environment variables) when CAPTCHA protection is on in Supabase, or
signing in fails. The site key is public; the secret key only goes into Supabase.

Optional: `VITE_VAPID_PUBLIC_KEY=<public key>` turns on phone notifications (G2-2). Make a key pair once with
`npx web-push generate-vapid-keys`, put the public key here and in Vercel's environment variables, and the
pair in Supabase (see Edge Functions below). The public key is safe to share; the private one never leaves
Supabase.

## Guest mode

"Continue as guest" uses Supabase anonymous sign-ins (Authentication → Sign In / Providers → Allow
anonymous sign-ins). A guest is a normal user with `is_anonymous`, so row-level security works as for
anyone. Guests can't upload pictures or make helper keys, and the reminder job never sends for them
(`account_user_ids`). Leaving guest mode deletes the guest (`leave_guest`); the reminder job deletes
guests unused for 7 days (`delete_idle_guests`). Guests need "Allow new users to sign up" on, so a trigger on
`auth.users` (`only_guest_signups`) refuses every new user that isn't a guest: no email accounts can be made
through the API. Supabase limits anonymous sign-ins per IP; CAPTCHA
protection (Authentication → Attack Protection, Turnstile) stops scripts.

| Command | Does |
|---|---|
| `npm run dev` | Start the app at http://localhost:5173 |
| `npm run lint` | ESLint |
| `npm test` | Unit tests (Vitest): reset and stamina math, reminders, events, task order |
| `npm run build` | Type-check and build into `dist/` |
| `npm run check:pwa` | Check the manifest and launcher icons |
| `npm run preview` | Serve the production build |

## Database

Migrations in `supabase/migrations/` are applied in name order with the Supabase CLI
(`npx supabase db push --remote` against the linked project; without `--remote` the CLI aims at a local stack).

`src/lib/database.types.ts` describes the tables for TypeScript. Some entries were added by hand;
keep it in step with the migrations.

The SQL tests in `supabase/tests/` run in the Supabase SQL Editor. Each one uses temporary rows
and rolls everything back.

`stamina_log` (G2-4) gets one row each time a meter's value is set, written by a trigger on
`stamina_meters` and kept for 120 days. The app only reads it.

## End-to-end tests

`e2e/` holds browser tests (Playwright) that use the built app the way a visitor does: continue as a guest,
add games, tick, see the weekly recap and History, leave guest mode. `e2e/security.e2e.ts` checks the
database rules through the API, with two guests who must not see or change each other's data. They only
ever run against a local Supabase, never the real project, and CI runs them on every push (the
"End-to-end tests" job starts a throwaway Supabase with all migrations applied).

To run them yourself (Docker Desktop must be running):

```
npx supabase start
npx supabase status -o env
```

Copy `API_URL`, `ANON_KEY` and `SERVICE_ROLE_KEY` from that output into `VITE_SUPABASE_URL`,
`VITE_SUPABASE_PUBLISHABLE_KEY` and `SUPABASE_SERVICE_ROLE_KEY` for this terminal (these are the local
stack's keys, not your project's), then:

```
npx playwright install chromium
npm run build
npm run e2e
npx supabase stop
```

## Accessibility and speed

- `e2e/a11y.e2e.ts` runs axe (WCAG 2.1 A and AA rules) on Today, each game page, Events, Games and Reminders
  as a guest with all three games, and fails on serious or critical problems. It runs with the other
  end-to-end tests.
- Game pages sit on gradient skies that axe can't measure, so their text colours are checked against each
  sky's colours in `src/lib/themeContrast.test.ts` instead. Change a theme colour there too.
- CI also runs Lighthouse on the sign-in page (`lighthouserc.json`): it fails below 90 for performance or
  best practices, or 95 for accessibility. To run it yourself after a build: `npm run lighthouse` (reports
  go to `.lighthouseci/reports`).

## Offline (G2-3)

- `public/sw.js` keeps the app itself (pages from the network when it answers, the app's fingerprinted files
  once loaded). It only runs in the built app (`npm run build` then `npm run preview`), never in `npm run dev`.
  Change `VERSION` in it if what it keeps ever needs throwing away.
- `src/lib/offline.ts` saves Today's data on the device after every change and queues ticks, unticks and
  stamina values made with no connection; `syncOfflineQueue` in `src/lib/today.ts` sends them when the app is
  back online, opened or focused. A tick already there counts once, an untick removes it, and for stamina the
  newest value wins. The header shows "Offline · N waiting" while anything waits.
- A sign-in token lasts an hour and needs the network to renew. `src/lib/deviceSession.ts` keeps me signed in
  from what's on the device meanwhile, and `liveSession()` guards every change: without it, supabase-js sends
  the request with no account and the change is refused or does nothing. Use it for any new offline change.
- `e2e/offline.e2e.ts` covers ticking and reopening with no signal (also with an expired token), the
  connection coming back before the sign-in does, and undoing one of several offline ticks.

## Weekly recap

"Last week" on Today (`src/components/WeekRecap.tsx`, numbers from `src/lib/weekRecap.ts`) shows for three
days after the weekly reset. To see it on any day, open Today with `?recap` at the end of the address.
Each game page has a History panel (`src/components/GameHistory.tsx`) with the last eight weeks; both
draw a week with `src/components/RecapMarks.tsx`.

## Edge Functions and secrets

Secrets are set with `npx supabase secrets set NAME=value` and are never committed.

| Function | Secrets | Called by |
|---|---|---|
| `remind` | `CRON_SECRET`, `DISCORD_WEBHOOK_URL`; optional `APP_URL` adds an "Open GachaCheck" link | A schedule every 15 minutes, with the header `x-cron-secret`. `?dry=1` sends nothing and returns what it would send. |
| `ingest` | `INGEST_SECRET` | The collector, with the header `x-ingest-secret`. `?dry=1` runs everything, then rolls it back. |
| `discord-test` | `DISCORD_WEBHOOK_URL` (same as `remind`) | "Send a test message" on Reminders, with the signed-in user's token. Accounts only, one a minute. |
| `remind` and `push-test` (G2-2) | `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (a `mailto:` address) | Phone notifications. Without them, reminders go to Discord only. `push-test` is "Send a test notification" on Reminders. |

Next steps for GachaCheck 2.0 are in [ROADMAP-2.0.md](ROADMAP-2.0.md).

## Automation

- **CI** (`.github/workflows/ci.yml`): on every push and pull request, runs the PWA check, lint,
  tests and build.
- **Collect events** (`.github/workflows/collect.yml`): twice a day (11:17 AM and 11:17 PM in Manila)
  runs the collector for WuWa and NTE. Needs the repository secret `INGEST_SECRET`. Can also be run
  by hand from the Actions tab, with a dry-run option.
- **Deploy**: Vercel builds and publishes every push to `main`. `vercel.json` sends every route to
  the app and sets caching headers for the manifest and icons.

## Rules that keep the data right

- Nothing is cleared at reset. A tick counts only if it was made after the latest reset of that task's
  clock, so history is kept.
- Reset times use each game's server clock, chosen when the game is added.
- Stamina is entered as the game shows it and counted up from there. Values above the cap (after a
  refill) are allowed and labelled as such; it doesn't regenerate until you record a value below the cap.
- Official events come from the shared catalog; your done marks, notes and hidden events are yours
  only. Hidden events can be restored from the bottom of the Events page.
