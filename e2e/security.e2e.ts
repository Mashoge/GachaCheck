import { expect, test } from '@playwright/test'
import { admin, visitor } from './support'

// G2-6: the database rules, checked through the same API the app uses. Two guests, A and B: B must not be
// able to see or change anything of A's, and guests can't make PC helper keys.

test('a guest can only see and change their own data', async () => {
  const a = visitor()
  const b = visitor()
  const { data: sa, error: ea } = await a.auth.signInAnonymously()
  const { error: eb } = await b.auth.signInAnonymously()
  expect(ea).toBeNull()
  expect(eb).toBeNull()

  const { data: game, error } = await a.from('games')
    .insert({ name: 'A only', timezone: 'Asia/Manila', daily_reset_time: '04:00', weekly_reset_day: 1 })
    .select('id').single()
  expect(error).toBeNull()
  const { data: task } = await a.from('tasks').insert({ game_id: game!.id, title: 'Secret daily', frequency: 'daily' }).select('id').single()
  expect(task).toBeTruthy()

  // B sees none of it
  expect((await b.from('games').select('id')).data).toEqual([])
  expect((await b.from('tasks').select('id')).data).toEqual([])
  expect((await b.from('stamina_log').select('id')).data).toEqual([])

  // B can't change it, tick it, or add to it
  await b.from('games').update({ name: 'Taken' }).eq('id', game!.id)
  expect((await admin.from('games').select('name').eq('id', game!.id).single()).data?.name).toBe('A only')
  const tick = await b.from('completions').insert({ task_id: task!.id, period_start: new Date().toISOString() })
  expect(tick.error).not.toBeNull()
  const add = await b.from('tasks').insert({ game_id: game!.id, title: 'Sneaky', frequency: 'daily' })
  expect(add.error).not.toBeNull()
  // G2-12: nor answer "What did you do?" for A's game, nor read A's answers
  const now = new Date().toISOString()
  expect((await a.from('play_sessions').insert({ game_id: game!.id, started_at: now, ended_at: now, activities: ['Story'] })).error).toBeNull()
  expect((await b.from('play_sessions').insert({ game_id: game!.id, started_at: new Date(Date.now() - 60_000).toISOString(), ended_at: now })).error).not.toBeNull()
  expect((await b.from('play_sessions').select('id')).data).toEqual([])

  // Nobody writes the stamina log directly
  const log = await a.from('stamina_log').insert({ user_id: sa.user!.id, meter_id: game!.id, value: 1, cap: 1, minutes_per_point: 1, recorded_at: new Date().toISOString() })
  expect(log.error).not.toBeNull()

  // Guests can't make PC helper keys
  const key = await a.rpc('create_sync_key', { p_label: 'My PC' })
  expect(key.error).not.toBeNull()
})

test('visitors who are not signed in see nothing', async () => {
  const nobody = visitor()
  expect((await nobody.from('games').select('id')).data ?? []).toEqual([])
  expect((await nobody.from('completions').select('id')).data ?? []).toEqual([])
})
