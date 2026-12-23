import type { CSSProperties } from 'react'
import { isFull, type DayMark } from './weekRecap'

// G2-4: shared bits for drawing a week (components/RecapMarks.tsx, WeekRecap.tsx, GameHistory.tsx)
export const COLOR: Record<string, string> = { genshin: '#d8b26a', wuwa: '#43c5c0', nte: '#f65b9e' }
export const GHOST: Record<string, string> = { genshin: 'COMMISSIONS', wuwa: 'RESONANCE', nte: 'DAILY' }
export const k = (i: number) => ({ '--k': i }) as CSSProperties

export function dayLabel(m: DayMark, day: string) {
  if (!m) return `${day} no dailies yet`
  return isFull(m) ? `${day} all done` : m.done === 0 ? `${day} none done` : `${day} ${m.done} of ${m.total}`
}

// Day initials under the marks, spaced to sit under each shape
export const DAY_SLOT: Record<string, { w: number; gap: number; pad: number }> = {
  genshin: { w: 16, gap: 14, pad: 4 },
  wuwa: { w: 28, gap: 0, pad: 0 },
  nte: { w: 20, gap: 6, pad: 0 },
}

