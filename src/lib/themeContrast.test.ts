import { describe, expect, it } from 'vitest'

// G2-8: the game pages' text against their own backgrounds. The skies are gradients, which the axe check in
// e2e/a11y.e2e.ts can't measure, so the colours from src/index.css are checked here against every stop of
// each sky that text sits on, and against the panels. WCAG AA: 4.5 for text, 3 for large text (the title).

const lum = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
export const contrast = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m)
  return (x + 0.05) / (y + 0.05)
}

type Pair = { what: string; text: string; on: string[]; large?: boolean }
const THEMES: Record<string, Pair[]> = {
  'Genshin, night': [
    { what: 'title', text: '#ece5d8', on: ['#161d3a', '#0e1329', '#0a0d1d'], large: true },
    { what: 'labels', text: '#b9ad94', on: ['#161d3a', '#0e1329', '#0a0d1d', '#1d2448'] },
    { what: 'muted text', text: '#a9a08e', on: ['#161d3a', '#0e1329', '#0a0d1d', '#1d2448'] },
  ],
  'Genshin, day': [
    // Text on the sky sits in its top half: from the deepest blue down to the pale middle
    { what: 'title', text: '#2c3550', on: ['#86bde9', '#a9d1f0', '#cde4f2'], large: true },
    { what: 'labels and muted text', text: '#3a4560', on: ['#86bde9', '#a9d1f0', '#cde4f2'] },
    { what: 'panel text', text: '#3b4255', on: ['#ece5d8', '#f3eee3'] },
    { what: 'panel headings', text: '#765531', on: ['#ece5d8', '#f3eee3'] },
  ],
  'WuWa, night': [
    { what: 'title', text: '#f4f6f7', on: ['#182b3d', '#1b222b', '#14171c'], large: true },
    { what: 'labels', text: '#b8c2ca', on: ['#182b3d', '#1b222b', '#14171c'] },
    { what: 'muted text', text: '#a9b3bb', on: ['#182b3d', '#1b222b', '#14171c', '#1e242c'] },
  ],
  'WuWa, day': [
    { what: 'text', text: '#1d2630', on: ['#bccfdd', '#d8e3ea', '#eaeff1', '#f2f0ea'] },
    { what: 'muted text', text: '#48545f', on: ['#bccfdd', '#d8e3ea', '#eaeff1', '#f2f0ea'] },
  ],
  'NTE, night': [
    { what: 'title', text: '#ffffff', on: ['#1d1d1f', '#151516'], large: true },
    { what: 'muted text', text: '#a3a3a3', on: ['#1d1d1f', '#151516', '#1f1f20'] },
  ],
  'NTE, day': [
    { what: 'title', text: '#111111', on: ['#f2f0ed', '#e4e1dd'], large: true },
    { what: 'muted text', text: '#4d4d4d', on: ['#f2f0ed', '#e4e1dd', '#ffffff'] },
    { what: 'panel text', text: '#1a1a1a', on: ['#ffffff'] },
  ],
}

describe('game page colours meet WCAG AA contrast', () => {
  it('measures contrast like WCAG', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 0)
    expect(contrast('#777777', '#ffffff')).toBeCloseTo(4.48, 1)
  })

  for (const [theme, pairs] of Object.entries(THEMES)) {
    it(theme, () => {
      const failing = pairs.flatMap((p) =>
        p.on.filter((bg) => contrast(p.text, bg) < (p.large ? 3 : 4.5)).map((bg) => `${p.what} ${p.text} on ${bg}: ${contrast(p.text, bg).toFixed(2)}`))
      expect(failing).toEqual([])
    })
  }
})
