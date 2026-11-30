import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  cookieHeader, duration, dynamicSecret, explainRetcode, maskSecret, notesRequest, pickCookies, readEnv, serverFor, summary,
  syncFromNotes, syncDue, taskCommand, taskSettingsScript, DS_SALT,
  closedGames, encodeCommand, playedToast, runningGames, toastScript,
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
