/**
 * driverswap: a sound or network driver that changed between two starts of Vizor. driver-swap.json keeps the
 * last driver seen per device and the changes found (src/main/driverswap/service.ts reads the PC). The graphics
 * driver is not here: the Black Box and shader-driver.json follow it. Pure.
 */
import { z } from 'zod'

export const DRIVERSWAP_FILE = 'driver-swap.json'
export const DRIVERSWAP_FILE_VERSION = 1
/** The newest changes kept (the "What changed?" facts reach back this far). */
export const DRIVERSWAP_KEEP = 50
export const DRIVERSWAP_SHOW_DAYS = 14
export const DRIVERSWAP_MAX_ROWS = 3

const kindSchema = z.enum(['audio', 'network'])
export type DriverSwapKind = z.infer<typeof kindSchema>

const driverSchema = z.object({ name: z.string().min(1), version: z.string().min(1), provider: z.string().min(1) }).strict()
export type DeviceDriver = z.infer<typeof driverSchema>

const deviceSchema = driverSchema.extend({ kind: kindSchema }).strict()
/** Device instance id (upper case) -> its driver. */
export type DriverDevices = Record<string, z.infer<typeof deviceSchema>>

const swapSchema = z
  .object({
    kind: kindSchema,
    from: driverSchema,
    to: driverSchema,
    noticedAt: z.iso.datetime(),
    /** When Windows Update installed it, from the Windows log; null when the log does not prove it. */
    windowsUpdateAt: z.iso.datetime().nullable()
  })
  .strict()
export type DriverSwap = z.infer<typeof swapSchema>

export const driverSwapFileSchema = z
  .object({
    version: z.literal(DRIVERSWAP_FILE_VERSION),
    /** When `devices` was read; null until the first read. */
    readAt: z.iso.datetime().nullable(),
    devices: z.record(z.string(), deviceSchema),
    /** Newest first. */
    changes: z.array(swapSchema).max(DRIVERSWAP_KEEP)
  })
  .strict()
export type DriverSwapFile = z.infer<typeof driverSwapFileSchema>

export function createDefaultDriverSwapFile(): DriverSwapFile {
  return { version: DRIVERSWAP_FILE_VERSION, readAt: null, devices: {}, changes: [] }
}

/** One finished Windows Update install from the Windows log. */
export interface InstalledUpdate {
  at: string
  title: string
}

const fromMicrosoft = (d: DeviceDriver): boolean => /^microsoft( corporation)?$/i.test(d.provider)

/** The update whose title names exactly this version (not as part of a longer number); the newest one. */
export function updateFor(version: string, updates: readonly InstalledUpdate[]): InstalledUpdate | null {
  return updates.filter((u) => u.title.split(/[^\w.]+/).includes(version)).sort((a, b) => b.at.localeCompare(a.at))[0] ?? null
}

/**
 * Devices known before whose driver is another one now. A new or absent device is no change, nor is one built-in
 * Microsoft driver after another (every Windows update renumbers those). Devices sharing one swap count once.
 */
export function findSwaps(before: DriverDevices, now: DriverDevices): Pick<DriverSwap, 'kind' | 'from' | 'to'>[] {
  const out = new Map<string, Pick<DriverSwap, 'kind' | 'from' | 'to'>>()
  for (const [id, { kind, ...to }] of Object.entries(now)) {
    const old = before[id]
    if (!old || (old.name === to.name && old.version === to.version && old.provider === to.provider)) continue
    if (fromMicrosoft(old) && fromMicrosoft(to)) continue
    const swap = { kind, from: { name: old.name, version: old.version, provider: old.provider }, to }
    out.set(JSON.stringify(swap), swap)
  }
  return [...out.values()]
}

/** The file after one read. Devices absent now keep their entry, so replugging one later still compares. */
export function afterDevicesRead(file: DriverSwapFile, now: DriverDevices, at: string, updates: readonly InstalledUpdate[]): DriverSwapFile {
  const found = findSwaps(file.devices, now).map((s) => ({ ...s, noticedAt: at, windowsUpdateAt: updateFor(s.to.version, updates)?.at ?? null }))
  return { ...file, readAt: at, devices: { ...file.devices, ...now }, changes: [...found, ...file.changes].slice(0, DRIVERSWAP_KEEP) }
}

/** "Realtek Audio 6.0.9" and "6.0.10"; the new name only when it differs, else the maker when only that differs. */
export function swapNames(s: DriverSwap): { from: string; to: string } {
  const maker = s.from.name === s.to.name && s.from.provider !== s.to.provider ? ` (${s.to.provider})` : ''
  return { from: `${s.from.name} ${s.from.version}`, to: `${s.from.name === s.to.name ? '' : `${s.to.name} `}${s.to.version}${maker}` }
}

/** The changes the Doctor shows at `now`. */
export function recentSwaps(changes: readonly DriverSwap[], now: Date): DriverSwap[] {
  return changes.filter((s) => now.getTime() - Date.parse(s.noticedAt) < DRIVERSWAP_SHOW_DAYS * 86_400_000).slice(0, DRIVERSWAP_MAX_ROWS)
}
