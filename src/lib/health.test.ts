import { describe, expect, it } from 'vitest'
import { collectorProblems, feedProblems, helperProblems, type CollectorRun } from '../../supabase/functions/_shared/health.ts'

const now = new Date('2026-12-25T12:00:00Z')
const ago = (h: number) => new Date(now.getTime() - h * 3_600_000).toISOString()
const run = (h: number, ok: boolean, found: number | null = 5, note: string | null = null, source = 'wuwa'): CollectorRun =>
  ({ source, ok, found, note, at: ago(h) })

describe('collectorProblems', () => {
  it('stays quiet while runs work, including runs with nothing current to read', () => {
    expect(collectorProblems([run(2, true), run(14, true, null), run(26, true, null)], now)).toEqual([])
    expect(collectorProblems([], now)).toEqual([])
  })

  it('notices a collector that stopped running', () => {
    const [p] = collectorProblems([run(40, true), run(52, true)], now)
    expect(p.key).toBe(`health:collector-silent:wuwa:${ago(40)}`)
    expect(p.text).toContain('WuWa event collector')
    expect(p.text).toContain('Enable workflow')
  })

  it('needs two failures in a row, and keys the streak by where it started', () => {
    expect(collectorProblems([run(2, false, null, 'boom'), run(14, true)], now)).toEqual([])
    const first = collectorProblems([run(2, false, null, 'Could not read the source'), run(14, false), run(26, true)], now)
    const later = collectorProblems([run(1, false), run(2, false), run(14, false), run(26, true)], now)
    expect(first[0].key).toBe(`health:collector-failing:wuwa:${ago(14)}`)
    expect(later[0].key).toBe(first[0].key) // the same streak is sent once
    expect(first[0].text).toContain('failed 2 runs in a row: Could not read the source')
  })

  it('notices patch notes that keep coming back empty, skipping runs with nothing to read', () => {
    const [p] = collectorProblems([run(2, true, 0), run(14, true, null), run(26, true, 0), run(38, true, 9)], now)
    expect(p.key).toBe(`health:collector-empty:wuwa:${ago(26)}`)
    expect(collectorProblems([run(2, true, 0), run(14, true, 3)], now)).toEqual([])
  })

  it('checks each game on its own', () => {
    const problems = collectorProblems([run(2, true), run(3, false, null, null, 'nte'), run(15, false, null, null, 'nte')], now)
    expect(problems.map((p) => p.key)).toEqual([`health:collector-failing:nte:${ago(15)}`])
    expect(problems[0].text).toContain('NTE')
  })
})

describe('helperProblems', () => {
  it('pings once when the helper has been quiet for over three days, using the newest key', () => {
    expect(helperProblems('u', [ago(80), ago(200)], now)[0].key).toBe(`health:helper-silent:u:${ago(80)}`)
    expect(helperProblems('u', [ago(80), ago(10)], now)).toEqual([])
  })

  it('stays quiet with no helper, or one that was put away weeks ago', () => {
    expect(helperProblems('u', [], now)).toEqual([])
    expect(helperProblems('u', [null], now)).toEqual([])
    expect(helperProblems('u', [ago(24 * 40)], now)).toEqual([])
  })
})

describe('feedProblems', () => {
  it('pings when the Genshin import has stopped working', () => {
    expect(feedProblems('u', true, ago(80), ago(900), now)[0].key).toBe(`health:feed-silent:u:${ago(80)}`)
    expect(feedProblems('u', true, ago(20), ago(900), now)).toEqual([])
    expect(feedProblems('u', false, ago(800), ago(900), now)).toEqual([])
  })

  it('gives a new account time before saying it never worked', () => {
    expect(feedProblems('u', true, null, ago(10), now)).toEqual([])
    expect(feedProblems('u', true, null, ago(100), now)[0].key).toBe('health:feed-silent:u:never')
  })
})
