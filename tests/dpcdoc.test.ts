/**
 * dpcdoc: the stutter driver finder / crackle doctor. Nothing here records a real trace: the kernel events are
 * built byte by byte from Microsoft's documented layouts (EVENT_RECORD, EVENT_HEADER, the PerfInfo DPC/ISR and
 * Image_Load MOF classes), wpr.exe is a fake, and the service runs with the safe-mode recorder.
 */
import { describe, expect, it } from 'vitest'
import {
  DPC_FIXES,
  DPC_KINDS,
  DPC_CATEGORIES,
  DPC_MAX_MODULES,
  OTHER_MODULES,
  UNKNOWN_MODULE,
  analyzeDpc,
  culprits,
  driverInfo,
  dpcRawSchema,
  emptyStat,
  moduleFileName,
  recordingProgress,
  secondsLeft,
  splitDuration,
  type DpcRaw
} from '../src/shared/dpcdoc'
import {
  IMAGE_GUID,
  PERFINFO_DATA1,
  PERFINFO_GUID,
  IMAGE_DATA1,
  clockFromReservedFlags,
  decodeDpcIsr,
  decodeEventHead,
  decodeImage,
  guidAt,
  microsPerTick,
  pointerSizeOf
} from '../src/main/dpcdoc/etw'
import { DpcAggregator, MAX_PLAUSIBLE_US } from '../src/main/dpcdoc/aggregate'
import { WPR_INSTANCE, WPR_PROFILE, wprCancelArgs, wprStartArgs, wprStopArgs } from '../src/main/dpcdoc/wpr'
import { FIXTURE_CLEAN, FIXTURE_RAW } from '../src/main/dpcdoc/fixture'
import { DpcDocService, FakeDpcRecorder, helperRecorder } from '../src/main/dpcdoc/service'
import { HelperDpcDoc, SELF_STOP_MARGIN_MS, type DpcDocDeps } from '../src/helper/dpcdoc'
import { HelperHandlers } from '../src/helper/handlers'
import { MAX_LINE_BYTES, helperCommandSchema } from '../src/main/helper/protocol'
import { ExecError } from '../src/main/exec'
import { i18nFor } from '../src/shared/i18n'
import { culpritSentence, durationText, fixTexts } from '../src/renderer/src/pages/dpcdoc/dpcdoc-text'

function must<T>(v: T | null | undefined): T {
  if (v === null || v === undefined) throw new Error('expected a value')
  return v
}

// ---- building events from the documented layouts --------------------------------------------------------

function guidBytes(guid: string): Uint8Array {
  const [d1, d2, d3, d4a, d4b] = guid.split('-') as [string, string, string, string, string]
  const b = new Uint8Array(16)
  const dv = new DataView(b.buffer)
  dv.setUint32(0, parseInt(d1, 16), true)
  dv.setUint16(4, parseInt(d2, 16), true)
  dv.setUint16(6, parseInt(d3, 16), true)
  const rest = d4a + d4b
  for (let i = 0; i < 8; i++) b[8 + i] = parseInt(rest.slice(i * 2, i * 2 + 2), 16)
  return b
}

/** The first 88 bytes of an EVENT_RECORD (64-bit). */
function eventRecord(o: { guid: string; opcode: number; version?: number; timestamp: bigint; flags?: number; pid?: number; userLen: number }): Uint8Array {
  const b = new Uint8Array(112)
  const dv = new DataView(b.buffer)
  dv.setUint16(0, 80, true)
  dv.setUint16(4, o.flags ?? 0x0040, true)
  dv.setUint32(12, o.pid ?? 0, true)
  dv.setBigInt64(16, o.timestamp, true)
  b.set(guidBytes(o.guid), 24)
  b[42] = o.version ?? 2
  b[45] = o.opcode
  dv.setUint16(86, o.userLen, true)
  return b
}

function dpcPayload(initialTime: bigint, routine: bigint, ptr: 4 | 8 = 8): Uint8Array {
  const b = new Uint8Array(8 + ptr + 4)
  const dv = new DataView(b.buffer)
  dv.setBigUint64(0, initialTime, true)
  if (ptr === 8) dv.setBigUint64(8, routine, true)
  else dv.setUint32(8, Number(routine), true)
  return b
}

function imagePayload(base: bigint, size: bigint, pid: number, name: string, version = 3, ptr: 4 | 8 = 8): Uint8Array {
  const nameAt = version >= 2 ? 2 * ptr + 16 + ptr + 16 : 2 * ptr + 4
  const nameBytes = Buffer.from(`${name}\0`, 'utf16le')
  const b = new Uint8Array(nameAt + nameBytes.length)
  const dv = new DataView(b.buffer)
  const put = (o: number, v: bigint): void => (ptr === 8 ? dv.setBigUint64(o, v, true) : dv.setUint32(o, Number(v), true))
  put(0, base)
  put(ptr, size)
  dv.setUint32(2 * ptr, pid, true)
  b.set(nameBytes, nameAt)
  return b
}

const QPC = { clock: 'qpc' as const, perfFreq: 10_000_000, cpuMHz: 3600 }
const META = { cpus: 8, pointerSize: 8, eventsLost: 0, buffersLost: 0 }
const NDIS = 0xfffff80412300000n
const NETW = 0xfffff80415000000n

function feedDpc(agg: DpcAggregator, routine: bigint, startTicks: bigint, us: number, opcode = 68): void {
  const ts = startTicks + BigInt(Math.round(us * 10)) // 10 MHz: 10 ticks per µs
  const user = dpcPayload(startTicks, routine)
  agg.feed(decodeEventHead(eventRecord({ guid: PERFINFO_GUID, opcode, timestamp: ts, userLen: user.length })), () => user)
}

function feedImage(agg: DpcAggregator, base: bigint, size: bigint, name: string, ts: bigint, opcode = 3, pid = 0): void {
  const user = imagePayload(base, size, pid, name)
  agg.feed(decodeEventHead(eventRecord({ guid: IMAGE_GUID, opcode, version: 3, timestamp: ts, pid, userLen: user.length })), () => user)
}

// ---- etw.ts ---------------------------------------------------------------------------------------------

describe('dpcdoc: decoding kernel events', () => {
  it('reads the GUIDs, opcode, version, timestamp and user data length of an EVENT_RECORD', () => {
    const rec = eventRecord({ guid: PERFINFO_GUID, opcode: 68, timestamp: 123456789n, userLen: 16 })
    const h = decodeEventHead(rec)
    expect(h).toMatchObject({ provider: PERFINFO_GUID, opcode: 68, version: 2, timestamp: 123456789n, userDataLength: 16, flags: 0x40 })
    expect(guidAt(guidBytes(IMAGE_GUID), 0)).toBe(IMAGE_GUID)
    expect(new DataView(rec.buffer).getUint32(24, true)).toBe(PERFINFO_DATA1)
    expect(new DataView(guidBytes(IMAGE_GUID).buffer).getUint32(0, true)).toBe(IMAGE_DATA1)
    expect(() => decodeEventHead(new Uint8Array(40))).toThrow(/88 bytes/)
  })

  it('takes the pointer size from the header flags, else from the trace', () => {
    expect(pointerSizeOf(0x40, 4)).toBe(8)
    expect(pointerSizeOf(0x20, 8)).toBe(4)
    expect(pointerSizeOf(0, 4)).toBe(4)
    expect(pointerSizeOf(0, 8)).toBe(8)
  })

  it('decodes DPC/ISR payloads (InitialTime, Routine) for 64- and 32-bit traces', () => {
    expect(decodeDpcIsr(dpcPayload(1000n, NDIS + 0x40n), 8)).toEqual({ initialTime: 1000n, routine: NDIS + 0x40n })
    expect(decodeDpcIsr(dpcPayload(5n, 0x80a01234n, 4), 4)).toEqual({ initialTime: 5n, routine: 0x80a01234n })
    expect(() => decodeDpcIsr(new Uint8Array(10), 8)).toThrow(/16 bytes/)
  })

  it('decodes Image_Load v3, v2 and v1 with the file name', () => {
    expect(decodeImage(imagePayload(NDIS, 0x100000n, 0, '\\SystemRoot\\System32\\drivers\\ndis.sys'), 8, 3)).toEqual({
      base: NDIS,
      size: 0x100000n,
      processId: 0,
      fileName: '\\SystemRoot\\System32\\drivers\\ndis.sys'
    })
    expect(decodeImage(imagePayload(0x82000000n, 0x5000n, 0, 'x.sys', 2, 4), 4, 2).fileName).toBe('x.sys')
    expect(decodeImage(imagePayload(NDIS, 0x10n, 4, 'v1.sys', 1), 8, 1)).toMatchObject({ processId: 4, fileName: 'v1.sys' })
  })

  it('knows the three trace clocks and their tick lengths', () => {
    expect(clockFromReservedFlags(1)).toBe('qpc')
    expect(clockFromReservedFlags(2)).toBe('system')
    expect(clockFromReservedFlags(3)).toBe('cycle')
    expect(() => clockFromReservedFlags(0)).toThrow(/clock/)
    expect(microsPerTick(QPC)).toBeCloseTo(0.1)
    expect(microsPerTick({ clock: 'system', perfFreq: 0, cpuMHz: 0 })).toBe(0.1)
    expect(microsPerTick({ clock: 'cycle', perfFreq: 0, cpuMHz: 4000 })).toBeCloseTo(0.00025)
    expect(() => microsPerTick({ clock: 'qpc', perfFreq: 0, cpuMHz: 0 })).toThrow(/frequency/)
  })
})

// ---- aggregate.ts ---------------------------------------------------------------------------------------

describe('dpcdoc: summing a trace per driver', () => {
  it('places routines in drivers named by a rundown that comes after the events, and counts the limits', () => {
    const agg = new DpcAggregator(QPC, META)
    let t = 1_000_000n
    for (let i = 0; i < 100; i++) feedDpc(agg, NDIS + 0x1234n, (t += 1000n), 20)
    feedDpc(agg, NETW + 0x99n, (t += 1000n), 3200) // ThreadDPC opcode 68 by default
    feedDpc(agg, NETW + 0x99n, (t += 1000n), 700, 66)
    feedDpc(agg, NETW + 0x10n, (t += 1000n), 1500, 69)
    feedDpc(agg, NETW + 0x10n, (t += 1000n), 30, 67) // ISR
    feedDpc(agg, 0xfffff80499990000n, (t += 1000n), 80) // in no driver
    agg.tick(t + 600_000_000n) // 60 s later: some other event
    // rundown at the end (DCEnd), plus a user-mode DLL that must be ignored
    feedImage(agg, NDIS, 0x100000n, '\\SystemRoot\\System32\\drivers\\NDIS.SYS', t, 4)
    feedImage(agg, NETW, 0x400000n, '\\SystemRoot\\System32\\drivers\\Netwtw10.sys', t, 4)
    feedImage(agg, 0x7ff800000000n, 0x100000n, 'C:\\Windows\\System32\\ntdll.dll', t, 10, 1234)
    const raw = agg.finish()
    expect(dpcRawSchema.parse(raw)).toEqual(raw)
    expect(raw.images).toBe(2)
    expect(raw.dpcIsrEvents).toBe(105)
    expect(raw.seconds).toBeCloseTo(60.0105, 2)
    expect(raw.cpus).toBe(8)
    const netw = must(raw.modules.find((m) => m.file === 'netwtw10.sys'))
    expect(netw.path).toBe('\\SystemRoot\\System32\\drivers\\Netwtw10.sys')
    expect(netw.dpc).toMatchObject({ count: 3, maxUs: 3200, over500: 3, over1000: 2, over2000: 1 })
    expect(netw.dpc.totalUs).toBeCloseTo(5400)
    expect(netw.isr).toMatchObject({ count: 1, maxUs: 30 })
    const ndis = must(raw.modules.find((m) => m.file === 'ndis.sys'))
    expect(ndis.dpc).toMatchObject({ count: 100, maxUs: 20, over500: 0 })
    expect(raw.modules.find((m) => m.file === UNKNOWN_MODULE)?.dpc.count).toBe(1)
    expect(must(raw.modules[0]).file).toBe('netwtw10.sys') // worst first
  })

  it('skips durations that make no sense instead of counting them', () => {
    const agg = new DpcAggregator(QPC, META)
    const user = dpcPayload(5000n, NDIS)
    agg.feed(decodeEventHead(eventRecord({ guid: PERFINFO_GUID, opcode: 68, timestamp: 4000n, userLen: user.length })), () => user)
    feedDpc(agg, NDIS, 10n, MAX_PLAUSIBLE_US + 1)
    const raw = agg.finish()
    expect(raw.skipped).toBe(2)
    expect(raw.dpcIsrEvents).toBe(0)
    expect(raw.modules).toEqual([])
  })

  it('ignores events of other providers with DPC-like opcodes', () => {
    const agg = new DpcAggregator(QPC, META)
    const user = dpcPayload(0n, NDIS)
    agg.feed(decodeEventHead(eventRecord({ guid: IMAGE_GUID, opcode: 68, timestamp: 10n, userLen: user.length })), () => user)
    expect(agg.finish().dpcIsrEvents).toBe(0)
  })

  it('keeps the worst drivers and sums the rest into "other drivers", small enough for one pipe message', () => {
    const agg = new DpcAggregator(QPC, META)
    let t = 0n
    const n = DPC_MAX_MODULES + 30
    for (let i = 0; i < n; i++) {
      const base = 0xfffff80400000000n + BigInt(i) * 0x100000n
      feedImage(agg, base, 0x100000n, `\\SystemRoot\\System32\\drivers\\a-very-long-driver-file-name-number-${i}.sys`, 0n)
      feedDpc(agg, base + 0x10n, (t += 100n), 10 + i)
    }
    const raw = agg.finish()
    expect(raw.modules).toHaveLength(DPC_MAX_MODULES + 1)
    const other = must(raw.modules[raw.modules.length - 1])
    expect(other.file).toBe(OTHER_MODULES)
    expect(other.dpc.count).toBe(30)
    expect(must(raw.modules[0]).dpc.maxUs).toBe(10 + n - 1)
    const message = JSON.stringify({ kind: 'response', id: 1, ok: true, result: raw })
    expect(Buffer.byteLength(message)).toBeLessThan(MAX_LINE_BYTES)
  })
})

// ---- the analysis ---------------------------------------------------------------------------------------

describe('dpcdoc: the analysis', () => {
  it('names the drivers by kind, maker and category', () => {
    const cases: [string, string, string, string | null][] = [
      ['Netwtw10.sys', 'wifi', 'network', 'Intel'],
      ['ndis.sys', 'network', 'network', null],
      ['rt640x64.sys', 'ethernet', 'network', 'Realtek'],
      ['rtkvhd64.sys', 'audio', 'audio', 'Realtek'],
      ['nvlddmkm.sys', 'graphics', 'graphics', 'NVIDIA'],
      ['amdkmdag.sys', 'graphics', 'graphics', 'AMD'],
      ['HDAudBus.sys', 'audio', 'audio', null],
      ['usbaudio2.sys', 'audio', 'audio', null],
      ['nvhda64v.sys', 'audio', 'audio', 'NVIDIA'],
      ['storport.sys', 'storage', 'storage', null],
      ['stornvme.sys', 'storage', 'storage', null],
      ['Wdf01000.sys', 'framework', 'usb', null],
      ['USBXHCI.SYS', 'usb', 'usb', null],
      ['ACPI.sys', 'power', 'power', null],
      ['ntoskrnl.exe', 'system', 'system', null],
      ['wintun.sys', 'vpn', 'network', 'WireGuard'],
      ['mystery123.sys', 'other', 'other', null]
    ]
    for (const [file, kind, category, vendor] of cases) expect(driverInfo(file), file).toEqual({ kind, category, vendor })
    expect(moduleFileName('\\SystemRoot\\System32\\drivers\\NDIS.SYS')).toBe('ndis.sys')
  })

  it('blames the Wi-Fi driver for crackle and Wi-Fi plus the graphics driver for stutter in the sample trace', () => {
    const r = analyzeDpc(FIXTURE_RAW)
    expect(r.worst?.file).toBe('netwtw10.sys')
    expect(r.stutter.map((m) => m.file)).toEqual(['netwtw10.sys', 'nvlddmkm.sys'])
    expect(r.crackle.map((m) => m.file)).toEqual(['netwtw10.sys'])
    expect(culprits(r, 'audio').map((m) => m.file)).toEqual(['netwtw10.sys'])
    expect(r.worst).toMatchObject({ kind: 'wifi', category: 'network', vendor: 'Intel', maxUs: 3214, severity: 'high' })
    expect(r.modules.find((m) => m.file === 'nvlddmkm.sys')?.severity).toBe('medium')
    expect(r.modules.reduce((a, m) => a + m.sharePct, 0)).toBeCloseTo(100)
    const ndis = must(r.modules.find((m) => m.file === 'ndis.sys'))
    expect(ndis.dpc.avgUs).toBeCloseTo(12.5)
    expect(ndis.isr.avgUs).toBe(0)
    expect(r.empty).toBe(false)
    expect(r.lossy).toBe(false)
  })

  it('finds nothing on a healthy PC', () => {
    const r = analyzeDpc(FIXTURE_CLEAN)
    expect(r.stutter).toEqual([])
    expect(r.crackle).toEqual([])
    expect(r.worst?.maxUs).toBe(300)
  })

  it('counts many medium-long DPCs as stutter even when none passes 1 ms', () => {
    const raw: DpcRaw = { ...FIXTURE_CLEAN, seconds: 60, modules: [{ file: 'storport.sys', path: '', dpc: { count: 500, totalUs: 100_000, maxUs: 900, over500: 12, over1000: 0, over2000: 0 }, isr: emptyStat() }] }
    const r = analyzeDpc(raw)
    expect(r.stutter.map((m) => m.file)).toEqual(['storport.sys'])
    expect(r.crackle).toEqual([])
    // 3 a minute over 1 ms: crackle risk too
    const raw2: DpcRaw = { ...raw, modules: [{ ...must(raw.modules[0]), dpc: { ...must(raw.modules[0]).dpc, maxUs: 1400, over1000: 3 } }] }
    expect(analyzeDpc(raw2).crackle).toHaveLength(1)
  })

  it('never names "unknown" or "other drivers" as the culprit, and flags empty and lossy traces', () => {
    const raw: DpcRaw = {
      ...FIXTURE_CLEAN,
      eventsLost: 12,
      modules: [{ file: UNKNOWN_MODULE, path: '', dpc: { count: 1, totalUs: 5000, maxUs: 5000, over500: 1, over1000: 1, over2000: 1 }, isr: emptyStat() }, ...FIXTURE_CLEAN.modules]
    }
    const r = analyzeDpc(raw)
    expect(must(r.modules[0]).file).toBe(UNKNOWN_MODULE)
    expect(r.worst?.file).not.toBe(UNKNOWN_MODULE)
    expect(r.stutter).toEqual([])
    expect(r.lossy).toBe(true)
    expect(analyzeDpc({ ...FIXTURE_CLEAN, dpcIsrEvents: 0, modules: [] })).toMatchObject({ empty: true, worst: null })
  })

  it('splits durations into ms and µs and computes the countdown', () => {
    expect(splitDuration(3214)).toEqual({ value: 3.2, unit: 'ms' })
    expect(splitDuration(850.4)).toEqual({ value: 850, unit: 'us' })
    expect(secondsLeft({ phase: 'recording', endsAt: 60_000 }, 15_500)).toBe(45)
    expect(secondsLeft({ phase: 'done', endsAt: 60_000 }, 15_500)).toBe(0)
    expect(recordingProgress({ phase: 'recording', startedAt: 0, endsAt: 60_000 }, 30_000)).toBe(0.5)
    expect(recordingProgress({ phase: 'analyzing', startedAt: null, endsAt: null }, 1)).toBe(1)
  })
})

describe('dpcdoc: the sentences', () => {
  it('says which driver, by how much, and what to do, in English and Turkish', () => {
    const r = analyzeDpc(FIXTURE_RAW)
    const en = i18nFor('en')
    expect(culpritSentence(en, must(r.worst), 'stutter')).toBe('Your Wi-Fi driver (Intel, netwtw10.sys) blocks the processor for up to 3.2 ms. This causes stutter.')
    expect(culpritSentence(en, must(r.worst), 'audio')).toMatch(/crackle and pop/)
    expect(fixTexts(en, must(r.worst))[0]).toBe('Update the driver from Intel (their website, not only Windows Update).')
    expect(fixTexts(en, must(r.worst)).join(' ')).toMatch(/Ethernet cable/)
    const tr = i18nFor('tr')
    expect(culpritSentence(tr, must(r.worst), 'stutter')).toBe('Wi-Fi sürücünüz (Intel, netwtw10.sys) işlemciyi 3,2 ms süreye kadar bekletiyor. Bu takılmaya yol açar.')
    expect(durationText(en, 850)).toBe('850 µs')
    // a driver with no maker in the table gets "the device maker"
    const ndis = { ...must(r.modules.find((m) => m.file === 'storport.sys')), kind: 'audio' as const, vendor: null }
    expect(fixTexts(en, ndis)[0]).toMatch(/the device maker/)
  })

  it('has a text for every kind, category and fix in both languages', () => {
    for (const lang of ['en', 'tr'] as const) {
      const { t } = i18nFor(lang)
      const tt = t as (key: string, p?: Record<string, string>) => string
      for (const k of DPC_KINDS) expect(tt(`dpcdoc.kind.${k}`)).not.toContain('dpcdoc.')
      for (const c of DPC_CATEGORIES) expect(tt(`dpcdoc.cat.${c}`)).not.toContain('dpcdoc.')
      for (const ids of Object.values(DPC_FIXES)) for (const id of ids) expect(tt(`dpcdoc.fix.${id}`, { vendor: 'X' })).not.toContain('dpcdoc.')
    }
  })
})

// ---- wpr --------------------------------------------------------------------------------------------------

describe('dpcdoc: wpr commands and profile', () => {
  it('always names Vizor\'s own instance, as the last argument', () => {
    for (const args of [wprStartArgs('C:\\Program Files\\Vizor-helper\\dpcdoc'), wprStopArgs('C:\\x'), wprCancelArgs()]) {
      expect(args.slice(-2)).toEqual(['-instancename', WPR_INSTANCE])
    }
    expect(wprStartArgs('C:\\w')).toEqual(['-start', 'C:\\w\\vizor-dpc.wprp!VizorDpc', '-filemode', '-recordtempto', 'C:\\w', '-instancename', 'VizorDpc' + 'Doc'])
    expect(wprStopArgs('C:\\w')).toContain('-skipPdbGen')
  })

  it('records only DPC, ISR, the image rundown and process/thread, in file mode', () => {
    const keywords = [...WPR_PROFILE.matchAll(/<Keyword Value="(\w+)"\/>/g)].map((m) => m[1])
    expect(keywords).toEqual(['ProcessThread', 'Loader', 'DPC', 'Interrupt'])
    expect(WPR_PROFILE).toContain('Id="VizorDpc.Verbose.File" Name="VizorDpc"')
    expect(WPR_PROFILE).toContain('LoggingMode="File"')
  })
})

// ---- the helper ---------------------------------------------------------------------------------------------

interface FakeHelper {
  deps: DpcDocDeps
  runs: string[][]
  files: Map<string, string>
  timers: { ms: number; fn: () => void; cleared: boolean }[]
  log: string[]
  fail: Partial<Record<'start' | 'stop' | 'cancel', Error>>
  reads: string[]
}

function fakeHelper(): FakeHelper {
  const h: FakeHelper = { runs: [], files: new Map(), timers: [], log: [], fail: {}, reads: [], deps: null as unknown as DpcDocDeps }
  const dir = 'C:\\PF\\Vizor-helper\\dpcdoc'
  h.deps = {
    workDir: dir,
    wpr: 'C:\\Windows\\System32\\wpr.exe',
    run: async (file, args) => {
      h.runs.push([file, ...args])
      const verb = must(args[0]).slice(1) as 'start' | 'stop' | 'cancel'
      const err = h.fail[verb]
      if (err) throw err
      if (verb === 'start') h.files.set('wpr-temp.etl', 'x')
      if (verb === 'stop') h.files.set('vizor-dpc.etl', 'trace')
      return { stdout: '', stderr: '' }
    },
    prepareDir: async () => undefined,
    writeFile: (file, text) => void h.files.set(file.slice(dir.length + 1), text),
    list: () => [...h.files.keys()],
    remove: (file) => void h.files.delete(file.slice(dir.length + 1)),
    read: (file) => {
      h.reads.push(file)
      return FIXTURE_RAW
    },
    log: (line) => void h.log.push(line),
    setTimer: (ms, fn) => {
      const timer = { ms, fn, cleared: false }
      h.timers.push(timer)
      return () => void (timer.cleared = true)
    },
    now: () => 1000
  }
  return h
}

const wprError = (text: string): ExecError => new ExecError('wpr failed', 0xc5583001 | 0, text, '')

describe('dpcdoc: the admin helper side', () => {
  it('starts with the fixed profile, stops, reads the trace and deletes every file', async () => {
    const h = fakeHelper()
    const doc = new HelperDpcDoc(h.deps)
    h.files.set('left-over.etl', 'old')
    await expect(doc.start(60)).resolves.toEqual({ startedAt: 1000 })
    expect(h.files.get('vizor-dpc.wprp')).toBe(WPR_PROFILE)
    expect(h.files.has('left-over.etl')).toBe(false)
    expect(h.runs[0]).toEqual(['C:\\Windows\\System32\\wpr.exe', ...wprStartArgs(h.deps.workDir)])
    expect(h.timers[0]?.ms).toBe(60_000 + SELF_STOP_MARGIN_MS)
    await expect(doc.start(30)).rejects.toThrow(/already recording/)
    const raw = await doc.stop()
    expect(raw).toEqual(FIXTURE_RAW)
    expect(h.runs[1]).toEqual(['C:\\Windows\\System32\\wpr.exe', ...wprStopArgs(h.deps.workDir)])
    expect(h.reads).toEqual(['C:\\PF\\Vizor-helper\\dpcdoc\\vizor-dpc.etl'])
    expect(h.files.size).toBe(0)
    expect(h.timers[0]?.cleared).toBe(true)
    await expect(doc.stop()).rejects.toThrow(/no stutter test is recording/)
  })

  it('says what wpr said when it can not start, and leaves no files', async () => {
    const h = fakeHelper()
    h.fail.start = wprError('Error: Profiles are already running.')
    const doc = new HelperDpcDoc(h.deps)
    await expect(doc.start(60)).rejects.toThrow(/could not start the trace \(exit code 0xc5583001; it said: Error: Profiles are already running\.\)/)
    expect(h.files.size).toBe(0)
    expect(doc.active).toBe(false)
  })

  it('cancels the trace when stopping fails, and still deletes the files', async () => {
    const h = fakeHelper()
    const doc = new HelperDpcDoc(h.deps)
    await doc.start(30)
    h.fail.stop = wprError('merge failed')
    await expect(doc.stop()).rejects.toThrow(/could not stop and save the trace/)
    expect(h.runs.map((r) => r[1])).toEqual(['-start', '-stop', '-cancel'])
    expect(h.files.size).toBe(0)
  })

  it('cancels by itself when no stop arrives, and on cancel', async () => {
    const h = fakeHelper()
    const doc = new HelperDpcDoc(h.deps)
    await doc.start(30)
    must(h.timers[0]).fn()
    await new Promise((r) => setTimeout(r, 0))
    expect(h.runs.map((r) => r[1])).toEqual(['-start', '-cancel'])
    expect(doc.active).toBe(false)
    expect(h.files.size).toBe(0)
    await expect(doc.cancel()).resolves.toEqual({ cancelled: false })
    await doc.start(30)
    await expect(doc.cancel()).resolves.toEqual({ cancelled: true })
  })

  it('at helper start: cancels a trace left by an earlier run only when its files are there', async () => {
    const h = fakeHelper()
    const doc = new HelperDpcDoc(h.deps)
    await expect(doc.sweep()).resolves.toBe(false)
    expect(h.runs).toEqual([])
    h.files.set('vizor-dpc.wprp', WPR_PROFILE)
    h.fail.cancel = wprError('There are no trace profiles running.')
    await expect(doc.sweep()).resolves.toBe(true)
    expect(h.runs[0]).toEqual(['C:\\Windows\\System32\\wpr.exe', ...wprCancelArgs()])
    expect(h.files.size).toBe(0)
    expect(h.log.join('\n')).toMatch(/no trace profiles running/)
  })

  it('accepts only the three commands with a 30 or 60 second length, and routes them', async () => {
    expect(helperCommandSchema.safeParse({ type: 'dpcdoc.start', seconds: 60 }).success).toBe(true)
    expect(helperCommandSchema.safeParse({ type: 'dpcdoc.start', seconds: 45 }).success).toBe(false)
    expect(helperCommandSchema.safeParse({ type: 'dpcdoc.start', seconds: 30, profile: 'x' }).success).toBe(false)
    expect(helperCommandSchema.safeParse({ type: 'dpcdoc.stop', file: 'C:\\x.etl' }).success).toBe(false)
    expect(helperCommandSchema.safeParse({ type: 'dpcdoc.cancel' }).success).toBe(true)
    const h = fakeHelper()
    const handlers = new HelperHandlers({ zapretDir: null, winwsSha256: null, elevated: true, emit: () => undefined, dpcDoc: h.deps })
    await expect(handlers.handle({ type: 'dpcdoc.start', seconds: 30 })).resolves.toEqual({ startedAt: 1000 })
    await expect(handlers.handle({ type: 'dpcdoc.stop' })).resolves.toEqual(FIXTURE_RAW)
    await expect(handlers.handle({ type: 'dpcdoc.cancel' })).resolves.toEqual({ cancelled: false })
  })
})

// ---- the service ------------------------------------------------------------------------------------------

function service(recorder = new FakeDpcRecorder()): { svc: DpcDocService; recorder: FakeDpcRecorder; fire: () => void; logs: string[] } {
  let pending: (() => void) | null = null
  const logs: string[] = []
  const svc = new DpcDocService({
    recorder,
    safeMode: true,
    log: (l) => void logs.push(l),
    changed: () => undefined,
    words: { busy: 'busy!', startFailed: (e) => `start: ${e}`, readFailed: (e) => `read: ${e}` },
    now: () => 10_000,
    setTimer: (_ms, fn) => {
      pending = fn
      return () => void (pending = null)
    }
  })
  return {
    svc,
    recorder,
    logs,
    fire: () => {
      const fn = pending
      pending = null
      fn?.()
    }
  }
}

describe('dpcdoc: the service', () => {
  it('records, counts down, then analyzes', async () => {
    const { svc, recorder, fire } = service()
    const s = await svc.start('audio', 30)
    expect(s).toMatchObject({ phase: 'recording', focus: 'audio', seconds: 30, startedAt: 10_000, endsAt: 40_000, safeMode: true })
    await expect(svc.start('stutter', 60)).rejects.toThrow('busy!')
    fire()
    await svc.settled()
    const done = svc.snapshot()
    expect(done.phase).toBe('done')
    expect(done.report?.worst?.file).toBe('netwtw10.sys')
    expect(recorder.calls).toEqual(['start 30', 'stop'])
    expect(svc.clear().report).toBeNull()
  })

  it('keeps a start failure in plain words and raises it', async () => {
    const { svc, recorder } = service()
    recorder.failStart = 'the admin helper is not running'
    await expect(svc.start('stutter', 60)).rejects.toThrow('start: the admin helper is not running')
    expect(svc.snapshot()).toMatchObject({ phase: 'error', error: 'start: the admin helper is not running' })
  })

  it('shows a failed read as an error', async () => {
    const { svc, recorder, fire } = service()
    recorder.failStop = 'wpr merge failed'
    await svc.start('stutter', 60)
    fire()
    await svc.settled()
    expect(svc.snapshot()).toMatchObject({ phase: 'error', error: 'read: wpr merge failed', report: null })
  })

  it('cancels a recording, also on quit', async () => {
    const { svc, recorder, fire } = service()
    await svc.start('stutter', 60)
    expect((await svc.cancel()).phase).toBe('idle')
    fire() // the stop timer was cleared
    expect(recorder.calls).toEqual(['start 60', 'cancel'])
    await svc.start('stutter', 60)
    await expect(svc.shutdown()).resolves.toEqual([])
    expect(recorder.calls.at(-1)).toBe('cancel')
    await expect(svc.shutdown()).resolves.toEqual([])
  })

  it('refuses a summary from the helper it can not read', async () => {
    const rec = helperRecorder({ start: async () => ({ startedAt: 1 }), stop: async () => ({ seconds: 'x' }), cancel: async () => ({ cancelled: true }) })
    await expect(rec.stop()).rejects.toThrow(/can not read/)
    const ok = helperRecorder({ start: async () => ({}), stop: async () => FIXTURE_RAW, cancel: async () => ({}) })
    await expect(ok.stop()).resolves.toEqual(FIXTURE_RAW)
  })
})
