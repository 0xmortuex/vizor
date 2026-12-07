/**
 * nvprofile: per-game NVIDIA driver settings. The pure rules (choices, exact undo, read-back check), the
 * service against a made-up driver with the real change journal and restore layer, the helper command, and
 * the NVAPI struct sizes. Nothing here loads nvapi64.dll or writes a driver setting.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  allowedIds,
  currentChoice,
  expectedAfter,
  journalTarget,
  nvChoiceSchema,
  NV_ID,
  opsForChoice,
  opsMismatch,
  opsProblem,
  opsToRestore,
  PSTATE,
  sourceOf,
  statesText,
  VSYNC,
  type NvSettingState
} from '../src/shared/nvprofile'
import { MemoryDrs, realDrsBackend } from '../src/main/nvprofile/backend'
import { NvProfileService, type NvGame } from '../src/main/nvprofile/service'
import { APPLICATION_SIZE, APPLICATION_VER, PROFILE_SIZE, PROFILE_VER, SETTING_SIZE, SETTING_VER } from '../src/main/nvprofile/nvapi'
import { ChangeJournal } from '../src/main/restore/journal'
import { RestoreService } from '../src/main/restore/service'
import { helperCommandSchema } from '../src/main/helper/protocol'
import { HelperHandlers } from '../src/helper/handlers'

const absent = (id: number): NvSettingState => ({ id, state: { kind: 'absent', inherited: null, from: null } })

describe('the NVAPI structs', () => {
  it('match nvapi.h (MAKE_NVAPI_VERSION = sizeof | version << 16)', () => {
    expect(SETTING_SIZE).toBe(12320)
    expect(SETTING_VER).toBe(0x00013020)
    expect(APPLICATION_SIZE).toBe(20492)
    expect(APPLICATION_VER).toBe(0x0004500c)
    expect(PROFILE_SIZE).toBe(4116)
    expect(PROFILE_VER).toBe(0x00011014)
  })
})

describe('choices and operations', () => {
  it('Low latency mode is three settings, written together', () => {
    expect(opsForChoice('lowLatency', 'ultra')).toEqual([
      { op: 'set', id: NV_ID.PRERENDER_LIMIT, type: 'dword', value: 1 },
      { op: 'set', id: NV_ID.ULL_ENABLED, type: 'dword', value: 1 },
      { op: 'set', id: NV_ID.ULL_CPL_STATE, type: 'dword', value: 2 }
    ])
    expect(opsForChoice('lowLatency', 'default').map((o) => o.op)).toEqual(['delete', 'delete', 'delete'])
  })

  it('accepts only the values a setting offers', () => {
    expect(nvChoiceSchema.safeParse({ group: 'fpsCap', value: '141' }).success).toBe(true)
    expect(nvChoiceSchema.safeParse({ group: 'fpsCap', value: '1024' }).success).toBe(false)
    expect(nvChoiceSchema.safeParse({ group: 'vsync', value: '5' }).success).toBe(false)
    expect(nvChoiceSchema.safeParse({ group: 'vsync', value: String(VSYNC.OFF) }).success).toBe(true)
    expect(nvChoiceSchema.safeParse({ group: 'rbarSize', value: String(1024 ** 3) }).success).toBe(true)
    expect(() => opsForChoice('power', '2')).toThrow()
    expect(opsForChoice('rbarSize', String(4 * 1024 ** 3))).toEqual([{ op: 'set', id: NV_ID.RBAR_SIZE_LIMIT, type: 'qword', value: 4 * 1024 ** 3 }])
  })

  it('only the listed ids, in the right profile, each once', () => {
    expect(opsProblem('app', [{ op: 'set', id: NV_ID.FRL_FPS, type: 'dword', value: 60 }])).toBeNull()
    expect(opsProblem('app', [{ op: 'set', id: NV_ID.SHADER_CACHE_SIZE, type: 'dword', value: 1 }])).toMatch(/not one Vizor may change/)
    expect(opsProblem('base', [{ op: 'delete', id: NV_ID.FRL_FPS }])).toMatch(/not one Vizor may change/)
    expect(opsProblem('app', [{ op: 'delete', id: 0x12345678 }])).toMatch(/not one/)
    expect(opsProblem('app', [{ op: 'delete', id: NV_ID.FRL_FPS }, { op: 'delete', id: NV_ID.FRL_FPS }])).toMatch(/twice/)
    expect(allowedIds('base')).toEqual(new Set([NV_ID.SHADER_CACHE_SIZE]))
  })

  it('undo is exact: not set and NVIDIA values are removed again, someone else\'s value is written back', () => {
    const before: NvSettingState[] = [
      absent(NV_ID.PRERENDER_LIMIT),
      { id: NV_ID.ULL_ENABLED, state: { kind: 'predefined', value: { type: 'dword', value: 0 } } },
      { id: NV_ID.ULL_CPL_STATE, state: { kind: 'user', value: { type: 'dword', value: 1 }, predefined: null } }
    ]
    expect(opsToRestore(before)).toEqual([
      { op: 'delete', id: NV_ID.PRERENDER_LIMIT },
      { op: 'delete', id: NV_ID.ULL_ENABLED },
      { op: 'set', id: NV_ID.ULL_CPL_STATE, type: 'dword', value: 1 }
    ])
    expect(() => opsToRestore([{ id: NV_ID.RBAR_SIZE_LIMIT, state: { kind: 'user', value: { type: 'other', typeCode: 1 }, predefined: null } }])).toThrow(/cannot write back/)
  })

  it('expects a delete to bring NVIDIA\'s value back', () => {
    const before: NvSettingState[] = [{ id: NV_ID.PREFERRED_PSTATE, state: { kind: 'user', value: { type: 'dword', value: 0 }, predefined: { type: 'dword', value: 1 } } }]
    expect(expectedAfter(before, [{ op: 'delete', id: NV_ID.PREFERRED_PSTATE }])).toEqual([{ id: NV_ID.PREFERRED_PSTATE, state: { kind: 'predefined', value: { type: 'dword', value: 1 } } }])
  })

  it('checks the read-back', () => {
    const ops = opsForChoice('fpsCap', '60')
    expect(opsMismatch([{ id: NV_ID.FRL_FPS, state: { kind: 'user', value: { type: 'dword', value: 60 }, predefined: null } }], ops)).toBeNull()
    // The driver may call a value NVIDIA's own when it equals the predefined one: still as asked.
    expect(opsMismatch([{ id: NV_ID.FRL_FPS, state: { kind: 'predefined', value: { type: 'dword', value: 60 } } }], ops)).toBeNull()
    expect(opsMismatch([absent(NV_ID.FRL_FPS)], ops)).toMatch(/Frame Rate Limiter is not set/)
    expect(opsMismatch([{ id: NV_ID.FRL_FPS, state: { kind: 'user', value: { type: 'dword', value: 60 }, predefined: null } }], [{ op: 'delete', id: NV_ID.FRL_FPS }])).toMatch(/still 60 FPS/)
  })

  it('reads the current choice and where it comes from', () => {
    const ll = (pr: number, ull: number): NvSettingState[] => [
      { id: NV_ID.PRERENDER_LIMIT, state: { kind: 'user', value: { type: 'dword', value: pr }, predefined: null } },
      { id: NV_ID.ULL_ENABLED, state: { kind: 'predefined', value: { type: 'dword', value: ull } } },
      absent(NV_ID.ULL_CPL_STATE)
    ]
    expect(currentChoice('lowLatency', ll(1, 1))).toBe('ultra')
    expect(currentChoice('lowLatency', ll(1, 0))).toBe('on')
    expect(currentChoice('lowLatency', ll(0, 0))).toBe('off')
    expect(currentChoice('lowLatency', ll(3, 0))).toBe('custom')
    expect(sourceOf(ll(1, 1))).toBe('mixed')
    expect(currentChoice('fpsCap', [absent(NV_ID.FRL_FPS)])).toBe('0')
    expect(currentChoice('fpsCap', [{ id: NV_ID.FRL_FPS, state: { kind: 'absent', inherited: { type: 'dword', value: 120 }, from: 'global' } }])).toBe('120')
    expect(sourceOf([absent(NV_ID.FRL_FPS)])).toBe('default')
  })

  it('words a state the same way every time, in English', () => {
    expect(statesText([absent(NV_ID.FRL_FPS)])).toBe('not set')
    expect(statesText([{ id: NV_ID.PREFERRED_PSTATE, state: { kind: 'predefined', value: { type: 'dword', value: PSTATE.PREFER_MAX } } }])).toBe("NVIDIA's value (Prefer maximum performance)")
    expect(statesText([{ id: NV_ID.RBAR_SIZE_LIMIT, state: { kind: 'user', value: { type: 'qword', value: 1024 ** 3 }, predefined: null } }])).toBe('1 GB')
  })
})

describe('the service', () => {
  let dir: string
  let journal: ChangeJournal
  let restore: RestoreService
  let drs: MemoryDrs
  let vendors: string[]
  let games: NvGame[]
  let logs: string[]
  let svc: NvProfileService

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-nvprofile-'))
    let seq = 1
    journal = new ChangeJournal({ filePath: path.join(dir, 'journal.json'), now: () => new Date(), newId: () => `j${seq++}`, context: () => null, onProblem: () => undefined })
    restore = new RestoreService({ journal, now: () => new Date(), safeMode: false, log: () => undefined })
    drs = new MemoryDrs()
    drs.seed('cs2.exe', 'Counter-strike 2', { [NV_ID.PREFERRED_PSTATE]: { type: 'dword', value: PSTATE.PREFER_MAX } })
    vendors = ['nvidia']
    games = [
      { id: 'cs2', name: 'Counter-Strike 2', exe: 'cs2.exe' },
      { id: 'indie', name: 'Indie Game', exe: 'indie.exe' }
    ]
    logs = []
    svc = new NvProfileService({
      safeMode: false,
      gpuVendors: async () => vendors,
      games: () => games,
      backend: drs,
      recorder: journal,
      journalEntries: () => journal.entries(),
      undoEntry: (id) => restore.undoOne(id),
      log: (l) => logs.push(l)
    })
    restore.register(svc.owner())
  })
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

  it('shows nothing and changes nothing without an NVIDIA card', async () => {
    vendors = ['amd']
    const s = await svc.snapshot('cs2')
    expect(s.gpu).toBe('none')
    expect(s.groups).toEqual([])
    await expect(svc.set('cs2', { group: 'fpsCap', value: '60' })).rejects.toThrow(/no NVIDIA/)
    expect(drs.applied).toEqual([])
  })

  it('does not change anything when the graphics card cannot be told', async () => {
    const s2 = new NvProfileService({
      safeMode: false,
      gpuVendors: async () => {
        throw new Error('WMI is broken')
      },
      games: () => games,
      backend: drs,
      recorder: journal,
      journalEntries: () => journal.entries(),
      undoEntry: (id) => restore.undoOne(id),
      log: (l) => logs.push(l)
    })
    expect((await s2.snapshot('cs2')).gpuError).toBe('WMI is broken')
    await expect(s2.set('cs2', { group: 'fpsCap', value: '60' })).rejects.toThrow(/WMI is broken/)
    expect(drs.applied).toEqual([])
  })

  it('reads the profile: NVIDIA values and settings that are not set', async () => {
    const s = await svc.snapshot('cs2')
    expect(s.profile).toEqual({ name: 'Counter-strike 2', predefined: true })
    const power = s.groups.find((g) => g.group === 'power')
    expect(power?.source).toBe('nvidia')
    expect(power?.choice).toBe(String(PSTATE.PREFER_MAX))
    expect(s.groups.find((g) => g.group === 'fpsCap')?.source).toBe('default')
    expect(s.baseProfile?.name).toBe('Base Profile')
  })

  it('journals first, writes, and Undo puts "not set" back by deleting the setting', async () => {
    const s = await svc.set('cs2', { group: 'fpsCap', value: '141' })
    const fps = s.groups.find((g) => g.group === 'fpsCap')
    expect(fps?.choice).toBe('141')
    expect(fps?.source).toBe('user')
    const [e] = journal.entries()
    expect(e).toMatchObject({ source: 'nvprofile', target: journalTarget('cs2.exe', 'fpsCap'), before: 'not set', after: '141 FPS', status: 'persistent', reversible: 'yes' })
    expect(fps?.undo?.entryId).toBe(e?.id)

    const back = await svc.undo('cs2', e?.id ?? '')
    expect(back.groups.find((g) => g.group === 'fpsCap')?.source).toBe('default')
    expect(drs.applied.at(-1)?.ops).toEqual([{ op: 'delete', id: NV_ID.FRL_FPS }])
    expect(journal.find(e?.id ?? '')?.status).toBe('restored')
    expect(back.groups.find((g) => g.group === 'fpsCap')?.undo).toBeNull()
  })

  it('overrides NVIDIA\'s value only on top, and Undo brings NVIDIA\'s value back', async () => {
    await svc.set('cs2', { group: 'power', value: String(PSTATE.ADAPTIVE) })
    const [e] = journal.entries()
    expect(e?.before).toBe("NVIDIA's value (Prefer maximum performance)")
    expect(e?.after).toBe('Adaptive')
    const back = await svc.undo('cs2', e?.id ?? '')
    const power = back.groups.find((g) => g.group === 'power')
    expect(power?.states[0]?.state).toEqual({ kind: 'predefined', value: { type: 'dword', value: PSTATE.PREFER_MAX } })
  })

  it('writes back a value someone else had set', async () => {
    drs.seed('indie.exe', 'Indie', {})
    await drs.apply('indie.exe', 'app', [{ op: 'set', id: NV_ID.VSYNCMODE, type: 'dword', value: VSYNC.HALF }])
    await svc.set('indie', { group: 'vsync', value: String(VSYNC.OFF) })
    const e = journal.entries().at(-1)
    expect(e?.before).toBe('1/2 refresh rate')
    await svc.undo('indie', e?.id ?? '')
    expect(drs.applied.at(-1)?.ops).toEqual([{ op: 'set', id: NV_ID.VSYNCMODE, type: 'dword', value: VSYNC.HALF }])
  })

  it('creates a profile when the driver has none, and never deletes it', async () => {
    expect((await svc.snapshot('indie')).profile).toBeNull()
    const s = await svc.set('indie', { group: 'lowLatency', value: 'ultra' })
    expect(s.profile).toEqual({ name: 'Vizor - indie.exe', predefined: false })
    expect(s.groups.find((g) => g.group === 'lowLatency')?.choice).toBe('ultra')
    const e = journal.entries().at(-1)
    expect(e?.note).toMatch(/created the NVIDIA profile/)
    const back = await svc.undo('indie', e?.id ?? '')
    expect(back.profile).toEqual({ name: 'Vizor - indie.exe', predefined: false })
    expect(back.groups.find((g) => g.group === 'lowLatency')?.source).toBe('default')
  })

  it('the shader cache goes to the Base Profile', async () => {
    await svc.set('cs2', { group: 'shaderCache', value: '10240' })
    expect(drs.applied.at(-1)).toMatchObject({ scope: 'base' })
    expect(journal.entries().at(-1)?.target).toBe('NVIDIA Base Profile: shaderCache')
  })

  it('a choice that changes nothing writes nothing', async () => {
    await svc.set('cs2', { group: 'fpsCap', value: 'default' })
    expect(drs.applied).toEqual([])
    expect(journal.entries()).toEqual([])
  })

  it('a failed write is journalled as failed and raised', async () => {
    drs.failNext = 'NVAPI status -137'
    await expect(svc.set('cs2', { group: 'fpsCap', value: '60' })).rejects.toThrow('NVAPI status -137')
    expect(journal.entries()[0]).toMatchObject({ status: 'failed', failedAt: 'apply' })
  })

  it('a write the driver did not keep is reported, and stays undoable in History', async () => {
    drs.ignoreWrites = true
    await expect(svc.set('cs2', { group: 'fpsCap', value: '60' })).rejects.toThrow(/did not keep the change/)
    expect(journal.entries()[0]).toMatchObject({ status: 'persistent', after: 'not set' })
  })

  it('refuses a change it could not undo exactly', async () => {
    drs.seed('odd.exe', 'Odd', {})
    games.push({ id: 'odd', name: 'Odd', exe: 'odd.exe' })
    const p = drs.apps.get('odd.exe')
    p?.settings.set(NV_ID.RBAR_SIZE_LIMIT, { predefined: null, user: { type: 'other', typeCode: 1 } })
    await expect(svc.set('odd', { group: 'rbarSize', value: String(1024 ** 3) })).rejects.toThrow(/changed nothing/)
    expect(drs.applied).toEqual([])
  })

  it('History refuses to undo when the value was changed since, and the panel says why', async () => {
    await svc.set('cs2', { group: 'fpsCap', value: '60' })
    await drs.apply('cs2.exe', 'app', [{ op: 'set', id: NV_ID.FRL_FPS, type: 'dword', value: 90 }])
    const e = journal.entries()[0]
    await expect(svc.undo('cs2', e?.id ?? '')).rejects.toThrow(/90 FPS/)
  })
})

describe('the real backend and the helper command', () => {
  it('checks what the helper answers', async () => {
    const b = realDrsBackend(
      () => [],
      async () => ({ nonsense: true })
    )
    await expect(b.apply('cs2.exe', 'app', [{ op: 'delete', id: NV_ID.FRL_FPS }])).rejects.toThrow(/not understood/)
    await expect(b.apply('cs2.exe', 'app', [{ op: 'delete', id: NV_ID.SHADER_CACHE_SIZE }])).rejects.toThrow(/not one Vizor may change/)
  })

  it('the helper accepts only allowed ids and a bare .exe name', async () => {
    const ok = { type: 'nvprofile.apply', exe: 'cs2.exe', scope: 'app', ops: [{ op: 'set', id: NV_ID.FRL_FPS, type: 'dword', value: 60 }] }
    expect(helperCommandSchema.safeParse(ok).success).toBe(true)
    expect(helperCommandSchema.safeParse({ ...ok, exe: 'C:\\x\\cs2.exe' }).success).toBe(false)
    expect(helperCommandSchema.safeParse({ ...ok, ops: [{ op: 'set', id: 0x1234, type: 'dword', value: 1 }] }).success).toBe(false)
    expect(helperCommandSchema.safeParse({ ...ok, scope: 'base' }).success).toBe(false)
    expect(helperCommandSchema.safeParse({ ...ok, ops: [] }).success).toBe(false)
    expect(helperCommandSchema.safeParse({ ...ok, extra: 1 }).success).toBe(false)

    const calls: unknown[] = []
    const h = new HelperHandlers({
      nvApply: (exe: string, scope: string, ops: unknown) => {
        calls.push({ exe, scope, ops })
        return { profile: { name: 'Counter-strike 2', predefined: true }, states: [], created: false }
      }
    } as unknown as ConstructorParameters<typeof HelperHandlers>[0])
    const r = await h.handle({ type: 'nvprofile.apply', exe: 'cs2.exe', scope: 'app', ops: [{ op: 'set', id: NV_ID.FRL_FPS, type: 'dword', value: 60 }] })
    expect(r).toMatchObject({ created: false })
    expect(calls).toHaveLength(1)
    await expect(h.handle({ type: 'nvprofile.apply', exe: 'cs2.exe', scope: 'app', ops: [{ op: 'delete', id: 0x1234 }] })).rejects.toThrow(/not one Vizor may change/)
  })
})
