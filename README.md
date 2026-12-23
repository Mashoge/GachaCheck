<div align="center">

<!-- Banner: add docs/images/banner.png and uncomment the line below -->
<!-- <img src="docs/images/banner.png" alt="GachaCheck" width="100%"> -->

# GachaCheck (still thinking of another name)

*A daily companion for Genshin Impact, Wuthering Waves, Neverness To Everness: what you'd lose first, live stamina, reset countdowns and Discord
reminders, for Genshin Impact, Wuthering Waves and Neverness to Everness.*

Built with [React](https://react.dev) + [TypeScript](https://www.typescriptlang.org) + [Supabase](https://supabase.com)
and deployed @ [gacha-check.vercel.app](https://gacha-check.vercel.app).

[![CI](https://github.com/Mashoge/GachaCheck/actions/workflows/ci.yml/badge.svg)](https://github.com/Mashoge/GachaCheck/actions/workflows/ci.yml)
![Tests](https://img.shields.io/badge/tests-411%20passing-4fd18b)
![Installable](https://img.shields.io/badge/PWA-installable-b9b0ff)

</div>

<p align="center">
  <img src="docs/images/today.jpg" alt="The Today page: one card per game with its essential dailies, what's coming up, and the weeklies that reset tonight" width="100%">
</p>

## Overview

Three games, three daily resets, three stamina bars that overflow if you forget them. GachaCheck puts them
on one page and answers one question: *what will I lose if I stop now?* It lists what's left across all
games, soonest loss first, counts stamina up from the last value you entered, and pings Discord before
something is wasted or a reset takes it away. Phone and PC show the same data.

**It never plays the game for you.** GachaCheck doesn't log into your game account, read game files, or
automate anything in the games. Everything it shows is something you entered, or (only if you opt in)
Genshin's Real-Time Notes read from your own HoYoLAB account by a small helper on your PC.

> [!NOTE]
> GachaCheck is a personal project, not a public service: it's built for one player (me) and runs on my
> own Supabase project. The code is here to read and learn from.

## Features

| Feature | What it does |
|---|---|
| **Do next** | Every daily left across all games in one list, soonest loss first, with a 6-second Undo on each tick. |
| **Essentials** | One card per game with only what costs you something to miss (premium currency, stamina, endgame), styled after each game's own to-do menu. They fuse into "All essentials done" when the last one is ticked. |
| **Live stamina** | Original Resin, Waveplates and Character Pixels count up from the value you entered, with time to full and one-tap spend buttons. |
| **Deadlines that warm up** | Tags turn amber under 3 hours and show a live countdown in the last hour; each game's card motif reacts too. |
| **Week ends and Coming up** | On the last day of the week, the weeklies still open; beside it, what's due in the next day. |
| **Counted weeklies** | "5 days a week" tasks like To Temper Thyself show the week as stars, and only ask for attention on a day you can't skip. |
| **Game pages** | Each game in its own theme, with a Day and Night look: dailies, weeklies, monthlies, endgame cycles, events. |
| **Story and exploration** | Where you are in each game's main story, and how much of each region you've explored. |
| **Events** | Official event dates collected automatically, with the publisher's own event art where it has some (Genshin, NTE, and WuWa's featured events), shown as slanted slices of what's running in each game's colours, and a timeline. |
| **Discord reminders** | Stamina about to cap, dailies left before reset, events ending, with an @mention; quiet and work hours respected. |
| **PC helper (Windows)** | Optional. Keeps Genshin's Resin and commissions in sync, and asks "Played WuWa?" when you close the game. |

## Screenshots

<details>
<summary>The daily loop</summary>

| Today · Essentials | The last hour before reset |
|---|---|
| <img src="docs/images/today.jpg" alt="Today with the Essentials cards"> | <img src="docs/images/last-hour.jpg" alt="Today with 25 minutes left before reset: red countdown tags"> |

</details>

<details>
<summary>Each game</summary>

| Genshin Impact · Night | Genshin Impact · Day |
|---|---|
| <img src="docs/images/genshin-night.jpg" alt="Genshin page, night look"> | <img src="docs/images/genshin-day.jpg" alt="Genshin page, day look"> |

| Wuthering Waves | Neverness to Everness |
|---|---|
| <img src="docs/images/wuwa.jpg" alt="Wuthering Waves page"> | <img src="docs/images/nte.jpg" alt="Neverness to Everness page"> |

</details>

<details>
<summary>Events and story</summary>

| Events | Story panel |
|---|---|
| <img src="docs/images/events.jpg" alt="Events page: running events as slanted slices, and a timeline"> | <img src="docs/images/story.jpg" alt="Story panel: act track and exploration"> |

</details>

All screenshots use made-up data.

## What it touches, and why

| What | Why | Where it stays |
|---|---|---|
| Your login (email) | So only you can see and change your data | Supabase Auth |
| Your tasks, ticks, stamina values and settings | The app itself | Your rows in the database, protected by row-level security |
| Your Discord webhook | To send reminders | A server-side secret; never sent to the browser |
| Your Discord user ID (optional) | To @mention you, so your phone notifies you | Your settings row |
| Your event and character pictures (optional) | To decorate cards | A private storage bucket; pictures of ended events are deleted daily |
| Official event art | To show each event's banner | Nowhere: your browser loads it straight from where the publisher posted it (HoYoverse's servers for Genshin, Kuro's for WuWa's featured events, NTE's own Steam announcements on Steam's image server), without saying which page asked. Data saver turns it off |
| Your HoYoLAB cookies (optional, PC helper) | To read Genshin's Real-Time Notes, the same way hoyolab.com does | Your own Windows user folder; sent only to HoYoLAB, never to GachaCheck |
| Which games are running (optional, PC helper) | To ask "Played WuWa?" after you close one | Checked locally every 5 minutes; nothing is sent |

## FAQ

<details>
<summary>Does it log into my game account?</summary>

No. The only account it ever reads is HoYoLAB, and only if you set up the PC helper: it reads the same
Real-Time Notes page the HoYoLAB website shows you.
</details>

<details>
<summary>Is the PC helper allowed?</summary>

It's opt-in and at your own risk. HoYoverse's terms broadly forbid unofficial automation; the helper only
reads what HoYoLAB already shows you and never touches the game. Tools that read Real-Time Notes this way
are common, with no bans reported.
</details>

<details>
<summary>Why do WuWa and NTE need typing?</summary>

Neither game offers a source GachaCheck can read, so stamina is entered by hand. To make that quick, the
helper asks when you close the game, and each meter has one-tap spend buttons.
</details>

<details>
<summary>Can I use it?</summary>

Not as a hosted service. You can run your own copy: see [docs/DEVELOPING.md](docs/DEVELOPING.md).
</details>

## How it was built

I designed GachaCheck around my own daily routine and use it every day. The code was written with an AI
coding assistant (Claude): I set the requirements and the design, reviewed every change before it went
in, tested it on my own devices, and decided what shipped. Each change goes through type-checking,
linting and 400+ automated tests in CI.

Under the hood: a Vite + React + TypeScript PWA, Supabase (Postgres with row-level security, scheduled
Edge Functions), a Python event collector run by GitHub Actions, and a Node helper for Windows. How the
parts fit and how to run it: **[docs/DEVELOPING.md](docs/DEVELOPING.md)**.

## Disclaimer

GachaCheck is an unofficial fan project and is not affiliated with, endorsed or sponsored by HoYoverse,
Kuro Games, Hotta Studio or Perfect World. Genshin Impact, Wuthering Waves, Neverness to Everness, and
their names, content and materials are trademarks and copyrights of their respective owners.

All official assets in GachaCheck belong to their respective owners, and none are part of this repository.
Event cards show official event art from the publishers' own announcements, loaded from where they posted
it (HoYoverse's and Kuro's servers, or NTE's Steam announcements) and credited on the card. Some event
covers and each game's app icon are copies re-hosted on my own ImageKit, credited the same way. Only
official announcements are used, never leaked or unreleased content. The app's own emblems and motifs are
original. If you own any of this art and want it removed, open an issue and it will be taken down.
