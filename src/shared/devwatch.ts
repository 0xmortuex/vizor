/**
 * Audio device watcher (devwatch): counts how often a USB audio device was "surprise removed" by
 * Windows (Kernel-PnP event 1010/1011), per device and per day, and offers to turn off USB power
 * saving for that device. Schemas, constants and pure helpers only, so the renderer bundle stays free
 * of Node modules. The main-process side is in src/main/devwatch/.
 */
import { z } from 'zod'

export const DEVWATCH_FILE = 'devwatch.json'
export const DEVWATCH_FILE_VERSION = 1

/** A notice is shown when a device dropped MORE than this many times in one day. */
export const DROP_THRESHOLD = 2
/** Day counts older than this are dropped from the file. */
export const KEEP_DAYS = 30
/** On the very first read (no bookmark yet), the log is read back this far. */
export const BACKFILL_DAYS = 7
/** Raw events kept for the Debug view. */
export const MAX_RAW_EVENTS = 200
export const MAX_FIXES = 50
/** How many days the Advanced history shows. */
export const HISTORY_DAYS = 14

/** The Kernel-PnP events this watches: 1010 "surprise removed, missing on the bus", 1011 "surprise removed, reported as failing". */
export const PNP_REMOVAL_EVENT_IDS = [1010, 1011] as const
export type PnpRemovalEventId = (typeof PNP_REMOVAL_EVENT_IDS)[number]

// ---- instance ids ------------------------------------------------------------------------------------

/**
 * A PnP instance id of a USB device, interface or hub, e.g. `USB\VID_1038&PID_2232\5&2CF64626&0&14`,
 * `USB\VID_1038&PID_2232&MI_03\6&F0F8DE2&0&0003` or `USB\ROOT_HUB30\4&6970116&0&0`. The last part only
 * allows letters, digits and `_ & . -`: no quotes, spaces, wildcards or path characters, so the id can be
 * put into a PowerShell single-quoted string and cannot match more than one device.
 */
const USB_INSTANCE_ID_RE = /^USB\\(?:VID_[0-9A-F]{4}&PID_[0-9A-F]{4}(?:&MI_[0-9A-F]{2})?|ROOT_HUB(?:20|30)?)\\[0-9A-Z_&.-]{1,160}$/i
export const USB_INSTANCE_ID_MAX = 200

export function isUsbInstanceId(id: unknown): boolean {
  return typeof id === 'string' && id.length <= USB_INSTANCE_ID_MAX && USB_INSTANCE_ID_RE.test(id)
}

/** Upper case: Windows compares instance ids without case, and the log and WMI spell them differently. */
export function normalizeInstanceId(id: string): string {
  return id.toUpperCase()
}

export const usbInstanceIdSchema = z.string().max(USB_INSTANCE_ID_MAX).refine(isUsbInstanceId, { message: 'not the instance id of a USB device' })

/** `USB\VID_1038&PID_2232` for any id of that device (the device itself or one of its interfaces); null for hubs and others. */
export function vidPidOf(id: string): string | null {
  const m = /^USB\\(VID_[0-9A-F]{4}&PID_[0-9A-F]{4})(?:&|\\)/i.exec(id)
  return m ? `USB\\${(m[1] as string).toUpperCase()}` : null
}

// ---- days ---------------------------------------------------------------------------------------------

const pad = (n: number): string => String(n).padStart(2, '0')

/** Local calendar day, "2026-12-06". */
export function localDayKey(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** The local days ending with `today`, oldest first. */
export function lastDays(today: Date, n: number): string[] {
  const out: string[] = []
  for (let i = n - 1; i >= 0; i--) out.push(localDayKey(new Date(today.getFullYear(), today.getMonth(), today.getDate() - i)))
  return out
}

// ---- the file -----------------------------------------------------------------------------------------

const dayKeySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

export const devDeviceSchema = z.object({
  instanceId: z.string().max(300),
  /** The name of its audio part as Windows shows it ("SteelSeries Arctis Nova 5"); null when unknown. */
  name: z.string().max(200).nullable(),
  /** Drops per local day. */
  days: z.record(dayKeySchema, z.number().int().min(0)),
  lastDropAt: z.string()
})
export type DevDevice = z.infer<typeof devDeviceSchema>

export const rawEventSchema = z.object({
  /** ISO time of the event (UTC). */
  at: z.string(),
  recordId: z.number().int().min(0),
  eventId: z.union([z.literal(1010), z.literal(1011)]),
  instanceId: z.string().max(300),
  /** "Count of devices removed" in the event (the device and its parts). */
  count: z.number().int().min(0),
  /** It was counted as an audio device. */
  audio: z.boolean()
})
export type RawEvent = z.infer<typeof rawEventSchema>

export const POWER_NODE_ROLES = ['device', 'interface', 'hub'] as const
export type PowerNodeRole = (typeof POWER_NODE_ROLES)[number]

export const fixTargetSchema = z.object({
  instanceId: usbInstanceIdSchema,
  name: z.string().max(200).nullable(),
  role: z.enum(POWER_NODE_ROLES),
  /** "Allow the computer to turn off this device" before the change. Only targets where it was on are changed. */
  before: z.boolean(),
  /** What was read back after the change; null when the change failed before it could be read. */
  after: z.boolean().nullable(),
  journalId: z.string().max(80),
  state: z.enum(['applied', 'failed', 'undone', 'undo-failed']),
  note: z.string().max(600).optional()
})
export type FixTarget = z.infer<typeof fixTargetSchema>

export const fixSchema = z.object({
  id: z.string().min(1).max(80),
  /** The device that dropped. */
  device: z.string().max(300),
  deviceName: z.string().max(200).nullable(),
  appliedAt: z.string(),
  targets: z.array(fixTargetSchema).max(16),
  undoneAt: z.string().nullable()
})
export type UsbPowerFix = z.infer<typeof fixSchema>

export const devWatchFileSchema = z.object({
  version: z.literal(DEVWATCH_FILE_VERSION),
  /** The newest event already counted: the next read starts there. Null before the first read. */
  bookmark: z.object({ at: z.string(), recordId: z.number().int().min(0) }).nullable(),
  /** Audio devices that dropped, by upper-case instance id. */
  devices: z.record(z.string().max(300), devDeviceSchema),
  /** Newest last. */
  events: z.array(rawEventSchema).max(MAX_RAW_EVENTS),
  /** Newest last. */
  fixes: z.array(fixSchema).max(MAX_FIXES)
})
export type DevWatchFile = z.infer<typeof devWatchFileSchema>

export function emptyDevWatchFile(): DevWatchFile {
  return { version: DEVWATCH_FILE_VERSION, bookmark: null, devices: {}, events: [], fixes: [] }
}

// ---- counting -------------------------------------------------------------------------------------------

/** One removal read from the Windows event log. */
export interface PnpRemoval {
  at: string
  recordId: number
  eventId: PnpRemovalEventId
  instanceId: string
  count: number
}

/** What is known about an id: whether it is an audio device and its name. */
export type Classify = (instanceId: string) => { audio: boolean; name: string | null }

/** Strictly after the bookmark (same time: higher record id). */
export function isAfterBookmark(e: Pick<PnpRemoval, 'at' | 'recordId'>, bookmark: DevWatchFile['bookmark']): boolean {
  if (!bookmark) return true
  const a = Date.parse(e.at)
  const b = Date.parse(bookmark.at)
  return a > b || (a === b && e.recordId > bookmark.recordId)
}

/**
 * Count new removals into the file. Only USB devices are kept; only audio devices are counted per day.
 * Events at or before the bookmark are skipped, so reading the same stretch of the log twice counts nothing twice.
 */
export function applyRemovals(file: DevWatchFile, removals: readonly PnpRemoval[], classify: Classify, now: Date): { file: DevWatchFile; counted: number } {
  const fresh = removals
    .filter((r) => isAfterBookmark(r, file.bookmark))
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || a.recordId - b.recordId)
  const devices = { ...file.devices }
  const events = [...file.events]
  let bookmark = file.bookmark
  let counted = 0
  for (const r of fresh) {
    bookmark = { at: r.at, recordId: r.recordId }
    if (!/^USB\\/i.test(r.instanceId)) continue
    const c = classify(r.instanceId)
    events.push({ at: r.at, recordId: r.recordId, eventId: r.eventId, instanceId: r.instanceId, count: r.count, audio: c.audio })
    if (!c.audio) continue
    const key = normalizeInstanceId(r.instanceId)
    const day = localDayKey(new Date(r.at))
    const prev = devices[key]
    const days = { ...(prev?.days ?? {}) }
    days[day] = (days[day] ?? 0) + 1
    devices[key] = { instanceId: r.instanceId, name: c.name ?? prev?.name ?? null, days, lastDropAt: r.at }
    counted++
  }
  return { file: trimFile({ ...file, bookmark, devices, events }, now), counted }
}

/** Drop day counts older than KEEP_DAYS, devices with none left, and the oldest raw events and fixes. */
export function trimFile(file: DevWatchFile, now: Date): DevWatchFile {
  const oldest = localDayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - (KEEP_DAYS - 1)))
  const devices: DevWatchFile['devices'] = {}
  for (const [key, d] of Object.entries(file.devices)) {
    const days = Object.fromEntries(Object.entries(d.days).filter(([day]) => day >= oldest))
    if (Object.keys(days).length > 0) devices[key] = { ...d, days }
  }
  // Fixes still in effect are never dropped.
  let fixes = file.fixes
  while (fixes.length > MAX_FIXES) {
    const i = fixes.findIndex((f) => f.undoneAt !== null || f.targets.every((t) => t.state !== 'applied' && t.state !== 'undo-failed'))
    if (i < 0) break
    fixes = fixes.filter((_, idx) => idx !== i)
  }
  return { ...file, devices, events: file.events.slice(-MAX_RAW_EVENTS), fixes }
}

export function dropsOn(d: DevDevice, day: string): number {
  return d.days[day] ?? 0
}

export function isOverThreshold(count: number, threshold = DROP_THRESHOLD): boolean {
  return count > threshold
}

/** A target still in effect: the setting is off because of this app and was not put back. */
export function isTargetInEffect(t: FixTarget): boolean {
  return t.state === 'applied' || t.state === 'undo-failed'
}

export function isFixInEffect(f: UsbPowerFix): boolean {
  return f.targets.some(isTargetInEffect)
}

// ---- what the page gets -----------------------------------------------------------------------------------

export interface DevicePowerNode {
  instanceId: string
  name: string | null
  role: PowerNodeRole
  /** "Allow the computer to turn off this device to save power" is ticked. */
  allowPowerOff: boolean
}

/** What the one-click fix would change, read just now. Nothing is changed until it is applied. */
export interface UsbPowerPlan {
  id: string
  device: string
  deviceName: string | null
  /** Every node of the device (and its hub) that has the setting, with its value now. */
  nodes: DevicePowerNode[]
  /** The nodes whose setting would be switched off (those where it is on now). */
  changes: DevicePowerNode[]
}

export interface DeviceDropRow {
  instanceId: string
  name: string | null
  today: number
  /** Drops per day for the last HISTORY_DAYS days, oldest first. */
  history: { day: string; count: number }[]
  total: number
  lastDropAt: string
  over: boolean
  /** A fix of this app is in effect for this device. */
  fixInEffect: UsbPowerFix | null
}

export interface DevWatchSnapshot {
  safeMode: boolean
  /** devwatch.json could not be read: nothing is counted until it is moved aside. */
  loadError: string | null
  /** The last read of the event log failed. */
  pollError: string | null
  lastPollAt: string | null
  threshold: number
  today: string
  /** Audio devices that dropped in the kept days, most drops today first. */
  devices: DeviceDropRow[]
  /** Devices over the threshold today. */
  alerts: DeviceDropRow[]
  /** Newest first. */
  events: RawEvent[]
  /** Newest first. */
  fixes: UsbPowerFix[]
}

export interface ApplyFixResult {
  fix: UsbPowerFix
  /** Every changed setting was read back as off. */
  verified: boolean
  snapshot: DevWatchSnapshot
}

export function buildRows(file: DevWatchFile, now: Date, threshold = DROP_THRESHOLD): DeviceDropRow[] {
  const today = localDayKey(now)
  const days = lastDays(now, HISTORY_DAYS)
  const rows = Object.values(file.devices).map((d): DeviceDropRow => {
    const key = normalizeInstanceId(d.instanceId)
    const fix = [...file.fixes].reverse().find((f) => normalizeInstanceId(f.device) === key && isFixInEffect(f)) ?? null
    const count = dropsOn(d, today)
    return {
      instanceId: d.instanceId,
      name: d.name,
      today: count,
      history: days.map((day) => ({ day, count: dropsOn(d, day) })),
      total: Object.values(d.days).reduce((a, b) => a + b, 0),
      lastDropAt: d.lastDropAt,
      over: isOverThreshold(count, threshold),
      fixInEffect: fix
    }
  })
  return rows.sort((a, b) => b.today - a.today || b.total - a.total || a.instanceId.localeCompare(b.instanceId))
}
