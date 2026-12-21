/**
 * driverswap: what is read from this PC, read only. One reg.exe query over the whole device tree (under half a second;
 * Win32_PnPSignedDriver takes 7 s) gives each device's driver key, so every hardware bus is covered and a bus this
 * PC does not have never has to be asked for. Only device ids and class ids are used from its output.
 */
import type { DriverDevices, DriverSwapKind, InstalledUpdate } from '../../shared/driverswap'
import { isoOf } from '../devwatch/events'
import { runFile } from '../exec'
import { readMachineText } from '../native/registry'

const ENUM_KEY = 'HKLM\\SYSTEM\\CurrentControlSet\\Enum'
const CLASS_KEY = 'SYSTEM\\CurrentControlSet\\Control\\Class'
/** Windows' setup classes MEDIA and NET. */
const CLASSES: Readonly<Record<string, DriverSwapKind>> = {
  '{4d36e96c-e325-11ce-bfc1-08002be10318}': 'audio',
  '{4d36e972-e325-11ce-bfc1-08002be10318}': 'network'
}
/** Buses of devices made by software (virtual cables, VPN adapters, WAN miniports). */
const VIRTUAL_BUSES = new Set(['ROOT', 'SW', 'SWD'])
/** HDMI/DisplayPort sound of NVIDIA, AMD and Intel graphics: it comes with the graphics driver, which is followed elsewhere. */
const GRAPHICS_AUDIO = /^(HDAUDIO|INTELAUDIO)\\FUNC_01&VEN_(10DE|1002|8086)&/

export interface DeviceDriverKey {
  /** Device instance id, upper case. */
  id: string
  kind: DriverSwapKind
  /** "{class guid}\0000", below Control\Class. */
  driverKey: string
}

/** The real sound and network devices in `reg query ...\Enum /s /v Driver`. Other lines, such as the localized last one, are ignored. */
export function parseDeviceDriverKeys(stdout: string): DeviceDriverKey[] {
  const out: DeviceDriverKey[] = []
  let id: string | null = null
  for (const line of stdout.split(/\r?\n/)) {
    if (line.startsWith('HKEY_')) {
      // bus\device\instance; deeper keys are not devices
      id = /^HKEY_LOCAL_MACHINE\\SYSTEM\\CurrentControlSet\\Enum\\([^\\]+\\[^\\]+\\[^\\]+)$/i.exec(line)?.[1]?.toUpperCase() ?? null
      continue
    }
    const m = /^\s+Driver\s+REG_SZ\s+(\{[0-9a-f-]+\})(\\\d{4})\s*$/i.exec(line)
    if (id === null || !m) continue
    const guid = (m[1] as string).toLowerCase()
    const kind = CLASSES[guid]
    if (kind && !VIRTUAL_BUSES.has(id.slice(0, id.indexOf('\\'))) && !GRAPHICS_AUDIO.test(id)) out.push({ id, kind, driverKey: guid + (m[2] as string) })
  }
  return out
}

export async function readDriverDevices(): Promise<DriverDevices> {
  const { stdout } = await runFile('reg.exe', ['query', ENUM_KEY, '/s', '/v', 'Driver'], 30000)
  const out: DriverDevices = {}
  for (const { id, kind, driverKey } of parseDeviceDriverKeys(stdout)) {
    const value = (name: string): string | null => readMachineText(`${CLASS_KEY}\\${driverKey}`, name)
    const name = value('DriverDesc')
    const version = value('DriverVersion')
    const provider = value('ProviderName')
    // Incomplete while a driver is being installed or removed: like an absent device, its saved entry stays.
    if (name && version && provider) out[id] = { kind, name, version, provider }
  }
  return out
}

/** Windows Update's "installed" events (id 19) in `wevtutil qe ... /f:xml`. An event without a time or a title raises. */
export function parseInstalledUpdates(xml: string): InstalledUpdate[] {
  return [...xml.matchAll(/<Event[\s>][\s\S]*?<\/Event>/g)].map(([ev]) => {
    const time = /<TimeCreated SystemTime=['"]([^'"]+)['"]/.exec(ev)?.[1]
    const title = /<Data Name=['"]updateTitle['"]>([^<]*)<\/Data>/.exec(ev)?.[1]
    if (time === undefined || title === undefined) throw new Error(`driverswap: a Windows Update event in the log has no time or title`)
    return { at: isoOf(time), title }
  })
}

export async function readInstalledUpdates(sinceIso: string): Promise<InstalledUpdate[]> {
  const query = `*[System[Provider[@Name='Microsoft-Windows-WindowsUpdateClient'] and (EventID=19) and TimeCreated[@SystemTime>='${sinceIso}']]]`
  const { stdout } = await runFile('wevtutil.exe', ['qe', 'System', `/q:${query}`, '/f:xml'], 15000)
  return parseInstalledUpdates(stdout)
}
