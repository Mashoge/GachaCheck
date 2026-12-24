import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  cookieHeader, duration, dynamicSecret, explainRetcode, maskSecret, notesRequest, pickCookies, readEnv, serverFor, summary,
  syncBody, syncFromNotes, syncDue, taskCommand, taskSettingsScript, DS_SALT,
  closedGames, encodeCommand, playedToast, runningGames, toastScript,
  explorationFromIndex, exploreDue, indexRequest, storyFromNotes,
} from './lib.mjs'

describe('serverFor', () => {
  it('finds the HoYoLAB server from the UID', () => {
    expect(serverFor('812345678')).toBe('os_asia')
    expect(serverFor('1812345678')).toBe('os_asia')
    expect(serverFor('612345678')).toBe('os_usa')
    expect(serverFor('712345678')).toBe('os_euro')
    expect(serverFor('912345678')).toBe('os_cht')
  })

  it('refuses mainland China UIDs (not on HoYoLAB) and anything that is not a UID', () => {
    expect(serverFor('112345678')).toBeNull()
    expect(serverFor('8123')).toBeNull()
    expect(serverFor('abc')).toBeNull()
  })
})

describe('the request', () => {
  it('signs it like the HoYoLAB website: time, letters, md5', () => {
    const ds = dynamicSecret(1700000000, 'abcDEF')
    const hash = createHash('md5').update(`salt=${DS_SALT}&t=1700000000&r=abcDEF`).digest('hex')
    expect(ds).toBe(`1700000000,abcDEF,${hash}`)
    expect(dynamicSecret()).toMatch(/^\d{10},[a-zA-Z]{6},[0-9a-f]{32}$/)
  })

  it('asks for your notes on your server, with only the HoYoLAB cookies it needs', () => {
    const req = notesRequest({ uid: '812345678', cookies: { ltuid_v2: '42', ltoken_v2: 'v2_tok' } }, 1700000000, 'abcDEF')
    expect(req.url).toBe('https://bbs-api-os.hoyolab.com/game_record/genshin/api/dailyNote?role_id=812345678&server=os_asia')
    expect(req.headers.Cookie).toBe('ltuid_v2=42; ltoken_v2=v2_tok')
    expect(req.headers['x-rpc-client_type']).toBe('5')
  })
})

describe('cookies', () => {
  it('keeps only the three HoYoLAB login cookies from a pasted line', () => {
    expect(pickCookies('mi18nLang=en-us; ltuid_v2=42; ltoken_v2=v2_a=b; account_id_v2=42; ltmid_v2=mid')).toEqual({ ltuid_v2: '42', ltoken_v2: 'v2_a=b', ltmid_v2: 'mid' })
    expect(cookieHeader({ ltuid_v2: '42', ltoken_v2: 't', ltmid_v2: 'm' })).toBe('ltuid_v2=42; ltoken_v2=t; ltmid_v2=m')
  })

  it('never shows a secret in full', () => {
    expect(maskSecret('gcs_0123456789abcdef')).toBe('gcs_…cdef')
    expect(maskSecret('short')).toBe('****')
  })
})

describe('syncFromNotes', () => {
  const notes = { current_resin: 120, max_resin: 200, resin_recovery_time: '38100', finished_task_num: 4, total_task_num: 4, is_extra_task_reward_received: true }

  it('takes Resin, the time until full, and finished-and-claimed commissions', () => {
    expect(syncFromNotes(notes)).toMatchObject({ resin: 120, fullIn: 38100, commissions: true })
  })

  it('does not tick commissions until the bonus is claimed', () => {
    expect(syncFromNotes({ ...notes, is_extra_task_reward_received: false }).commissions).toBe(false)
    expect(syncFromNotes({ ...notes, finished_task_num: 3 }).commissions).toBe(false)
  })

  it('reads the newer daily_task block when the older fields are missing', () => {
    const newer = { current_resin: 0, resin_recovery_time: '96000', daily_task: { finished_num: 4, total_num: 4, is_extra_task_reward_received: true } }
    expect(syncFromNotes(newer)).toMatchObject({ resin: 0, commissions: true })
  })

  it('refuses notes without a Resin number', () => {
    expect(() => syncFromNotes({})).toThrow(/Resin/)
  })
})

describe('messages', () => {
  it('turns HoYoLAB answer codes into what to do', () => {
    expect(explainRetcode(0)).toBeNull()
    expect(explainRetcode(-100)).toMatch(/cookies have expired/)
    expect(explainRetcode(10102)).toMatch(/turn on Real-Time Notes/)
    expect(explainRetcode(10035)).toMatch(/human/)
    expect(explainRetcode(777, 'odd')).toBe('HoYoLAB answered with code 777: odd.')
  })

  it('sums up a sync in one line, without secrets', () => {
    const line = summary(syncFromNotes({ current_resin: 120, max_resin: 200, resin_recovery_time: '38100', finished_task_num: 4, total_task_num: 4, is_extra_task_reward_received: true }), { commissions: 'ticked' })
    expect(line).toBe('Resin 120/200, full in 10h 35m; commissions 4/4, bonus claimed (ticked).')
    expect(summary({}, { skipped: 'too_soon' })).toMatch(/less than a minute/)
    expect(duration(0)).toBe('now (full)')
  })
})

describe('setup and scheduling', () => {
  it('offers the GachaCheck address and publishable key from .env.local', () => {
    expect(readEnv('VITE_SUPABASE_URL=https://x.supabase.co\nVITE_SUPABASE_PUBLISHABLE_KEY="sb_publishable_abc"\nOTHER=1'))
      .toEqual({ VITE_SUPABASE_URL: 'https://x.supabase.co', VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_abc' })
  })

  it('runs Node hidden from the scheduled task, and refuses paths too long for Windows', () => {
    expect(taskCommand('C:\\Program Files\\nodejs\\node.exe', 'C:\\dev\\gachacheck\\tools\\genshin-sync\\genshin-sync.mjs'))
      .toBe('conhost.exe --headless "C:\\Program Files\\nodejs\\node.exe" "C:\\dev\\gachacheck\\tools\\genshin-sync\\genshin-sync.mjs" tick')
    expect(() => taskCommand('C:\\node.exe', 'C:\\' + 'x'.repeat(260))).toThrow(/too long/)
  })

  it('lets the task run on battery, catch up after sleep and never overlap', () => {
    const script = taskSettingsScript('GachaCheck Genshin sync')
    for (const flag of ['-AllowStartIfOnBatteries', '-DontStopIfGoingOnBatteries', '-StartWhenAvailable', '-MultipleInstances IgnoreNew']) {
      expect(script).toContain(flag)
    }
    expect(script).toContain("Set-ScheduledTask -TaskName 'GachaCheck Genshin sync' -Settings $s")
    expect(() => taskSettingsScript("x'; Remove-Item C:\\")).toThrow(/Unexpected task name/)
  })
})

describe('"Played WuWa?" (STA-8)', () => {
  // As listed on a real PC (Nov 30, 2026)
  const wuwa = 'Client-Win64-Shipping|Wuthering Waves'
  const wuwaLauncher = 'launcher_main|Wuthering Waves'
  const nte = 'HTGame|NTE'
  const nteLauncher = 'NTEGlobalGame|NTE'

  it('finds open games by their own program, not their launchers', () => {
    expect(runningGames([wuwa, 'explorer|File Explorer'])).toEqual(['wuwa'])
    expect(runningGames([wuwaLauncher, nteLauncher])).toEqual([])
    expect(runningGames([nte, wuwa])).toEqual(['wuwa', 'nte'])
    expect(runningGames(['TextInputHost|Windows Input Experience', 'Discord|mwehehe'])).toEqual([])
  })

  it('reads HoYoLAB every 15 minutes while looking for games every 5 (STA-9)', () => {
    const now = new Date('2026-11-30T16:30:00+08:00')
    expect(syncDue(null, now)).toBe(true)
    expect(syncDue('2026-11-30T16:25:00+08:00', now)).toBe(false)
    expect(syncDue('2026-11-30T16:16:00+08:00', now)).toBe(true)
  })

  it('uses your own text when set', () => {
    expect(runningGames(['Client-Win64-Shipping|UE4 Game'], { wuwa: 'client-win64-shipping' })).toEqual(['wuwa'])
  })

  it('notices a game that closed since the last run', () => {
    expect(closedGames(['wuwa', 'nte'], ['nte'])).toEqual(['wuwa'])
    expect(closedGames(undefined, [])).toEqual([])
  })

  it('builds a notification that opens the Set box', () => {
    const t = playedToast('nte', 'https://gacha-check.vercel.app/')
    expect(t).toEqual({
      title: 'Played NTE? Update Character Pixels',
      body: "Enter what Neverness to Everness shows now, so GachaCheck's estimate stays right.",
      url: 'https://gacha-check.vercel.app/?set=nte',
    })
    const script = toastScript(t)
    expect(script).toContain('launch="https://gacha-check.vercel.app/?set=nte"')
    expect(script).toContain("GachaCheck''s estimate") // the apostrophe is escaped for PowerShell
    expect(Buffer.from(encodeCommand('hi'), 'base64').toString('utf16le')).toBe('hi')
  })
})

// G2-14: a real notes answer (shape as HoYoLAB sends it; numbers from a public report)
const fullNotes = {
  current_resin: 45, max_resin: 200, resin_recovery_time: '74004',
  finished_task_num: 4, total_task_num: 4, is_extra_task_reward_received: true,
  remain_resin_discount_num: 1, resin_discount_num_limit: 3,
  current_expedition_num: 5, max_expedition_num: 5,
  expeditions: [
    { status: 'Ongoing', remained_time: '4904' }, { status: 'Ongoing', remained_time: '1200' },
    { status: 'Finished', remained_time: '0' }, { status: 'Finished', remained_time: '0' }, { status: 'Ongoing', remained_time: '300' },
  ],
  current_home_coin: 1050, max_home_coin: 2400, home_coin_recovery_time: '160515',
  transformer: { obtained: true, recovery_time: { Day: 6, Hour: 1, Minute: 2, Second: 3, reached: false } },
}

describe('extras from HoYoLAB (G2-14)', () => {
  it('reads boss discounts, Realm Currency, expeditions and the Transformer', () => {
    expect(syncFromNotes(fullNotes)).toMatchObject({
      bossesLeft: 1, bossesLimit: 3,
      realm: 1050, realmMax: 2400, realmFullIn: 160515,
      expeditionsOut: 5, expeditionsMax: 5, expeditionsBack: 2, expeditionsIn: 4904,
      transformerIn: 6 * 86400 + 3600 + 120 + 3,
    })
  })

  it('reads a ready Transformer as 0 and a locked one as nothing', () => {
    expect(syncFromNotes({ ...fullNotes, transformer: { obtained: true, recovery_time: { Day: 0, Hour: 0, Minute: 0, Second: 0, reached: true } } }).transformerIn).toBe(0)
    expect(syncFromNotes({ ...fullNotes, transformer: { obtained: false } }).transformerIn).toBeNull()
  })

  it('leaves out what HoYoLAB leaves out, so older notes still sync', () => {
    const s = syncFromNotes({ current_resin: 10, resin_recovery_time: '100', finished_task_num: 0, total_task_num: 4 })
    expect(s).toMatchObject({ bossesLeft: null, realm: null, realmMax: null, expeditionsOut: null, transformerIn: null })
    expect(syncFromNotes({ ...fullNotes, max_home_coin: 0, current_home_coin: 0 }).realm).toBeNull() // no teapot yet
    expect(syncFromNotes({ ...fullNotes, expeditions: [], current_expedition_num: 0 })).toMatchObject({ expeditionsOut: 0, expeditionsIn: 0 })
  })

  it('sends every value by name, with nothing for what is missing', () => {
    const body = syncBody('gcs_x', syncFromNotes(fullNotes))
    expect(body).toMatchObject({ p_key: 'gcs_x', p_resin: 45, p_commissions: true, p_bosses_left: 1, p_realm: 1050, p_expeditions_in: 4904, p_transformer_in: 522123 })
    expect(syncBody('gcs_x', syncFromNotes({ current_resin: 1 })).p_realm).toBeNull()
  })

  it('says all of it in the log line', () => {
    const line = summary(syncFromNotes(fullNotes), { commissions: 'already', bosses: 'not_done' })
    expect(line).toBe('Resin 45/200, full in 20h 33m; commissions 4/4, bonus claimed (already ticked); boss discounts left 1/3; Realm Currency 1050/2400, full in 1d 20h; expeditions 2/5 back, all in 1h 21m; Transformer in 6d 1h.')
  })
})

describe('story and exploration from HoYoLAB (G2-15)', () => {
  const progress = {
    list: [{ status: 'StatusOngoing', chapter_num: 'Chapter VII: Act VII', chapter_title: 'To a Dawn Unstained', id: 1, chapter_type: 1 }],
    is_open_archon_quest: true, is_finish_all_mainline: false, is_finish_all_interchapter: false,
  }

  it('reads the Archon Quests in progress from the notes', () => {
    expect(storyFromNotes({ archon_quest_progress: progress })).toEqual({
      quests: [{ num: 'Chapter VII: Act VII', title: 'To a Dawn Unstained', status: 'StatusOngoing' }], all_main_done: false,
    })
    expect(storyFromNotes({ archon_quest_progress: { list: [], is_open_archon_quest: true, is_finish_all_mainline: true } })).toEqual({ quests: [], all_main_done: true })
  })

  it('sends nothing when the notes have no quests, or they are not open yet', () => {
    expect(storyFromNotes({})).toBeNull()
    expect(storyFromNotes({ archon_quest_progress: { ...progress, is_open_archon_quest: false } })).toBeNull()
  })

  it('reads exploration per region as percents, leaving out the parts of regions', () => {
    expect(explorationFromIndex({
      world_explorations: [
        { id: 1, parent_id: 0, name: 'Mondstadt', exploration_percentage: 1000 },
        { id: 2, parent_id: 0, name: 'Nod-Krai', exploration_percentage: 724 },
        { id: 3, parent_id: 2, name: 'Some Island', exploration_percentage: 300 },
        { id: 4, name: 'Natlan', exploration_percentage: 'x' },
      ],
    })).toEqual({ Mondstadt: 100, 'Nod-Krai': 72.4 })
    expect(explorationFromIndex({})).toBeNull()
  })

  it('reads exploration every 3 hours', () => {
    const now = new Date('2026-12-24T12:00:00Z')
    expect(exploreDue(null, now)).toBe(true)
    expect(exploreDue('2026-12-24T10:00:00Z', now)).toBe(false)
    expect(exploreDue('2026-12-24T09:00:00Z', now)).toBe(true)
  })

  it('asks the Battle Chronicle summary for the same UID and server', () => {
    const r = indexRequest({ uid: '812345678', cookies: { ltuid_v2: '1', ltoken_v2: 't' } }, 1700000000, 'abcdef')
    expect(r.url).toBe('https://bbs-api-os.hoyolab.com/game_record/genshin/api/index?role_id=812345678&server=os_asia')
  })

  it('sends them only when there are some, and says so in the log line', () => {
    const sync = { ...syncFromNotes({ ...fullNotes, archon_quest_progress: progress }), exploration: { Mondstadt: 100 } }
    expect(syncBody('gcs_x', sync)).toMatchObject({ p_story: { all_main_done: false }, p_exploration: { Mondstadt: 100 } })
    const bare = syncBody('gcs_x', syncFromNotes({ current_resin: 1 }))
    expect('p_story' in bare || 'p_exploration' in bare).toBe(false)
    expect(summary(sync, {})).toContain('story Chapter VII: Act VII, To a Dawn Unstained; exploration of 1 region.')
  })
})
