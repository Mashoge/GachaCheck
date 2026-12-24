# Genshin sync helper (STA-5)

Keeps GachaCheck's Genshin numbers up to date without typing them in. Every 15 minutes it reads your
Genshin **Real-Time Notes** on HoYoLAB and sends GachaCheck:

- your **Original Resin**, and when it will be full (so the countdown and stamina pings stay right);
- whether today's **commissions** are done: all four finished *and* the bonus claimed from Katheryne.
  Then it ticks "Daily commissions" for today (once);
- your **weekly boss discounts** left. When none are left, it ticks "Weekly bosses" for this week (once);
- your **Realm Currency**, its cap and when it will be full. It shows as its own meter on the Genshin page
  and pings before it caps, like Resin;
- your **expeditions** (how many are out, and when the last one is back) and the **Parametric
  Transformer** (when it's ready). Both show on Today and the Genshin page, with a Discord ping when ready;
- your **Archon Quest** in progress. The Story panel moves forward to it by itself (never back), and when
  HoYoLAB shows a new act GachaCheck's list doesn't have yet, the panel shows it as "Now" anyway;
- every 3 hours (and on every run by hand), your **exploration** per region from the Battle Chronicle.
  Those regions fill in on the Story panel; the ones HoYoLAB doesn't list stay yours to type.

A value that hasn't changed since the last update isn't saved again, so a full meter pings once, not
every 15 minutes. Nothing else is sent, and it never touches the game. The helper runs from this folder,
so pulling a new version of GachaCheck updates it; there's nothing to set up again.

## Before you start

- **Opt-in, at your own risk.** HoYoverse's terms broadly forbid unofficial automation. Tools that read
  Real-Time Notes this way say "use at your own risk" (no bans are reported). This helper only reads what
  the HoYoLAB website already shows you, the same way the website asks for it.
- HoYoLAB can change how its requests are signed at any time. If it does, the helper stops with a clear
  message until it's updated.
- Needs Node 18 or newer (the same Node you use for GachaCheck). Nothing to install.

## Set up (once)

1. On **hoyolab.com**: open your Battle Chronicle, then its settings, and turn on **Real-Time Notes** for Genshin.
2. In **GachaCheck**: Games page → *Automatic updates* → **Make a helper key**, and copy it.
3. In **PowerShell**, in your GachaCheck folder:

   ```powershell
   node tools/genshin-sync/genshin-sync.mjs setup
   ```

   It asks for your GachaCheck address and publishable key (offered from `.env.local`), the helper key,
   your Genshin UID and your HoYoLAB cookies (`ltuid_v2`, `ltoken_v2`, and `ltmid_v2` if present). It
   explains where to find the cookies; you can paste them one by one or as a whole cookie line. Secrets
   aren't shown as you paste. It finishes by reading your notes once, to check everything works.
4. Start the background updates:

   ```powershell
   node tools/genshin-sync/genshin-sync.mjs schedule
   ```

   This adds a Windows scheduled task, "GachaCheck Genshin sync": every 5 minutes it looks for WuWa/NTE,
   and every 15 minutes it reads HoYoLAB, while you're logged
   in, with no window, on battery too (it catches up after sleep, and a stuck run stops after 5 minutes).
   It also runs the first update straight away. Set it up before Nov 26, 2026? Run `schedule` once more
   to get the battery setting; it replaces the old task.

## Every command

| Command      | What it does |
|--------------|--------------|
| `setup`      | Asks for the keys above and saves them on this PC. Run it again to change any of them. |
| `test`       | Reads your notes from HoYoLAB and shows them. Sends nothing to GachaCheck. |
| `run`        | One update now. |
| `schedule`   | Updates Genshin every 15 minutes and looks for WuWa/NTE every 5, in the background (Windows). |
| `unschedule` | Stops the background updates. |
| `status`     | Where things are saved, whether it's scheduled, and the last few updates. |

## Where things are kept

- Your answers: `%APPDATA%\GachaCheck\genshin-sync.json`, in your own Windows user folder. **Not** in the
  GachaCheck folder, so never in git. The HoYoLAB cookies go only to HoYoLAB; the helper key only to GachaCheck.
- A log of each update (no secrets in it): `%APPDATA%\GachaCheck\genshin-sync.log`, last 300 lines.
- In GachaCheck, the key is stored only as a fingerprint. The Games page shows when each key last
  updated and what it did, and warns if a key goes quiet for over an hour.

## When something's wrong

The helper says what to do, in the console and in the log:

- **Cookies expired**: log in on hoyolab.com again and rerun `setup` with the new cookies.
- **Real-Time Notes are turned off**: turn them on in HoYoLAB (step 1).
- **HoYoLAB wants a human check**: open hoyolab.com and view your notes once; it retries in 15 minutes.
- **Key cancelled**: make a new key on the Games page and rerun `setup`.

## Stopping for good

1. `node tools/genshin-sync/genshin-sync.mjs unschedule`
2. Cancel the key on the Games page.
3. Delete `%APPDATA%\GachaCheck\genshin-sync.json` (it holds your HoYoLAB cookies).

## "Played WuWa?" (WuWa and NTE)

WuWa and NTE can't be synced, so GachaCheck counts up from the last value you set. The best time to set it
is right after playing, so each 15-minute run also checks which games are open on this PC. When WuWa or NTE
was open last time and isn't now, Windows shows a notification: **Played WuWa? Update Waveplates**. Click it
(or **Update**) and GachaCheck opens with that game's Set box ready; type what the game showed.

- It only looks at program names and window titles, the same list the taskbar shows. It never opens the
  games' processes, reads their memory or touches their files.
- Check it sees your games: open WuWa, then run `node tools/genshin-sync/genshin-sync.mjs games`.
  If it says "not open", find the game in the list it prints and put a word from it in the settings file
  (`genshin-sync.json` in `%APPDATA%\GachaCheck`): `"gameMatch": { "wuwa": "…", "nte": "…" }`.
- See the notification once: `node tools/genshin-sync/genshin-sync.mjs notify-test`.
- Turn it off: `"watchGames": false` in the same file. A different GachaCheck address: `"appUrl": "https://…"`.
- It looks every 5 minutes (HoYoLAB is still read every 15), so a session shorter than about 5 minutes can
  be missed. After updating the helper, run `schedule` once more to switch the task to 5 minutes.
