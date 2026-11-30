import { describe, expect, it, vi } from 'vitest'

vi.mock('./supabase', () => ({ supabase: {} }))

import { STORIES } from '../data/story'
import { amountChars, explorationSummary, formatAmount, nextStep, parseAmount, STORY_END, trackFor } from './story'

const genshin = STORIES.genshin
const nte = STORIES.nte
const wuwa = STORIES.wuwa

describe('trackFor', () => {
  it('marks steps before yours done, yours now, the rest next', () => {
    const t = trackFor(genshin, 'g7-5')
    expect(t.nodes.map((n) => n.state)).toEqual(['done', 'done', 'done', 'done', 'now', 'next'])
    expect(t.now?.name).toBe('Hour of Ruin')
    expect(t.caughtUp).toBe(false)
  })

  it('treats no step, or a key that no longer exists, as not started', () => {
    for (const key of [null, 'g6-9']) {
      const t = trackFor(genshin, key)
      expect(t.notStarted).toBe(true)
      expect(t.now).toBeNull()
      expect(t.nodes.every((n) => n.state === 'next')).toBe(true)
    }
  })

  it('shows everything done once caught up', () => {
    const t = trackFor(genshin, STORY_END)
    expect(t.caughtUp).toBe(true)
    expect(t.nodes.every((n) => n.state === 'done')).toBe(true)
  })

  it("draws NTE's 1.0 chapters as one node, counting the ones you've finished", () => {
    const t = trackFor(nte, 'n-10c')
    expect(t.nodes).toHaveLength(6)
    expect(t.nodes[0]).toMatchObject({ label: '1.0', state: 'now', partsDone: 2 })
    expect(t.nodes[0].steps).toHaveLength(5)
    expect(trackFor(nte, 'n-14').nodes[0]).toMatchObject({ state: 'done', partsDone: 5 })
  })

  it('keeps WuWa segues as minor nodes', () => {
    const t = trackFor(wuwa, 'w4-4')
    expect(t.nodes.filter((n) => n.minor)).toHaveLength(2)
    expect(t.nodes.find((n) => n.state === 'now')?.label).toBe('IV')
  })
})

describe('nextStep', () => {
  it('moves one step on, through groups and segues', () => {
    expect(nextStep(genshin, 'g7-4')).toBe('g7-5')
    expect(nextStep(nte, 'n-10e')).toBe('n-11')
    expect(nextStep(wuwa, 'w4-2')).toBe('w4-s1')
  })
  it('starts at the first step, and ends after the last', () => {
    expect(nextStep(genshin, null)).toBe('g7-1')
    expect(nextStep(genshin, 'g7-6')).toBe(STORY_END)
    expect(nextStep(genshin, STORY_END)).toBe(STORY_END)
  })
})

describe('parseAmount', () => {
  it('reads percents and counts as the games show them', () => {
    expect(parseAmount('86')).toEqual({ v: 86 })
    expect(parseAmount(' 86% ')).toEqual({ v: 86 })
    expect(parseAmount('92.5')).toEqual({ v: 92.5 })
    expect(parseAmount('77/91')).toEqual({ v: 77, of: 91 })
    expect(parseAmount('8 / 8')).toEqual({ v: 8, of: 8 })
  })
  it('clears on empty and refuses what it cannot be', () => {
    expect(parseAmount('  ')).toBeNull()
    for (const bad of ['101', '9/8', '3/0', 'abc', '-4']) expect(parseAmount(bad)).toBeUndefined()
  })
  it('formats back the same way', () => {
    expect(formatAmount({ v: 77, of: 91 })).toBe('77/91')
    expect(formatAmount({ v: 12 })).toBe('12%')
  })
})

describe('explorationSummary', () => {
  it('lists what is still open, least explored first, and counts the rest', () => {
    const s = explorationSummary(genshin, { Natlan: { v: 74 }, Snezhnaya: { v: 12 }, Mondstadt: { v: 100 }, Liyue: { v: 100 } })
    expect(s.open.map((o) => o.name)).toEqual(['Snezhnaya', 'Natlan'])
    expect(s.complete).toBe(2)
    expect(s.done.map((d) => d.name)).toEqual(['Mondstadt', 'Liyue'])
    expect(s.unset).toBe(4)
  })
  it('counts a full count as complete', () => {
    expect(explorationSummary(nte, { 'City Life': { v: 13, of: 13 } }).complete).toBe(1)
  })
})

describe('amountChars', () => {
  it('keeps digits, dot, percent and slash only', () => {
    expect(amountChars('not sure')).toBe(' ')
    expect(amountChars('86%')).toBe('86%')
    expect(amountChars('77/91abc')).toBe('77/91')
    expect(amountChars('1234567890123')).toBe('123456789')
  })
})
