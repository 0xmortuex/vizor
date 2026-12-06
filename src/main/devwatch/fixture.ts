/**
 * Safe mode: a made-up USB headset that dropped three times today, and a power setting that lives in
 * memory. Nothing on this PC is read or changed (the event log, WMI and the helper are never touched).
 */
import type { PnpRemoval } from '../../shared/devwatch'
import type { RemovalSource } from './events'
import type { MediaDevice } from './media'
import { FakeUsbPowerBackend } from './usb-power'

export const FIXTURE_DEVICE = 'USB\\VID_1038&PID_2232\\5&2CF64626&0&14'
const FIXTURE_HUB = 'USB\\ROOT_HUB30\\4&6970116&0&0'
const FIXTURE_MOUSE = 'USB\\VID_093A&PID_522C\\PIXART_8K_DONGLE'

/** Removals relative to `now`: three of the headset today (at least one minute apart), one yesterday, two of a mouse. */
export function fixtureRemovals(now: Date): PnpRemoval[] {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const span = Math.max(now.getTime() - today, 4 * 60_000)
  const at = (ms: number): string => new Date(ms).toISOString()
  const todayAt = (part: number): string => at(Math.min(now.getTime() - 60_000, today + span * part))
  return [
    { at: at(today - 6 * 3_600_000), recordId: 401, eventId: 1010, instanceId: FIXTURE_DEVICE, count: 5 },
    { at: at(today - 5 * 3_600_000), recordId: 402, eventId: 1010, instanceId: FIXTURE_MOUSE, count: 13 },
    { at: todayAt(0.2), recordId: 410, eventId: 1010, instanceId: FIXTURE_DEVICE, count: 5 },
    { at: todayAt(0.45), recordId: 411, eventId: 1010, instanceId: FIXTURE_MOUSE, count: 13 },
    { at: todayAt(0.6), recordId: 412, eventId: 1010, instanceId: FIXTURE_DEVICE, count: 5 },
    { at: todayAt(0.9), recordId: 413, eventId: 1011, instanceId: FIXTURE_DEVICE, count: 5 }
  ]
}

export function fixtureRemovalSource(now: () => Date): RemovalSource {
  return {
    read: async (sinceIso) => {
      const since = Date.parse(sinceIso)
      return fixtureRemovals(now()).filter((r) => Date.parse(r.at) >= since)
    }
  }
}

export const FIXTURE_MEDIA: MediaDevice[] = [{ id: 'USB\\VID_1038&PID_2232&MI_00\\6&F0F8DE2&0&0000', name: 'SteelSeries Arctis Nova 5' }]

export function fixturePowerBackend(): FakeUsbPowerBackend {
  return new FakeUsbPowerBackend({
    [FIXTURE_DEVICE]: {
      name: 'USB Composite Device',
      nodes: [
        { instanceId: 'USB\\VID_1038&PID_2232&MI_03\\6&F0F8DE2&0&0003', name: 'USB Input Device', role: 'interface', allowPowerOff: true },
        { instanceId: 'USB\\VID_1038&PID_2232&MI_04\\6&F0F8DE2&0&0004', name: 'USB Input Device', role: 'interface', allowPowerOff: false },
        { instanceId: FIXTURE_HUB, name: 'USB Root Hub (USB 3.0)', role: 'hub', allowPowerOff: true }
      ]
    }
  })
}
