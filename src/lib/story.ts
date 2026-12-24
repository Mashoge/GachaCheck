// STO-1: the Story panel's logic. Where you are in a game's story (one step key, or none, or "end" when
// you've finished everything listed), and the exploration numbers you typed in. The pure parts are
// unit-tested; load/save talk to public.game_story.

import type { GameStory, StoryChapter, StoryStep } from '../data/story'
import { supabase } from './supabase'

/** Saved when you finish the last listed step: you're caught up until the game adds more. Saved as
 * "end@<that step>", so when a version adds acts you move on to the first new one. A plain "end" (saved
 * before Dec 24, 2026) means caught up to the game's legacyEnd step. */
export const STORY_END = 'end'
export const endAfter = (stepKey: string) => `${STORY_END}@${stepKey}`

/** Where a saved key puts you: on a step (its index), caught up, or not started. */
function resolve(story: GameStory, stepKey: string | null): { at: number; caughtUp: boolean } {
  const steps = allSteps(story)
  if (stepKey === STORY_END || stepKey?.startsWith(`${STORY_END}@`)) {
    const last = stepKey === STORY_END ? story.legacyEnd : stepKey.slice(STORY_END.length + 1)
    const i = steps.findIndex((s) => s.key === last)
    // Caught up to the last step (or one that's gone): still caught up. Otherwise new steps came after it.
    return i < 0 || i === steps.length - 1 ? { at: steps.length, caughtUp: true } : { at: i + 1, caughtUp: false }
  }
  return { at: steps.findIndex((s) => s.key === stepKey), caughtUp: false }
}

export type Amount = { v: number; of?: number }
export type Exploration = Record<string, Amount>
export type StoryRow = { status: 'on' | 'off'; step_key: string | null; exploration: Exploration; hoyolab?: HoyolabStory | null }

export type NodeState = 'done' | 'now' | 'next'
/** One drawn node: a single step, or a group of steps (NTE's 1.0 chapters) shown as one node with pixels. */
export type TrackNode = { key: string; label?: string; minor: boolean; steps: StoryStep[]; state: NodeState; partsDone: number }
export type Track = { chapter: StoryChapter; nodes: TrackNode[]; now: StoryStep | null; caughtUp: boolean; notStarted: boolean }

const allSteps = (story: GameStory) => story.chapters.flatMap((c) => c.steps)

/** The chapter to draw and each node's state, for the step you're on. An unknown key counts as not started. */
export function trackFor(story: GameStory, stepKey: string | null): Track {
  const steps = allSteps(story)
  const { at, caughtUp } = resolve(story, stepKey)
  const notStarted = !caughtUp && at < 0
  const chapter = caughtUp
    ? story.chapters[story.chapters.length - 1]
    : story.chapters.find((c) => c.steps.some((s) => s === steps[at])) ?? story.chapters[0]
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
  const { at, caughtUp } = resolve(story, stepKey)
  if (caughtUp) return endAfter(steps[steps.length - 1].key)
  if (at < 0) return steps[0].key
  return steps[at + 1]?.key ?? endAfter(steps[steps.length - 1].key)
}

// ---------- G2-14: from HoYoLAB (Genshin, via the PC helper) ----------

export type HoyolabQuest = { num?: string; title?: string; status?: string }
export type HoyolabStory = {
  quests?: HoyolabQuest[]; all_main_done?: boolean; story_at?: string
  exploration?: Exploration; explored_at?: string
}

const plain = (text: string) => text.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '')
// In progress means not finished and not still locked (HoYoLAB writes these as StatusFinished, StatusOngoing…)
const current = (q: HoyolabQuest) => !/finish|done|complete|not.?open|lock/i.test(q.status ?? '')

/**
 * Where HoYoLAB says you are, as a forward move from your saved step (never back, so a gap in what HoYoLAB
 * lists can't undo your own taps): the furthest Archon Quest in progress that we know by title, or caught up
 * when HoYoLAB says every main quest is done. An act in progress that isn't in our list yet (a new
 * version) comes back as `unknown`, for the panel to mention.
 */
export function storyFromHoyolab(story: GameStory, stepKey: string | null, hoyolab: HoyolabStory | null | undefined):
  { stepKey: string | null; unknown: HoyolabQuest | null } {
  if (!hoyolab) return { stepKey: null, unknown: null }
  const steps = allSteps(story)
  const mine = resolve(story, stepKey)
  let target = -1
  let unknown: HoyolabQuest | null = null
  for (const q of (hoyolab.quests ?? []).filter((q) => q.title && current(q))) {
    const i = steps.findIndex((s) => plain(s.name) === plain(q.title!))
    if (i >= 0) target = Math.max(target, i)
    else unknown ??= q
  }
  let next: string | null = null
  if (target >= 0 && !mine.caughtUp && target > mine.at) next = steps[target].key
  else if (target < 0 && !unknown && hoyolab.all_main_done && !mine.caughtUp) next = endAfter(steps[steps.length - 1].key)
  return { stepKey: next, unknown }
}

/** Exploration as HoYoLAB names it, under this game's own names (it may write "Nod Krai" for "Nod-Krai").
 * Regions this game's list doesn't have (Dragonspine, The Chasm…) are left out. */
export function matchExploration(story: GameStory, values: Exploration): Exploration {
  const out: Exploration = {}
  for (const item of story.explore) {
    const found = Object.keys(values).find((k) => plain(k) === plain(item.name))
    const a = found ? values[found] : undefined
    if (a && typeof a.v === 'number' && a.v >= 0 && a.v <= 100) out[item.name] = { v: a.v }
  }
  return out
}

/**
 * Your row with HoYoLAB's latest put in, or null when it changes nothing: your place moved forward
 * (storyFromHoyolab), and the regions HoYoLAB reports set to its numbers, which are the game's own.
 */
export function withHoyolab(story: GameStory, row: StoryRow): StoryRow | null {
  const h = row.hoyolab
  if (!h || row.status === 'off') return null
  const { stepKey } = storyFromHoyolab(story, row.step_key, h)
  const synced = h.exploration ? matchExploration(story, h.exploration) : {}
  const exploration = { ...row.exploration }
  let changed = false
  for (const [name, a] of Object.entries(synced)) {
    if (exploration[name]?.v === a.v && exploration[name]?.of === undefined) continue
    exploration[name] = a
    changed = true
  }
  if (!stepKey && !changed) return null
  return { ...row, step_key: stepKey ?? row.step_key, exploration }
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

function cleanRow(data: { status: string; step_key: string | null; exploration: unknown; hoyolab?: unknown } | null): StoryRow | null {
  if (!data) return null
  const exploration: Exploration = {}
  if (data.exploration && typeof data.exploration === 'object') {
    for (const [k, raw] of Object.entries(data.exploration as Record<string, unknown>)) {
      const a = raw as Partial<Amount> | null
      if (a && typeof a.v === 'number') exploration[k] = typeof a.of === 'number' ? { v: a.v, of: a.of } : { v: a.v }
    }
  }
  const hoyolab = data.hoyolab && typeof data.hoyolab === 'object' ? (data.hoyolab as HoyolabStory) : null
  return { status: data.status === 'off' ? 'off' : 'on', step_key: data.step_key, exploration, hoyolab }
}

export async function loadStory(gameId: string): Promise<StoryRow | null> {
  const { data, error } = await supabase.from('game_story').select('status, step_key, exploration, hoyolab').eq('game_id', gameId).maybeSingle()
  if (error) throw error
  return cleanRow(data)
}

export async function saveStory(gameId: string, row: StoryRow): Promise<void> {
  const { error } = await supabase
    .from('game_story')
    .upsert({ game_id: gameId, status: row.status, step_key: row.step_key, exploration: row.exploration, updated_at: new Date().toISOString() })
  if (error) throw error
}
