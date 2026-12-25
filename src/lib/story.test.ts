import { describe, expect, it, vi } from 'vitest'

vi.mock('./supabase', () => ({ supabase: {} }))

import { STORIES } from '../data/story'
import { amountChars, endAfter, explorationSummary, formatAmount, matchExploration, nextStep, parseAmount, STORY_END, storyFromHoyolab, trackFor, withHoyolab } from './story'

const genshin = STORIES.genshin
const nte = STORIES.nte
const wuwa = STORIES.wuwa

describe('trackFor', () => {
  it('marks steps before yours done, yours now, the rest next', () => {
    const t = trackFor(genshin, 'g7-5')
    expect(t.nodes.map((n) => n.state)).toEqual(['done', 'done', 'done', 'done', 'now', 'next', 'next', 'next'])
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
    const t = trackFor(genshin, endAfter('g7-8'))
    expect(t.caughtUp).toBe(true)
    expect(t.nodes.every((n) => n.state === 'done')).toBe(true)
  })

  it('moves you on to the first new act when a version adds acts after the one you were caught up to', () => {
    for (const key of [STORY_END, endAfter('g7-6')]) { // a plain "end" was saved when Act VI was the last
      const t = trackFor(genshin, key)
      expect(t.caughtUp).toBe(false)
      expect(t.now?.name).toBe('To a Dawn Unstained')
      expect(t.nodes.map((n) => n.state).slice(5)).toEqual(['done', 'now', 'next'])
    }
  })

  it("draws NTE's 1.0 chapters as one node, counting the ones you've finished", () => {
    const t = trackFor(nte, 'n-10c')
    expect(t.nodes).toHaveLength(7)
    expect(t.nodes[0]).toMatchObject({ label: '1.0', state: 'now', partsDone: 2 })
    expect(t.nodes[0].steps).toHaveLength(5)
    expect(trackFor(nte, 'n-14').nodes[0]).toMatchObject({ state: 'done', partsDone: 5 })
  })

  it("moves WuWa and NTE players who were caught up on to 4.0's and 1.6's new episodes", () => {
    expect(trackFor(wuwa, STORY_END)).toMatchObject({ caughtUp: false, chapter: { key: 'w5' }, now: { name: "Rustbone's Plaint" } })
    expect(nextStep(wuwa, 'w4-5')).toBe('w5-1')
    expect(trackFor(nte, endAfter('n-15')).now?.name).toBe('A Carnival Night to Forget')
    expect(trackFor(nte, endAfter('n-16')).caughtUp).toBe(true)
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
    expect(nextStep(genshin, 'g7-6')).toBe('g7-7')
    expect(nextStep(genshin, 'g7-8')).toBe(endAfter('g7-8'))
    expect(nextStep(genshin, endAfter('g7-8'))).toBe(endAfter('g7-8'))
    expect(nextStep(genshin, STORY_END)).toBe('g7-8') // caught up to Act VI, now on Act VII: finishing it moves to VIII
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

describe('storyFromHoyolab', () => {
  const q = (title: string, status = 'StatusOngoing') => ({ num: 'Chapter VII', title, status })

  it('moves you forward to the act HoYoLAB shows in progress, never back', () => {
    expect(storyFromHoyolab(genshin, 'g7-5', { quests: [q('To a Dawn Unstained')] }).stepKey).toBe('g7-7')
    expect(storyFromHoyolab(genshin, null, { quests: [q('Hour of Ruin')] }).stepKey).toBe('g7-5')
    expect(storyFromHoyolab(genshin, 'g7-7', { quests: [q('Hour of Ruin')] }).stepKey).toBeNull()
    expect(storyFromHoyolab(genshin, 'g7-7', { quests: [q('To a Dawn Unstained')] }).stepKey).toBeNull()
  })

  it('matches titles loosely and skips finished ones', () => {
    expect(storyFromHoyolab(genshin, null, { quests: [q('to a dawn unstained!')] }).stepKey).toBe('g7-7')
    expect(storyFromHoyolab(genshin, null, { quests: [q('To a Dawn Unstained', 'StatusFinished')] }).stepKey).toBeNull()
  })

  it('catches you up when every main quest is done, unless an act is still going', () => {
    expect(storyFromHoyolab(genshin, 'g7-6', { quests: [], all_main_done: true }).stepKey).toBe(endAfter('g7-8'))
    expect(storyFromHoyolab(genshin, endAfter('g7-8'), { quests: [], all_main_done: true }).stepKey).toBeNull()
  })

  it("names an act it doesn't know yet (a new version), without moving you", () => {
    const r = storyFromHoyolab(genshin, 'g7-8', { quests: [q('A Brand New Act')], all_main_done: false })
    expect(r).toEqual({ stepKey: null, unknown: q('A Brand New Act') })
    expect(storyFromHoyolab(genshin, 'g7-8', null)).toEqual({ stepKey: null, unknown: null })
  })
})

describe('matchExploration', () => {
  it("puts HoYoLAB's names under the game's own", () => {
    const m = matchExploration(genshin, { 'Nod Krai': { v: 72.4 }, Mondstadt: { v: 100 }, Dragonspine: { v: 90 } })
    expect(m['Nod-Krai']).toEqual({ v: 72.4 })
    expect(m.Mondstadt).toEqual({ v: 100 })
  })
})

describe('withHoyolab', () => {
  const base = { status: 'on' as const, step_key: 'g7-6', exploration: { Mondstadt: { v: 90 }, Snezhnaya: { v: 5 } } }

  it('moves your place on and sets the regions HoYoLAB reports, keeping the rest', () => {
    const next = withHoyolab(genshin, {
      ...base,
      hoyolab: { quests: [{ title: 'To a Dawn Unstained', status: 'StatusOngoing' }], exploration: { Mondstadt: { v: 100 }, 'Nod Krai': { v: 72.4 }, Dragonspine: { v: 88 } } },
    })
    expect(next?.step_key).toBe('g7-7')
    expect(next?.exploration).toEqual({ Mondstadt: { v: 100 }, Snezhnaya: { v: 5 }, 'Nod-Krai': { v: 72.4 } })
  })

  it('changes nothing when HoYoLAB agrees, has nothing, or the panel is hidden', () => {
    expect(withHoyolab(genshin, { ...base, hoyolab: { quests: [{ title: 'A Yesterday Sent From Beyond', status: 'StatusOngoing' }], exploration: { Mondstadt: { v: 90 } } } })).toBeNull()
    expect(withHoyolab(genshin, { ...base, hoyolab: null })).toBeNull()
    expect(withHoyolab(genshin, { ...base, status: 'off', hoyolab: { quests: [{ title: 'To a Dawn Unstained' }] } })).toBeNull()
  })

  it("doesn't count a locked act as in progress", () => {
    expect(withHoyolab(genshin, { ...base, hoyolab: { quests: [{ title: 'The World She Loves', status: 'StatusNotOpen' }] } })).toBeNull()
  })
})
