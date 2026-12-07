/**
 * dlpause: "Pause downloads while I play" (Network page, off by default).
 *
 * What Vizor changes, and only this: Windows' documented Delivery Optimization policy
 * "Maximum Background Download Bandwidth (in KB/s)" (DOMaxBackgroundDownloadBandwidth under
 * HKLM\SOFTWARE\Policies\Microsoft\Windows\DeliveryOptimization), set to a small limit while a game runs
 * and put back exactly as it was (value and key) when the last game closes, when Vizor quits, or at the
 * next start after a crash. It goes through the admin helper and is written to the change journal first.
 *
 * What Vizor only reads and advises on: Steam's "Allow downloads during gameplay" (config.vdf, read only,
 * never written) and the Epic Games Launcher (no supported way to pause it from outside).
 *
 * Shapes, the file schema and pure helpers only, so the renderer bundle stays free of Node modules.
 */
import { z } from 'zod'
import type { SlowdownMoment } from './recap-slowdowns'

export const DLPAUSE_FILE = 'dlpause.json'
export const DLPAUSE_FILE_VERSION = 1

/** The policy key and value (Policy CSP DeliveryOptimization/DOMaxBackgroundDownloadBandwidth, DeliveryOptimization.admx). */
export const DO_POLICY_KEY = 'HKLM\\SOFTWARE\\Policies\\Microsoft\\Windows\\DeliveryOptimization'
export const DO_VALUE_NAME = 'DOMaxBackgroundDownloadBandwidth'
/** The limit while a game runs, in KB/s. 0 would mean "no limit" to Windows, so a pause is a small limit. */
export const DO_CAP_KBPS = 50
export const DWORD_MAX = 4294967295

/** Opens Steam's Downloads page (Valve's documented steam://open/<component>). */
export const STEAM_DOWNLOADS_URL = 'steam://open/downloads'

export const DLPAUSE_SOURCES = ['windows', 'steam', 'epic'] as const
export type DlPauseSource = (typeof DLPAUSE_SOURCES)[number]

// ---- the policy value as read --------------------------------------------------------------------

export const doStateSchema = z
  .object({
    keyExists: z.boolean(),
    /** absent: the value is not there; dword: a number; other: a value of another type (left alone). */
    kind: z.enum(['absent', 'dword', 'other']),
    value: z.number().int().min(0).max(DWORD_MAX).nullable()
  })
  .strict()
  .refine((s) => (s.kind === 'dword') === (s.value !== null), { message: 'a dword has a value, nothing else has one' })
  .refine((s) => s.keyExists || s.kind === 'absent', { message: 'a value needs its key' })
export type DoState = z.infer<typeof doStateSchema>

/** What happens at a game start for this value. */
export type DoPlan = 'apply' | 'already-limited' | 'unknown-type'

/** Only "no limit" is changed: absent, or 0 (which Windows reads as "no limit"). A limit someone set is left alone. */
export function planFor(s: DoState): DoPlan {
  if (s.kind === 'absent') return 'apply'
  if (s.kind === 'other') return 'unknown-type'
  return s.value === 0 ? 'apply' : 'already-limited'
}

export function sameState(a: DoState, b: DoState): boolean {
  return a.kind === b.kind && a.value === b.value
}

export function isOurLimit(s: DoState, cap: number): boolean {
  return s.kind === 'dword' && s.value === cap
}

/** How the helper puts a state back: the value to write (null = remove it), and whether to remove the key when it is empty. */
export function restoreCommandFor(before: DoState): { value: number | null; removeEmptyKey: boolean } {
  if (before.kind === 'dword' && before.value !== null) return { value: before.value, removeEmptyKey: false }
  return { value: null, removeEmptyKey: !before.keyExists }
}

// ---- the file ------------------------------------------------------------------------------------

export const dlPauseSettingsSchema = z
  .object({
    enabled: z.boolean().default(false),
    /** Limit Windows' background downloads (the only source Vizor changes). */
    windows: z.boolean().default(true),
    /** Check Steam's own setting and advise. */
    steam: z.boolean().default(true),
    /** Advise about the Epic Games Launcher. */
    epic: z.boolean().default(true)
  })
  .strict()
export type DlPauseSettings = z.infer<typeof dlPauseSettingsSchema>

export const dlPauseActiveSchema = z
  .object({
    gameId: z.string().min(1).max(80),
    gameName: z.string().max(120),
    startedAt: z.string(),
    journalId: z.string().max(80),
    cap: z.number().int().min(1).max(DWORD_MAX),
    before: doStateSchema,
    /** applying = written before the helper was asked: a crash then may or may not have changed it. */
    phase: z.enum(['applying', 'on'])
  })
  .strict()
export type DlPauseActive = z.infer<typeof dlPauseActiveSchema>

export const DLPAUSE_EVENTS = ['applied', 'restored', 'recovered', 'already-limited', 'unknown-type', 'apply-failed', 'restore-failed', 'changed-since', 'already-back'] as const
export type DlPauseEvent = (typeof DLPAUSE_EVENTS)[number]

export const dlPauseLogEntrySchema = z
  .object({
    at: z.string(),
    event: z.enum(DLPAUSE_EVENTS),
    gameName: z.string().max(120).nullable(),
    detail: z.string().max(600).nullable()
  })
  .strict()
export type DlPauseLogEntry = z.infer<typeof dlPauseLogEntrySchema>
export const DLPAUSE_LOG_MAX = 30

export const dlPauseFileSchema = z
  .object({
    version: z.literal(DLPAUSE_FILE_VERSION),
    settings: dlPauseSettingsSchema,
    active: dlPauseActiveSchema.nullable(),
    log: z.array(dlPauseLogEntrySchema).max(DLPAUSE_LOG_MAX)
  })
  .strict()
export type DlPauseFile = z.infer<typeof dlPauseFileSchema>

export function createDefaultDlPauseFile(): DlPauseFile {
  return { version: DLPAUSE_FILE_VERSION, settings: dlPauseSettingsSchema.parse({}), active: null, log: [] }
}

export function appendDlLog(log: readonly DlPauseLogEntry[], entry: DlPauseLogEntry): DlPauseLogEntry[] {
  return [...log, entry].slice(-DLPAUSE_LOG_MAX)
}

export const dlPauseSettingsPatchSchema = z
  .object({ enabled: z.boolean().optional(), windows: z.boolean().optional(), steam: z.boolean().optional(), epic: z.boolean().optional() })
  .strict()
export type DlPauseSettingsPatch = z.infer<typeof dlPauseSettingsPatchSchema>

// ---- the launchers (read only) -------------------------------------------------------------------

export interface SteamInfo {
  installed: boolean
  running: boolean
  /** Steam's "Allow downloads during gameplay"; null when it could not be read. Absent in the file = Steam's default (off). */
  allowsDuringGameplay: boolean | null
  problem: string | null
}

export interface EpicInfo {
  installed: boolean
  running: boolean
}

/**
 * Steam's "Allow downloads during gameplay" from the text of Steam\config\config.vdf. The key is absent
 * until it was changed once; Steam's default is off. Returns null when the value is there but is not 0/1.
 */
export function steamAllowsDuringGameplay(vdf: string): boolean | null {
  const m = /"AllowDownloadsDuringGameplay"\s+"([^"]*)"/i.exec(vdf)
  if (!m) return false
  if (m[1] === '1') return true
  if (m[1] === '0') return false
  return null
}

// ---- what the page gets ----------------------------------------------------------------------------

export interface DlPauseSnapshot {
  settings: DlPauseSettings
  active: DlPauseActive | null
  /** The policy value now; null when it could not be read (stateError says why). */
  state: DoState | null
  stateError: string | null
  /** Windows edition id ("Professional", "Core" ...); Microsoft documents the policy for Pro, Enterprise and Education. */
  edition: string | null
  steam: SteamInfo
  epic: EpicInfo
  cap: number
  /** Newest first. */
  log: DlPauseLogEntry[]
  loadError: string | null
  safeMode: boolean
}

/** Home editions ("Core...") are not in Microsoft's list for this policy. */
export function editionMayIgnore(edition: string | null): boolean {
  return edition !== null && /^core/i.test(edition)
}

// ---- the recap suggestion ------------------------------------------------------------------------------

/**
 * Whether a finished game's recap should suggest "Pause downloads while I play": a ping spike whose
 * recorded cause is a busy connection ('network'), or a ping spike with no cause recorded. Windows does not
 * say which program used the network, so this never names one.
 */
export function downloadSuggestion(moments: readonly SlowdownMoment[]): 'busy-network' | 'ping-spike' | null {
  const pings = moments.filter((m) => m.kind === 'ping')
  if (pings.some((m) => m.cause.type === 'kind' && m.cause.kind === 'network')) return 'busy-network'
  if (pings.some((m) => m.cause.type === 'none')) return 'ping-spike'
  return null
}
