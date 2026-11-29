// UX-9: the "done" moments in Do next. Finishing is the point of the app, so it says so, calmly:
//   essentials  the currency and stamina essentials are done; the rest is optional
//   all         every daily is done; nothing is needed until the next reset
// The words change from day to day so it doesn't read like a stamp. The little entrance plays once per
// level per game day (remembered on this device); after that the message just sits there.

export type DoneLevel = 'essentials' | 'all'

const LINES: Record<DoneLevel, { title: string; text: string }[]> = {
  essentials: [
    // The title stays the same (it's the thing you earned); the line under it changes from day to day
    { title: 'All essentials done. Good job!', text: "Today's currency and stamina are secured. You're free to get on with the rest of your day." },
    { title: 'All essentials done. Good job!', text: "Nothing you'd regret missing is left. Go focus on your other work; the rest can wait." },
    { title: 'All essentials done. Good job!', text: 'Every game is covered for today. Anything else is optional, whenever you feel like it.' },
  ],
  // What follows these says what's next: weeklies still open, or nothing until the reset (DoneMoment)
  all: [
    { title: 'All clear today', text: 'Every daily is done.' },
    { title: 'Dailies complete', text: 'All dailies done. Nicely done.' },
    { title: 'Done for the day', text: 'Every daily is ticked off.' },
  ],
}

/** The words for a level on a given game day (the day's reset moment picks the variant). */
export function doneLines(level: DoneLevel, resetAt: Date) {
  const day = Math.floor(resetAt.getTime() / 86_400_000)
  const list = LINES[level]
  return list[((day % list.length) + list.length) % list.length]
}

const key = (level: DoneLevel) => `gc-done-${level}`

/** Whether a level was already shown this game day (read only). */
export function shownToday(level: DoneLevel, resetAt: Date): boolean {
  try {
    return localStorage.getItem(key(level)) === resetAt.toISOString()
  } catch {
    return true // no storage: no entrance
  }
}

/** True the first time a level is shown for this game day (the day that ends at `resetAt`); remembers it. */
export function firstShowing(level: DoneLevel, resetAt: Date): boolean {
  try {
    const stamp = resetAt.toISOString()
    if (localStorage.getItem(key(level)) === stamp) return false
    localStorage.setItem(key(level), stamp)
    return true
  } catch {
    return false // no storage: no entrance, the message still shows
  }
}
