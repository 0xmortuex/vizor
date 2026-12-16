/**
 * drift: tweaks Windows undid. Everything runs against fakes (an in-memory PC, an in-memory scheduling value)
 * and a real change journal in a temporary folder: nothing on this PC is read for a tweak or changed.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { defaultDriftFile, detectUpdate, driftFileSchema, driftHeadline, judge, likelyUpdate, trackedEntries, DRIFT_FILE } from '../src/shared/drift'
import type { JournalEntry } from '../src/shared/restore'
import { i18nFor } from '../src/shared/i18n'
import { ChangeJournal } from '../src/main/restore/journal'
import { RestoreService } from '../src/main/restore/service'
import { DriftService, type DriftApplier, type DriftDeps } from '../src/main/drift/service'
import { FakeDriftPc, seedDriftFixture } from '../src/main/drift/fake'
import { driftAppliers, type DriftFeatures } from '../src/main/drift/appliers'
import { buildText, regValue } from '../src/main/drift/os-info'
import { MemorySchedBackend } from '../src/main/schedab/registry'
import { SchedService } from '../src/main/schedab/service'
import { SCHED_TARGET } from '../src/shared/schedab'
import { setMainLanguage } from '../src/main/i18n'

const en = i18nFor('en').t

let dir: string
let journal: ChangeJournal
let seq = 0
let clock = new Date('2026-12-08T10:00:00Z')

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-drift-'))
  seq = 0
  clock = new Date('2026-12-08T10:00:00Z')
  journal = new ChangeJournal({ filePath: path.join(dir, 'journal.json'), now: () => clock, newId: () => `j${seq++}`, context: () => null, onProblem: () => undefined })
  setMainLanguage('en')
})
afterEach(() => {
  setMainLanguage('en')
  fs.rmSync(dir, { recursive: true, force: true })
})

/** One persistent change, applied, written a few days before the clock. */
function made(source: JournalEntry['source'], target: string, before: string, after: string, ref?: Record<string, unknown>): string {
  const keep = clock
  clock = new Date(keep.getTime() - 3 * 24 * 3600_000)
  const id = journal.begin({ source, what: `Changed ${target}`, target, before, after, reversible: 'yes', persistent: true, ...(ref ? { ref } : {}) })
  journal.applied(id)
  clock = keep
  return id
}

interface Harness {
  svc: DriftService
  pc: FakeDriftPc
  notices: { title: string; body: string }[]
  os: { build: string | null; bootAt: string | null }
  lang: { now: 'en' | 'tr' }
}

function harness(over: Partial<DriftDeps> = {}): Harness {
  const pc = new FakeDriftPc()
  const notices: { title: string; body: string }[] = []
  const osInfo = { build: '26100.2454' as string | null, bootAt: '2026-12-08T07:00:00.000Z' as string | null }
  const lang = { now: 'en' as 'en' | 'tr' }
  const svc = new DriftService({
    dataDir: dir,
    journal,
    read: (e) => pc.read(e),
    appliers: pc.appliers(),
    osInfo: async () => ({ ...osInfo }),
    now: () => clock,
    lang: () => lang.now,
    safeMode: true,
    notify: (title, body) => notices.push({ title, body }),
    dayText: (iso) => iso.slice(0, 10),
    log: () => undefined,
    ...over
  })
  return { svc, pc, notices, os: osInfo, lang }
}

const entry = (id: string): JournalEntry => journal.find(id) as JournalEntry

// ---- the baseline ---------------------------------------------------------------------------------------

describe('trackedEntries', () => {
  it('keeps the newest still-on persistent line per changed thing', () => {
    const a = made('startup', 'startup hkcu-run:Discord', 'on', 'off', { changeId: 'c1' })
    const b = made('dns', 'DNS of Ethernet (adapter 12)', 'automatic (DHCP)', '1.1.1.1, 1.0.0.1', { interfaceIndex: 12 })
    const c = made('dns', 'DNS of Ethernet (adapter 12)', 'automatic (DHCP)', '8.8.8.8, 8.8.4.4', { interfaceIndex: 12 })
    expect(trackedEntries(journal.entries()).map((e) => e.id)).toEqual([a, c])
    expect(trackedEntries(journal.entries()).some((e) => e.id === b)).toBe(false)
  })

  it('a change undone in Vizor is no longer tracked; one that never happened does not move the baseline', () => {
    made('startup', 'startup hkcu-run:Discord', 'on', 'off', { changeId: 'c1' })
    journal.reverted('startup', 'startup hkcu-run:Discord', { ok: true })
    expect(trackedEntries(journal.entries())).toEqual([])
    const kept = made('usbpower', 'usbpower USB\\1', 'allowed', 'not allowed', { fixId: 'f', instanceId: 'USB\\1' })
    const failed = journal.begin({ source: 'usbpower', what: 'x', target: 'usbpower USB\\1', before: 'a', after: 'b', reversible: 'yes', persistent: true })
    journal.failed(failed, 'helper not connected')
    journal.begin({ source: 'usbpower', what: 'x', target: 'usbpower USB\\1', before: 'a', after: 'c', reversible: 'yes', persistent: true }) // still pending
    expect(trackedEntries(journal.entries()).map((e) => e.id)).toEqual([kept])
  })

  it('leaves out game-time changes and one-way changes', () => {
    const g = journal.begin({ source: 'boost2', what: 'priority', target: 'priority of x', before: 'normal', after: 'belowNormal', reversible: 'yes' })
    journal.applied(g)
    const closed = journal.begin({ source: 'boost', what: 'Closed Spotify', target: 'Spotify.exe closed', before: 'running', after: 'closed', reversible: 'no', persistent: true })
    journal.applied(closed)
    expect(trackedEntries(journal.entries())).toEqual([])
  })
})

describe('judge, updates and the headline', () => {
  it('compares the value now with Vizor\'s, and never guesses', () => {
    expect(judge({ after: 'off' }, { now: 'off', problem: null }, 'en', undefined)).toEqual({ state: 'ok', cant: null })
    expect(judge({ after: 'off' }, { now: 'on', problem: null }, 'en', undefined)).toEqual({ state: 'drifted', cant: null })
    expect(judge({ after: 'off' }, { now: null, problem: 'gone' }, 'en', 'en')).toEqual({ state: 'cant', cant: 'unreadable' })
    // Seen equal in English, read now in Turkish: the words cannot be compared.
    expect(judge({ after: 'not set (Windows default)' }, { now: 'ayarlanmamış (Windows varsayılanı)', problem: null }, 'tr', 'en')).toEqual({ state: 'cant', cant: 'language' })
  })

  it('a new Windows build is an update, dated at the start of Windows after it', () => {
    expect(detectUpdate({ build: null, bootAt: null }, '26100.2605', null, clock)).toBeNull()
    expect(detectUpdate({ build: '26100.2605', bootAt: null }, '26100.2605', null, clock)).toBeNull()
    expect(detectUpdate({ build: '26100.2454', bootAt: null }, '26100.2605', '2026-12-08T07:00:00.000Z', clock)).toEqual({ build: '26100.2605', previous: '26100.2454', at: '2026-12-08T07:00:00.000Z' })
    const u = { build: 'b', previous: 'a', at: '2026-12-08T07:00:00.000Z' }
    expect(likelyUpdate(u, [{ appliedAt: '2026-12-01T00:00:00.000Z' }])).toEqual(u)
    expect(likelyUpdate(u, [{ appliedAt: '2026-12-08T09:00:00.000Z' }])).toBeNull()
    expect(driftHeadline(3, u, en, () => '8 Dec')).toBe('Windows undid 3 Vizor tweaks (probably Windows Update on 8 Dec)')
    expect(driftHeadline(1, null, en, () => '')).toBe('Windows undid 1 Vizor tweak')
  })

  it('reads the Windows build from reg.exe\'s answer', () => {
    const out = '\r\nHKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\r\n    UBR    REG_DWORD    0x27a3\r\n\r\n'
    expect(regValue(out, 'UBR')).toBe('0x27a3')
    expect(regValue(out, 'CurrentBuild')).toBeNull()
    expect(buildText('26340', '0x27a3')).toBe('26340.10147')
    expect(buildText('26340', null)).toBe('26340')
    expect(buildText(null, '0x1')).toBeNull()
  })
})

// ---- the service ---------------------------------------------------------------------------------------

describe('DriftService', () => {
  it('finds what Windows undid, tells once (naming the update), and lists what it cannot check', async () => {
    const dns = made('dns', 'DNS of Ethernet (adapter 12)', 'automatic (DHCP)', '1.1.1.1, 1.0.0.1', { interfaceIndex: 12 })
    const start = made('startup', 'startup hkcu-run:Discord', 'on', 'off', { changeId: 'c1' })
    const mixer = made('mixer', 'volume of Discord.exe', '100%', '40%', { kind: 'manual', exe: 'Discord.exe' })
    const h = harness()
    await h.svc.check('start') // the first check only remembers the build
    expect(h.notices).toEqual([])
    h.pc.undo(entry(dns), 'automatic (DHCP)')
    h.pc.undo(entry(start), 'on')
    h.os.build = '26100.2605'
    const s = await h.svc.check('update')
    expect(s.drifted.map((d) => d.entryId)).toEqual([dns, start])
    expect(s.drifted[0]?.now).toBe('automatic (DHCP)')
    expect(s.cant).toEqual([expect.objectContaining({ entryId: mixer, cant: 'noReader' })])
    expect(s.update).toEqual({ build: '26100.2605', previous: '26100.2454', at: '2026-12-08T07:00:00.000Z' })
    expect(h.notices).toHaveLength(1)
    expect(h.notices[0]?.title).toBe('Windows undid 2 Vizor tweaks (probably Windows Update on 2026-12-08)')
    expect(h.notices[0]?.body).toContain(`• ${entry(dns).what}`)
    // Checked again: still undone, but not told again.
    await h.svc.check('timer')
    expect(h.notices).toHaveLength(1)
    // Nothing was changed by checking.
    expect(journal.entries().every((e) => e.status === 'persistent')).toBe(true)
  })

  it('re-applies through the feature: a new journal line keeps the original "before" and undo record, the old one is settled', async () => {
    const start = made('startup', 'startup hkcu-run:Discord', 'on', 'off', { changeId: 'c1' })
    const h = harness()
    h.pc.undo(entry(start), 'on')
    await h.svc.check('start')
    const s = await h.svc.reapply([start])
    expect(s.lastReapply?.outcomes).toEqual([{ entryId: start, what: entry(start).what, result: 'reapplied', error: null }])
    expect(s.drifted).toEqual([])
    const lines = journal.entries().filter((e) => e.target === 'startup hkcu-run:Discord')
    expect(lines).toHaveLength(2)
    expect(lines[0]).toMatchObject({ id: start, status: 'restored' })
    expect(lines[0]?.note).toContain('Windows changed it back (to on)')
    expect(lines[1]).toMatchObject({ status: 'persistent', before: 'on', after: 'off', ref: { changeId: 'c1' }, what: `Re-applied after Windows undid it: ${entry(start).what}` })
    // The new line is the baseline now, and it reads fine.
    expect(s.ok.map((i) => i.entryId)).toEqual([lines[1]?.id])
  })

  it('a failed re-apply is reported per tweak in plain words; the old line stays and the others still go', async () => {
    const dns = made('dns', 'DNS of Ethernet (adapter 12)', 'automatic (DHCP)', '1.1.1.1, 1.0.0.1', { interfaceIndex: 12 })
    const start = made('startup', 'startup hkcu-run:Discord', 'on', 'off', { changeId: 'c1' })
    const h = harness()
    h.pc.undo(entry(dns), 'automatic (DHCP)')
    h.pc.undo(entry(start), 'on')
    h.pc.failWith(entry(dns), 'The admin helper is not connected.')
    await h.svc.check('manual')
    const s = await h.svc.reapply([dns, start])
    expect(s.lastReapply).toMatchObject({ reapplied: 1, failed: 1 })
    expect(s.lastReapply?.outcomes.find((o) => o.entryId === dns)).toMatchObject({ result: 'failed', error: 'The admin helper is not connected.' })
    expect(h.svc.fixedAt()).toEqual([s.lastReapply?.at]) // weekly: only the one that worked counts as fixed
    expect(entry(dns).status).toBe('persistent')
    const failedLine = journal.entries().find((e) => e.target === entry(dns).target && e.status === 'failed')
    expect(failedLine).toMatchObject({ failedAt: 'apply', note: 'The admin helper is not connected.' })
    expect(s.drifted.map((d) => d.entryId)).toEqual([dns])
  })

  it('a write that does not read back as Vizor\'s value is a failure, not a success', async () => {
    const start = made('startup', 'startup hkcu-run:Discord', 'on', 'off', { changeId: 'c1' })
    const pc = new FakeDriftPc()
    pc.undo(entry(start), 'on')
    const liar: DriftApplier = { source: 'startup', reapply: async () => undefined }
    const h = harness({ read: (e) => pc.read(e), appliers: [liar] })
    await h.svc.check('manual')
    const s = await h.svc.reapply([start])
    expect(s.lastReapply?.outcomes[0]).toMatchObject({ result: 'failed', error: 'It was written, but reading it back shows on instead of off.' })
  })

  it('"Re-apply automatically" re-applies by itself and says what it did', async () => {
    const start = made('startup', 'startup hkcu-run:Discord', 'on', 'off', { changeId: 'c1' })
    const h = harness()
    await h.svc.setMode('auto')
    h.pc.undo(entry(start), 'on')
    const s = await h.svc.check('timer')
    expect(s.drifted).toEqual([])
    expect(s.lastReapply).toMatchObject({ automatic: true, reapplied: 1, failed: 0 })
    expect(h.notices).toEqual([{ title: 'Vizor re-applied 1 tweak Windows had undone', body: `Re-applied: ${entry(start).what}` }])
  })

  it('"Stop tracking this one" leaves it alone until it is tracked again', async () => {
    const start = made('startup', 'startup hkcu-run:Discord', 'on', 'off', { changeId: 'c1' })
    const h = harness()
    h.pc.undo(entry(start), 'on')
    await h.svc.ignore(start)
    const s = await h.svc.check('timer')
    expect(s.drifted).toEqual([])
    expect(s.ignored.map((i) => i.entryId)).toEqual([start])
    expect(h.notices).toEqual([])
    await h.svc.unignore(start)
    expect((await h.svc.check('timer')).drifted.map((d) => d.entryId)).toEqual([start])
    expect(h.notices).toHaveLength(1)
  })

  it('a change made inside Vizor is the new baseline, not drift', async () => {
    const first = made('dns', 'DNS of Ethernet (adapter 12)', 'automatic (DHCP)', '1.1.1.1, 1.0.0.1', { interfaceIndex: 12 })
    const h = harness()
    h.pc.undo(entry(first), '8.8.8.8, 8.8.4.4')
    expect((await h.svc.check('timer')).drifted).toHaveLength(1)
    // The person picks Google DNS in Vizor: a new line with that value.
    const second = made('dns', 'DNS of Ethernet (adapter 12)', 'automatic (DHCP)', '8.8.8.8, 8.8.4.4', { interfaceIndex: 12 })
    expect(h.svc.snapshot().drifted).toEqual([]) // at once, before the next check
    const s = await h.svc.check('timer')
    expect(s.drifted).toEqual([])
    expect(s.ok.map((i) => i.entryId)).toEqual([second])
  })

  it('after a language switch the words are not compared (can\'t check), and a busy feature waits', async () => {
    const start = made('startup', 'startup hkcu-run:Discord', 'on', 'off', { changeId: 'c1' })
    const h = harness()
    await h.svc.check('start') // seen equal in English
    h.lang.now = 'tr'
    h.pc.undo(entry(start), 'kapalı')
    const s = await h.svc.check('timer')
    expect(s.cant).toEqual([expect.objectContaining({ entryId: start, cant: 'language' })])
    expect(h.notices).toEqual([])

    const busy: DriftApplier = { source: 'startup', busy: () => 'An A/B test is switching it.', reapply: async () => undefined }
    const b = harness({ appliers: [busy] })
    expect((await b.svc.check('timer')).cant).toEqual([expect.objectContaining({ cant: 'busy', detail: 'An A/B test is switching it.' })])
  })

  it('a broken drift.json is reported and refuses changes until it is moved aside', async () => {
    fs.writeFileSync(path.join(dir, DRIFT_FILE), '{ nope')
    const h = harness()
    expect(h.svc.snapshot().loadError).toBeTruthy()
    await expect(h.svc.setMode('auto')).rejects.toThrow(/drift\.json/)
    const s = await h.svc.resetBroken()
    expect(s.loadError).toBeNull()
    expect(fs.readdirSync(dir).some((f) => f.startsWith('drift.json') && f !== DRIFT_FILE)).toBe(true) // moved aside, never deleted
    expect((await h.svc.setMode('auto')).mode).toBe('auto')
    expect(driftFileSchema.parse(JSON.parse(fs.readFileSync(path.join(dir, DRIFT_FILE), 'utf8'))).mode).toBe('auto')
  })

  it('the safe-mode fixture undoes the made-up History, fails the DNS one and notices an update', async () => {
    made('dns', 'DNS of Ethernet (adapter 12)', 'automatic (DHCP)', '1.1.1.1, 1.0.0.1', { interfaceIndex: 12 })
    made('startup', 'startup hkcu-run:Discord', 'on', 'off', { changeId: 'c1' })
    const pc = new FakeDriftPc()
    const file = seedDriftFixture(pc, journal)
    expect(file).toEqual({ ...defaultDriftFile(), seen: { build: '26100.2454', bootAt: null } })
    fs.writeFileSync(path.join(dir, DRIFT_FILE), JSON.stringify(file))
    const h = harness({ read: (e) => pc.read(e), appliers: pc.appliers() })
    h.os.build = '26100.2605'
    const s = await h.svc.check('start')
    expect(s.drifted).toHaveLength(2)
    expect(s.ok.map((i) => i.source)).toEqual(['schedab'])
    expect(s.cant.map((i) => i.source)).toEqual(['mixer'])
    expect(s.cause?.build).toBe('26100.2605')
    const r = await h.svc.reapply(s.drifted.map((d) => d.entryId))
    expect(r.lastReapply).toMatchObject({ reapplied: 1, failed: 1 })
  })
})

// ---- through the real feature path ---------------------------------------------------------------------------

describe('re-applying through the feature that made the change', () => {
  it('schedab: the value is written again through its backend, History reads it and its Undo still puts back the original', async () => {
    const backend = new MemorySchedBackend({ kind: 'dword', value: 2 })
    const sched = new SchedService({ backend, recorder: journal, journalEntries: () => journal.entries(), safeMode: false, log: () => undefined })
    const restore = new RestoreService({ journal, now: () => clock, safeMode: false, log: () => undefined })
    restore.register(sched.owner())
    await sched.applyPreset('responsive')
    const unused = {} as never
    const features: DriftFeatures = { startup: unused, dns: unused, usbpower: unused, msimode: unused, schedab: sched, nvprofile: unused, boost2: unused }
    const h = harness({
      read: async (e) => {
        const w = await restore.inspect(e.id)
        return { now: w.now, problem: w.readProblem ?? null }
      },
      appliers: driftAppliers(features)
    })
    backend.state = { kind: 'dword', value: 2 } // Windows Update put the default back
    const s = await h.svc.check('update')
    expect(s.drifted).toHaveLength(1)
    const after = await h.svc.reapply([s.drifted[0]?.entryId as string])
    expect(after.lastReapply?.failed).toBe(0)
    expect(backend.state).toEqual({ kind: 'dword', value: 0x26 })
    expect(backend.sets).toEqual([0x26, 0x26])
    // The new line is the active one and its Undo puts back the value from before Vizor's first change.
    const active = sched.activeLine()
    expect(active?.status).toBe('persistent')
    expect(active?.target).toBe(SCHED_TARGET)
    await sched.undo()
    expect(backend.state).toEqual({ kind: 'dword', value: 2 })
    expect(trackedEntries(journal.entries())).toEqual([])
  })

  it('the adapters pass the journal record to the right feature method and refuse a line without one', async () => {
    const calls: string[] = []
    const features: DriftFeatures = {
      startup: { reapplyChange: async (id) => void calls.push(`startup ${id}`) },
      dns: { reapplyDns: async (i, after) => void calls.push(`dns ${i} ${after}`) },
      usbpower: { reapplyFor: async (e) => void calls.push(`usb ${e.id}`) },
      msimode: { reapplyFor: async (e) => void calls.push(`msi ${e.id}`) },
      schedab: { reapplyFor: async (e) => void calls.push(`sched ${e.id}`), busyReason: () => null },
      nvprofile: { reapplyFor: async (e) => void calls.push(`nv ${e.id}`) },
      boost2: { reapplyItem: async (seq, spec) => void calls.push(`boost2 ${seq} ${spec.kind}`) }
    }
    const a = new Map(driftAppliers(features).map((x) => [x.source, x]))
    await a.get('startup')?.reapply(entry(made('startup', 'startup x', 'on', 'off', { changeId: 'c9' })))
    await a.get('dns')?.reapply(entry(made('dns', 'DNS of x', 'automatic (DHCP)', '1.1.1.1', { interfaceIndex: 7 })))
    await a.get('boost2')?.reapply(entry(made('boost2', 'registry x', 'absent', '~ X', { seq: 3, spec: { kind: 'registry', target: 'compatLayer', valueName: 'C:\\g.exe', data: '~ DISABLEDXMAXIMIZEDWINDOWEDMODE' } })))
    expect(calls).toEqual(['startup c9', 'dns 7 1.1.1.1', 'boost2 3 registry'])
    await expect(a.get('startup')?.reapply(entry(made('startup', 'startup y', 'on', 'off')))).rejects.toThrow()
    await expect(a.get('dns')?.reapply(entry(made('dns', 'DNS of y', 'a', 'b', { interfaceIndex: 'x' })))).rejects.toThrow()
  })
})
