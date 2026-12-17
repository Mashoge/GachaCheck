// THM-5: a short moment in the game's style when a task is ticked (not when it's unticked):
//   Genshin  the box pops and four small gold stars fly out
//   WuWa     a resonance ring spreads from the box
//   NTE      a choppy squash-pop, a pink slash and pixels jumping out
// About 0.2–0.3 s, on the tick box only, so it confirms the tap without slowing anything down. Ticking
// several in a row (more than 3 within 4 s) keeps the pop but drops the flourish, so a run of ticks stays
// quiet. Off with reduced motion or Data saver. One listener covers every tick list: any toggle button
// (aria-pressed) holding a tick box, in a part of the page that names its game (data-game).

const BOX = '.gc-check, .gc-echip-box'
const BURST = 3
const WINDOW_MS = 4000
const recent: number[] = []

function quiet(): boolean {
  return document.documentElement.hasAttribute('data-saver') || matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** Ticks inside the window, counting this one. Exported for tests. */
export function tickBurst(times: number[], now: number, windowMs = WINDOW_MS): number {
  while (times.length > 0 && now - times[0] > windowMs) times.shift()
  times.push(now)
  return times.length
}

function particle(cls: string, x: number, y: number, extra = ''): HTMLSpanElement {
  const el = document.createElement('span')
  el.className = cls
  el.style.cssText = `--x:${x}px;--y:${y}px;${extra}`
  return el
}

export function playTick(box: HTMLElement, game: string) {
  // The pop: on the box itself (restarted if it's still running)
  box.removeAttribute('data-tickpop')
  void box.offsetWidth
  box.setAttribute('data-tickpop', game)
  window.setTimeout(() => box.removeAttribute('data-tickpop'), 400)
  if (tickBurst(recent, performance.now()) > BURST) return

  // The flourish: drawn over the page at the box's centre, so React's own markup is never touched
  const r = box.getBoundingClientRect()
  const fx = document.createElement('span')
  fx.className = 'gc-tickfx'
  fx.dataset.game = game
  fx.style.cssText = `left:${r.left + r.width / 2}px;top:${r.top + r.height / 2}px;--c:${getComputedStyle(box).borderTopColor}`
  if (game === 'genshin') {
    for (const [x, y] of [[-17, -15], [17, -15], [-17, 15], [17, 15]]) fx.appendChild(particle('gc-tickfx-star', x, y))
  } else if (game === 'wuwa') {
    const size = Math.max(r.width, r.height)
    fx.append(particle('gc-tickfx-ring', 0, 0, `width:${size}px;height:${size}px`), particle('gc-tickfx-ring gc-tickfx-late', 0, 0, `width:${size}px;height:${size}px`))
  } else if (game === 'nte') {
    fx.appendChild(particle('gc-tickfx-slash', 0, 0))
    for (const [x, y] of [[-16, -13], [16, -11], [-14, 14], [15, 13]]) fx.appendChild(particle('gc-tickfx-px', x, y))
  } else {
    return
  }
  document.body.appendChild(fx)
  window.setTimeout(() => fx.remove(), 450)
}

/** Installs the one listener (capture, so it sees the button before React re-renders it). Returns the remover. */
export function watchTicks(): () => void {
  const onClick = (e: MouseEvent) => {
    if (quiet() || !(e.target instanceof Element)) return
    const button = e.target.closest('button[aria-pressed]')
    if (!button || button.getAttribute('aria-pressed') === 'true' || (button as HTMLButtonElement).disabled) return
    const box = button.querySelector<HTMLElement>(BOX)
    const game = button.closest('[data-game]')?.getAttribute('data-game')
    if (box && game) playTick(box, game)
  }
  document.addEventListener('click', onClick, true)
  return () => document.removeEventListener('click', onClick, true)
}
