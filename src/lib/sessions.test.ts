import { describe, expect, it } from 'vitest'
import { activitiesFor, nudgeBefore, offPattern, sessionsFrom, sessionToAsk, usualActivities, type PlaySession } from './sessions'

const now = new Date('2026-12-25T14:00:00Z')
const ago = (min: number) => new Date(now.getTime() - min * 60_000)

describe('sessions', () => {
  it('groups what I did into sessions with gaps of under 45 minutes', () => {
    const s = sessionsFrom([ago(300), ago(290), ago(250), ago(100), ago(95)])
    expect(s).toEqual([{ start: ago(300), end: ago(250) }, { start: ago(100), end: ago(95) }])
  })

  it('asks about the latest finished session, once', () => {
    const games = [
      { gameId: 'g', presetId: 'genshin', name: 'Genshin Impact', ticks: [ago(90), ago(70), ago(60)], log: [] },
      { gameId: 'w', presetId: 'wuwa', name: 'Wuthering Waves', ticks: [ago(300)], log: [] },
    ]
    expect(sessionToAsk(games, [], now)).toMatchObject({ gameId: 'g', start: ago(90), end: ago(60) })
    const answered: PlaySession[] = [{ game_id: 'g', started_at: ago(90).toISOString(), ended_at: ago(60).toISOString(), activities: [] }]
    expect(sessionToAsk(games, answered, now)).toMatchObject({ gameId: 'w' })
  })

  it("doesn't ask while a session may still be going, or about old ones", () => {
    const g = (ticks: Date[]) => [{ gameId: 'g', presetId: 'genshin', name: 'G', ticks, log: [] }]
    expect(sessionToAsk(g([ago(10)]), [], now)).toBeNull()
    expect(sessionToAsk(g([ago(26 * 60)]), [], now)).toBeNull()
  })

  it('counts stamina spends as play', () => {
    const log = [
      { meter_id: 'm', value: 180, cap: 200, minutes_per_point: 8, recorded_at: ago(200).toISOString() },
      { meter_id: 'm', value: 20, cap: 200, minutes_per_point: 8, recorded_at: ago(50).toISOString() },
    ]
    expect(sessionToAsk([{ gameId: 'g', presetId: 'genshin', name: 'G', ticks: [], log }], [], now)).toMatchObject({ start: ago(50) })
  })

  it('has chips for each game', () => {
    expect(activitiesFor('wuwa')).toContain('Echoes')
    expect(activitiesFor(null)).toContain('Farming')
  })
})

describe('usualActivities', () => {
  it('counts each activity once per answered session, skipping "Not now"', () => {
    const s = (activities: string[], game = 'g'): PlaySession => ({ game_id: game, started_at: '', ended_at: '', activities })
    expect(usualActivities([s(['Weekly boss', 'Artifacts']), s(['Artifacts']), s([]), s(['Echoes'], 'w')], 'g')).toEqual({
      answered: 2, top: [{ label: 'Artifacts', count: 2 }, { label: 'Weekly boss', count: 1 }],
    })
  })
})

describe('off pattern', () => {
  const genshin = { name: 'Genshin Impact', usualStart: 20 * 60, tickedToday: false, resting: false, dailiesLeft: 4 }
  it('notes a game I usually play by now, an hour past my usual start', () => {
    expect(offPattern([genshin], 21 * 60 + 5)).toEqual({ name: 'Genshin Impact', usualStart: 1200 })
    expect(offPattern([genshin], 20 * 60 + 30)).toBeNull()
    expect(offPattern([{ ...genshin, tickedToday: true }], 22 * 60)).toBeNull()
    expect(offPattern([{ ...genshin, resting: true }], 22 * 60)).toBeNull()
    expect(offPattern([{ ...genshin, usualStart: null }], 22 * 60)).toBeNull()
  })
})

describe('nudgeBefore', () => {
  it('suggests a quarter hour, at least 15 minutes before I usually start', () => {
    expect(nudgeBefore(20 * 60 + 5)).toBe(19 * 60 + 45)
    expect(nudgeBefore(20 * 60)).toBe(19 * 60 + 45)
    expect(nudgeBefore(10)).toBe(23 * 60 + 45)
  })
})
