// STO-1: each game's story steps and the things you can explore, for the Story panel on its game page.
// Lists checked against each game's own screens and official notes (last on Dec 25, 2026):
//   Genshin: HoYoverse's 7.3 update notes (Chapter VII Acts I–VIII; Acts VII–VIII added Dec 24, 2026)
//   WuWa:    the wiki's Chapter IV act list (Acts I–V with two segues); Kuro's 4.0 patch notes (Chapter V
//            Act I and Sierra Buffalo, added Dec 25, 2026)
//   NTE:     the in-game Quest Review (the 1.0 chapters) and Hotta's version posts (1.1–1.6; 1.6 added Dec 25, 2026)
// When a game adds an act, add a step at the end: saved places are kept by key, so nobody loses theirs, and
// anyone who was caught up moves on to the new act (they were caught up to a step, see lib/story.ts).
// Original names and order only; no game art or icons.

export type StoryStep = {
  key: string
  name: string
  /** Shown under the node: "V", "1.4". Leave out for a minor step (a WuWa segue). */
  label?: string
  minor?: boolean
  /** Steps sharing a group draw as one node with a pixel per step (NTE's 1.0 chapters). */
  group?: string
}

export type StoryChapter = { key: string; title: string; steps: StoryStep[] }

export type ExploreItem = { name: string; parts?: string[] }

export type GameStory = {
  chapters: StoryChapter[]
  /** What one step is called in the page header: "Act V", "Episode 1.4". */
  stepWord: string
  /** What the numbers are called in the game: "Exploration", "Index". */
  exploreLabel: string
  explore: ExploreItem[]
  /** A running event that rewards finishing some steps early, e.g. Genshin's Archon Quest bonus. */
  bonus?: { event: RegExp; steps: string[] }
  /** The last step when "caught up" was still saved without saying to which step (before Dec 24, 2026). */
  legacyEnd: string
}

const WUWA_PARTS = ['Supply Chests', 'Resonance Beacons', 'Area Quests']

export const STORIES: Record<string, GameStory> = {
  genshin: {
    stepWord: 'Act',
    chapters: [
      {
        key: 'g7',
        title: 'Chapter VII · Snezhnaya',
        steps: [
          { key: 'g7-1', label: 'I', name: 'Everwinter Without Mercy' },
          { key: 'g7-2', label: 'II', name: "Wraith's Nocturne" },
          { key: 'g7-3', label: 'III', name: 'White Night, Like a Dream Upon Waking' },
          { key: 'g7-4', label: 'IV', name: 'A Rekviem for the Underworld' },
          { key: 'g7-5', label: 'V', name: 'Hour of Ruin' },
          { key: 'g7-6', label: 'VI', name: 'A Yesterday Sent From Beyond' },
          { key: 'g7-7', label: 'VII', name: 'To a Dawn Unstained' },
          { key: 'g7-8', label: 'VIII', name: 'The World She Loves' },
        ],
      },
    ],
    exploreLabel: 'Exploration',
    explore: ['Mondstadt', 'Liyue', 'Inazuma', 'Sumeru', 'Fontaine', 'Natlan', 'Nod-Krai', 'Snezhnaya'].map((name) => ({ name })),
    // The bonus window for Acts VII–VIII (until Jan 26, 2027): the collector lists it under Act VIII's name
    bonus: { event: /^(the world she loves|archon quest bonus)\b/i, steps: ['g7-7', 'g7-8'] },
    legacyEnd: 'g7-6',
  },
  wuwa: {
    stepWord: 'Act',
    chapters: [
      {
        key: 'w4',
        title: 'Chapter IV · Huanglong',
        steps: [
          { key: 'w4-1', label: 'I', name: 'The Wind Before the Storm' },
          { key: 'w4-2', label: 'II', name: 'Xuanling Sings, Storm Quelled' },
          { key: 'w4-s1', minor: true, name: 'Segue: The Chant of Unseen Ties' },
          { key: 'w4-3', label: 'III', name: 'Song of the Heart Sword' },
          { key: 'w4-s2', minor: true, name: "Segue: The Nethermancer's Requiem" },
          { key: 'w4-4', label: 'IV', name: 'Simulacrum of the Heart' },
          { key: 'w4-5', label: 'V', name: 'A Bouquet for Tomorrow' },
        ],
      },
      {
        key: 'w5',
        title: 'Chapter V · New Federation',
        steps: [
          { key: 'w5-1', label: 'I', name: "Rustbone's Plaint" },
        ],
      },
    ],
    exploreLabel: 'Exploration',
    explore: ['Huanglong', 'The Black Shores', 'Rinascita', 'Roya Frostlands', 'Sierra Buffalo'].map((name) => ({ name, parts: WUWA_PARTS })),
    // 4.0's limited-time event: up to 300 Astrites for progressing through Chapter V Act I while it runs
    bonus: { event: /^new federation: an invitation\b/i, steps: ['w5-1'] },
    legacyEnd: 'w4-5',
  },
  nte: {
    stepWord: 'Episode',
    chapters: [
      {
        key: 'n-main',
        title: 'Main episodes',
        steps: [
          { key: 'n-10a', group: '1.0', label: '1.0', name: 'Unforeseen Yet Foretold' },
          { key: 'n-10b', group: '1.0', label: '1.0', name: 'Good Business, Better Treasure' },
          { key: 'n-10c', group: '1.0', label: '1.0', name: 'Love that Begins with Lies' },
          { key: 'n-10d', group: '1.0', label: '1.0', name: 'Deal? Deal!' },
          { key: 'n-10e', group: '1.0', label: '1.0', name: 'A Research in Scarlet' },
          { key: 'n-11', label: '1.1', name: 'Dreamwalk Corridor' },
          { key: 'n-12', label: '1.2', name: 'Fighting with a Dragon' },
          { key: 'n-13', label: '1.3', name: 'Fogden Game' },
          { key: 'n-14', label: '1.4', name: 'The Witch' },
          { key: 'n-15', label: '1.5', name: 'Meet Me in the Data Stream' },
          { key: 'n-16', label: '1.6', name: 'A Carnival Night to Forget' },
        ],
      },
    ],
    exploreLabel: 'Index',
    explore: ['Characters', 'Anomalies', 'City Life', 'Glossaries', 'Arc'].map((name) => ({ name })),
    legacyEnd: 'n-15',
  },
}
