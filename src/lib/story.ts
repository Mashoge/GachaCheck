// STO-1: the Story panel's logic. Where you are in a game's story (one step key, or none, or "end" when
// you've finished everything listed), and the exploration numbers you typed in. The pure parts are
// unit-tested; load/save talk to public.game_story.

import type { GameStory, StoryChapter, StoryStep } from '../data/story'
import { supabase } from './supabase'

/** Saved when you finish the last listed step: you're caught up until the game adds more. */
export const STORY_END = 'end'

export type Amount = { v: number; of?: number }
export type Exploration = Record<string, Amount>
export type StoryRow = { status: 'on' | 'off'; step_key: string | null; exploration: Exploration }

export type NodeState = 'done' | 'now' | 'next'
/** One drawn node: a single step, or a group of steps (NTE's 1.0 chapters) shown as one node with pixels. */
export type TrackNode = { key: string; label?: string; minor: boolean; steps: StoryStep[]; state: NodeState; partsDone: number }
export type Track = { chapter: StoryChapter; nodes: TrackNode[]; now: StoryStep | null; caughtUp: boolean; notStarted: boolean }

const allSteps = (story: GameStory) => story.chapters.flatMap((c) => c.steps)

/** The chapter to draw and each node's state, for the step you're on. An unknown key counts as not started. */
export function trackFor(story: GameStory, stepKey: string | null): Track {
  const steps = allSteps(story)
  const caughtUp = stepKey === STORY_END
  const at = caughtUp ? steps.length : steps.findIndex((s) => s.key === stepKey)
  const notStarted = !caughtUp && at < 0
  const chapter = caughtUp
    ? story.chapters[story.chapters.length - 1]
    : story.chapters.find((c) => c.steps.some((s) => s.key === stepKey)) ?? story.chapters[0]
  const stateOf = (s: StoryStep): NodeState => {
    if (notStarted) return 'next'
    const i = steps.indexOf(s)
    return i < at ? 'done' : i === at ? 'now' : 'next'
  }

  const nodes: TrackNode[] = []
  for (const s of chapter.steps) {
    const last = nodes[nodes.length - 1]
    if (s.group && last && last.steps[0].group === s.group) last.steps.push(s)
    else nodes.push({ key: s.key, label: s.label, minor: !!s.minor, steps: [s], state: 'next', partsDone: 0 })
  }
  for (const n of nodes) {
    const states = n.steps.map(stateOf)
    n.partsDone = states.filter((st) => st === 'done').length
    n.state = states.includes('now') ? 'now' : states.every((st) => st === 'done') ? 'done' : 'next'
  }
  return { chapter, nodes, now: caughtUp || notStarted ? null : steps[at], caughtUp, notStarted }
}

/** The step after this one, or STORY_END after the last. Not started → the first step. */
export function nextStep(story: GameStory, stepKey: string | null): string {
  const steps = allSteps(story)
  if (stepKey === STORY_END) return STORY_END
  const i = steps.findIndex((s) => s.key === stepKey)
  if (i < 0) return steps[0].key
  return steps[i + 1]?.key ?? STORY_END
}

/** "86", "86%", "77/91" or "77 / 91" → an amount; empty → null (cleared); anything else → undefined (invalid). */
export function parseAmount(text: string): Amount | null | undefined {
  const t = text.trim().replace(/%$/, '').trim()
  if (t === '') return null
  const frac = /^(\d{1,4})\s*\/\s*(\d{1,4})$/.exec(t)
  if (frac) {
    const v = Number(frac[1])
    const of = Number(frac[2])
    return of > 0 && v <= of ? { v, of } : undefined
  }
  if (/^\d{1,3}(\.\d)?$/.test(t)) {
    const v = Number(t)
    return v <= 100 ? { v } : undefined
  }
  return undefined
}

export const ratioOf = (a: Amount) => (a.of ? a.v / a.of : a.v / 100)
export const formatAmount = (a: Amount) => (a.of ? `${a.v}/${a.of}` : `${a.v}%`)

/** What you've entered: still open (least explored first), then the finished ones in the game's order; and how many are unset. */
export function explorationSummary(story: GameStory, values: Exploration) {
  const open: { name: string; amount: Amount }[] = []
  const done: { name: string; amount: Amount }[] = []
  let unset = 0
  for (const item of story.explore) {
    const a = values[item.name]
    if (!a) unset++
    else if (ratioOf(a) >= 1) done.push({ name: item.name, amount: a })
    else open.push({ name: item.name, amount: a })
  }
  open.sort((x, y) => ratioOf(x.amount) - ratioOf(y.amount))
  return { open, done, complete: done.length, unset }
}

/** Only what an amount can be typed with: digits, one dot, "%" and "/". Letters never get in. */
export const amountChars = (text: string) => text.replace(/[^0-9./% ]/g, '').slice(0, 9)

/** The key a part of a region is saved under, e.g. "Roya Frostlands / Supply Chests". */
export const partKey = (region: string, part: string) => `${region} / ${part}`

function cleanRow(data: { status: string; step_key: string | null; exploration: unknown } | null): StoryRow | null {
  if (!data) return null
  const exploration: Exploration = {}
  if (data.exploration && typeof data.exploration === 'object') {
    for (const [k, raw] of Object.entries(data.exploration as Record<string, unknown>)) {
      const a = raw as Partial<Amount> | null
      if (a && typeof a.v === 'number') exploration[k] = typeof a.of === 'number' ? { v: a.v, of: a.of } : { v: a.v }
    }
  }
  return { status: data.status === 'off' ? 'off' : 'on', step_key: data.step_key, exploration }
}

export async function loadStory(gameId: string): Promise<StoryRow | null> {
  const { data, error } = await supabase.from('game_story').select('status, step_key, exploration').eq('game_id', gameId).maybeSingle()
  if (error) throw error
  return cleanRow(data)
}

export async function saveStory(gameId: string, row: StoryRow): Promise<void> {
  const { error } = await supabase
    .from('game_story')
    .upsert({ game_id: gameId, status: row.status, step_key: row.step_key, exploration: row.exploration, updated_at: new Date().toISOString() })
  if (error) throw error
}
