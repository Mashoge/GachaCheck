# GachaCheck 2.0: where to start

v1 is done and live. This page is the hand-off for the next round of work, so starting again takes minutes,
not an evening of remembering. The full list of ideas (G2-1 to G2-13) is in the product backlog, under
"GachaCheck 2.0 — The second coming". Nothing on it is promised; it's a menu.

## Pick up here

1. **G2-10: a one-page case study** (about an evening, no code). Everything it needs is already true:
   - **Problem:** things that reset on their own clocks and stamina that refills over time, across three
     games and time zones, for someone with classes and an internship.
   - **Architecture:** React + TypeScript (Vite, Tailwind) on Vercel; Supabase Postgres with row-level
     security, Edge Functions (`remind` every 15 minutes, `ingest`, `discord-test`); a Python collector on
     GitHub Actions; a Windows helper for Genshin's HoYoLAB notes; Discord webhook reminders.
   - **Three decisions worth telling:**
     1. Publisher art is only ever linked (or my own credited copies), and the allowed addresses are checked
        in three places: the app, the ingest function and the database.
     2. Guest mode: anonymous Supabase accounts with the same security rules, a trigger that refuses every
        new user who isn't a guest, no reminders for guests, and idle guests deleted after 7 days.
     3. Reset maths: a task counts as done only if it was ticked after the latest reset, so nothing is ever
        cleared at reset time, and timezones and weekly or endgame cycles are covered by tests.
   - **Numbers:** 13 epics, 130 stories, 439 app tests and 50 collector tests in CI.
   - **What I'd do differently:** model "resources and cycles" first and games second (G2-11); add the
     service worker and end-to-end tests early.
2. **G2-1: describe it as the general problem.** One line for the README and resume, for example:
   "A reminder and scheduling engine for things that reset on their own clocks and resources that refill
   over time, across time zones, with scheduled jobs and a data collector." Also say near the top that
   anyone can try it as a guest.
3. **G2-2: phone notifications (Web Push).** The one 2.0 feature I'd feel every day. Plan:
   - A service worker (this also starts G2-3, offline mode, and v1's PWA-5).
   - A `push_subscriptions` table (owner-only, like every other table) and an "Allow notifications" switch
     on Reminders. Discord stays as an option.
   - `remind` sends the same messages as push too, using VAPID keys.
   - Setup I'll do myself, never pasted into chat:
     - Make VAPID keys: `npx web-push generate-vapid-keys`.
     - Public key → Vercel env `VITE_VAPID_PUBLIC_KEY` (public by design, like the Turnstile site key).
     - Private key → `npx supabase secrets set VAPID_PRIVATE_KEY=…` (never in the app or the repo).
   - Good to know: on iPhone, push only works after "Add to Home Screen". Decide whether guests get push
     (it would be the first thing they could get that Discord can't give them).

## Leftovers from v1 (only if they're worth it)

- **Checks by hand (PRE-1 and the Nov 19 list):**
  - phone-to-PC sync of a tick
  - dragging tasks with the keyboard
  - installing the app over HTTPS
  - NTE's Character Pixels refill rate
  - WuWa's Endstate Matrix cycle length

  Fix the preset if a number is off.
- **STA-6, WuWa stamina from the launcher:** still waiting for WuWa to give the app something it can read
  safely. Nothing to do until then. (G2-13 could cover WuWa and NTE one day.)
- **PWA-5, offline:** folded into G2-3; it comes with the service worker from G2-2.
- **NTE covers:** upload in-game screenshots to ImageKit `Covers/nte/` (named like `gold-clash.jpg`), then
  run Collect events.
- **README:** a fresh Events screenshot (`docs/images/events.jpg` still shows the old ring), plus the
  guest line from G2-1.

## How we work (same as v1)

- Mockups or screenshots before any design patch.
- Patches come as `.patch` files: `git apply`, `git add -A`, `git commit -m "<one short line>"`, `git push`.
- Migrations: `npx supabase db push --remote`. Functions: `npx supabase functions deploy <name>`.
- Secrets never go in chat or the repo: HoYoLAB cookies, helper keys, `.env.local`, `INGEST_SECRET`,
  the Discord webhook, the Turnstile secret key, VAPID private keys.
- Official art only from publisher sources, linked and credited, or my own credited copies. No guide
  sites, no wikis, no leaks.
