/**
 * Reading USB "surprise removed" events from the Windows event log (read-only).
 *
 * Windows writes Kernel-PnP event 1010 ("Device ... has been surprise removed as it is reported as missing
 * on the bus") and 1011 ("... as it was reported to be failing") to the channel
 * `Microsoft-Windows-Kernel-PnP/Device Management`. That channel is readable by a normal (interactive)
 * user, and `wevtutil.exe` reads it without PowerShell, so a read every minute costs a few tens of ms.
 *
 * Why the log and not device-change window messages: the log has every removal with its exact time and
 * instance id, also those while the app was closed or the window hidden, and a read that comes late
 * misses nothing (the bookmark in devwatch.json says where to go on). WM_DEVICECHANGE only says "something
 * changed" and would need a device list diff at the right moment.
 */
import { runFile } from '../exec'
import { PNP_REMOVAL_EVENT_IDS, type PnpRemoval, type PnpRemovalEventId } from '../../shared/devwatch'

export const PNP_CHANNEL = 'Microsoft-Windows-Kernel-PnP/Device Management'

/** The XPath query for removals at or after `sinceIso` (UTC). */
export function removalQuery(sinceIso: string): string {
  const since = new Date(sinceIso)
  if (Number.isNaN(since.getTime())) throw new Error(`devwatch: not a time: ${sinceIso}`)
  const ids = PNP_REMOVAL_EVENT_IDS.map((id) => `EventID=${id}`).join(' or ')
  return `*[System[(${ids}) and TimeCreated[@SystemTime>='${since.toISOString()}']]]`
}

export function wevtutilArgs(sinceIso: string): string[] {
  return ['qe', PNP_CHANNEL, `/q:${removalQuery(sinceIso)}`, '/f:xml']
}

function unescapeXml(s: string): string {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, n: string) => String.fromCharCode(Number(n)))
    .replace(/&amp;/g, '&')
}

/** "2026-12-06T11:59:16.4728355Z" -> "2026-12-06T11:59:16.472Z" (Date keeps milliseconds only). */
export function isoOf(systemTime: string): string {
  const d = new Date(systemTime.replace(/(\.\d{3})\d+Z$/, '$1Z'))
  if (Number.isNaN(d.getTime())) throw new Error(`devwatch: the event log gave an unreadable time: ${systemTime}`)
  return d.toISOString()
}

/**
 * Parse the output of `wevtutil qe ... /f:xml` (a run of <Event> elements, no root). Events of other ids
 * are ignored; an event of a watched id without the fields this needs raises, so a format change is noticed.
 */
export function parseRemovalEvents(xml: string): PnpRemoval[] {
  const out: PnpRemoval[] = []
  for (const m of xml.matchAll(/<Event[\s>][\s\S]*?<\/Event>/g)) {
    const ev = m[0]
    const eventId = Number(/<EventID[^>]*>(\d+)<\/EventID>/.exec(ev)?.[1])
    if (!(PNP_REMOVAL_EVENT_IDS as readonly number[]).includes(eventId)) continue
    const time = /<TimeCreated SystemTime=['"]([^'"]+)['"]/.exec(ev)?.[1]
    const record = /<EventRecordID>(\d+)<\/EventRecordID>/.exec(ev)?.[1]
    const id = /<Data Name=['"]DeviceInstanceId['"]>([^<]*)<\/Data>/.exec(ev)?.[1]
    const count = /<Data Name=['"]DeviceCount['"]>(\d+)<\/Data>/.exec(ev)?.[1]
    if (time === undefined || record === undefined || id === undefined) {
      throw new Error(`devwatch: an event ${eventId} in the log has no time, record number or device id`)
    }
    out.push({ at: isoOf(time), recordId: Number(record), eventId: eventId as PnpRemovalEventId, instanceId: unescapeXml(id), count: count === undefined ? 0 : Number(count) })
  }
  return out
}

export interface RemovalSource {
  /** Removals at or after this time (UTC ISO), oldest first. */
  read(sinceIso: string): Promise<PnpRemoval[]>
}

/** The real log, through wevtutil.exe. "No events" is an empty output, not an error. */
export function realRemovalSource(): RemovalSource {
  return {
    async read(sinceIso) {
      const { stdout } = await runFile('wevtutil.exe', wevtutilArgs(sinceIso), 15000)
      return parseRemovalEvents(stdout)
    }
  }
}
