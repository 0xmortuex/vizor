/**
 * Graphics driver check (driver): which driver each graphics card has, and whether NVIDIA offers a newer one.
 * Read-only: nothing is downloaded or installed; the only action is opening the vendor's download page in the
 * browser. Schemas, constants and pure helpers only, so the renderer bundle stays free of Node modules.
 * The main-process side is in src/main/driver/.
 *
 * What is sent (NVIDIA cards only; nothing at all for AMD, Intel or other cards):
 *  1. GET https://www.nvidia.com/Download/API/lookupValueSearch.aspx?TypeID=3 — NVIDIA's whole product list.
 *     No parameters about this PC; the card's name is matched against the list here, on the PC.
 *  2. GET https://gfwsl.geforce.com/...AjaxDriverService.php?func=DriverManualLookup&psid=..&pfid=..&osID=.. —
 *     the same lookup NVIDIA's own download page makes: the product series and product ids from that list,
 *     the Windows version id (10 or 11), English (1033) and fixed filter values.
 * No serial numbers, device instance ids, user or machine names, and no cookies (credentials: 'omit').
 */
import { z } from 'zod'

export const DRIVER_FILE = 'driver-check.json'
export const DRIVER_FILE_VERSION = 1

/** The automatic check runs at most this often; "Check now" always runs. */
export const DRIVER_CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000

export const NVIDIA_PRODUCTS_URL = 'https://www.nvidia.com/Download/API/lookupValueSearch.aspx?TypeID=3'
export const NVIDIA_LOOKUP_BASE = 'https://gfwsl.geforce.com/services_toolkit/services/com/nvidia/services/AjaxDriverService.php'
/** NVIDIA's operating system ids in its lookup (from lookupValueSearch.aspx?TypeID=4). */
export const NVIDIA_OS_WIN10_64 = 57
export const NVIDIA_OS_WIN11 = 135
/** English; the release names and dates come back in this language. */
export const NVIDIA_LANGUAGE_CODE = 1033

/** The vendor download pages "Open download page" may open (and nothing else). */
export const VENDOR_PAGES = {
  nvidia: 'https://www.nvidia.com/en-us/drivers/',
  amd: 'https://www.amd.com/en/support/download/drivers.html',
  intel: 'https://www.intel.com/content/www/us/en/support/products/80939/graphics.html'
} as const

/** How much of the raw lookup response is kept for the Debug view. */
export const RAW_EXCERPT_CHARS = 1500

export const gpuVendorSchema = z.enum(['nvidia', 'amd', 'intel', 'other'])
export type GpuVendor = z.infer<typeof gpuVendorSchema>

export const driverTrackSchema = z.enum(['game-ready', 'studio'])
export type DriverTrack = z.infer<typeof driverTrackSchema>

/** One graphics adapter as Windows lists it (Win32_VideoController), plus what was worked out from it. */
export interface DetectedGpu {
  name: string
  vendor: GpuVendor
  /** Windows' driver version, e.g. "32.0.15.6094". */
  windowsVersion: string
  /** The version the vendor uses publicly: NVIDIA's "560.94"; for other vendors the Windows version. Null when it could not be worked out. */
  publicVersion: string | null
  /** Where publicVersion came from. */
  versionSource: 'windows' | 'nvidia-smi' | null
  /** Driver date (yyyy-mm-dd), or null when Windows does not say. */
  driverDate: string | null
  /** The raw WMI values, for the Debug view. PCI vendor/device ids only, never the device instance id. */
  raw: { Name: string; AdapterCompatibility: string; DriverVersion: string; DriverDate: string | null; VideoProcessor: string; InfSection: string; pciVendor: string | null; pciDevice: string | null }
}

export const driverErrorCodeSchema = z.enum(['offline', 'http', 'format', 'noProduct', 'noRelease'])
export type DriverErrorCode = z.infer<typeof driverErrorCodeSchema>
export const driverErrorSchema = z.object({ code: driverErrorCodeSchema, detail: z.string().max(500) })
export type DriverError = z.infer<typeof driverErrorSchema>

/** Raised by the lookup; carries the code the page turns into a sentence. */
export class DriverLookupError extends Error {
  override name = 'DriverLookupError'
  constructor(
    readonly code: DriverErrorCode,
    detail: string
  ) {
    super(detail)
  }
}

export const driverReleaseSchema = z.object({
  version: z.string().max(20),
  /** yyyy-mm-dd, or null when NVIDIA's date could not be read. */
  releaseDate: z.string().max(10).nullable(),
  track: driverTrackSchema,
  /** "GeForce Game Ready Driver", "NVIDIA Studio Driver". */
  title: z.string().max(120),
  /** NVIDIA's page for this driver (an https://www.nvidia.com/ address), or null. */
  detailsUrl: z.string().max(300).nullable()
})
export type DriverRelease = z.infer<typeof driverReleaseSchema>

const lookupOkSchema = z.object({
  ok: z.literal(true),
  /** The adapter name the lookup was for (as Windows shows it). */
  gpuName: z.string().max(200),
  /** NVIDIA's product name it matched. */
  productName: z.string().max(200),
  psid: z.number().int(),
  pfid: z.number().int(),
  osId: z.number().int(),
  requestUrl: z.string().max(500),
  rawExcerpt: z.string().max(RAW_EXCERPT_CHARS + 20),
  gameReady: driverReleaseSchema.nullable(),
  studio: driverReleaseSchema.nullable()
})
const lookupFailSchema = z.object({ ok: z.literal(false), gpuName: z.string().max(200), requestUrl: z.string().max(500).nullable(), error: driverErrorSchema })
export const gpuLookupSchema = z.discriminatedUnion('ok', [lookupOkSchema, lookupFailSchema])
export type GpuLookup = z.infer<typeof gpuLookupSchema>
export type GpuLookupOk = z.infer<typeof lookupOkSchema>

export const driverFileSchema = z.object({
  version: z.literal(DRIVER_FILE_VERSION),
  /** Which NVIDIA driver line to compare with. */
  track: driverTrackSchema,
  /** The last lookup (automatic or "Check now"), one result per NVIDIA card; null before the first. */
  lastCheck: z.object({ at: z.string().max(40), results: z.array(gpuLookupSchema).max(8) }).nullable()
})
export type DriverFile = z.infer<typeof driverFileSchema>

export function createDefaultDriverFile(): DriverFile {
  return { version: DRIVER_FILE_VERSION, track: 'game-ready', lastCheck: null }
}

// ---- versions -------------------------------------------------------------------------------------------

/** Compare dotted version numbers ("566.03" vs "560.94"). Raises for anything that is not digits and dots. */
export function compareVersions(a: string, b: string): number {
  const parse = (v: string): number[] => {
    if (!/^\d+(\.\d+)*$/.test(v)) throw new Error(`"${v}" is not a version number`)
    return v.split('.').map(Number)
  }
  const pa = parse(a)
  const pb = parse(b)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (d !== 0) return d < 0 ? -1 : 1
  }
  return 0
}

/** NVIDIA's operating system id for this Windows: build 22000 and later is Windows 11. Raises for an unknown release string. */
export function nvidiaOsId(osRelease: string): number {
  const m = /^10\.0\.(\d+)/.exec(osRelease)
  if (!m) throw new Error(`unsupported Windows version "${osRelease}"`)
  return Number(m[1]) >= 22000 ? NVIDIA_OS_WIN11 : NVIDIA_OS_WIN10_64
}

export function vendorOf(pciVendor: string | null, compat: string, name: string): GpuVendor {
  const v = (pciVendor ?? '').toUpperCase()
  if (v === '10DE') return 'nvidia'
  if (v === '1002' || v === '1022') return 'amd'
  if (v === '8086') return 'intel'
  if (v !== '') return 'other'
  const s = `${compat} ${name}`
  if (/nvidia/i.test(s)) return 'nvidia'
  if (/advanced micro devices|\bamd\b|\bati\b|radeon/i.test(s)) return 'amd'
  if (/intel/i.test(s)) return 'intel'
  return 'other'
}

// ---- NVIDIA's product list ------------------------------------------------------------------------------

export interface NvidiaProduct {
  /** Product series id ("psid", the LookupValue ParentID). */
  psid: number
  /** Product id ("pfid", the LookupValue Value). */
  pfid: number
  name: string
}

const decodeXml = (s: string): string =>
  s.replace(/&(amp|lt|gt|quot|apos|#(\d+));/g, (_m, name: string, num?: string) =>
    num !== undefined ? String.fromCharCode(Number(num)) : ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" } as Record<string, string>)[name] ?? ''
  )

/** Parse lookupValueSearch.aspx?TypeID=3. Raises when the text holds no products (a changed or broken answer). */
export function parseProductList(xml: string): NvidiaProduct[] {
  const out: NvidiaProduct[] = []
  const re = /<LookupValue\s+ParentID="(\d+)"[^>]*>\s*<Name>([^<]*)<\/Name>\s*<Value>(\d+)<\/Value>/g
  let m: RegExpExecArray | null
  while ((m = re.exec(xml)) !== null) out.push({ psid: Number(m[1]), pfid: Number(m[3]), name: decodeXml(m[2] as string).trim() })
  if (out.length === 0) throw new DriverLookupError('format', 'NVIDIA’s product list had no products in it (the answer was not in the expected format)')
  return out
}

/** "NVIDIA GeForce RTX 4060" and "GeForce RTX 4060" are the same card: case, spacing and a leading "NVIDIA" are ignored. */
export function normalizeGpuName(name: string): string {
  return name
    .toLowerCase()
    .replace(/\(r\)|\(tm\)|®|™/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^nvidia /, '')
}

/** The product with exactly this name (normalized), or null. */
export function matchProduct(products: readonly NvidiaProduct[], gpuName: string): NvidiaProduct | null {
  const want = normalizeGpuName(gpuName)
  return products.find((p) => normalizeGpuName(p.name) === want) ?? null
}

export function buildLookupUrl(psid: number, pfid: number, osId: number): string {
  // These are the values NVIDIA's download page sends; upCRD=null and isWHQL=0 return Game Ready and Studio
  // drivers together (Studio drivers are listed with IsWHQL 0, so isWHQL=1 would hide them).
  const q = new URLSearchParams({
    func: 'DriverManualLookup',
    psid: String(psid),
    pfid: String(pfid),
    osID: String(osId),
    languageCode: String(NVIDIA_LANGUAGE_CODE),
    beta: 'null',
    isWHQL: '0',
    dltype: '-1',
    dch: '1',
    upCRD: 'null',
    qnf: '0',
    ctk: 'null',
    sort1: '1',
    numberOfResults: '10'
  })
  return `${NVIDIA_LOOKUP_BASE}?${q.toString()}`
}

// ---- NVIDIA's lookup answer ---------------------------------------------------------------------------

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

/** "Tue Dec 01, 2026" -> "2026-12-01"; null for anything else. */
export function parseNvidiaDate(s: string): string | null {
  const m = /^(?:[A-Za-z]{3},?\s+)?([A-Za-z]{3})\s+(\d{1,2}),\s*(\d{4})$/.exec(s.trim())
  if (!m) return null
  const month = MONTHS.indexOf((m[1] as string).toLowerCase())
  const day = Number(m[2])
  if (month < 0 || day < 1 || day > 31) return null
  return `${m[3]}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

const downloadInfoSchema = z
  .object({
    Success: z.string(),
    Version: z.string().optional(),
    Name: z.string().optional(),
    ReleaseDateTime: z.string().optional(),
    IsCRD: z.string().optional(),
    IsBeta: z.string().optional(),
    IsFeaturePreview: z.string().optional(),
    DetailsURL: z.string().optional(),
    Messaging: z.array(z.object({ MessageCode: z.string().optional(), MessageValue: z.string().optional() })).optional()
  })
  .passthrough()
const lookupResponseSchema = z.object({ Success: z.string(), IDS: z.array(z.object({ downloadInfo: downloadInfoSchema })) }).passthrough()

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s)
  } catch {
    // Not percent-encoded after all (a stray "%"): the text as sent is the right text to show.
    return s
  }
}

/** Only a page on www.nvidia.com is kept as a link. */
export function nvidiaPageOrNull(url: string | undefined): string | null {
  if (!url) return null
  try {
    const u = new URL(url)
    return u.protocol === 'https:' && u.hostname === 'www.nvidia.com' ? u.toString() : null
  } catch {
    return null
  }
}

/**
 * The newest Game Ready and newest Studio driver in a DriverManualLookup answer. Beta and feature-preview
 * drivers are left out. Raises DriverLookupError('format') for an answer of another shape and ('noRelease')
 * when NVIDIA lists no driver for the product.
 */
export function parseLookupResponse(text: string): { gameReady: DriverRelease | null; studio: DriverRelease | null } {
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch (err) {
    throw new DriverLookupError('format', `NVIDIA’s answer was not JSON (${(err as Error).message})`)
  }
  const parsed = lookupResponseSchema.safeParse(json)
  if (!parsed.success) throw new DriverLookupError('format', `NVIDIA’s answer had an unexpected shape (${parsed.error.issues[0]?.path.join('.') ?? '?'})`)
  const r = parsed.data
  if (r.Success === '0') {
    const msg = r.IDS[0]?.downloadInfo.Messaging?.[0]?.MessageValue ?? 'no driver found'
    throw new DriverLookupError('noRelease', `NVIDIA lists no driver for this card and Windows version: ${msg}`)
  }
  const releases: DriverRelease[] = []
  for (const { downloadInfo: d } of r.IDS) {
    if (d.Success !== '1' || d.IsBeta === '1' || d.IsFeaturePreview === '1') continue
    if (!d.Version || !/^\d+\.\d+$/.test(d.Version)) continue
    releases.push({
      version: d.Version,
      releaseDate: d.ReleaseDateTime ? parseNvidiaDate(d.ReleaseDateTime) : null,
      track: d.IsCRD === '1' ? 'studio' : 'game-ready',
      title: safeDecode(d.Name ?? '').slice(0, 120),
      detailsUrl: nvidiaPageOrNull(d.DetailsURL)
    })
  }
  if (releases.length === 0) throw new DriverLookupError('format', 'NVIDIA’s answer listed no driver with a version number')
  const newest = (track: DriverTrack): DriverRelease | null =>
    releases.filter((x) => x.track === track).reduce<DriverRelease | null>((best, x) => (best === null || compareVersions(x.version, best.version) > 0 ? x : best), null)
  return { gameReady: newest('game-ready'), studio: newest('studio') }
}

// ---- what the page shows ------------------------------------------------------------------------------

export type GpuDriverState =
  /** NVIDIA: a newer driver of the chosen line exists. */
  | 'update'
  /** NVIDIA: the installed driver is the newest (or newer). */
  | 'current'
  /** NVIDIA: the lookup failed (see error) or has not run yet. */
  | 'error'
  | 'pending'
  /** NVIDIA: the installed version could not be read, so it cannot be compared. */
  | 'unknown'
  /** AMD, Intel: can't check automatically; a link to the vendor's page. Other adapters: no link. */
  | 'manual'

export interface GpuDriverStatus {
  gpu: DetectedGpu
  state: GpuDriverState
  /** The newest driver of the chosen line (NVIDIA, after a successful lookup). */
  latest: DriverRelease | null
  /** The lookup this status came from (NVIDIA only). */
  lookup: GpuLookup | null
  error: DriverError | null
  /** What "Open download page" opens; null when there is nothing to open. */
  downloadUrl: string | null
}

export interface DriverSnapshot {
  gpus: DetectedGpu[]
  /** Why the adapters could not be read (then `gpus` is empty). */
  detectError: string | null
  /** `nvidia-smi --query-gpu=name,driver_version` as printed, or why it failed; null when not run (no NVIDIA card or no nvidia-smi). */
  nvidiaSmi: { output: string | null; error: string | null } | null
  statuses: GpuDriverStatus[]
  /** The card the Basic view and the Dashboard talk about, or null when there is none. */
  primary: number | null
  track: DriverTrack
  lastCheckAt: string | null
  /** When the automatic check runs next (ISO), or null when nothing needs a lookup. */
  nextCheckAt: string | null
  /** Made-up data (safe mode without VIZOR_DRIVER_LIVE=1). */
  fake: boolean
  /** driver-check.json could not be read; checks cannot be saved until it is reset. */
  loadError: string | null
}

export function gpuStatus(gpu: DetectedGpu, file: DriverFile): GpuDriverStatus {
  const base = { gpu, latest: null, lookup: null, error: null }
  if (gpu.vendor === 'amd' || gpu.vendor === 'intel') return { ...base, state: 'manual', downloadUrl: VENDOR_PAGES[gpu.vendor] }
  if (gpu.vendor === 'other') return { ...base, state: 'manual', downloadUrl: null }
  const lookup = file.lastCheck?.results.find((r) => r.gpuName === gpu.name) ?? null
  if (lookup === null) return { ...base, state: 'pending', downloadUrl: VENDOR_PAGES.nvidia }
  if (!lookup.ok) return { ...base, lookup, state: 'error', error: lookup.error, downloadUrl: VENDOR_PAGES.nvidia }
  const latest = file.track === 'studio' ? lookup.studio : lookup.gameReady
  const downloadUrl = latest?.detailsUrl ?? VENDOR_PAGES.nvidia
  if (latest === null) {
    const which = file.track === 'studio' ? 'Studio' : 'Game Ready'
    return { ...base, lookup, state: 'error', error: { code: 'noRelease', detail: `NVIDIA lists no ${which} driver for ${lookup.productName}` }, downloadUrl }
  }
  if (gpu.publicVersion === null) return { ...base, lookup, latest, state: 'unknown', downloadUrl }
  const state = compareVersions(gpu.publicVersion, latest.version) < 0 ? 'update' : 'current'
  return { ...base, lookup, latest, state, downloadUrl }
}

/** The card to talk about first: an NVIDIA card (with an update first), else AMD, else Intel, else the first. */
export function primaryIndex(statuses: readonly GpuDriverStatus[]): number | null {
  if (statuses.length === 0) return null
  const rank = (s: GpuDriverStatus): number => (s.gpu.vendor === 'nvidia' ? (s.state === 'update' ? 0 : 1) : s.gpu.vendor === 'amd' ? 2 : s.gpu.vendor === 'intel' ? 3 : 4)
  let best = 0
  for (let i = 1; i < statuses.length; i++) if (rank(statuses[i] as GpuDriverStatus) < rank(statuses[best] as GpuDriverStatus)) best = i
  return best
}

/** The NVIDIA cards that need a lookup (one per name). */
export function nvidiaNames(gpus: readonly DetectedGpu[]): string[] {
  return [...new Set(gpus.filter((g) => g.vendor === 'nvidia').map((g) => g.name))]
}

/**
 * The automatic check is due when there is an NVIDIA card and the last check is a day old, missing, or was
 * for other cards. AMD, Intel and other adapters never cause a lookup.
 */
export function isCheckDue(file: DriverFile, gpus: readonly DetectedGpu[], now: Date): boolean {
  const names = nvidiaNames(gpus)
  if (names.length === 0) return false
  const last = file.lastCheck
  if (last === null) return true
  const at = Date.parse(last.at)
  if (Number.isNaN(at) || now.getTime() - at >= DRIVER_CHECK_INTERVAL_MS || at > now.getTime()) return true
  return names.some((n) => !last.results.some((r) => r.gpuName === n))
}

/** When the next automatic check runs (ISO), or null when no card needs one. */
export function nextCheckAt(file: DriverFile, gpus: readonly DetectedGpu[]): string | null {
  if (nvidiaNames(gpus).length === 0 || file.lastCheck === null) return null
  const at = Date.parse(file.lastCheck.at)
  return Number.isNaN(at) ? null : new Date(at + DRIVER_CHECK_INTERVAL_MS).toISOString()
}

/** "Open download page" only opens one of these: a vendor page or an NVIDIA driver page from the lookup. */
export function isAllowedDownloadUrl(url: string): boolean {
  if ((Object.values(VENDOR_PAGES) as string[]).includes(url)) return true
  return nvidiaPageOrNull(url) === url
}

/**
 * A Windows driver version as people know it: NVIDIA's "32.0.15.9144" is "591.44" (the last 5 digits); other
 * vendors' strings are shown as they are. NVIDIA's Windows form is the only one with a 2-digit third part and a
 * 4-digit fourth (AMD's third part has 5 digits, Intel's 3), so the shape alone tells it. Display only: stored
 * versions stay in Windows' form, so comparing them never sees a change that did not happen.
 */
export function shownDriverVersion(windowsVersion: string): string {
  const m = /^\d+\.\d+\.(\d{2})\.(\d{4})$/.exec(windowsVersion)
  if (!m) return windowsVersion
  const last5 = `${m[1]}${m[2]}`.slice(-5)
  return `${Number(last5.slice(0, 3))}.${last5.slice(3)}`
}
