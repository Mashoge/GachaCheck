import { describe, expect, it } from 'vitest'
import { doneLines } from './doneMoment'

describe('done moments (UX-9)', () => {
  it('keeps the same words all day and changes them from day to day', () => {
    const today = new Date('2026-11-30T04:00:00+08:00')
    const tomorrow = new Date('2026-12-01T04:00:00+08:00')
    expect(doneLines('all', today)).toEqual(doneLines('all', new Date(today)))
    expect(doneLines('all', today)).not.toEqual(doneLines('all', tomorrow))
    expect(doneLines('essentials', today).title).toBe('All essentials done. Good job!')
  })
})
