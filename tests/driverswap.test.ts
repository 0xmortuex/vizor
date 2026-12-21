/**
 * driverswap: a sound or network driver that changed between two starts: which devices count, what is a change,
 * when Windows Update is named, the saved baseline, the Doctor rows (14 days) and the "What changed?" facts.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { parseDeviceDriverKeys, parseInstalledUpdates } from '../src/main/driverswap/read'
import { DriverSwapService } from '../src/main/driverswap/service'
import { setMainLanguage } from '../src/main/i18n'
import { DRIVERSWAP_FILE, driverSwapFileSchema, findSwaps, updateFor, type DeviceDriver, type DriverDevices, type InstalledUpdate } from '../src/shared/driverswap'
import { i18nFor } from '../src/shared/i18n'
import { driverSwapFacts } from '../src/shared/regression-facts'

const MEDIA = '{4d36e96c-e325-11ce-bfc1-08002be10318}'
const NET = '{4d36e972-e325-11ce-bfc1-08002be10318}'
const enumKey = (id: string, cls: string): string => `HKEY_LOCAL_MACHINE\\SYSTEM\\CurrentControlSet\\Enum\\${id}\r\n    Driver    REG_SZ    ${cls}\r\n\r\n`

const HDA = 'HDAUDIO\\FUNC_01&VEN_10EC\\4&1&0&0001'
const LAN = 'PCI\\VEN_10EC&DEV_8168\\01000000'
const realtek: DeviceDriver = { name: 'Realtek Audio', version: '6.0.9', provider: 'Realtek' }
const newer: DeviceDriver = { ...realtek, version: '6.0.10' }
const generic: DeviceDriver = { name: 'High Definition Audio Aygıtı', version: '10.0.26100.1', provider: 'Microsoft' }
const audio = (d: DeviceDriver, id = HDA): DriverDevices => ({ [id]: { kind: 'audio', ...d } })

const dirs: string[] = []
afterEach(() => {
  setMainLanguage('en')
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true })
})

function rig(devices: DriverDevices) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-driverswap-'))
  dirs.push(dir)
  const filePath = path.join(dir, DRIVERSWAP_FILE)
  const pc = { devices, now: new Date('2026-12-10T12:00:00.000Z'), updates: [] as InstalledUpdate[] | Error, asked: [] as string[], reports: [] as string[] }
  /** Every call is a new start of the app: the file is all that is kept. */
  const start = (): DriverSwapService =>
    new DriverSwapService({
      filePath,
      now: () => pc.now,
      devices: async () => pc.devices,
      updates: async (since) => {
        pc.asked.push(since)
        if (pc.updates instanceof Error) throw pc.updates
        return pc.updates
      },
      report: (m) => pc.reports.push(m)
    })
  return { pc, start, saved: () => driverSwapFileSchema.parse(JSON.parse(fs.readFileSync(filePath, 'utf8'))) }
}

describe('reading the device list', () => {
  it('keeps real sound and network devices; other classes, virtual devices and the localized last line are ignored', () => {
    const out =
      '\r\n' +
      enumKey(HDA.toLowerCase(), `${MEDIA}\\0000`) +
      enumKey(LAN, `${NET.toUpperCase()}\\0003`) +
      enumKey('USB\\VID_1038&PID_2232&MI_00\\6&f0&0&0000', `${MEDIA}\\0002`) +
      enumKey('INTELAUDIO\\FUNC_01&VEN_10EC\\5&1', `${MEDIA}\\0011`) +
      enumKey('ROOT\\MEDIA\\0002', `${MEDIA}\\0006`) +
      enumKey('SW\\{eeab7790}\\asyncmac', `${NET}\\0010`) +
      enumKey('SWD\\Wintun\\{37217669}', `${NET}\\0011`) +
      enumKey('PCI\\VEN_10DE\\4&2', '{4d36e968-e325-11ce-bfc1-08002be10318}\\0000') +
      enumKey(`${LAN}\\Device Parameters`, `${NET}\\0003`) +
      'Arama sonu: 9 eşleşme bulundu.\r\n'
    expect(parseDeviceDriverKeys(out)).toEqual([
      { id: HDA.toUpperCase(), kind: 'audio', driverKey: `${MEDIA}\\0000` },
      { id: LAN, kind: 'network', driverKey: `${NET}\\0003` },
      { id: 'USB\\VID_1038&PID_2232&MI_00\\6&F0&0&0000', kind: 'audio', driverKey: `${MEDIA}\\0002` },
      { id: 'INTELAUDIO\\FUNC_01&VEN_10EC\\5&1', kind: 'audio', driverKey: `${MEDIA}\\0011` }
    ])
    expect(parseDeviceDriverKeys('Arama sonu: 0 eşleşme bulundu.\r\n')).toEqual([])
    // the sound part of a graphics card follows the graphics driver
    expect(parseDeviceDriverKeys(['10DE', '1002', '8086'].map((v) => enumKey(`HDAUDIO\\FUNC_01&VEN_${v}&DEV_00A7\\5&1`, `${MEDIA}\\0008`)).join(''))).toEqual([])
  })
})

describe('what is a change', () => {
  it('a new version, and a maker driver swapped with the Microsoft one in either direction', () => {
    expect(findSwaps(audio(realtek), audio(newer))).toEqual([{ kind: 'audio', from: realtek, to: newer }])
    expect(findSwaps(audio(realtek), audio(generic))).toHaveLength(1)
    expect(findSwaps(audio(generic), audio(realtek))).toHaveLength(1)
  })
  it('not: the same driver, Microsoft to Microsoft, a new device, a removed device', () => {
    expect(findSwaps(audio(realtek), audio(realtek))).toEqual([])
    expect(findSwaps(audio(generic), audio({ ...generic, version: '10.0.26200.5' }))).toEqual([])
    expect(findSwaps({}, audio(realtek))).toEqual([])
    expect(findSwaps(audio(realtek), {})).toEqual([])
  })
  it('two devices with the same swap are one change', () => {
    expect(findSwaps({ ...audio(realtek), ...audio(realtek, 'USB\\A\\1') }, { ...audio(newer), ...audio(newer, 'USB\\A\\1') })).toHaveLength(1)
  })
})

describe('naming Windows Update', () => {
  const u = (title: string, at = '2026-12-18T10:00:00.000Z'): InstalledUpdate => ({ at, title })
  it('needs the whole version in the title, not a part of a longer number', () => {
    expect(updateFor('6.0.10', [u('Realtek MEDIA Driver Update (6.0.10)')])).not.toBeNull()
    expect(updateFor('6.0.10', [u('Realtek - MEDIA - 6.0.10')])).not.toBeNull()
    for (const v of ['6.0.101', '16.0.10', '6.0.10.1', '1.6.0.10']) expect(updateFor('6.0.10', [u(`Realtek Driver Update (${v})`)]), v).toBeNull()
  })
  it('takes the newest matching event', () => {
    expect(updateFor('6.0.10', [u('A (6.0.10)'), u('A (6.0.10)', '2026-12-19T10:00:00.000Z')])?.at).toBe('2026-12-19T10:00:00.000Z')
  })
  it("reads wevtutil's events and raises when one has no title", () => {
    const ev = (data: string): string => `<Event xmlns='x'><System><EventID>19</EventID><TimeCreated SystemTime='2026-12-18T20:51:38.5688909Z'/></System><EventData>${data}</EventData></Event>`
    expect(parseInstalledUpdates(ev("<Data Name='updateTitle'>SteelSeries ApS SoftwareComponent Driver Update (1.3.3.0)</Data>") + ev("<Data Name='updateTitle'>B</Data>"))).toEqual([
      { at: '2026-12-18T20:51:38.568Z', title: 'SteelSeries ApS SoftwareComponent Driver Update (1.3.3.0)' },
      { at: '2026-12-18T20:51:38.568Z', title: 'B' }
    ])
    expect(parseInstalledUpdates('')).toEqual([])
    expect(() => parseInstalledUpdates(ev(''))).toThrow('no time or title')
  })
})

describe('from one start to the next', () => {
  it('the first run only saves a baseline', async () => {
    const { pc, start, saved } = rig(audio(realtek))
    await start().check()
    expect(saved()).toMatchObject({ readAt: '2026-12-10T12:00:00.000Z', devices: audio(realtek), changes: [] })
    expect(start().doctorChecks()).toEqual([])
    expect(pc.asked).toEqual([])
  })

  it('names Windows Update and its date when the log proves it, in both languages', async () => {
    const { pc, start } = rig(audio(realtek))
    await start().check()
    pc.devices = audio(newer)
    pc.now = new Date('2026-12-20T12:00:00.000Z')
    pc.updates = [{ at: '2026-12-18T12:00:00.000Z', title: 'Realtek MEDIA Driver Update (6.0.10)' }]
    await start().check()
    expect(pc.asked).toEqual(['2026-12-10T12:00:00.000Z'])
    const [row, ...rest] = start().doctorChecks()
    expect(rest).toEqual([])
    expect(row).toMatchObject({ group: 'audio', status: 'pass', info: true, todo: null, title: 'Audio driver changed' })
    expect(row?.detail).toMatch(/^Windows Update replaced Realtek Audio 6\.0\.9 with 6\.0\.10 on .*18.*\.$/)
    setMainLanguage('tr')
    expect(start().doctorChecks()[0]?.detail).toBe('Windows Update 18 Ara tarihinde Realtek Audio 6.0.9 yerine 6.0.10 yükledi.')
  })

  it('without proof only says when it was noticed; an unreadable log is reported and the change kept', async () => {
    const { pc, start, saved } = rig(audio(realtek))
    await start().check()
    pc.devices = audio(generic)
    pc.now = new Date('2026-12-20T12:00:00.000Z')
    pc.updates = new Error('access denied')
    await start().check()
    expect(pc.reports).toHaveLength(1)
    expect(pc.reports[0]).toContain('access denied')
    expect(saved().changes[0]).toMatchObject({ from: realtek, to: generic, windowsUpdateAt: null })
    const detail = start().doctorChecks()[0]?.detail
    expect(detail).toContain('Realtek Audio 6.0.9 was replaced with High Definition Audio Aygıtı 10.0.26100.1')
    expect(detail).not.toContain('Windows Update')
  })

  it('a device that is absent for a while is still compared when it comes back', async () => {
    const { pc, start, saved } = rig(audio(realtek))
    await start().check()
    pc.devices = {}
    await start().check()
    expect(saved().devices).toEqual(audio(realtek))
    pc.devices = audio(newer)
    await start().check()
    expect(saved().changes).toHaveLength(1)
  })

  it('shows a change for 14 days, at most 3, newest first', async () => {
    const { pc, start } = rig(audio(realtek))
    await start().check()
    for (let i = 1; i <= 4; i++) {
      pc.devices = audio({ ...realtek, version: `7.${i}` })
      pc.now = new Date(Date.UTC(2026, 11, 10 + i, 12))
      await start().check()
    }
    expect(start().doctorChecks().map((c) => /with (7\.\d)/.exec(c.detail)?.[1])).toEqual(['7.4', '7.3', '7.2'])
    pc.now = new Date(Date.UTC(2026, 11, 28, 11, 59))
    expect(start().doctorChecks()).toHaveLength(1)
    pc.now = new Date(Date.UTC(2026, 11, 28, 12))
    expect(start().doctorChecks()).toEqual([])
    expect(start().changes()).toHaveLength(4)
  })

  it('an unreadable file raises and is not overwritten', async () => {
    const { start, pc } = rig(audio(realtek))
    await start().check()
    const file = path.join(dirs[0] as string, DRIVERSWAP_FILE)
    fs.writeFileSync(file, '{')
    pc.devices = audio(newer)
    await expect(start().check()).rejects.toThrow('not valid JSON')
    expect(() => start().doctorChecks()).toThrow('not valid JSON')
    expect(fs.readFileSync(file, 'utf8')).toBe('{')
  })
})

describe('"What changed?" facts', () => {
  const swap = { kind: 'network' as const, from: realtek, to: { ...realtek, provider: 'Microsoft' }, noticedAt: '2026-12-20T12:00:00.000Z' }
  it("uses Windows Update's time when known, else the time it was noticed", () => {
    expect(driverSwapFacts([{ ...swap, windowsUpdateAt: '2026-12-18T12:00:00.000Z' }, { ...swap, windowsUpdateAt: null }])).toEqual([
      { at: '2026-12-18T12:00:00.000Z', kind: 'network-driver', source: 'driver-swap', text: 'Network driver went from Realtek Audio 6.0.9 to 6.0.9 (Microsoft) (Windows Update, 2026-12-18)' },
      { at: '2026-12-20T12:00:00.000Z', kind: 'network-driver', source: 'driver-swap', text: 'Network driver went from Realtek Audio 6.0.9 to 6.0.9 (Microsoft) (noticed when the app started on 2026-12-20)' }
    ])
    expect(driverSwapFacts([{ ...swap, windowsUpdateAt: null }], i18nFor('tr').t)[0]?.text).toContain('Ağ sürücüsü')
  })
})
