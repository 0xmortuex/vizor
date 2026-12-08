/**
 * dpcdoc: the stutter driver finder and crackle doctor (one engine, two entry points: Doctor and Audio).
 *
 * Like LatencyMon or xperf's DPC/ISR summary: the admin helper records a short kernel trace with Windows'
 * own Windows Performance Recorder (wpr.exe), reads it with Windows' own ETW consumer API, and sends back
 * the time each driver spent in DPCs (deferred procedure calls) and ISRs (interrupt service routines).
 * While a DPC or ISR runs, that processor does nothing else: a long one delays the game's frame (stutter)
 * or the audio buffer (crackle, pops).
 *
 * This file holds the shapes, the driver table and the pure analysis, so the renderer bundle stays free of
 * Node modules. Recording: src/helper/dpcdoc.ts; reading the trace: src/helper/etl-read.ts and
 * src/main/dpcdoc/aggregate.ts; the service: src/main/dpcdoc/service.ts.
 */
import { z } from 'zod'

// ---- what the helper sends back -------------------------------------------------------------------------

/** The duration limits counted per driver (µs). */
export const DPC_LIMITS_US = [500, 1000, 2000] as const

export const dpcStatSchema = z
  .object({
    count: z.number().int().nonnegative(),
    /** Total time in µs. */
    totalUs: z.number().nonnegative().finite(),
    /** The longest single one in µs. */
    maxUs: z.number().nonnegative().finite(),
    /** How many took longer than 500, 1000 and 2000 µs. */
    over500: z.number().int().nonnegative(),
    over1000: z.number().int().nonnegative(),
    over2000: z.number().int().nonnegative()
  })
  .strict()
export type DpcStat = z.infer<typeof dpcStatSchema>

/** The most drivers the helper sends; the rest are summed into one "other drivers" line. */
export const DPC_MAX_MODULES = 100
/** The name used for routines that lie in no known driver. */
export const UNKNOWN_MODULE = '?'
/** The name of the line the drivers past DPC_MAX_MODULES are summed into. */
export const OTHER_MODULES = '*'

export const dpcModuleRawSchema = z
  .object({
    /** The driver's file name, lower case ("ndis.sys"), UNKNOWN_MODULE or OTHER_MODULES. */
    file: z.string().min(1).max(128),
    /** The full path as the trace has it ("\SystemRoot\System32\drivers\ndis.sys"); empty when unknown. */
    path: z.string().max(300),
    dpc: dpcStatSchema,
    isr: dpcStatSchema
  })
  .strict()
export type DpcModuleRaw = z.infer<typeof dpcModuleRawSchema>

export const DPC_CLOCKS = ['qpc', 'system', 'cycle'] as const
export type DpcClock = (typeof DPC_CLOCKS)[number]

export const dpcRawSchema = z
  .object({
    /** How long the trace covered, in seconds (first to last event). */
    seconds: z.number().nonnegative().finite(),
    /** Logical processors of the PC (from the trace header). */
    cpus: z.number().int().positive().max(4096),
    /** The trace's clock. */
    clock: z.enum(DPC_CLOCKS),
    /** Events read in all, and DPC/ISR events among them. */
    events: z.number().int().nonnegative(),
    dpcIsrEvents: z.number().int().nonnegative(),
    /** DPC/ISR events skipped because their length made no sense (a clock jump or a broken event). */
    skipped: z.number().int().nonnegative(),
    /** Events and buffers Windows reported as lost while recording. */
    eventsLost: z.number().int().nonnegative(),
    buffersLost: z.number().int().nonnegative(),
    /** Kernel drivers the trace named (loaded images). */
    images: z.number().int().nonnegative(),
    modules: z.array(dpcModuleRawSchema).max(DPC_MAX_MODULES + 2)
  })
  .strict()
export type DpcRaw = z.infer<typeof dpcRawSchema>

export function emptyStat(): DpcStat {
  return { count: 0, totalUs: 0, maxUs: 0, over500: 0, over1000: 0, over2000: 0 }
}

/** Count one DPC or ISR of this length into a stat (changes it). */
export function addToStat(s: DpcStat, us: number): void {
  s.count++
  s.totalUs += us
  if (us > s.maxUs) s.maxUs = us
  if (us > 500) s.over500++
  if (us > 1000) s.over1000++
  if (us > 2000) s.over2000++
}

/** Sum of two stats (a new object). */
export function mergeStats(a: DpcStat, b: DpcStat): DpcStat {
  return {
    count: a.count + b.count,
    totalUs: a.totalUs + b.totalUs,
    maxUs: Math.max(a.maxUs, b.maxUs),
    over500: a.over500 + b.over500,
    over1000: a.over1000 + b.over1000,
    over2000: a.over2000 + b.over2000
  }
}

// ---- which driver is it ---------------------------------------------------------------------------------

export const DPC_CATEGORIES = ['network', 'graphics', 'audio', 'storage', 'usb', 'power', 'system', 'other'] as const
export type DpcCategory = (typeof DPC_CATEGORIES)[number]

/** The finer kind, which picks the sentence and the fixes. */
export const DPC_KINDS = ['wifi', 'ethernet', 'network', 'vpn', 'graphics', 'audio', 'storage', 'usb', 'input', 'framework', 'power', 'system', 'other'] as const
export type DpcKind = (typeof DPC_KINDS)[number]

const KIND_CATEGORY: Record<DpcKind, DpcCategory> = {
  wifi: 'network',
  ethernet: 'network',
  network: 'network',
  vpn: 'network',
  graphics: 'graphics',
  audio: 'audio',
  storage: 'storage',
  usb: 'usb',
  input: 'usb',
  framework: 'usb',
  power: 'power',
  system: 'system',
  other: 'other'
}

interface DriverRule {
  re: RegExp
  kind: DpcKind
  /** The maker, a name (not translated); null for Windows' own drivers. */
  vendor: string | null
}

/**
 * Known kernel drivers by file name. First match wins, so the specific names come before the broad ones
 * (Realtek audio "rtkvhd64.sys" before Realtek network "rt*.sys").
 */
export const DRIVER_RULES: readonly DriverRule[] = [
  // audio
  { re: /^(hdaudbus|hdaudio|portcls|drmk|ks|ksthunk|usbaudio|usbaudio2|audiokse)\.sys$/, kind: 'audio', vendor: null },
  { re: /^rtkvhd\w*\.sys$|^rtkvac\w*\.sys$|^rtkhdaud\w*\.sys$/, kind: 'audio', vendor: 'Realtek' },
  { re: /^nvhda\w*\.sys$/, kind: 'audio', vendor: 'NVIDIA' },
  { re: /^(atihdw\w*|amdhdaud\w*|amdacpbus|amdacpksd\w*)\.sys$/, kind: 'audio', vendor: 'AMD' },
  { re: /^(intcaudiobus|intcdaud|intcoed|intcusb\w*|intcsst\w*|intcbtau)\.sys$/, kind: 'audio', vendor: 'Intel' },
  { re: /^chdrt\w*\.sys$/, kind: 'audio', vendor: 'Conexant' },
  { re: /^(vbaudio\w*|vbvoicemeeter\w*|vbmatrix\w*)\.sys$/, kind: 'audio', vendor: 'VB-Audio' },
  { re: /^(cmudax\w*|cmuda\w*)\.sys$/, kind: 'audio', vendor: 'C-Media' },
  { re: /^(ctaud\w*|ctsfm\w*|ha20x\w*|sbz\w*)\.sys$/, kind: 'audio', vendor: 'Creative' },
  { re: /^(stwrt\w*|sthda\w*)\.sys$/, kind: 'audio', vendor: 'IDT' },
  { re: /^tusbaudio\w*\.sys$/, kind: 'audio', vendor: 'Thesycon' },
  { re: /^focusrite\w*\.sys$/, kind: 'audio', vendor: 'Focusrite' },
  { re: /^(nahimic\w*|a-volute\w*)\.sys$/, kind: 'audio', vendor: 'Nahimic' },
  // graphics
  { re: /^nvlddmkm\.sys$/, kind: 'graphics', vendor: 'NVIDIA' },
  { re: /^(amdkmdag|atikmdag|atikmpag|amdkmpfd)\.sys$/, kind: 'graphics', vendor: 'AMD' },
  { re: /^(igdkmd\w*|igfx\w*)\.sys$/, kind: 'graphics', vendor: 'Intel' },
  { re: /^(dxgkrnl|dxgmms1|dxgmms2|basicdisplay|basicrender|watchdog)\.sys$/, kind: 'graphics', vendor: null },
  // Wi-Fi
  { re: /^(netwtw\w*|netwbw\w*|netwns\w*|netwlv\w*|netwsw\w*)\.sys$/, kind: 'wifi', vendor: 'Intel' },
  { re: /^(rtwlan\w*|rtwlane\w*|rtwlanu\w*|rtl8\d{2,3}\w*)\.sys$/, kind: 'wifi', vendor: 'Realtek' },
  { re: /^(athw\w*|athr\w*|qcamain\w*|qcwlan\w*)\.sys$/, kind: 'wifi', vendor: 'Qualcomm (Killer)' },
  { re: /^bcmwl\w*\.sys$/, kind: 'wifi', vendor: 'Broadcom' },
  { re: /^(mtkwl\w*|mtkwecx\w*)\.sys$/, kind: 'wifi', vendor: 'MediaTek' },
  { re: /^mrvl\w*\.sys$/, kind: 'wifi', vendor: 'Marvell' },
  { re: /^(nwifi|wdiwifi|vwifibus|vwififlt)\.sys$/, kind: 'wifi', vendor: null },
  // Ethernet
  { re: /^e2x\w*\.sys$/, kind: 'ethernet', vendor: 'Killer' },
  { re: /^(e1[a-z]\d\w*|e2f\w*|e1000\w*|ixgb\w*|ixn\w*)\.sys$/, kind: 'ethernet', vendor: 'Intel' },
  { re: /^(rt\d+x\d+|rt\w*cx\w*|rtux\w*|rtevo\w*|rt64win7|rt86win7|rtnic64)\.sys$/, kind: 'ethernet', vendor: 'Realtek' },
  { re: /^(l1c\w*|l1e\w*|l2c\w*|alx\w*)\.sys$/, kind: 'ethernet', vendor: 'Qualcomm Atheros' },
  { re: /^(aqnic\w*|aqtion\w*)\.sys$/, kind: 'ethernet', vendor: 'Marvell AQtion' },
  // VPN and virtual network
  { re: /^(wintun|wireguard)\.sys$/, kind: 'vpn', vendor: 'WireGuard' },
  { re: /^tap\w*\.sys$/, kind: 'vpn', vendor: 'OpenVPN' },
  { re: /^(npcap|npf)\.sys$/, kind: 'vpn', vendor: 'Npcap' },
  { re: /^(vmswitch|vmsproxy|vmsvsp|vmnetadapter\w*|vmnetbridge)\.sys$/, kind: 'vpn', vendor: null },
  // Windows' network layer
  { re: /^(ndis|tcpip|netio|afd|afunix|ndiswan|wfplwfs|pacer|netbt|tdx|ndisuio|mslldp|rasl2tp|raspppoe|ndproxy|fwpkclnt)\.sys$/, kind: 'network', vendor: null },
  // storage
  { re: /^(storport|stornvme|storahci|ataport|atapi|disk|classpnp|partmgr|volmgr|volsnap|ntfs|fltmgr|spaceport|msahci|pciide|pciidex|nvme\w*)\.sys$/, kind: 'storage', vendor: null },
  { re: /^iastor\w*\.sys$/, kind: 'storage', vendor: 'Intel (RST)' },
  { re: /^secnvme\.sys$/, kind: 'storage', vendor: 'Samsung' },
  { re: /^(amd_sata|amdsata|amdxata|rcraid|rcbottom|amdsbs)\.sys$/, kind: 'storage', vendor: 'AMD' },
  // USB and input
  { re: /^(usbxhci|ucx01000|usbport|usbhub|usbhub3|usbehci|usbohci|usbuhci|usbccgp|usbstor|uaspstor|winusb)\.sys$/, kind: 'usb', vendor: null },
  { re: /^(amdxhc\w*|amdhub\w*)\.sys$/, kind: 'usb', vendor: 'AMD' },
  { re: /^(asmtxhci|asmthub3|asmtsata)\.sys$/, kind: 'usb', vendor: 'ASMedia' },
  { re: /^(iusb3\w*)\.sys$/, kind: 'usb', vendor: 'Intel' },
  { re: /^(hidusb|hidclass|mouhid|kbdhid|mouclass|kbdclass|hidparse|hidi2c|xboxgip|xinputhid|dc1-controller)\.sys$/, kind: 'input', vendor: null },
  { re: /^(lghub\w*|logi\w*)\.sys$/, kind: 'input', vendor: 'Logitech' },
  { re: /^(rz\w*|razer\w*)\.sys$/, kind: 'input', vendor: 'Razer' },
  { re: /^(corsair\w*|cvirtualhid\w*)\.sys$/, kind: 'input', vendor: 'Corsair' },
  { re: /^(wdf01000|wdfldr)\.sys$/, kind: 'framework', vendor: null },
  // power, chipset, BIOS
  { re: /^(acpi|acpiex|intelppm|amdppm|processr|pci|pdc|intelpep|amdpep|pep\w*|msgpioclx|gpioclx0101|cmbatt|battc|uefi|acpitime)\.sys$/, kind: 'power', vendor: null },
  { re: /^(iagpio\w*|ialpss\w*|iai2c\w*|intelpmax\w*|heci\w*|teedriver\w*)\.sys$/, kind: 'power', vendor: 'Intel' },
  { re: /^(amdgpio\w*|amdi2c\w*|amdpsp\w*|amdpcidev\w*|amdpmf\w*)\.sys$/, kind: 'power', vendor: 'AMD' },
  // Windows itself
  { re: /^(ntoskrnl|ntkrnlmp|ntkrnlpa|ntkrpamp|ntkrla57)\.exe$|^hal\.dll$|^(cng|clipsp|ksecdd|wd|wdfilter|netadaptercx|msrpc|tm|clfs|ci)\.sys$/, kind: 'system', vendor: null }
]

export interface DriverInfo {
  kind: DpcKind
  category: DpcCategory
  vendor: string | null
}

/** Which kind of driver a file name is, and who makes it (other/null when not in the table). */
export function driverInfo(file: string): DriverInfo {
  const name = file.toLowerCase()
  for (const rule of DRIVER_RULES) {
    if (rule.re.test(name)) return { kind: rule.kind, category: KIND_CATEGORY[rule.kind], vendor: rule.vendor }
  }
  return { kind: 'other', category: 'other', vendor: null }
}

/** The file name of a path as a trace writes it ("\SystemRoot\System32\drivers\NDIS.SYS" -> "ndis.sys"). */
export function moduleFileName(path: string): string {
  const parts = path.split(/[\\/]/)
  return (parts[parts.length - 1] ?? '').toLowerCase()
}

// ---- the verdict ----------------------------------------------------------------------------------------

/**
 * Limits, in µs. Rules of thumb used by LatencyMon and audio makers: a single DPC or ISR over ~1 ms already
 * shows as a frame hitch in a game, and many over 0.5 ms add up to stutter. Audio buffers are usually
 * 3-10 ms; a DPC/ISR over ~2 ms (or many over 1 ms) can make a buffer late, which is heard as a crackle or pop.
 */
export const DPC_THRESHOLDS = {
  /** Stutter risk: one longer than this... */
  stutterSingleUs: 1000,
  /** ...or this many per minute longer than 500 µs. */
  stutterFrequentPerMin: 10,
  /** Audio risk: one longer than this... */
  crackleSingleUs: 2000,
  /** ...or this many per minute longer than 1000 µs. */
  crackleFrequentPerMin: 3,
  /** Below this, a driver is shown as fine even at Advanced. */
  noticeUs: 250
} as const

export type DpcFocus = 'stutter' | 'audio'
export type DpcSeverity = 'high' | 'medium' | 'low'

export interface DpcModuleReport {
  file: string
  path: string
  kind: DpcKind
  category: DpcCategory
  vendor: string | null
  dpc: DpcStat & { avgUs: number }
  isr: DpcStat & { avgUs: number }
  /** The longest single DPC or ISR (µs). */
  maxUs: number
  /** DPC + ISR time (µs). */
  totalUs: number
  /** Share of all DPC + ISR time in the trace (0-100). */
  sharePct: number
  /** Share of all processor time in the trace (0-100). */
  cpuPct: number
  /** Over 500 µs / over 1000 µs, per minute. */
  over500PerMin: number
  over1000PerMin: number
  stutterRisk: boolean
  crackleRisk: boolean
  severity: DpcSeverity
}

export interface DpcReport {
  seconds: number
  cpus: number
  clock: DpcClock
  events: number
  dpcIsrEvents: number
  skipped: number
  eventsLost: number
  buffersLost: number
  images: number
  /** Every driver, worst first. */
  modules: DpcModuleReport[]
  /** Drivers with a stutter risk / audio risk, worst first. */
  stutter: DpcModuleReport[]
  crackle: DpcModuleReport[]
  /** The single worst driver (highest single DPC/ISR), null when the trace has none. */
  worst: DpcModuleReport | null
  /** No DPC/ISR events at all: the trace did not record what it should. */
  empty: boolean
  /** Windows dropped events while recording: the numbers may be low. */
  lossy: boolean
}

function withAvg(s: DpcStat): DpcStat & { avgUs: number } {
  return { ...s, avgUs: s.count === 0 ? 0 : s.totalUs / s.count }
}

function rank(a: DpcModuleReport, b: DpcModuleReport): number {
  return b.maxUs - a.maxUs || b.totalUs - a.totalUs || a.file.localeCompare(b.file)
}

/** The analysis: per driver its numbers, its kind, and whether it risks stutter or audio crackle. Pure. */
export function analyzeDpc(raw: DpcRaw): DpcReport {
  const minutes = raw.seconds / 60
  let allUs = 0
  for (const m of raw.modules) allUs += m.dpc.totalUs + m.isr.totalUs
  const cpuUs = raw.seconds * 1e6 * raw.cpus
  const modules = raw.modules
    .filter((m) => m.dpc.count + m.isr.count > 0)
    .map((m): DpcModuleReport => {
      const info = m.file === UNKNOWN_MODULE || m.file === OTHER_MODULES ? { kind: 'other' as const, category: 'other' as const, vendor: null } : driverInfo(m.file)
      const maxUs = Math.max(m.dpc.maxUs, m.isr.maxUs)
      const totalUs = m.dpc.totalUs + m.isr.totalUs
      const perMin = (n: number): number => (minutes > 0 ? n / minutes : 0)
      const over500PerMin = perMin(m.dpc.over500 + m.isr.over500)
      const over1000PerMin = perMin(m.dpc.over1000 + m.isr.over1000)
      const t = DPC_THRESHOLDS
      const stutterRisk = maxUs > t.stutterSingleUs || over500PerMin >= t.stutterFrequentPerMin
      const crackleRisk = maxUs > t.crackleSingleUs || over1000PerMin >= t.crackleFrequentPerMin
      const severity: DpcSeverity = crackleRisk || over1000PerMin >= t.stutterFrequentPerMin ? 'high' : stutterRisk ? 'medium' : 'low'
      return {
        file: m.file,
        path: m.path,
        ...info,
        dpc: withAvg(m.dpc),
        isr: withAvg(m.isr),
        maxUs,
        totalUs,
        sharePct: allUs > 0 ? (totalUs / allUs) * 100 : 0,
        cpuPct: cpuUs > 0 ? (totalUs / cpuUs) * 100 : 0,
        over500PerMin,
        over1000PerMin,
        stutterRisk,
        crackleRisk,
        severity
      }
    })
    .sort(rank)
  // "Unknown" and "other drivers" can not be fixed by name: never the headline.
  const nameable = modules.filter((m) => m.file !== UNKNOWN_MODULE && m.file !== OTHER_MODULES)
  return {
    seconds: raw.seconds,
    cpus: raw.cpus,
    clock: raw.clock,
    events: raw.events,
    dpcIsrEvents: raw.dpcIsrEvents,
    skipped: raw.skipped,
    eventsLost: raw.eventsLost,
    buffersLost: raw.buffersLost,
    images: raw.images,
    modules,
    stutter: nameable.filter((m) => m.stutterRisk),
    crackle: nameable.filter((m) => m.crackleRisk),
    worst: nameable[0] ?? null,
    empty: raw.dpcIsrEvents === 0,
    lossy: raw.eventsLost > 0 || raw.buffersLost > 0
  }
}

/** The drivers to name for one entry point, worst first (at most `limit`). */
export function culprits(report: DpcReport, focus: DpcFocus, limit = 3): DpcModuleReport[] {
  return (focus === 'audio' ? report.crackle : report.stutter).slice(0, limit)
}

/** "3.2 ms" for 3200 µs, "850 µs" below a millisecond (numbers only; the unit words are added by the caller). */
export function splitDuration(us: number): { value: number; unit: 'ms' | 'us' } {
  return us >= 1000 ? { value: Math.round(us / 100) / 10, unit: 'ms' } : { value: Math.round(us), unit: 'us' }
}

/** The fixes offered per kind, in order (i18n keys under dpcdoc.fix.*). */
export const DPC_FIXES: Record<DpcKind, readonly string[]> = {
  wifi: ['updateVendor', 'wifiPower', 'ethernet'],
  ethernet: ['updateVendor', 'eee', 'disableUnused'],
  network: ['networkLayer', 'disableUnused'],
  vpn: ['vpn', 'updateVendor'],
  graphics: ['updateVendorClean', 'pcieLink', 'msiMode'],
  audio: ['updateVendor', 'disableAudio', 'bufferSize'],
  storage: ['updateStorage', 'pcieLink'],
  usb: ['unplugUsb', 'chipset', 'usbPower'],
  input: ['unplugUsb', 'deviceSoftware', 'usbPower'],
  framework: ['unplugUsb', 'chipset'],
  power: ['bios', 'chipset', 'powerPlan'],
  system: ['windowsUpdate', 'chipset'],
  other: ['updateDevice', 'disableUnused']
}

// ---- the service's state, as the pages see it ----------------------------------------------------------

/** How long a test can record (seconds). */
export const DPC_SECONDS = [30, 60] as const
export type DpcSeconds = (typeof DPC_SECONDS)[number]
export const dpcSecondsSchema = z.union([z.literal(30), z.literal(60)])
export const dpcFocusSchema = z.enum(['stutter', 'audio'])

export type DpcPhase = 'idle' | 'starting' | 'recording' | 'analyzing' | 'done' | 'error'

export interface DpcDocSnapshot {
  phase: DpcPhase
  /** Which entry point started the test (the other card shows it too). */
  focus: DpcFocus | null
  seconds: DpcSeconds | null
  /** ms since epoch; null when not recording. */
  startedAt: number | null
  endsAt: number | null
  report: DpcReport | null
  /** When the last report was made (ms since epoch). */
  finishedAt: number | null
  /** The last failure, in plain words. */
  error: string | null
  /** Safe mode: a fake recording with sample data. */
  safeMode: boolean
}

/** Seconds left of a recording at `now` (0 when done or not recording). */
export function secondsLeft(s: Pick<DpcDocSnapshot, 'phase' | 'endsAt'>, now: number): number {
  if (s.phase !== 'recording' || s.endsAt === null) return 0
  return Math.max(0, Math.ceil((s.endsAt - now) / 1000))
}

/** Share of the recording done at `now` (0-1). */
export function recordingProgress(s: Pick<DpcDocSnapshot, 'phase' | 'startedAt' | 'endsAt'>, now: number): number {
  if (s.phase !== 'recording' || s.startedAt === null || s.endsAt === null || s.endsAt <= s.startedAt) return s.phase === 'analyzing' || s.phase === 'done' ? 1 : 0
  return Math.min(1, Math.max(0, (now - s.startedAt) / (s.endsAt - s.startedAt)))
}
