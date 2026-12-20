/** dashwarn: the bypass auto start for Roblox and Discord (one switch). Fake processes and a fake bypass only; nothing real is started. */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { BYPASS_AUTO_FILE, BYPASS_AUTO_PROCESSES, bypassAutoFileSchema, createDefaultBypassAutoFile, matchTarget, migrateBypassAutoV1, nextAction, type BypassAutoTick } from '../src/shared/bypass-auto'
import { BypassAutoService, type BypassControl } from '../src/main/bypass-auto/service'
import { DATA_FILE_NAMES } from '../src/main/doctor/data-files'
import type { BypassState, HelperState, ProcessInfo } from '../src/shared/types'

const UWP = 'C:\\Program Files\\WindowsApps\\ROBLOXCORPORATION.ROBLOX_2.650.0.0_x64__55nm5eh3cm0pr\\Windows10Universal.exe'

describe('matchTarget', () => {
  const noPath = (): string | null => null
  it('knows the Roblox player, launcher and bootstrappers, any case', () => {
    for (const n of ['RobloxPlayerBeta.exe', 'robloxplayerlauncher.exe', 'Bloxstrap.exe', 'FISHSTRAP.EXE', 'Voidstrap.exe', 'Corestrap.exe', 'corestrap-1.2.3.exe', 'CoreStrapLauncher.exe']) {
      expect(matchTarget(n, noPath), n).toBe('roblox')
    }
  })
  it('counts Windows10Universal.exe only inside the Roblox Store package', () => {
    expect(matchTarget('Windows10Universal.exe', () => UWP)).toBe('roblox')
    expect(matchTarget('Windows10Universal.exe', () => 'C:\\Program Files\\WindowsApps\\Microsoft.Something_1.0_x64__abc\\Windows10Universal.exe')).toBeNull()
    expect(matchTarget('Windows10Universal.exe', noPath)).toBeNull()
  })
  it('knows Discord, PTB and Canary', () => {
    for (const n of ['Discord.exe', 'DiscordPTB.exe', 'discordcanary.exe']) expect(matchTarget(n, noPath)).toBe('discord')
  })
  it('ignores other programs', () => {
    for (const n of ['chrome.exe', 'corestrap.txt', 'RobloxStudioBeta.exe', 'DiscordSetup.exe']) expect(matchTarget(n, noPath), n).toBeNull()
  })
  it('keeps the list in one constant', () => {
    expect(BYPASS_AUTO_PROCESSES.roblox.names).toContain('robloxplayerbeta.exe')
    expect(BYPASS_AUTO_PROCESSES.roblox.prefixes).toEqual(['corestrap'])
  })
})

describe('defaults', () => {
  it('on, the default profile', () => {
    expect(createDefaultBypassAutoFile()).toEqual({ version: 2, enabled: true, profileId: null })
    expect(bypassAutoFileSchema.safeParse(createDefaultBypassAutoFile()).success).toBe(true)
  })
  it('is a listed data file (backed up, shown in the Doctor)', () => {
    expect(DATA_FILE_NAMES).toContain(BYPASS_AUTO_FILE)
  })
})

describe('nextAction', () => {
  const base = (over: Partial<BypassAutoTick> = {}): BypassAutoTick => ({
    now: 10_000,
    file: createDefaultBypassAutoFile(),
    running: new Set(['roblox']),
    since: { roblox: 0 },
    bypass: { state: 'stopped', autoStartedFor: null },
    tried: false,
    goneSince: null,
    graceMs: 30_000,
    startDelayMs: 4_000,
    ...over
  })
  it('starts for Roblox after the start delay', () => {
    expect(nextAction(base())).toEqual({ kind: 'start', target: 'roblox' })
    expect(nextAction(base({ since: { roblox: 8_000 } }))).toEqual({ kind: 'none' })
  })
  it('starts for Discord too, and for the one that opened first when both are open', () => {
    expect(nextAction(base({ running: new Set(['discord']), since: { discord: 0 } }))).toEqual({ kind: 'start', target: 'discord' })
    expect(nextAction(base({ running: new Set(['roblox', 'discord']), since: { roblox: 3_000, discord: 1_000 } }))).toEqual({ kind: 'start', target: 'discord' })
  })
  it('does not start while the switch is off', () => {
    const file = { ...createDefaultBypassAutoFile(), enabled: false }
    expect(nextAction(base({ file }))).toEqual({ kind: 'none' })
    expect(nextAction(base({ file, running: new Set(['discord']), since: { discord: 0 } }))).toEqual({ kind: 'none' })
  })
  it('does not start when the bypass already runs (by hand, a game profile, outside Vizor) or was tried', () => {
    for (const state of ['running', 'starting', 'stopping', 'external'] as const) expect(nextAction(base({ bypass: { state, autoStartedFor: null } }))).toEqual({ kind: 'none' })
    expect(nextAction(base({ tried: true }))).toEqual({ kind: 'none' })
  })
  it('stops only its own bypass, after the grace period', () => {
    const ours = { state: 'running' as const, autoStartedFor: 'Roblox' }
    expect(nextAction(base({ running: new Set(), since: {}, bypass: ours, goneSince: 0, now: 29_000 }))).toEqual({ kind: 'none' })
    expect(nextAction(base({ running: new Set(), since: {}, bypass: ours, goneSince: 0, now: 30_000 }))).toEqual({ kind: 'stop' })
    expect(nextAction(base({ running: new Set(), since: {}, bypass: { state: 'running', autoStartedFor: 'Discord' }, goneSince: 0, now: 30_000 }))).toEqual({ kind: 'stop' })
    expect(nextAction(base({ running: new Set(), since: {}, bypass: { state: 'running', autoStartedFor: null }, goneSince: 0, now: 99_000 }))).toEqual({ kind: 'none' })
    expect(nextAction(base({ running: new Set(), since: {}, bypass: { state: 'running', autoStartedFor: 'RobloxPlayerBeta.exe' }, goneSince: 0, now: 99_000 }))).toEqual({ kind: 'none' })
  })
  it('started for Roblox, Discord still open keeps it on', () => {
    expect(nextAction(base({ running: new Set(['discord']), since: { discord: 0 }, bypass: { state: 'running', autoStartedFor: 'Roblox' }, goneSince: null, now: 99_000 }))).toEqual({ kind: 'none' })
  })
})

// ---- the service, with fake processes and a fake bypass ---------------------------------------

class FakeBypass implements BypassControl {
  state: BypassState = 'stopped'
  autoStartedFor: string | null = null
  calls: string[] = []
  failStart: string | null = null
  status = (): { state: BypassState; autoStartedFor: string | null } => ({ state: this.state, autoStartedFor: this.autoStartedFor })
  start = async (profileId: string, startedFor: string): Promise<void> => {
    this.calls.push(`start ${profileId} ${startedFor}`)
    if (this.failStart) throw new Error(this.failStart)
    this.state = 'running'
    this.autoStartedFor = startedFor
  }
  stop = async (): Promise<void> => {
    this.calls.push('stop')
    this.state = 'stopped'
    this.autoStartedFor = null
  }
  /** The person started it by hand. */
  manual(): void {
    this.state = 'running'
    this.autoStartedFor = null
  }
}

let dir: string
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-dashwarn-'))
})
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true })
})

function harness(over: { profiles?: string[]; zapret?: boolean; helper?: HelperState; safeMode?: boolean; paths?: Record<number, string | null> } = {}) {
  const clock = { now: 0 }
  const bypass = new FakeBypass()
  const notes: string[] = []
  const pathReads: number[][] = []
  const svc = new BypassAutoService({
    filePath: path.join(dir, BYPASS_AUTO_FILE),
    safeMode: over.safeMode ?? false,
    bypass,
    profileIds: () => over.profiles ?? ['roblox'],
    helperState: () => over.helper ?? 'connected',
    processPaths: async (pids) => {
      pathReads.push([...pids])
      return new Map(pids.map((p) => [p, over.paths?.[p] ?? null]))
    },
    zapretReady: () => over.zapret ?? true,
    atSignIn: async () => false,
    notify: (kind, title) => notes.push(`${kind}: ${title}`),
    log: () => undefined,
    now: () => clock.now,
    graceMs: 30_000,
    startDelayMs: 4_000
  })
  /** One watcher snapshot at `at` ms with these programs. */
  const snap = async (at: number, names: string[]): Promise<void> => {
    clock.now = at
    const procs: ProcessInfo[] = names.map((name, i) => ({ name, pid: 100 + i }))
    await svc.onSnapshot(procs)
  }
  return { svc, bypass, notes, snap, pathReads }
}

describe('BypassAutoService', () => {
  it('starts when Roblox opens and stops 30 s after it closed, with notifications', async () => {
    const h = harness()
    await h.snap(0, ['explorer.exe', 'RobloxPlayerBeta.exe'])
    expect(h.bypass.calls).toEqual([]) // not before the start delay
    await h.snap(4_000, ['explorer.exe', 'RobloxPlayerBeta.exe'])
    expect(h.bypass.calls).toEqual(['start roblox Roblox'])
    expect(h.notes).toEqual(['started: Bypass started because Roblox opened'])
    expect(h.svc.state().activeFor).toBe('roblox')
    await h.snap(6_000, ['explorer.exe'])
    expect(h.svc.state().stopAt).not.toBeNull()
    await h.snap(35_000, ['explorer.exe'])
    expect(h.bypass.calls).toEqual(['start roblox Roblox'])
    await h.snap(36_000, ['explorer.exe'])
    expect(h.bypass.calls).toEqual(['start roblox Roblox', 'stop'])
    expect(h.notes[1]).toBe('stopped: Bypass stopped: Roblox and Discord are closed')
  })

  it('a relaunch inside the grace period (a teleport) does not stop it', async () => {
    const h = harness()
    await h.snap(0, ['RobloxPlayerBeta.exe'])
    await h.snap(4_000, ['RobloxPlayerBeta.exe'])
    await h.snap(6_000, [])
    await h.snap(20_000, ['Bloxstrap.exe'])
    await h.snap(22_000, ['RobloxPlayerBeta.exe'])
    await h.snap(60_000, ['RobloxPlayerBeta.exe'])
    expect(h.bypass.calls).toEqual(['start roblox Roblox'])
  })

  it('never stops a bypass the person started by hand', async () => {
    const h = harness()
    h.bypass.manual()
    await h.snap(0, ['RobloxPlayerBeta.exe'])
    await h.snap(10_000, ['RobloxPlayerBeta.exe'])
    await h.snap(12_000, [])
    await h.snap(100_000, [])
    expect(h.bypass.calls).toEqual([])
  })

  it('after the person stopped it, it is not started again until Roblox reopens', async () => {
    const h = harness()
    await h.snap(0, ['RobloxPlayerBeta.exe'])
    await h.snap(4_000, ['RobloxPlayerBeta.exe'])
    await h.bypass.stop() // by hand, from the page
    await h.snap(6_000, ['RobloxPlayerBeta.exe'])
    await h.snap(60_000, ['RobloxPlayerBeta.exe'])
    expect(h.bypass.calls).toEqual(['start roblox Roblox', 'stop'])
    await h.snap(62_000, [])
    await h.snap(64_000, ['RobloxPlayerBeta.exe'])
    await h.snap(68_000, ['RobloxPlayerBeta.exe'])
    expect(h.bypass.calls).toEqual(['start roblox Roblox', 'stop', 'start roblox Roblox'])
  })

  it('Discord alone starts the same profile, named in the notification', async () => {
    const h = harness()
    await h.snap(0, ['Discord.exe'])
    await h.snap(4_000, ['Discord.exe'])
    expect(h.bypass.calls).toEqual(['start roblox Discord'])
    expect(h.notes).toEqual(['started: Bypass started because Discord opened'])
    expect(h.svc.state().running).toEqual({ roblox: false, discord: true })
  })

  it('either opens, one closes while the other stays, both close -> grace -> stop', async () => {
    const h = harness()
    await h.snap(0, ['RobloxPlayerBeta.exe'])
    await h.snap(4_000, ['RobloxPlayerBeta.exe'])
    expect(h.bypass.calls).toEqual(['start roblox Roblox'])
    await h.snap(6_000, ['RobloxPlayerBeta.exe', 'Discord.exe'])
    expect(h.svc.state().running).toEqual({ roblox: true, discord: true })
    // Roblox closes, Discord stays: no stop, however long
    await h.snap(8_000, ['Discord.exe'])
    expect(h.svc.state().stopAt).toBeNull()
    await h.snap(100_000, ['Discord.exe'])
    expect(h.bypass.calls).toEqual(['start roblox Roblox'])
    // both closed: the grace period starts, then it stops
    await h.snap(102_000, [])
    expect(h.svc.state().stopAt).not.toBeNull()
    await h.snap(131_000, [])
    expect(h.bypass.calls).toEqual(['start roblox Roblox'])
    await h.snap(132_000, [])
    expect(h.bypass.calls).toEqual(['start roblox Roblox', 'stop'])
    expect(h.notes[1]).toBe('stopped: Bypass stopped: Roblox and Discord are closed')
  })

  it('Discord reopening inside the grace period after Roblox closed keeps it on', async () => {
    const h = harness()
    await h.snap(0, ['RobloxPlayerBeta.exe'])
    await h.snap(4_000, ['RobloxPlayerBeta.exe'])
    await h.snap(6_000, [])
    await h.snap(20_000, ['Discord.exe'])
    await h.snap(80_000, ['Discord.exe'])
    expect(h.bypass.calls).toEqual(['start roblox Roblox'])
  })

  it('stopped by hand while both stay open: not started again for the other one', async () => {
    const h = harness()
    await h.snap(0, ['RobloxPlayerBeta.exe'])
    await h.snap(4_000, ['RobloxPlayerBeta.exe'])
    await h.bypass.stop()
    await h.snap(6_000, ['RobloxPlayerBeta.exe', 'Discord.exe'])
    await h.snap(20_000, ['Discord.exe'])
    expect(h.bypass.calls).toEqual(['start roblox Roblox', 'stop'])
  })

  it('switched off: nothing starts; switched on while one is open: it starts', async () => {
    const h = harness()
    h.svc.update({ enabled: false })
    await h.snap(0, ['RobloxPlayerBeta.exe', 'Discord.exe'])
    await h.snap(10_000, ['RobloxPlayerBeta.exe', 'Discord.exe'])
    expect(h.bypass.calls).toEqual([])
    h.svc.update({ enabled: true })
    await h.snap(12_000, ['RobloxPlayerBeta.exe', 'Discord.exe'])
    expect(h.bypass.calls).toEqual(['start roblox Roblox'])
    expect(JSON.parse(fs.readFileSync(path.join(dir, BYPASS_AUTO_FILE), 'utf8'))).toEqual({ version: 2, enabled: true, profileId: null })
  })

  it('a failed start is reported once per run, not retried every snapshot', async () => {
    const h = harness()
    h.bypass.failStart = 'winws refused'
    await h.snap(0, ['RobloxPlayerBeta.exe'])
    await h.snap(4_000, ['RobloxPlayerBeta.exe'])
    await h.snap(6_000, ['RobloxPlayerBeta.exe'])
    await h.snap(8_000, ['RobloxPlayerBeta.exe'])
    expect(h.bypass.calls).toEqual(['start roblox Roblox'])
    expect(h.notes).toEqual(['failed: Bypass did not start for Roblox'])
  })

  it('not set up (no default profile, no helper) or safe mode: waits quietly and starts nothing', async () => {
    for (const over of [{ profiles: ['custom'] }, { zapret: false }, { helper: 'not-installed' as const }, { safeMode: true }]) {
      const h = harness(over)
      await h.snap(0, ['RobloxPlayerBeta.exe'])
      await h.snap(10_000, ['RobloxPlayerBeta.exe'])
      expect(h.bypass.calls).toEqual([])
      expect(h.notes).toEqual([])
      expect(h.svc.state().wait).not.toBeNull()
    }
  })

  it('a chosen profile wins over the default', async () => {
    const h = harness({ profiles: ['roblox', 'custom'] })
    h.svc.update({ profileId: 'custom' })
    await h.snap(0, ['RobloxPlayerBeta.exe'])
    await h.snap(4_000, ['RobloxPlayerBeta.exe'])
    expect(h.bypass.calls).toEqual(['start custom Roblox'])
  })

  it('reads the folder of Windows10Universal.exe once per process', async () => {
    const h = harness({ paths: { 100: UWP } })
    await h.snap(0, ['Windows10Universal.exe'])
    await h.snap(2_000, ['Windows10Universal.exe'])
    await h.snap(4_000, ['Windows10Universal.exe'])
    expect(h.pathReads).toEqual([[100]])
    expect(h.bypass.calls).toEqual(['start roblox Roblox'])
  })

  it('a missing file means the defaults: on', () => {
    const h = harness()
    expect(h.svc.state().enabled).toBe(true)
    expect(fs.existsSync(path.join(dir, BYPASS_AUTO_FILE))).toBe(false)
  })

  it('a version 1 file is migrated (with a backup) and its Roblox profile kept', () => {
    const v1 = { version: 1, roblox: { enabled: false, profileId: 'custom' }, discord: { enabled: true, profileId: null } }
    fs.writeFileSync(path.join(dir, BYPASS_AUTO_FILE), JSON.stringify(v1))
    const h = harness({ profiles: ['roblox', 'custom'] })
    expect(h.svc.state()).toMatchObject({ enabled: true, profileId: 'custom', effectiveProfileId: 'custom', loadError: null })
    expect(fs.existsSync(path.join(dir, `${BYPASS_AUTO_FILE}.v1.bak`))).toBe(true)
  })
})

describe('bypass-auto.json version 1 -> 2', () => {
  const v1 = (roblox: [boolean, string | null], discord: [boolean, string | null]): unknown => ({
    version: 1,
    roblox: { enabled: roblox[0], profileId: roblox[1] },
    discord: { enabled: discord[0], profileId: discord[1] }
  })
  it('on when either was on; the Roblox profile is kept, the Discord one dropped', () => {
    expect(migrateBypassAutoV1(v1([true, null], [false, null]))).toEqual({ version: 2, enabled: true, profileId: null })
    expect(migrateBypassAutoV1(v1([false, null], [true, 'custom']))).toEqual({ version: 2, enabled: true, profileId: null })
    expect(migrateBypassAutoV1(v1([false, 'custom'], [false, null]))).toEqual({ version: 2, enabled: false, profileId: 'custom' })
  })
  it('the removed built-in Discord profile becomes the default', () => {
    expect(migrateBypassAutoV1(v1([true, 'discord'], [true, 'discord']))).toEqual({ version: 2, enabled: true, profileId: null })
  })
  it('a malformed version 1 file raises', () => {
    expect(() => migrateBypassAutoV1({ version: 1, roblox: { enabled: true } })).toThrow()
  })
})
