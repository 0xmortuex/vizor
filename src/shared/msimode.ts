/**
 * msimode: the interrupt mode of the PCI devices that matter for games (graphics card, USB controllers, network
 * adapters, audio controllers, NVMe drives), and switching one device between message-signaled interrupts (MSI)
 * and line-based interrupts.
 *
 * What Vizor reads (as the normal user): the device list and its PCI properties (PnP), the IRQs Windows gave
 * each device (WMI), and the value MSISupported (and MessageNumberLimit) under
 *   HKLM\SYSTEM\CurrentControlSet\Enum\PCI\<device>\<instance>\Device Parameters\Interrupt Management\MessageSignaledInterruptProperties
 *
 * What Vizor changes, and only on a click: that ONE value MSISupported of ONE device, through the admin helper,
 * after a Windows restore point, with the exact original value saved (and a .reg file to put it back from Safe
 * Mode). Windows reads it at start-up, so every change needs a restart.
 *
 * Safety rules, enforced here (pure) and again by the helper:
 * - only a device whose driver installed the MessageSignaledInterruptProperties key (from its INF) is offered;
 * - switching on MSI needs the hardware to report MSI or MSI-X; switching it off needs line-based support;
 * - storage controllers (NVMe) are shown, never changed: if Windows could not read its own drive it could not
 *   start, not even in Safe Mode, and the undo file could not be used.
 *
 * Shapes, the file schema and pure helpers only, so the renderer bundle stays free of Node modules.
 */
import { z } from 'zod'

export const MSIMODE_FILE = 'msimode.json'
export const MSIMODE_FILE_VERSION = 1
/** The undo file next to Vizor's data, for Safe Mode (regedit / reg import). */
export const MSIMODE_REG_FILE = 'msimode-undo.reg'
export const MSI_VALUE_NAME = 'MSISupported'
export const MSI_LIMIT_NAME = 'MessageNumberLimit'
export const MSI_KEY_TAIL = 'Device Parameters\\Interrupt Management\\MessageSignaledInterruptProperties'
export const ENUM_SUBKEY = 'SYSTEM\\CurrentControlSet\\Enum'
export const DWORD_MAX = 4294967295
/** WMI gives message-signaled interrupts IRQ numbers from 0x80000000 up (negative as a signed number). */
export const MESSAGE_IRQ_MIN = 0x80000000
/** Windows makes at most one restore point a day by default; an existing one younger than this is used instead. */
export const RESTORE_POINT_MAX_AGE_MS = 24 * 60 * 60 * 1000
export const RESTORE_POINT_DESCRIPTION = 'Vizor: before changing the MSI mode of a device'
export const MSIMODE_CHANGES_MAX = 100

// ---- PCI instance ids ---------------------------------------------------------------------------------

export const PCI_INSTANCE_ID_MAX = 200
/** `PCI\VEN_10DE&DEV_2882&SUBSYS_89191043&REV_A1\4&2e6f6d9a&0&0008`: letters, digits, `& _` only, no quotes or spaces. */
const PCI_INSTANCE_ID_RE = /^PCI\\VEN_[0-9A-F]{4}&DEV_[0-9A-F]{4}(?:&SUBSYS_[0-9A-F]{8})?(?:&REV_[0-9A-F]{2})?\\[0-9A-Z&_]{1,80}$/i

export function isPciInstanceId(id: unknown): id is string {
  return typeof id === 'string' && id.length <= PCI_INSTANCE_ID_MAX && PCI_INSTANCE_ID_RE.test(id)
}

export const pciInstanceIdSchema = z.string().max(PCI_INSTANCE_ID_MAX).refine(isPciInstanceId, { message: 'not the instance id of a PCI device' })

export function sameInstanceId(a: string, b: string): boolean {
  return a.toUpperCase() === b.toUpperCase()
}

/** The full registry path of the key, for the journal, the page and the .reg file. */
export function msiKeyPath(instanceId: string): string {
  return `HKEY_LOCAL_MACHINE\\${ENUM_SUBKEY}\\${instanceId}\\${MSI_KEY_TAIL}`
}

export const VENDORS = ['nvidia', 'amd', 'intel', 'other'] as const
export type Vendor = (typeof VENDORS)[number]

export function vendorOf(instanceId: string): Vendor {
  const m = /^PCI\\VEN_([0-9A-F]{4})/i.exec(instanceId)
  const v = m ? (m[1] as string).toUpperCase() : ''
  if (v === '10DE') return 'nvidia'
  if (v === '1002') return 'amd'
  if (v === '8086') return 'intel'
  return 'other'
}

// ---- one registry value ---------------------------------------------------------------------------------

export const msiValueSchema = z
  .object({
    /** absent: the value is not there; dword: a number; other: a value of another type (left alone). */
    kind: z.enum(['absent', 'dword', 'other']),
    value: z.number().int().min(0).max(DWORD_MAX).nullable()
  })
  .strict()
  .refine((s) => (s.kind === 'dword') === (s.value !== null), { message: 'a dword has a value, nothing else has one' })
export type MsiValue = z.infer<typeof msiValueSchema>

export const ABSENT: MsiValue = { kind: 'absent', value: null }

export function sameValue(a: MsiValue, b: MsiValue): boolean {
  return a.kind === b.kind && a.value === b.value
}

/** What the driver asks Windows for: MSISupported non-zero means MSI; zero or absent means line-based. */
export function requestsMsi(v: MsiValue): boolean {
  return v.kind === 'dword' && v.value !== null && v.value !== 0
}

/** How the helper writes a value back: the DWORD, or null to delete the value (it did not exist). */
export function writeFor(v: MsiValue): number | null {
  if (v.kind === 'dword' && v.value !== null) return v.value
  if (v.kind === 'absent') return null
  throw new Error('msimode: a value of another type cannot be written back')
}

// ---- what the read script returns, per PCI device ------------------------------------------------------

export const rawPciDeviceSchema = z
  .object({
    instanceId: z.string().max(PCI_INSTANCE_ID_MAX),
    name: z.string().max(300).nullable(),
    pnpClass: z.string().max(80).nullable(),
    baseClass: z.number().int().min(0).max(255).nullable(),
    subClass: z.number().int().min(0).max(255).nullable(),
    /** DEVPKEY_PciDevice_InterruptSupport: 1 line-based, 2 MSI, 4 MSI-X. */
    interruptSupport: z.number().int().min(0).max(DWORD_MAX).nullable(),
    /** DEVPKEY_PciDevice_InterruptMessageMaximum. */
    messageMax: z.number().int().min(0).max(DWORD_MAX).nullable(),
    /** The MessageSignaledInterruptProperties key exists (the driver's INF installed it). */
    keyExists: z.boolean(),
    msiSupported: msiValueSchema,
    messageLimit: msiValueSchema,
    irqs: z.array(z.number().int().min(0).max(DWORD_MAX)).max(4096)
  })
  .strict()
export type RawPciDevice = z.infer<typeof rawPciDeviceSchema>

export const rawReadSchema = z.object({ devices: z.array(rawPciDeviceSchema).max(512) }).strict()

// ---- the rows the page shows ---------------------------------------------------------------------------

export const DEVICE_KINDS = ['gpu', 'usb', 'network', 'audio', 'nvme'] as const
export type DeviceKind = (typeof DEVICE_KINDS)[number]

/** PCI class codes: 03 display, 0C/03 USB, 02 network, 04/01 and 04/03 audio, 01/08 NVMe. Everything else is not listed. */
export function kindOf(baseClass: number | null, subClass: number | null): DeviceKind | null {
  if (baseClass === 3) return 'gpu'
  if (baseClass === 12 && subClass === 3) return 'usb'
  if (baseClass === 2) return 'network'
  if (baseClass === 4 && (subClass === 1 || subClass === 3)) return 'audio'
  if (baseClass === 1 && subClass === 8) return 'nvme'
  return null
}

const KIND_ORDER: Record<DeviceKind, number> = { gpu: 0, usb: 1, network: 2, audio: 3, nvme: 4 }

/**
 * The mode Windows runs the device in now (from its IRQs).
 * msi / msix: message-signaled, and the hardware has only that one (or more messages than MSI can have);
 * message: message-signaled, and the hardware has both MSI and MSI-X, so which one is not known.
 */
export const INTERRUPT_MODES = ['msi', 'msix', 'message', 'line', 'unknown'] as const
export type InterruptMode = (typeof INTERRUPT_MODES)[number]

export const SUPPORT_LINE = 1
export const SUPPORT_MSI = 2
export const SUPPORT_MSIX = 4

export function modeOf(irqs: readonly number[], interruptSupport: number | null): InterruptMode {
  if (irqs.length === 0) return 'unknown'
  const messages = irqs.filter((n) => n >= MESSAGE_IRQ_MIN).length
  if (messages === 0) return 'line'
  const s = interruptSupport ?? 0
  const msi = (s & SUPPORT_MSI) !== 0
  const msix = (s & SUPPORT_MSIX) !== 0
  if (msix && (!msi || messages > 32)) return 'msix'
  if (msi && !msix) return 'msi'
  return 'message'
}

export function isMessageMode(m: InterruptMode): boolean {
  return m === 'msi' || m === 'msix' || m === 'message'
}

/** Why a device cannot be switched by Vizor (the page words each one). */
export const BLOCK_REASONS = ['no-driver-key', 'no-hw-msi', 'no-hw-line', 'unknown-hw', 'other-type', 'storage', 'in-effect'] as const
export type BlockReason = (typeof BLOCK_REASONS)[number]

export interface MsiRow {
  instanceId: string
  name: string
  kind: DeviceKind
  vendor: Vendor
  /** How Windows runs it now. */
  mode: InterruptMode
  /** What the registry asks for at the next start: 'msi' or 'line'; null when the driver installed no key. */
  requested: 'msi' | 'line' | null
  /** The hardware reports MSI or MSI-X; null when Windows does not say. */
  hwMsi: boolean | null
  hwMsix: boolean | null
  hwLine: boolean | null
  /** The driver installed the MessageSignaledInterruptProperties key. */
  driverKey: boolean
  msiSupported: MsiValue
  /** MessageNumberLimit when it is a number. */
  messageLimit: number | null
  messageMax: number | null
  /** Line-based IRQs (empty for message-signaled devices). */
  lineIrqs: number[]
  /** Names of the other devices on the same line-based IRQ. */
  sharedWith: string[]
  /** The switch Vizor can offer: on = to MSI, off = to line-based; null when none. */
  offer: 'on' | 'off' | null
  /** Why there is no offer, when there is none. */
  block: BlockReason | null
  /** Switching on is recommended: an NVIDIA or AMD graphics card that runs line-based now. */
  recommended: boolean
  /** A change Vizor made that is still in effect (Undo is offered instead). */
  changeId: string | null
}

function hwBit(support: number | null, bit: number): boolean | null {
  return support === null ? null : (support & bit) !== 0
}

/** The offer for one device, or why there is none. Pure: the tests pin every rule. */
export function offerFor(d: RawPciDevice, kind: DeviceKind, inEffect: boolean): { offer: 'on' | 'off' | null; block: BlockReason | null } {
  if (inEffect) return { offer: null, block: 'in-effect' }
  if (kind === 'nvme') return { offer: null, block: 'storage' }
  if (!d.keyExists) return { offer: null, block: 'no-driver-key' }
  if (d.msiSupported.kind === 'other') return { offer: null, block: 'other-type' }
  if (d.interruptSupport === null) return { offer: null, block: 'unknown-hw' }
  if (requestsMsi(d.msiSupported)) {
    if ((d.interruptSupport & SUPPORT_LINE) === 0) return { offer: null, block: 'no-hw-line' }
    return { offer: 'off', block: null }
  }
  if ((d.interruptSupport & (SUPPORT_MSI | SUPPORT_MSIX)) === 0) return { offer: null, block: 'no-hw-msi' }
  return { offer: 'on', block: null }
}

/**
 * The listed devices, sorted by kind and name. `inEffect` gives Vizor's change still in effect for a device.
 * Shared IRQs are looked up among ALL PCI devices (a game device can share with one that is not listed).
 */
export function buildRows(devices: readonly RawPciDevice[], inEffect: (instanceId: string) => string | null): MsiRow[] {
  const nameOf = (d: RawPciDevice): string => (d.name && d.name.trim() !== '' ? d.name.trim() : d.instanceId)
  const lineIrqsOf = (d: RawPciDevice): number[] => [...new Set(d.irqs.filter((n) => n < MESSAGE_IRQ_MIN))].sort((a, b) => a - b)
  const byIrq = new Map<number, RawPciDevice[]>()
  for (const d of devices) {
    for (const n of lineIrqsOf(d)) {
      const list = byIrq.get(n)
      if (list) list.push(d)
      else byIrq.set(n, [d])
    }
  }
  const rows: MsiRow[] = []
  for (const d of devices) {
    if (!isPciInstanceId(d.instanceId)) continue
    const kind = kindOf(d.baseClass, d.subClass)
    if (kind === null) continue
    const lineIrqs = lineIrqsOf(d)
    const shared = new Set<string>()
    for (const n of lineIrqs) for (const o of byIrq.get(n) ?? []) if (!sameInstanceId(o.instanceId, d.instanceId)) shared.add(nameOf(o))
    const changeId = inEffect(d.instanceId)
    const mode = modeOf(d.irqs, d.interruptSupport)
    const vendor = vendorOf(d.instanceId)
    const { offer, block } = offerFor(d, kind, changeId !== null)
    rows.push({
      instanceId: d.instanceId,
      name: nameOf(d),
      kind,
      vendor,
      mode,
      requested: d.keyExists ? (requestsMsi(d.msiSupported) ? 'msi' : 'line') : null,
      hwMsi: hwBit(d.interruptSupport, SUPPORT_MSI),
      hwMsix: hwBit(d.interruptSupport, SUPPORT_MSIX),
      hwLine: hwBit(d.interruptSupport, SUPPORT_LINE),
      driverKey: d.keyExists,
      msiSupported: d.msiSupported,
      messageLimit: d.messageLimit.kind === 'dword' ? d.messageLimit.value : null,
      messageMax: d.messageMax,
      lineIrqs,
      sharedWith: [...shared].sort((a, b) => a.localeCompare(b)),
      offer,
      block,
      recommended: offer === 'on' && kind === 'gpu' && (vendor === 'nvidia' || vendor === 'amd') && mode === 'line',
      changeId
    })
  }
  return rows.sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.name.localeCompare(b.name))
}

// ---- a plan (what one click would change) ------------------------------------------------------------------

export interface MsiPlan {
  id: string
  instanceId: string
  name: string
  kind: DeviceKind
  /** true: switch to MSI; false: switch to line-based. */
  enable: boolean
  keyPath: string
  before: MsiValue
  after: MsiValue
  recommended: boolean
  /** Always true: Windows reads the value at start-up. */
  restartRequired: true
}

/** The plan for one row, or raises with the block reason. */
export function planFor(row: MsiRow, enable: boolean, id: string): MsiPlan {
  if (row.offer === null) throw new Error(`msimode: ${row.block ?? 'no-offer'}`)
  if ((row.offer === 'on') !== enable) throw new Error(`msimode: ${enable ? 'already-msi' : 'already-line'}`)
  return {
    id,
    instanceId: row.instanceId,
    name: row.name,
    kind: row.kind,
    enable,
    keyPath: msiKeyPath(row.instanceId),
    before: row.msiSupported,
    after: { kind: 'dword', value: enable ? 1 : 0 },
    recommended: enable && row.recommended,
    restartRequired: true
  }
}

// ---- the file -----------------------------------------------------------------------------------------------

export const MSI_CHANGE_STATES = ['applying', 'applied', 'failed', 'undone', 'undo-failed'] as const
export type MsiChangeState = (typeof MSI_CHANGE_STATES)[number]

export const msiChangeSchema = z
  .object({
    id: z.string().min(1).max(80),
    instanceId: pciInstanceIdSchema,
    name: z.string().max(300),
    kind: z.enum(DEVICE_KINDS),
    enable: z.boolean(),
    /** The exact value before the change (absent = it did not exist; undo deletes it). */
    before: msiValueSchema,
    after: msiValueSchema,
    journalId: z.string().max(80),
    appliedAt: z.string(),
    undoneAt: z.string().nullable(),
    state: z.enum(MSI_CHANGE_STATES),
    note: z.string().max(600).optional()
  })
  .strict()
export type MsiChange = z.infer<typeof msiChangeSchema>

export const restorePointRecordSchema = z
  .object({
    /** A new one was made for this change; false: Windows made none because one from the last 24 hours exists, which is used. */
    created: z.boolean(),
    at: z.string(),
    description: z.string().max(300),
    checkedAt: z.string()
  })
  .strict()
export type RestorePointRecord = z.infer<typeof restorePointRecordSchema>

export const msiModeFileSchema = z
  .object({
    version: z.literal(MSIMODE_FILE_VERSION),
    changes: z.array(msiChangeSchema).max(MSIMODE_CHANGES_MAX),
    lastRestorePoint: restorePointRecordSchema.nullable()
  })
  .strict()
export type MsiModeFile = z.infer<typeof msiModeFileSchema>

export function createDefaultMsiModeFile(): MsiModeFile {
  return { version: MSIMODE_FILE_VERSION, changes: [], lastRestorePoint: null }
}

/** Still changed on the PC by Vizor (or possibly: applying, undo failed). The undo file lists exactly these. */
export function isInEffect(c: MsiChange): boolean {
  return c.state === 'applied' || c.state === 'applying' || c.state === 'undo-failed'
}

/** Keeps the newest changes; never drops one still in effect. */
export function appendChange(list: readonly MsiChange[], c: MsiChange): MsiChange[] {
  const all = [...list, c]
  while (all.length > MSIMODE_CHANGES_MAX) {
    const i = all.findIndex((x) => !isInEffect(x))
    if (i < 0) break
    all.splice(i, 1)
  }
  return all.slice(-MSIMODE_CHANGES_MAX)
}

/**
 * A restart is needed when a change was made or undone after Windows last started. `bootAt` is when Windows
 * started (now minus the uptime).
 */
export function restartNeeded(changes: readonly MsiChange[], bootAt: Date): boolean {
  const boot = bootAt.getTime()
  return changes.some((c) => {
    if (c.state === 'failed') return false
    const last = c.undoneAt ?? c.appliedAt
    return new Date(last).getTime() > boot
  })
}

// ---- the restore point ------------------------------------------------------------------------------------

export const restorePointResultSchema = z
  .object({
    created: z.boolean(),
    /** The newest restore point after the attempt (null: there is none at all). */
    newest: z.object({ at: z.string(), description: z.string().max(300), sequence: z.number().int().nonnegative() }).strict().nullable(),
    /** What Windows said when it made none (its warning), or ''. */
    warning: z.string().max(600)
  })
  .strict()
export type RestorePointResult = z.infer<typeof restorePointResultSchema>

/**
 * Whether the change may go ahead: a new restore point, or (Windows makes at most one a day) one made in the
 * last 24 hours. Anything else raises with the plain reason, and nothing is changed.
 */
export function acceptRestorePoint(r: RestorePointResult, now: Date): { created: boolean; at: string; description: string } {
  if (r.created && r.newest) return { created: true, at: r.newest.at, description: r.newest.description }
  if (r.newest) {
    const age = now.getTime() - new Date(r.newest.at).getTime()
    if (Number.isFinite(age) && age >= 0 && age < RESTORE_POINT_MAX_AGE_MS) return { created: false, at: r.newest.at, description: r.newest.description }
  }
  throw new Error(`msimode: no-restore-point${r.warning ? `: ${r.warning}` : ''}`)
}

// ---- the undo file (.reg) -----------------------------------------------------------------------------------

/** One line of a .reg comment: no line breaks, nothing that is not printable. */
function commentText(s: string): string {
  return s.replace(/[\r\n\t]+/g, ' ').replace(/[^\P{C}]/gu, '').slice(0, 200)
}

/**
 * The .reg file that puts every change still in effect back to its exact original value (deleting the value when
 * it did not exist). Returns null when nothing is in effect. CRLF line ends; the caller writes it as UTF-16 LE
 * with a byte order mark, which is what "Windows Registry Editor Version 5.00" files are.
 */
export function buildUndoRegFile(changes: readonly MsiChange[], madeAt: string): string | null {
  const open = changes.filter((c) => isInEffect(c) && c.before.kind !== 'other')
  if (open.length === 0) return null
  const lines = [
    'Windows Registry Editor Version 5.00',
    '',
    '; Vizor: puts the MSI mode of these devices back exactly as it was before Vizor changed it.',
    '; Use it when Windows or a device does not work after the change, also from Safe Mode:',
    ';   double-click this file and confirm, or run  reg import "<this file>"  in an administrator Command Prompt.',
    '; Then restart Windows.',
    `; Written ${commentText(madeAt)}`
  ]
  for (const c of open) {
    lines.push('', `; ${commentText(c.name)}`)
    lines.push(`[${msiKeyPath(c.instanceId)}]`)
    lines.push(c.before.kind === 'absent' ? `"${MSI_VALUE_NAME}"=-` : `"${MSI_VALUE_NAME}"=dword:${(c.before.value ?? 0).toString(16).padStart(8, '0')}`)
  }
  return lines.join('\r\n') + '\r\n'
}

// ---- what the page gets ---------------------------------------------------------------------------------------

export interface MsiSnapshot {
  rows: MsiRow[]
  /** The devices could not be read (the reason). */
  readError: string | null
  /** Newest first. */
  changes: MsiChange[]
  restartRequired: boolean
  regFile: { path: string; exists: boolean }
  lastRestorePoint: RestorePointRecord | null
  loadError: string | null
  safeMode: boolean
}

export interface MsiApplyResult {
  change: MsiChange
  snapshot: MsiSnapshot
}
