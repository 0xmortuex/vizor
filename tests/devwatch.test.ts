/**
 * Audio device watcher (devwatch): reading the Windows device log, counting drops per device and day,
 * the threshold, the admin helper's usbpower.set command (it must refuse anything but a USB device
 * instance id), and the one-click fix with its journal entry and undo. Everything runs on fakes: no
 * event log, WMI or helper of this PC is touched.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  applyRemovals,
  buildRows,
  DROP_THRESHOLD,
  emptyDevWatchFile,
  isOverThreshold,
  isUsbInstanceId,
  localDayKey,
  trimFile,
  vidPidOf,
  type PnpRemoval
} from '../src/shared/devwatch'
import { parseRemovalEvents, removalQuery, wevtutilArgs, PNP_CHANNEL } from '../src/main/devwatch/events'
import { classifierFrom, parseMediaOutput } from '../src/main/devwatch/media'
import {
  buildUsbPowerInspectScript,
  buildUsbPowerReadScript,
  buildUsbPowerSetScript,
  FakeUsbPowerBackend,
  parseInspectOutput,
  parseReadOutput,
  parseUsbPowerSetOutput
} from '../src/main/devwatch/usb-power'
import { DevWatchService } from '../src/main/devwatch/service'
import { helperCommandSchema } from '../src/main/helper/protocol'
import { HelperHandlers } from '../src/helper/handlers'
import { ChangeJournal } from '../src/main/restore/journal'
import { RestoreService } from '../src/main/restore/service'
import { fixtureRemovals } from '../src/main/devwatch/fixture'

const ARCTIS = 'USB\\VID_1038&PID_2232\\5&2CF64626&0&14'
const ARCTIS_MI3 = 'USB\\VID_1038&PID_2232&MI_03\\6&F0F8DE2&0&0003'
const ARCTIS_MI4 = 'USB\\VID_1038&PID_2232&MI_04\\6&F0F8DE2&0&0004'
const HUB = 'USB\\ROOT_HUB30\\4&6970116&0&0'
const MOUSE = 'USB\\VID_093A&PID_522C\\PIXART_8K_DONGLE'
const MEDIA = [{ id: 'USB\\VID_1038&PID_2232&MI_00\\6&F0F8DE2&0&0000', name: 'SteelSeries Arctis Nova 5' }]

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true })
})
function tmp(): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-devwatch-'))
  dirs.push(d)
  return d
}

/** Local noon of a day offset from 2026-12-06, so the local day does not depend on the test machine's time zone. */
const localAt = (dayOffset: number, hour: number, minute = 0): string => new Date(2026, 11, 6 + dayOffset, hour, minute).toISOString()
const NOW = new Date(2026, 11, 6, 22, 0)

function removal(at: string, recordId: number, instanceId = ARCTIS, eventId: 1010 | 1011 = 1010): PnpRemoval {
  return { at, recordId, eventId, instanceId, count: 5 }
}

describe('USB instance ids (what the helper accepts)', () => {
  it('accepts devices, interfaces and hubs', () => {
    for (const id of [ARCTIS, ARCTIS_MI3, HUB, MOUSE, 'usb\\vid_1038&pid_2232\\5&2cf64626&0&14', 'USB\\ROOT_HUB\\4&1&0', 'USB\\VID_0781&PID_5581\\0101D5EB44C31A78']) {
      expect(isUsbInstanceId(id), id).toBe(true)
    }
  })

  it('refuses anything else', () => {
    const bad = [
      '',
      'USB\\VID_1038&PID_2232',
      'PCI\\VEN_8086&DEV_7ABC&SUBSYS_86941043&REV_11\\3&11583659&0&E4',
      'HID\\VID_1038&PID_2232&MI_03\\7&1&0&0000',
      'SWD\\MMDEVAPI\\{0.0.0.00000000}',
      "USB\\VID_1038&PID_2232\\5&2CF'; Remove-Item C:\\ -Recurse; '",
      'USB\\VID_1038&PID_2232\\5 2CF64626',
      'USB\\VID_1038&PID_2232\\*',
      'USB\\VID_1038&PID_2232\\5&2CF64626\\..\\..\\x',
      'USB\\VID_1038&PID_2232\\5&2CF"64626',
      'USB\\VID_1038&PID_2232\\$(calc)',
      'USB\\VID_1038&PID_2232\\a`b',
      'USB\\VID_103&PID_2232\\5&2',
      `USB\\VID_1038&PID_2232\\${'A'.repeat(190)}`,
      'USB\\VID_1038&PID_2232\\5&2CF64626&0&14\n'
    ]
    for (const id of bad) expect(isUsbInstanceId(id), JSON.stringify(id)).toBe(false)
    expect(isUsbInstanceId(42)).toBe(false)
    expect(isUsbInstanceId(null)).toBe(false)
  })

  it('finds the vendor and product of a device and of its interfaces', () => {
    expect(vidPidOf(ARCTIS)).toBe('USB\\VID_1038&PID_2232')
    expect(vidPidOf(ARCTIS_MI3.toLowerCase())).toBe('USB\\VID_1038&PID_2232')
    expect(vidPidOf(HUB)).toBeNull()
  })
})

describe('the helper command usbpower.set', () => {
  const ok = (c: unknown): boolean => helperCommandSchema.safeParse(c).success

  it('takes exactly a USB instance id and a boolean', () => {
    expect(ok({ type: 'usbpower.set', instanceId: ARCTIS, allowPowerOff: false })).toBe(true)
    expect(ok({ type: 'usbpower.set', instanceId: HUB, allowPowerOff: true })).toBe(true)
    expect(ok({ type: 'usbpower.set', instanceId: 'PCI\\VEN_8086&DEV_7ABC\\3&1', allowPowerOff: false })).toBe(false)
    expect(ok({ type: 'usbpower.set', instanceId: "USB\\VID_1038&PID_2232\\x'; calc; '", allowPowerOff: false })).toBe(false)
    expect(ok({ type: 'usbpower.set', instanceId: ARCTIS, allowPowerOff: 'false' })).toBe(false)
    expect(ok({ type: 'usbpower.set', instanceId: ARCTIS })).toBe(false)
    expect(ok({ type: 'usbpower.set', instanceId: ARCTIS, allowPowerOff: false, value: 'Enable' })).toBe(false)
    expect(ok({ type: 'usbpower.set', instanceId: ARCTIS, allowPowerOff: false, script: 'calc' })).toBe(false)
  })

  function handlers(run: (script: string) => Promise<string>): HelperHandlers {
    return new HelperHandlers({ zapretDir: null, zapretPin: null, elevated: true, emit: () => undefined, usbPowerRun: run })
  }

  it('runs only the fixed script for that id and returns what it read back', async () => {
    const scripts: string[] = []
    const h = handlers(async (s) => {
      scripts.push(s)
      return '{"before":true,"after":false}\r\n'
    })
    await expect(h.handle({ type: 'usbpower.set', instanceId: ARCTIS_MI3, allowPowerOff: false })).resolves.toEqual({ before: true, after: false })
    expect(scripts).toEqual([buildUsbPowerSetScript(ARCTIS_MI3, false)])
    expect(scripts[0]).toContain(`$id = '${ARCTIS_MI3}'`)
    expect(scripts[0]).toContain('$allow = $false')
    expect(scripts[0]).toContain('MSPower_DeviceEnable')
  })

  it('checks the id again even when the schema was bypassed, and runs nothing', async () => {
    const scripts: string[] = []
    const h = handlers(async (s) => {
      scripts.push(s)
      return '{"before":true,"after":false}'
    })
    for (const instanceId of ["USB\\VID_1038&PID_2232\\x'; calc; '", 'PCI\\VEN_8086&DEV_7ABC\\3&1', '']) {
      await expect(h.handle({ type: 'usbpower.set', instanceId, allowPowerOff: false })).rejects.toThrow(/not the instance id of a USB device/)
    }
    expect(scripts).toEqual([])
  })

  it('refuses an answer that is not the expected shape', async () => {
    const h = handlers(async () => '{"before":true,"after":false,"extra":1}')
    await expect(h.handle({ type: 'usbpower.set', instanceId: ARCTIS, allowPowerOff: false })).rejects.toThrow()
    expect(() => parseUsbPowerSetOutput('not json')).toThrow()
  })

  it('every script builder refuses a bad id', () => {
    const bad = "USB\\VID_1038&PID_2232\\x'; calc; '"
    expect(() => buildUsbPowerSetScript(bad, false)).toThrow(/refused/)
    expect(() => buildUsbPowerReadScript(bad)).toThrow(/refused/)
    expect(() => buildUsbPowerInspectScript(bad)).toThrow(/refused/)
  })

  it('the set script changes nothing when the device is gone or has no setting, and only touches Enable', () => {
    const s = buildUsbPowerSetScript(ARCTIS, true)
    expect(s).toContain('$allow = $true')
    expect(s).toMatch(/if \(\$dev\.Count -ne 1\) \{ throw/)
    expect(s).toMatch(/if \(\$m\.Count -ne 1\) \{ throw/)
    expect(s.match(/Set-CimInstance/g)).toHaveLength(1)
    expect(s).toContain('-Property @{ Enable = $allow }')
  })
})

describe('reading the Windows device log', () => {
  const xml = [
    "<Event xmlns='http://schemas.microsoft.com/win/2004/08/events/event'><System><Provider Name='Microsoft-Windows-Kernel-PnP'/><EventID>1010</EventID><TimeCreated SystemTime='2026-12-06T11:59:16.4728355Z'/><EventRecordID>454</EventRecordID></System><EventData><Data Name='DeviceInstanceId'>USB\\VID_1038&amp;PID_2232\\5&amp;2cf64626&amp;0&amp;14</Data><Data Name='DeviceCount'>5</Data></EventData></Event>",
    "<Event xmlns='http://schemas.microsoft.com/win/2004/08/events/event'><System><EventID>1080</EventID><TimeCreated SystemTime='2026-12-06T12:00:00.0000000Z'/><EventRecordID>455</EventRecordID></System><EventData><Data Name='DriverName'>x</Data></EventData></Event>",
    "<Event xmlns='http://schemas.microsoft.com/win/2004/08/events/event'><System><EventID>1011</EventID><TimeCreated SystemTime='2026-12-06T12:01:00.1234567Z'/><EventRecordID>456</EventRecordID></System><EventData><Data Name='DeviceInstanceId'>USB\\VID_0000&amp;PID_0003\\5&amp;2cf64626&amp;0&amp;7</Data><Data Name='DeviceCount'>1</Data></EventData></Event>"
  ].join('')

  it('parses removals and skips other events', () => {
    expect(parseRemovalEvents(xml)).toEqual([
      { at: '2026-12-06T11:59:16.472Z', recordId: 454, eventId: 1010, instanceId: 'USB\\VID_1038&PID_2232\\5&2cf64626&0&14', count: 5 },
      { at: '2026-12-06T12:01:00.123Z', recordId: 456, eventId: 1011, instanceId: 'USB\\VID_0000&PID_0003\\5&2cf64626&0&7', count: 1 }
    ])
    expect(parseRemovalEvents('')).toEqual([])
  })

  it('raises when a watched event lacks its fields (a format change is noticed, not ignored)', () => {
    expect(() => parseRemovalEvents("<Event><System><EventID>1010</EventID></System></Event>")).toThrow(/no time/)
  })

  it('queries the right channel from a time', () => {
    expect(removalQuery('2026-12-06T11:00:00.000Z')).toBe("*[System[(EventID=1010 or EventID=1011) and TimeCreated[@SystemTime>='2026-12-06T11:00:00.000Z']]]")
    expect(wevtutilArgs('2026-12-06T11:00:00.000Z')).toEqual(['qe', PNP_CHANNEL, `/q:${removalQuery('2026-12-06T11:00:00.000Z')}`, '/f:xml'])
    expect(() => removalQuery('yesterday')).toThrow()
  })

  it('sorts audio devices from the sound parts Windows lists', () => {
    const media = parseMediaOutput(JSON.stringify(MEDIA))
    const classify = classifierFrom(media)
    expect(classify(ARCTIS)).toEqual({ audio: true, name: 'SteelSeries Arctis Nova 5' })
    expect(classify(ARCTIS.toLowerCase())).toEqual({ audio: true, name: 'SteelSeries Arctis Nova 5' })
    expect(classify(MOUSE)).toEqual({ audio: false, name: null })
    expect(parseMediaOutput('')).toEqual([])
  })
})

describe('counting drops per device and day', () => {
  const classify = classifierFrom(MEDIA)

  it('counts audio devices per local day and keeps other USB devices only as raw events', () => {
    const { file, counted } = applyRemovals(
      emptyDevWatchFile(),
      [removal(localAt(0, 9), 10), removal(localAt(0, 10), 11, MOUSE), removal(localAt(0, 11), 12), removal(localAt(-1, 20), 5), removal(localAt(0, 12), 13, 'PCI\\VEN_8086\\1')],
      classify,
      NOW
    )
    expect(counted).toBe(3)
    const dev = file.devices[ARCTIS]
    expect(dev?.days).toEqual({ [localDayKey(new Date(localAt(-1, 20)))]: 1, [localDayKey(NOW)]: 2 })
    expect(dev?.name).toBe('SteelSeries Arctis Nova 5')
    expect(file.devices[MOUSE]).toBeUndefined()
    expect(file.events.map((e) => [e.instanceId, e.audio])).toEqual([
      [ARCTIS, true],
      [ARCTIS, true],
      [MOUSE, false],
      [ARCTIS, true]
    ])
    expect(file.bookmark).toEqual({ at: localAt(0, 12), recordId: 13 })
  })

  it('never counts the same event twice (the bookmark)', () => {
    const batch = [removal(localAt(0, 9), 10), removal(localAt(0, 11), 12)]
    const first = applyRemovals(emptyDevWatchFile(), batch, classify, NOW).file
    const again = applyRemovals(first, [...batch, removal(localAt(0, 11), 13), removal(localAt(0, 12), 14)], classify, NOW)
    expect(again.counted).toBe(2)
    expect(again.file.devices[ARCTIS]?.days[localDayKey(NOW)]).toBe(4)
    expect(applyRemovals(again.file, batch, classify, NOW).counted).toBe(0)
  })

  it('a notice needs MORE than the threshold in one day', () => {
    expect(DROP_THRESHOLD).toBe(2)
    expect(isOverThreshold(2)).toBe(false)
    expect(isOverThreshold(3)).toBe(true)
    const two = applyRemovals(emptyDevWatchFile(), [removal(localAt(0, 9), 1), removal(localAt(0, 10), 2), removal(localAt(-1, 10), 3)], classify, NOW).file
    expect(buildRows(two, NOW)[0]).toMatchObject({ today: 2, total: 3, over: false })
    const three = applyRemovals(two, [removal(localAt(0, 11), 4)], classify, NOW).file
    const row = buildRows(three, NOW)[0]
    expect(row).toMatchObject({ today: 3, total: 4, over: true, name: 'SteelSeries Arctis Nova 5' })
    expect(row?.history).toHaveLength(14)
    expect(row?.history.at(-1)).toEqual({ day: localDayKey(NOW), count: 3 })
  })

  it('drops day counts older than 30 days', () => {
    const f = applyRemovals(emptyDevWatchFile(), [removal(localAt(-40, 10), 1), removal(localAt(-2, 10), 2)], classify, NOW).file
    // applyRemovals already trims
    expect(Object.keys(f.devices[ARCTIS]?.days ?? {})).toEqual([localDayKey(new Date(localAt(-2, 10)))])
    const later = trimFile(f, new Date(2026, 11, 6 + 40))
    expect(later.devices).toEqual({})
  })
})

// ---- the service with fakes ------------------------------------------------------------------------

function setup(opts: { failSet?: (id: string) => boolean; nodes?: { instanceId: string; allowPowerOff: boolean; role: 'device' | 'interface' | 'hub' }[] } = {}) {
  const dir = tmp()
  let n = 0
  const problems: string[] = []
  const journal = new ChangeJournal({ filePath: path.join(dir, 'journal.json'), now: () => NOW, newId: () => `j-${n++}`, context: () => null, onProblem: (l) => problems.push(l) })
  const power = new FakeUsbPowerBackend(
    {
      [ARCTIS]: {
        name: 'USB Composite Device',
        nodes: (opts.nodes ?? [
          { instanceId: ARCTIS_MI3, allowPowerOff: true, role: 'interface' },
          { instanceId: ARCTIS_MI4, allowPowerOff: false, role: 'interface' },
          { instanceId: HUB, allowPowerOff: true, role: 'hub' }
        ]).map((x) => ({ ...x, name: x.role === 'hub' ? 'USB Root Hub (USB 3.0)' : 'USB Input Device' }))
      }
    },
    opts.failSet
  )
  let removals: PnpRemoval[] = [removal(localAt(0, 9), 10), removal(localAt(0, 10), 11), removal(localAt(0, 11), 12)]
  const logs: string[] = []
  const audioRemoved = vi.fn()
  let id = 0
  const svc = new DevWatchService({
    filePath: path.join(dir, 'devwatch.json'),
    safeMode: false,
    now: () => NOW,
    removals: { read: async (since) => removals.filter((r) => Date.parse(r.at) >= Date.parse(since)) },
    media: async () => MEDIA,
    power,
    recorder: journal,
    newId: () => `dw-${id++}`,
    log: (l) => logs.push(l),
    audioRemoved
  })
  const restore = new RestoreService({ journal, now: () => NOW, safeMode: false, log: () => undefined })
  restore.register(svc.owner())
  return { dir, svc, power, journal, restore, logs, problems, audioRemoved, setRemovals: (r: PnpRemoval[]) => (removals = r) }
}

describe('the device watcher service', () => {
  it('counts from the log and raises a notice past the threshold; Doctor warns', async () => {
    const { svc, audioRemoved } = setup()
    expect(svc.doctorCheck().status).toBe('pass')
    await svc.poll()
    const s = svc.snapshot()
    expect(s.alerts.map((a) => [a.name, a.today])).toEqual([['SteelSeries Arctis Nova 5', 3]])
    const check = svc.doctorCheck()
    expect(check).toMatchObject({ id: 'usb-drops', group: 'audio', status: 'warn' })
    expect(check.detail).toBe('Your SteelSeries Arctis Nova 5 disconnected 3 times today.')
    // A second read of the same log counts nothing again.
    await svc.poll()
    expect(svc.snapshot().alerts[0]?.today).toBe(3)
    expect(audioRemoved).toHaveBeenCalledTimes(1)
  })

  it('keeps a log read failure visible instead of hiding it', async () => {
    const { svc, logs } = setup()
    ;(svc as unknown as { d: { removals: { read: () => Promise<never> } } }).d.removals.read = async () => {
      throw new Error('wevtutil.exe failed: access denied')
    }
    await svc.poll()
    expect(svc.snapshot().pollError).toMatch(/access denied/)
    expect(svc.doctorCheck()).toMatchObject({ status: 'warn' })
    expect(logs.some((l) => /access denied/.test(l))).toBe(true)
  })

  it('previews exactly what changes and changes nothing until the plan is applied', async () => {
    const { svc, power, journal } = setup()
    await svc.poll()
    const plan = await svc.planFix(ARCTIS)
    expect(plan.deviceName).toBe('SteelSeries Arctis Nova 5')
    expect(plan.nodes).toHaveLength(3)
    expect(plan.changes.map((c) => c.instanceId)).toEqual([ARCTIS_MI3, HUB])
    expect(power.calls).toEqual([])
    expect(journal.entries()).toEqual([])
    await expect(svc.applyFix('some-other-plan')).rejects.toThrow(/no longer current/)
    expect(power.calls).toEqual([])
  })

  it('refuses a device that never dropped', async () => {
    const { svc } = setup()
    await expect(svc.planFix(ARCTIS)).rejects.toThrow(/nothing to fix/)
  })

  it('applies the plan: journal first, helper, read back; then Undo puts it back', async () => {
    const { svc, power, journal } = setup()
    await svc.poll()
    const plan = await svc.planFix(ARCTIS)
    const r = await svc.applyFix(plan.id)
    expect(r.verified).toBe(true)
    expect(power.calls).toEqual([
      { instanceId: ARCTIS_MI3, allowPowerOff: false },
      { instanceId: HUB, allowPowerOff: false }
    ])
    expect(await power.read(ARCTIS_MI4)).toBe(false) // was already off: untouched
    expect(journal.entries().map((e) => [e.source, e.target, e.status])).toEqual([
      ['usbpower', `usbpower ${ARCTIS_MI3}`, 'persistent'],
      ['usbpower', `usbpower ${HUB}`, 'persistent']
    ])
    expect(r.snapshot.alerts[0]?.fixInEffect?.id).toBe(r.fix.id)
    // the plan is used up
    await expect(svc.applyFix(plan.id)).rejects.toThrow(/no longer current/)

    const after = await svc.undoFix(r.fix.id)
    expect(power.calls.slice(2)).toEqual([
      { instanceId: ARCTIS_MI3, allowPowerOff: true },
      { instanceId: HUB, allowPowerOff: true }
    ])
    expect(await power.read(ARCTIS_MI3)).toBe(true)
    expect(await power.read(HUB)).toBe(true)
    expect(journal.entries().map((e) => e.status)).toEqual(['restored', 'restored'])
    expect(after.alerts[0]?.fixInEffect).toBeNull()
    expect(after.fixes[0]?.undoneAt).not.toBeNull()
    await expect(svc.undoFix(r.fix.id)).rejects.toThrow(/already put back/)
  })

  it('a helper failure is recorded as failed and nothing after it is changed', async () => {
    const { svc, power, journal } = setup({ failSet: (id) => id === ARCTIS_MI3 })
    await svc.poll()
    const plan = await svc.planFix(ARCTIS)
    const r = await svc.applyFix(plan.id)
    expect(r.verified).toBe(false)
    expect(r.fix.targets).toHaveLength(1)
    expect(r.fix.targets[0]).toMatchObject({ instanceId: ARCTIS_MI3, state: 'failed' })
    expect(r.fix.targets[0]?.note).toMatch(/refused/)
    expect(power.calls.map((c) => c.instanceId)).toEqual([ARCTIS_MI3])
    expect(await power.read(HUB)).toBe(true)
    expect(journal.entries().map((e) => [e.status, e.failedAt])).toEqual([['failed', 'apply']])
  })

  it('nothing to change when power saving is already off everywhere', async () => {
    const { svc, power } = setup({ nodes: [{ instanceId: HUB, allowPowerOff: false, role: 'hub' }] })
    await svc.poll()
    const plan = await svc.planFix(ARCTIS)
    expect(plan.changes).toEqual([])
    await expect(svc.applyFix(plan.id)).rejects.toThrow(/already off/)
    expect(power.calls).toEqual([])
  })

  it('Doctor > History can undo one change through the watcher', async () => {
    const { svc, power, journal, restore } = setup()
    await svc.poll()
    const r = await svc.applyFix((await svc.planFix(ARCTIS)).id)
    const hubEntry = journal.entries().find((e) => e.target === `usbpower ${HUB}`)
    if (!hubEntry) throw new Error('no journal entry for the hub')
    const three = await restore.inspect(hubEntry.id)
    expect(three).toMatchObject({ stillApplied: true, alreadyBack: false })
    const out = await restore.undoOne(hubEntry.id)
    expect(out.result).toBe('restored')
    expect(await power.read(HUB)).toBe(true)
    expect(await power.read(ARCTIS_MI3)).toBe(false)
    const snap = svc.snapshot()
    const fix = snap.fixes.find((f) => f.id === r.fix.id)
    expect(fix?.targets.map((x) => x.state)).toEqual(['applied', 'undone'])
    expect(fix?.undoneAt).toBeNull()
  })

  it('keeps the counts in devwatch.json across a restart', async () => {
    const { svc, dir } = setup()
    await svc.poll()
    const raw = JSON.parse(fs.readFileSync(path.join(dir, 'devwatch.json'), 'utf8')) as { version: number; devices: Record<string, unknown> }
    expect(raw.version).toBe(1)
    expect(Object.keys(raw.devices)).toEqual([ARCTIS])
  })
})

describe('safe-mode fixture', () => {
  it('shows a headset over the threshold today', () => {
    const now = new Date(2026, 11, 6, 21, 0)
    const f = applyRemovals(emptyDevWatchFile(), fixtureRemovals(now), classifierFrom(MEDIA), now).file
    expect(buildRows(f, now)[0]).toMatchObject({ today: 3, over: true })
  })
})

describe('parsing the read-only power reads', () => {
  it('keeps only nodes with valid ids, device first, hub last', () => {
    const out = parseInspectOutput(
      JSON.stringify({
        name: 'USB Composite Device',
        parent: HUB,
        nodes: [
          { instanceId: HUB, name: 'USB Root Hub (USB 3.0)', role: 'hub', allowPowerOff: false },
          { instanceId: ARCTIS_MI3, name: 'USB Input Device', role: 'interface', allowPowerOff: true },
          { instanceId: "USB\\VID_1038&PID_2232&MI_09\\x'y", name: null, role: 'interface', allowPowerOff: true }
        ]
      })
    )
    expect(out.nodes.map((n) => n.instanceId)).toEqual([ARCTIS_MI3, HUB])
    expect(parseReadOutput('true\r\n')).toBe(true)
    expect(parseReadOutput('false')).toBe(false)
    expect(parseReadOutput('none')).toBeNull()
    expect(() => parseReadOutput('maybe')).toThrow()
  })
})
