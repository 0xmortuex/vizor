/**
 * msimode: the MSI mode viewer and switcher. Everything runs against in-memory backends: the real registry,
 * System Restore and the admin helper are never touched.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  acceptRestorePoint,
  buildRows,
  buildUndoRegFile,
  isPciInstanceId,
  kindOf,
  modeOf,
  msiKeyPath,
  offerFor,
  planFor,
  restartNeeded,
  writeFor,
  type MsiChange,
  type RawPciDevice,
  type RestorePointResult
} from '../src/shared/msimode'
import { MemoryMsiBackend, buildReadOneScript, buildReadScript, buildRestorePointScript, buildSetScript, parseReadOneOutput, parseReadOutput, parseRestorePointOutput, parseSetOutput } from '../src/main/msimode/registry'
import { MsiModeService } from '../src/main/msimode/service'
import { FIXTURE_PCI_DEVICES } from '../src/main/msimode/fixture'
import { ChangeJournal } from '../src/main/restore/journal'
import { RestoreService } from '../src/main/restore/service'
import { helperCommandSchema } from '../src/main/helper/protocol'
import { HelperHandlers } from '../src/helper/handlers'

const GPU = String.raw`PCI\VEN_10DE&DEV_2882&SUBSYS_89191043&REV_A1\4&2E6F6D9A&0&0008`
const HDA_NV = String.raw`PCI\VEN_10DE&DEV_22BE&SUBSYS_89191043&REV_A1\4&2E6F6D9A&0&0108`
const HDA_INTEL = String.raw`PCI\VEN_8086&DEV_7AD0&SUBSYS_87FB1043&REV_11\3&11583659&0&FB`
const NVME = String.raw`PCI\VEN_1E0F&DEV_002A&SUBSYS_00FB1E0F&REV_01\4&3ACCCC39&0&00E4`
const USB = String.raw`PCI\VEN_8086&DEV_7AE0&SUBSYS_86941043&REV_11\3&11583659&0&A0`
const SMBUS = String.raw`PCI\VEN_8086&DEV_7AA3&SUBSYS_86941043&REV_11\3&11583659&0&FC`
const MSG = 4294967256

function dev(p: Partial<RawPciDevice> & Pick<RawPciDevice, 'instanceId'>): RawPciDevice {
  return {
    name: 'Device',
    pnpClass: null,
    baseClass: 3,
    subClass: 0,
    interruptSupport: 3,
    messageMax: 1,
    keyExists: true,
    msiSupported: { kind: 'absent', value: null },
    messageLimit: { kind: 'absent', value: null },
    irqs: [],
    ...p
  }
}

/** The shape the read script prints (taken from a real PC, ids changed). */
const READ_OUTPUT = JSON.stringify({
  devices: [
    { instanceId: GPU, name: 'NVIDIA GeForce RTX 4060', pnpClass: 'Display', baseClass: 3, subClass: 0, interruptSupport: 3, messageMax: 1, keyExists: true, msiSupported: { kind: 'absent', value: null }, messageLimit: { kind: 'dword', value: 1 }, irqs: [16] },
    { instanceId: HDA_NV, name: 'High Definition Audio Controller', pnpClass: 'System', baseClass: 4, subClass: 3, interruptSupport: 3, messageMax: 1, keyExists: true, msiSupported: { kind: 'dword', value: 0 }, messageLimit: { kind: 'absent', value: null }, irqs: [17] },
    { instanceId: HDA_INTEL, name: 'High Definition Audio Controller', pnpClass: 'System', baseClass: 4, subClass: 3, interruptSupport: 3, messageMax: 1, keyExists: true, msiSupported: { kind: 'dword', value: 0 }, messageLimit: { kind: 'absent', value: null }, irqs: [17] },
    { instanceId: USB, name: 'USB xHCI Compliant Host Controller', pnpClass: 'USB', baseClass: 12, subClass: 3, interruptSupport: 3, messageMax: 8, keyExists: true, msiSupported: { kind: 'dword', value: 1 }, messageLimit: { kind: 'absent', value: null }, irqs: [MSG] },
    { instanceId: NVME, name: 'Standard NVM Express Controller', pnpClass: 'SCSIAdapter', baseClass: 1, subClass: 8, interruptSupport: 7, messageMax: 33, keyExists: true, msiSupported: { kind: 'dword', value: 1 }, messageLimit: { kind: 'dword', value: 2048 }, irqs: [MSG - 1, MSG - 2, MSG - 3] },
    { instanceId: SMBUS, name: 'Intel(R) SMBus', pnpClass: 'System', baseClass: 12, subClass: 5, interruptSupport: 1, messageMax: null, keyExists: false, msiSupported: { kind: 'absent', value: null }, messageLimit: { kind: 'absent', value: null }, irqs: [16] }
  ]
})

describe('reading the registry output', () => {
  it('parses the read script output and refuses anything else', () => {
    const devices = parseReadOutput(`${READ_OUTPUT}\r\n`)
    expect(devices).toHaveLength(6)
    expect(devices[0]).toMatchObject({ instanceId: GPU, keyExists: true, msiSupported: { kind: 'absent', value: null }, irqs: [16] })
    expect(() => parseReadOutput('')).toThrow(/empty/)
    expect(() => parseReadOutput('not json')).toThrow()
    expect(() => parseReadOutput(JSON.stringify({ devices: [{ ...JSON.parse(READ_OUTPUT).devices[0], extra: 1 }] }))).toThrow()
    expect(() => parseReadOutput(JSON.stringify({ devices: [{ ...JSON.parse(READ_OUTPUT).devices[0], msiSupported: { kind: 'dword', value: null } }] }))).toThrow()
  })

  it('parses one value and the helper answers', () => {
    expect(parseReadOneOutput('{"keyExists":true,"value":{"kind":"dword","value":1}}')).toEqual({ keyExists: true, value: { kind: 'dword', value: 1 } })
    expect(parseSetOutput('{"before":{"kind":"absent","value":null},"after":{"kind":"dword","value":1}}\r\n')).toEqual({ before: { kind: 'absent', value: null }, after: { kind: 'dword', value: 1 } })
    expect(() => parseSetOutput('{"before":{"kind":"absent","value":null}}')).toThrow()
    expect(parseRestorePointOutput('{"created":true,"newest":{"at":"2026-12-07T10:00:00.0000000Z","description":"x","sequence":12},"warning":""}').created).toBe(true)
    expect(parseRestorePointOutput('{"created":false,"newest":null,"warning":"A new system restore point cannot be created"}').newest).toBeNull()
  })

  it('builds the rows: kinds, modes, shared IRQs (also with devices that are not listed), offers', () => {
    const rows = buildRows(parseReadOutput(READ_OUTPUT), () => null)
    expect(rows.map((r) => r.kind)).toEqual(['gpu', 'usb', 'audio', 'audio', 'nvme'])
    const gpu = rows[0]
    expect(gpu).toMatchObject({ mode: 'line', requested: 'line', offer: 'on', recommended: true, lineIrqs: [16], sharedWith: ['Intel(R) SMBus'], messageLimit: 1, vendor: 'nvidia' })
    const audio = rows.filter((r) => r.kind === 'audio')
    expect(audio.every((r) => r.sharedWith.includes('High Definition Audio Controller') && r.lineIrqs[0] === 17)).toBe(true)
    expect(audio.every((r) => r.offer === 'on' && !r.recommended)).toBe(true) // recommended is only for NVIDIA / AMD graphics cards
    expect(rows[1]).toMatchObject({ kind: 'usb', mode: 'msi', requested: 'msi', offer: 'off', lineIrqs: [], sharedWith: [] })
    expect(rows[4]).toMatchObject({ kind: 'nvme', mode: 'message', offer: null, block: 'storage', messageLimit: 2048 })
  })
})

describe('pure rules', () => {
  it('accepts only PCI instance ids', () => {
    expect(isPciInstanceId(GPU)).toBe(true)
    expect(isPciInstanceId(GPU.toLowerCase())).toBe(true)
    expect(isPciInstanceId(String.raw`USB\VID_1038&PID_2232\8&1`)).toBe(false)
    expect(isPciInstanceId(`${GPU}'; calc; '`)).toBe(false)
    expect(isPciInstanceId(`${GPU} x`)).toBe(false)
    expect(isPciInstanceId('')).toBe(false)
  })

  it('knows the PCI classes it lists', () => {
    expect(kindOf(3, 0)).toBe('gpu')
    expect(kindOf(3, 2)).toBe('gpu')
    expect(kindOf(12, 3)).toBe('usb')
    expect(kindOf(12, 5)).toBeNull()
    expect(kindOf(2, 0)).toBe('network')
    expect(kindOf(4, 3)).toBe('audio')
    expect(kindOf(4, 1)).toBe('audio')
    expect(kindOf(1, 8)).toBe('nvme')
    expect(kindOf(1, 6)).toBeNull() // SATA: not listed
    expect(kindOf(null, null)).toBeNull()
  })

  it('reads the mode from the IRQs', () => {
    expect(modeOf([], 3)).toBe('unknown')
    expect(modeOf([16], 3)).toBe('line')
    expect(modeOf([MSG], 3)).toBe('msi')
    expect(modeOf([MSG], 5)).toBe('msix')
    expect(modeOf([MSG], 7)).toBe('message')
    expect(modeOf(Array.from({ length: 33 }, (_, i) => MSG - i), 7)).toBe('msix')
  })

  it('never offers a change the driver or the hardware does not support', () => {
    const base = dev({ instanceId: GPU })
    expect(offerFor(base, 'gpu', false)).toEqual({ offer: 'on', block: null })
    expect(offerFor({ ...base, keyExists: false }, 'gpu', false)).toEqual({ offer: null, block: 'no-driver-key' })
    expect(offerFor({ ...base, interruptSupport: 1 }, 'gpu', false)).toEqual({ offer: null, block: 'no-hw-msi' })
    expect(offerFor({ ...base, interruptSupport: null }, 'gpu', false)).toEqual({ offer: null, block: 'unknown-hw' })
    expect(offerFor({ ...base, msiSupported: { kind: 'other', value: null } }, 'gpu', false)).toEqual({ offer: null, block: 'other-type' })
    expect(offerFor({ ...base, msiSupported: { kind: 'dword', value: 1 } }, 'gpu', false)).toEqual({ offer: 'off', block: null })
    expect(offerFor({ ...base, msiSupported: { kind: 'dword', value: 1 }, interruptSupport: 4 }, 'gpu', false)).toEqual({ offer: null, block: 'no-hw-line' })
    expect(offerFor(base, 'nvme', false)).toEqual({ offer: null, block: 'storage' })
    expect(offerFor(base, 'gpu', true)).toEqual({ offer: null, block: 'in-effect' })
  })

  it('recommends switching on only for an NVIDIA or AMD card that runs line-based now', () => {
    const rec = (p: Partial<RawPciDevice>): boolean => buildRows([dev({ instanceId: GPU, irqs: [16], ...p })], () => null)[0]?.recommended ?? false
    expect(rec({})).toBe(true)
    expect(rec({ instanceId: GPU.replace('VEN_10DE', 'VEN_1002') })).toBe(true)
    expect(rec({ instanceId: GPU.replace('VEN_10DE', 'VEN_8086') })).toBe(false)
    expect(rec({ irqs: [MSG] })).toBe(false) // already MSI (e.g. waiting for a restart)
    expect(rec({ keyExists: false })).toBe(false)
  })

  it('plans exactly one value, and refuses a plan for a blocked row', () => {
    const [row] = buildRows([dev({ instanceId: GPU, irqs: [16], msiSupported: { kind: 'absent', value: null } })], () => null)
    if (!row) throw new Error('no row')
    const p = planFor(row, true, 'p1')
    expect(p).toMatchObject({ id: 'p1', enable: true, before: { kind: 'absent', value: null }, after: { kind: 'dword', value: 1 }, recommended: true, restartRequired: true, keyPath: msiKeyPath(GPU) })
    expect(() => planFor(row, false, 'p2')).toThrow(/already-msi|already-line/)
    const [blocked] = buildRows([dev({ instanceId: GPU, keyExists: false })], () => null)
    expect(() => planFor(blocked as never, true, 'p3')).toThrow(/no-driver-key/)
  })

  it('undo writes the exact original: the number, or deletes a value that did not exist', () => {
    expect(writeFor({ kind: 'dword', value: 0 })).toBe(0)
    expect(writeFor({ kind: 'dword', value: 5 })).toBe(5)
    expect(writeFor({ kind: 'absent', value: null })).toBeNull()
    expect(() => writeFor({ kind: 'other', value: null })).toThrow()
  })

  const change = (p: Partial<MsiChange>): MsiChange => ({
    id: 'c1',
    instanceId: GPU,
    name: 'NVIDIA GeForce RTX 4060',
    kind: 'gpu',
    enable: true,
    before: { kind: 'absent', value: null },
    after: { kind: 'dword', value: 1 },
    journalId: 'j1',
    appliedAt: '2026-12-07T10:00:00.000Z',
    undoneAt: null,
    state: 'applied',
    ...p
  })

  it('needs a restart after a change or an undo made since Windows started', () => {
    const boot = new Date('2026-12-07T09:00:00Z')
    expect(restartNeeded([], boot)).toBe(false)
    expect(restartNeeded([change({})], boot)).toBe(true)
    expect(restartNeeded([change({})], new Date('2026-12-07T11:00:00Z'))).toBe(false)
    expect(restartNeeded([change({ state: 'failed' })], boot)).toBe(false)
    expect(restartNeeded([change({ appliedAt: '2026-12-06T10:00:00Z', undoneAt: '2026-12-07T10:00:00Z', state: 'undone' })], boot)).toBe(true)
  })

  it('writes the undo .reg file: a delete for an absent value, a dword for a number, only changes in effect', () => {
    expect(buildUndoRegFile([change({ state: 'undone' })], 'now')).toBeNull()
    const text = buildUndoRegFile(
      [change({}), change({ id: 'c2', instanceId: HDA_NV, name: 'Audio\r\n[HKEY_LOCAL_MACHINE\\x]', before: { kind: 'dword', value: 0 }, state: 'undo-failed' }), change({ id: 'c3', instanceId: USB, state: 'failed' })],
      '2026-12-07T10:00:00Z'
    ) as string
    expect(text.startsWith('Windows Registry Editor Version 5.00\r\n')).toBe(true)
    expect(text).toContain(`[${msiKeyPath(GPU)}]\r\n"MSISupported"=-\r\n`)
    expect(text).toContain(`[${msiKeyPath(HDA_NV)}]\r\n"MSISupported"=dword:00000000\r\n`)
    expect(text).not.toContain(USB)
    expect(text).toContain('; Audio [HKEY_LOCAL_MACHINE\\x]') // a name stays inside its comment line
    expect(text.split('\r\n').filter((l) => l.startsWith('[')).length).toBe(2)
    expect(text.replace(/\r\n/g, '')).not.toContain('\n')
  })

  it('goes ahead only with a new restore point or one from the last 24 hours', () => {
    const now = new Date('2026-12-07T10:00:00Z')
    const r = (p: Partial<RestorePointResult>): RestorePointResult => ({ created: false, newest: null, warning: '', ...p })
    expect(acceptRestorePoint(r({ created: true, newest: { at: '2026-12-07T10:00:00Z', description: 'x', sequence: 3 } }), now)).toEqual({ created: true, at: '2026-12-07T10:00:00Z', description: 'x' })
    expect(acceptRestorePoint(r({ newest: { at: '2026-12-07T01:00:00Z', description: 'y', sequence: 2 } }), now).created).toBe(false)
    expect(() => acceptRestorePoint(r({ newest: { at: '2026-12-05T01:00:00Z', description: 'y', sequence: 2 }, warning: 'skipped' }), now)).toThrow(/no-restore-point: skipped/)
    expect(() => acceptRestorePoint(r({}), now)).toThrow(/no-restore-point/)
  })
})

describe('the scripts', () => {
  it('the read scripts only read', () => {
    for (const s of [buildReadScript(), buildReadOneScript(GPU)]) {
      expect(s).not.toMatch(/SetValue|DeleteValue|CreateSubKey|Checkpoint-Computer|Set-ItemProperty|Remove-Item/)
      expect(s).toContain("OpenSubKey('SYSTEM\\CurrentControlSet\\Enum\\'")
    }
  })

  it('the set script writes one value of one device, never creates the key, refuses storage, and checks MSI support for a non-zero value', () => {
    const on = buildSetScript(GPU, 1)
    expect(on).toContain(`$id = '${GPU}'`)
    expect(on).toContain('[uint32]1')
    expect(on).toContain('DEVPKEY_PciDevice_InterruptSupport')
    expect(on).toContain('storage controller')
    expect(on).not.toMatch(/CreateSubKey|New-Item/)
    const del = buildSetScript(GPU, null)
    expect(del).toContain('DeleteValue($name)')
    expect(del).not.toContain('SetValue(')
    expect(buildSetScript(GPU, 0)).not.toContain('DEVPKEY_PciDevice_InterruptSupport')
    expect(() => buildSetScript(`${GPU}'`, 1)).toThrow(/not the instance id of a PCI device/)
    expect(() => buildSetScript(GPU, -1)).toThrow(/DWORD/)
    expect(() => buildSetScript(GPU, 1.5)).toThrow(/DWORD/)
  })

  it('the restore point script uses a fixed description', () => {
    const s = buildRestorePointScript()
    expect(s).toContain("Checkpoint-Computer -Description 'Vizor: before changing the MSI mode of a device'")
    expect(s).toContain('-WarningVariable warn')
  })
})

describe('the helper commands', () => {
  const ok = (c: unknown): boolean => helperCommandSchema.safeParse(c).success

  it('take exactly a PCI id and a DWORD or null; restorePoint takes nothing', () => {
    expect(ok({ type: 'msimode.set', instanceId: GPU, value: 1 })).toBe(true)
    expect(ok({ type: 'msimode.set', instanceId: GPU, value: null })).toBe(true)
    expect(ok({ type: 'msimode.set', instanceId: GPU, value: 4294967295 })).toBe(true)
    expect(ok({ type: 'msimode.set', instanceId: GPU, value: -1 })).toBe(false)
    expect(ok({ type: 'msimode.set', instanceId: GPU, value: '1' })).toBe(false)
    expect(ok({ type: 'msimode.set', instanceId: GPU })).toBe(false)
    expect(ok({ type: 'msimode.set', instanceId: String.raw`USB\VID_1038&PID_2232\8&1`, value: 1 })).toBe(false)
    expect(ok({ type: 'msimode.set', instanceId: `${GPU}'; calc; '`, value: 1 })).toBe(false)
    expect(ok({ type: 'msimode.set', instanceId: GPU, value: 1, name: 'Other' })).toBe(false)
    expect(ok({ type: 'msimode.restorePoint' })).toBe(true)
    expect(ok({ type: 'msimode.restorePoint', description: 'x' })).toBe(false)
  })

  function handlers(run: (script: string, timeoutMs: number) => Promise<string>): HelperHandlers {
    return new HelperHandlers({ zapretDir: null, winwsSha256: null, elevated: true, emit: () => undefined, msiRun: run })
  }

  it('runs only the fixed scripts and returns what they read back', async () => {
    const scripts: string[] = []
    const h = handlers(async (s) => {
      scripts.push(s)
      return s.includes('Checkpoint-Computer') ? '{"created":true,"newest":{"at":"2026-12-07T10:00:00Z","description":"x","sequence":4},"warning":""}' : '{"before":{"kind":"absent","value":null},"after":{"kind":"dword","value":1}}'
    })
    await expect(h.handle({ type: 'msimode.set', instanceId: GPU, value: 1 })).resolves.toEqual({ before: { kind: 'absent', value: null }, after: { kind: 'dword', value: 1 } })
    await expect(h.handle({ type: 'msimode.restorePoint' })).resolves.toMatchObject({ created: true })
    expect(scripts).toEqual([buildSetScript(GPU, 1), buildRestorePointScript()])
  })

  it('checks the id again even when the schema was bypassed, and runs nothing', async () => {
    const scripts: string[] = []
    const h = handlers(async (s) => {
      scripts.push(s)
      return '{}'
    })
    for (const instanceId of [`${GPU}'; calc; '`, String.raw`USB\VID_1038&PID_2232\8&1`, '']) {
      await expect(h.handle({ type: 'msimode.set', instanceId, value: 1 })).rejects.toThrow(/not the instance id of a PCI device/)
    }
    expect(scripts).toEqual([])
  })
})

describe('the service', () => {
  let dir: string
  let journal: ChangeJournal
  let restore: RestoreService
  let seq = 0
  let now = new Date('2026-12-07T10:00:00Z')
  const boot = new Date('2026-12-07T08:00:00Z')

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-msimode-'))
    seq = 0
    now = new Date('2026-12-07T10:00:00Z')
    journal = new ChangeJournal({ filePath: path.join(dir, 'journal.json'), now: () => now, newId: () => `j${seq++}`, context: () => null, onProblem: () => undefined })
    restore = new RestoreService({ journal, now: () => now, safeMode: false, log: () => undefined })
  })
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true })
  })

  function make(backend: MemoryMsiBackend): MsiModeService {
    let n = 0
    const svc = new MsiModeService({
      filePath: path.join(dir, 'msimode.json'),
      regFilePath: path.join(dir, 'msimode-undo.reg'),
      safeMode: false,
      backend,
      recorder: journal,
      now: () => now,
      bootAt: () => boot,
      newId: () => `id${n++}`,
      log: () => undefined
    })
    restore.register(svc.owner())
    return svc
  }
  const devices = (): RawPciDevice[] => parseReadOutput(READ_OUTPUT)
  const regText = (): string => {
    const buf = fs.readFileSync(path.join(dir, 'msimode-undo.reg'))
    expect([buf[0], buf[1]]).toEqual([0xff, 0xfe]) // UTF-16 LE with a byte order mark
    return buf.subarray(2).toString('utf16le')
  }

  it('lists the devices and changes nothing by reading', async () => {
    const b = new MemoryMsiBackend(devices(), () => now)
    const s = await make(b).snapshot()
    expect(s.rows).toHaveLength(5)
    expect(s.readError).toBeNull()
    expect(s.restartRequired).toBe(false)
    expect(s.regFile.exists).toBe(false)
    expect(b.sets).toEqual([])
    expect(b.restorePoints).toBe(0)
  })

  it('a read failure is shown, not thrown', async () => {
    const b = new MemoryMsiBackend(devices(), () => now)
    b.list = () => Promise.reject(new Error('powershell timed out'))
    const s = await make(b).snapshot()
    expect(s.readError).toBe('powershell timed out')
    expect(s.rows).toEqual([])
  })

  it('switches on: restore point, journal, undo file, then the value; restart needed; undo deletes the value that did not exist', async () => {
    const b = new MemoryMsiBackend(devices(), () => now)
    const svc = make(b)
    const plan = await svc.plan(GPU, true)
    expect(plan.before).toEqual({ kind: 'absent', value: null })
    expect(b.sets).toEqual([]) // a plan changes nothing
    const r = await svc.apply(plan.id)
    expect(b.restorePoints).toBe(1)
    expect(b.sets).toEqual([{ instanceId: GPU, value: 1 }])
    expect(r.change).toMatchObject({ state: 'applied', before: { kind: 'absent', value: null }, after: { kind: 'dword', value: 1 } })
    expect(r.snapshot.restartRequired).toBe(true)
    expect(r.snapshot.lastRestorePoint).toMatchObject({ created: true })
    expect(r.snapshot.rows.find((x) => x.instanceId === GPU)).toMatchObject({ requested: 'msi', offer: null, block: 'in-effect', changeId: r.change.id })
    expect(journal.entries()[0]).toMatchObject({ source: 'msimode', status: 'persistent', before: 'not set (line-based)', after: '1 (MSI)' })
    expect(regText()).toContain(`[${msiKeyPath(GPU)}]\r\n"MSISupported"=-`)

    now = new Date('2026-12-07T10:05:00Z')
    const after = await svc.undo(r.change.id)
    expect(b.sets.at(-1)).toEqual({ instanceId: GPU, value: null })
    expect(b.devices[0]?.msiSupported).toEqual({ kind: 'absent', value: null })
    expect(after.changes[0]).toMatchObject({ state: 'undone', undoneAt: '2026-12-07T10:05:00.000Z' })
    expect(after.restartRequired).toBe(true)
    expect(after.regFile.exists).toBe(false) // nothing in effect: no undo file
    expect(journal.entries()[0]?.status).toBe('restored')
  })

  it('switching off and undoing puts back the exact number', async () => {
    const list = devices()
    const usb = list.find((d) => d.instanceId === USB) as RawPciDevice
    usb.msiSupported = { kind: 'dword', value: 5 }
    const b = new MemoryMsiBackend(list, () => now)
    const svc = make(b)
    const r = await svc.apply((await svc.plan(USB, false)).id)
    expect(b.sets).toEqual([{ instanceId: USB, value: 0 }])
    expect(regText()).toContain('"MSISupported"=dword:00000005')
    await svc.undo(r.change.id)
    expect(b.sets.at(-1)).toEqual({ instanceId: USB, value: 5 })
    expect(b.devices.find((d) => d.instanceId === USB)?.msiSupported).toEqual({ kind: 'dword', value: 5 })
  })

  it('without a restore point nothing is changed and nothing is journaled', async () => {
    const b = new MemoryMsiBackend(devices(), () => now)
    b.failRestorePoint = 'System Restore is turned off.'
    const svc = make(b)
    const plan = await svc.plan(GPU, true)
    await expect(svc.apply(plan.id)).rejects.toThrow(/did not make a restore point.*System Restore is turned off/)
    expect(b.sets).toEqual([])
    expect(journal.entries()).toEqual([])
    expect(fs.existsSync(path.join(dir, 'msimode-undo.reg'))).toBe(false)

    const b2 = new MemoryMsiBackend(devices(), () => now)
    b2.restorePointAnswer = () => ({ created: false, newest: { at: '2026-11-01T00:00:00Z', description: 'old', sequence: 1 }, warning: 'A new system restore point cannot be created because one has already been created within the past 1440 minutes.' })
    const svc2 = make(b2)
    await expect(svc2.apply((await svc2.plan(GPU, true)).id)).rejects.toThrow(/did not make a restore point/)
    expect(b2.sets).toEqual([])
  })

  it('uses a restore point from the last 24 hours when Windows makes no new one', async () => {
    const b = new MemoryMsiBackend(devices(), () => now)
    b.restorePointAnswer = () => ({ created: false, newest: { at: '2026-12-07T06:00:00Z', description: 'earlier', sequence: 7 }, warning: 'once a day' })
    const svc = make(b)
    const r = await svc.apply((await svc.plan(GPU, true)).id)
    expect(r.snapshot.lastRestorePoint).toMatchObject({ created: false, at: '2026-12-07T06:00:00Z' })
    expect(b.sets).toHaveLength(1)
  })

  it('refuses blocked devices, stale plans and a value that changed since the preview', async () => {
    const b = new MemoryMsiBackend(devices(), () => now)
    const svc = make(b)
    await expect(svc.plan(NVME, false)).rejects.toThrow(/does not change the interrupt mode of a drive/)
    await expect(svc.plan(SMBUS, true)).rejects.toThrow(/not in the list/)
    await expect(svc.plan(GPU, false)).rejects.toThrow(/already asks for line-based/)
    await expect(svc.apply('nope')).rejects.toThrow(/out of date/)
    const plan = await svc.plan(GPU, true)
    ;(b.devices[0] as RawPciDevice).msiSupported = { kind: 'dword', value: 0 }
    await expect(svc.apply(plan.id)).rejects.toThrow(/changed since the preview/)
    expect(b.sets).toEqual([])
    expect(b.restorePoints).toBe(0)
  })

  it('a failed write that changed nothing is recorded as failed and leaves no undo entry', async () => {
    const b = new MemoryMsiBackend(devices(), () => now)
    b.failSet = 'helper: the admin helper is not set up'
    const svc = make(b)
    await expect(svc.apply((await svc.plan(GPU, true)).id)).rejects.toThrow(/admin helper is not set up/)
    const s = await svc.snapshot()
    expect(s.changes[0]?.state).toBe('failed')
    expect(s.regFile.exists).toBe(false)
    expect(s.restartRequired).toBe(false)
    expect(journal.entries()[0]).toMatchObject({ status: 'failed', failedAt: 'apply' })
  })

  it('a write that did not take is reported', async () => {
    const b = new MemoryMsiBackend(devices(), () => now)
    b.lieAfterSet = true
    const svc = make(b)
    await expect(svc.apply((await svc.plan(GPU, true)).id)).rejects.toThrow(/value now reads not set/)
  })

  it('Doctor › History undoes it through the service', async () => {
    const b = new MemoryMsiBackend(devices(), () => now)
    const svc = make(b)
    await svc.apply((await svc.plan(HDA_NV, true)).id)
    const id = journal.entries()[0]?.id as string
    const res = await restore.undoMany([id])
    expect(res.restored).toBe(1)
    expect(b.devices.find((d) => d.instanceId === HDA_NV)?.msiSupported).toEqual({ kind: 'dword', value: 0 })
    expect((await svc.snapshot()).changes[0]?.state).toBe('undone')
  })

  it('a record left "applying" by a crash is settled from the registry', async () => {
    const b = new MemoryMsiBackend(devices(), () => now)
    fs.writeFileSync(
      path.join(dir, 'msimode.json'),
      JSON.stringify({
        version: 1,
        lastRestorePoint: null,
        changes: [{ id: 'c1', instanceId: GPU, name: 'GPU', kind: 'gpu', enable: true, before: { kind: 'absent', value: null }, after: { kind: 'dword', value: 1 }, journalId: 'j9', appliedAt: '2026-12-07T09:00:00Z', undoneAt: null, state: 'applying' }]
      })
    )
    const s = await make(b).snapshot()
    expect(s.changes[0]?.state).toBe('failed') // the value is still as it was
  })

  it('the safe-mode fixture lists every kind and offers the recommended GPU switch', () => {
    const rows = buildRows(FIXTURE_PCI_DEVICES, () => null)
    expect(new Set(rows.map((r) => r.kind))).toEqual(new Set(['gpu', 'usb', 'network', 'audio', 'nvme']))
    expect(rows.find((r) => r.kind === 'gpu')?.recommended).toBe(true)
    expect(rows.some((r) => r.block === 'no-driver-key')).toBe(true)
  })
})
