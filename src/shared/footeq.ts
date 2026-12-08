/**
 * footeq: "Game EQ" presets through Equalizer APO (EAPO), a free, GPL equalizer for Windows that the
 * owner installs themselves (https://sourceforge.net/projects/equalizerapo/). Vizor never bundles or
 * installs it.
 *
 * What Vizor touches in EAPO's config folder, and only this:
 *  - its own file `vizor.txt` (the preset now; empty when the preset is Flat, so the EQ is flat), and
 *  - ONE line `Include: vizor.txt` at the end of `config.txt`, added when the owner connects (a copy of
 *    config.txt is kept first as `config.txt.vizor-backup`) and removed, that exact line only, when the
 *    owner disconnects. Nothing else in config.txt is ever changed.
 * EAPO reloads its config by itself when one of these files changes.
 *
 * Syntax (EAPO's Configuration reference): `Preamp: <n> dB`, `Filter: ON PK Fc <Hz> Hz Gain <dB> dB Q <Q>`,
 * `Filter: ON LSC|HSC Fc <Hz> Hz Gain <dB> dB Q <Q>` (Q on shelves since EAPO 1.2.1), `Include: <file>`
 * (relative to the config folder, like the `Include: example.txt` EAPO's own config.txt starts with) and
 * `Device: <pattern>; ...`, where a pattern is space-separated words that must all appear in
 * "Device_name Connection_name GUID" of the output device, and `all` always matches.
 *
 * The presets are generic starting points tuned by hand, not official settings of any game.
 *
 * Pure module (schemas, presets, text): the main process and the renderer use the same code.
 */
import { z } from 'zod'

export const FOOTEQ_FILE = 'footeq.json'
export const FOOTEQ_FILE_VERSION = 1
/** EAPO's download page (the project's own page on SourceForge). */
export const EAPO_DOWNLOAD_URL = 'https://sourceforge.net/projects/equalizerapo/'
/** Vizor's own file in EAPO's config folder. */
export const EAPO_VIZOR_FILE = 'vizor.txt'
export const EAPO_CONFIG_FILE = 'config.txt'
/** The copy of config.txt kept before Vizor adds its line (not .txt, so EAPO's editor does not list it). */
export const EAPO_BACKUP_FILE = 'config.txt.vizor-backup'
/** The one line Vizor adds to config.txt. */
export const EAPO_INCLUDE_LINE = `Include: ${EAPO_VIZOR_FILE}`

export const EQ_BUILTIN_IDS = ['flat', 'footsteps', 'footstepsStrong', 'voice', 'night'] as const
export const EQ_PRESET_IDS = [...EQ_BUILTIN_IDS, 'custom'] as const
export type EqPresetId = (typeof EQ_PRESET_IDS)[number]
export const eqPresetIdSchema = z.enum(EQ_PRESET_IDS)

export const EQ_BAND_TYPES = ['peak', 'lowshelf', 'highshelf'] as const
export type EqBandType = (typeof EQ_BAND_TYPES)[number]
export const EQ_MAX_BANDS = 6
export const EQ_HZ = { min: 20, max: 20000 } as const
export const EQ_DB = { min: -12, max: 12 } as const
export const EQ_Q = { min: 0.3, max: 10 } as const

export const eqBandSchema = z
  .object({
    type: z.enum(EQ_BAND_TYPES),
    hz: z.number().int().min(EQ_HZ.min).max(EQ_HZ.max),
    db: z.number().min(EQ_DB.min).max(EQ_DB.max).multipleOf(0.5),
    q: z.number().min(EQ_Q.min).max(EQ_Q.max)
  })
  .strict()
export type EqBand = z.infer<typeof eqBandSchema>
export const eqBandsSchema = z.array(eqBandSchema).max(EQ_MAX_BANDS)

/**
 * The built-in presets, tuned by hand. In plain words:
 *  - Footsteps: less low rumble (explosions, engines) and a little more of the range where steps,
 *    reloads and the click of gear sit (around 3 kHz), plus some "air" at 7 kHz for direction.
 *  - Footsteps strong: the same, more of it, and some of the boomy low-mids taken out too. Can sound thin.
 *  - Voice clarity: less bass and mud, a bit more of the range that makes speech easy to follow.
 *  - Bass cut (night): much less bass, so explosions do not boom at night. Nothing is boosted.
 */
export const EQ_BUILTIN: Readonly<Record<(typeof EQ_BUILTIN_IDS)[number], readonly EqBand[]>> = {
  flat: [],
  footsteps: [
    { type: 'lowshelf', hz: 120, db: -4, q: 0.7 },
    { type: 'peak', hz: 3000, db: 3, q: 1 },
    { type: 'peak', hz: 7000, db: 3, q: 1.4 }
  ],
  footstepsStrong: [
    { type: 'lowshelf', hz: 150, db: -6, q: 0.7 },
    { type: 'peak', hz: 400, db: -2, q: 1 },
    { type: 'peak', hz: 3000, db: 5, q: 0.9 },
    { type: 'peak', hz: 7000, db: 4, q: 1.2 }
  ],
  voice: [
    { type: 'lowshelf', hz: 100, db: -3, q: 0.7 },
    { type: 'peak', hz: 250, db: -2, q: 1 },
    { type: 'peak', hz: 2000, db: 3, q: 1 },
    { type: 'peak', hz: 4000, db: 2, q: 1.4 }
  ],
  night: [{ type: 'lowshelf', hz: 150, db: -8, q: 0.7 }]
}

/** What a fresh custom preset starts as: a copy of Footsteps. */
export const EQ_CUSTOM_START: readonly EqBand[] = EQ_BUILTIN.footsteps

/** Only the headphones (or another device): EAPO's `Device:` line. The name is kept for the page and the file's comment. */
export const eqDeviceSchema = z.object({ id: z.string().min(1).max(300), name: z.string().min(1).max(120) }).strict()
export type EqDevice = z.infer<typeof eqDeviceSchema>

export const footEqFileSchema = z
  .object({
    version: z.literal(FOOTEQ_FILE_VERSION),
    /** The owner connected Vizor to EAPO (the Include line was added). */
    connected: z.boolean(),
    /** The preset now. A game profile changes it while the game runs and puts it back after. */
    active: eqPresetIdSchema,
    custom: eqBandsSchema,
    /** null: every device EAPO is set up on. */
    device: eqDeviceSchema.nullable()
  })
  .strict()
export type FootEqFile = z.infer<typeof footEqFileSchema>

export function createDefaultFootEqFile(): FootEqFile {
  return { version: FOOTEQ_FILE_VERSION, connected: false, active: 'flat', custom: EQ_CUSTOM_START.map((b) => ({ ...b })), device: null }
}

/** What the page sends to change the custom preset or the device. */
export const footEqPatchSchema = z
  .object({
    custom: eqBandsSchema.optional(),
    device: eqDeviceSchema.nullable().optional()
  })
  .strict()
export type FootEqPatch = z.infer<typeof footEqPatchSchema>

// ---- what the page reads ----------------------------------------------------------------------------

/** EAPO on this PC. `found` means its config folder and config.txt were found. */
export type EapoStatus = 'found' | 'missing' | 'broken'
/** Whether EAPO is set up on the default output device: yes, no, or Vizor cannot tell. */
export type EapoDeviceStatus = 'yes' | 'no' | 'unknown'

export interface EapoInfo {
  status: EapoStatus
  configDir: string | null
  /** Why EAPO looks broken or could not be read, in words. */
  problem: string | null
  /** The default output device now and whether EAPO is set up on it. */
  device: { name: string | null; status: EapoDeviceStatus; why: string | null }
}

export interface FootEqState {
  file: FootEqFile
  eapo: EapoInfo
  /** The Include line is in config.txt now (read from the disk). null: config.txt was not read. */
  includePresent: boolean | null
  /** Why config.txt could not be read, or null. */
  configProblem: string | null
  /** The bands of the preset now and its preamp (dB), for the page. */
  bands: readonly EqBand[]
  preamp: number
  loadError: string | null
  safeMode: boolean
}

// ---- the preamp: how much the preset can boost at most ------------------------------------------------

const FS = 48000

/** The gain in dB of one band at `f` Hz (the RBJ "Audio EQ Cookbook" biquads EAPO uses for PK/LSC/HSC). */
export function bandGainDb(b: EqBand, f: number): number {
  const A = Math.pow(10, b.db / 40)
  const w0 = (2 * Math.PI * b.hz) / FS
  const cs = Math.cos(w0)
  const alpha = Math.sin(w0) / (2 * b.q)
  const sq = 2 * Math.sqrt(A) * alpha
  let c: [number, number, number, number, number, number]
  if (b.type === 'peak') c = [1 + alpha * A, -2 * cs, 1 - alpha * A, 1 + alpha / A, -2 * cs, 1 - alpha / A]
  else if (b.type === 'lowshelf')
    c = [A * (A + 1 - (A - 1) * cs + sq), 2 * A * (A - 1 - (A + 1) * cs), A * (A + 1 - (A - 1) * cs - sq), A + 1 + (A - 1) * cs + sq, -2 * (A - 1 + (A + 1) * cs), A + 1 + (A - 1) * cs - sq]
  else c = [A * (A + 1 + (A - 1) * cs + sq), -2 * A * (A - 1 + (A + 1) * cs), A * (A + 1 + (A - 1) * cs - sq), A + 1 - (A - 1) * cs + sq, 2 * (A - 1 - (A + 1) * cs), A + 1 - (A - 1) * cs - sq]
  const w = (2 * Math.PI * f) / FS
  const mag = (x0: number, x1: number, x2: number): number => {
    const re = x0 + x1 * Math.cos(w) + x2 * Math.cos(2 * w)
    const im = -x1 * Math.sin(w) - x2 * Math.sin(2 * w)
    return re * re + im * im
  }
  return 10 * Math.log10(mag(c[0], c[1], c[2]) / mag(c[3], c[4], c[5]))
}

/** The total gain in dB at `f` Hz. */
export function totalGainDb(bands: readonly EqBand[], f: number): number {
  return bands.reduce((s, b) => s + bandGainDb(b, f), 0)
}

/** The highest total gain between 20 Hz and 20 kHz (0 when nothing is boosted). */
export function maxBoostDb(bands: readonly EqBand[]): number {
  let max = 0
  for (let i = 0; i <= 240; i++) {
    const f = 20 * Math.pow(1000, i / 240)
    max = Math.max(max, totalGainDb(bands, f))
  }
  return max
}

/** The preamp that keeps the loudest part of the preset from clipping: minus the highest boost, rounded up to 0.5 dB. */
export function autoPreamp(bands: readonly EqBand[]): number {
  const max = maxBoostDb(bands)
  if (max <= 0.01) return 0
  return -Math.ceil(max * 2) / 2
}

export function bandsOf(id: EqPresetId, custom: readonly EqBand[]): readonly EqBand[] {
  return id === 'custom' ? custom : EQ_BUILTIN[id]
}

// ---- the text of vizor.txt ----------------------------------------------------------------------------

/** "{a1b2...}": the device's GUID, the last braced part of a Windows endpoint id ("{0.0.0.00000000}.{a1b2...}"). */
export function endpointGuid(id: string): string | null {
  const m = /\.(\{[^{}\s;]+\})$/.exec(id.trim())
  return m?.[1] ?? null
}

const num = (n: number, digits: number): string => String(Number(n.toFixed(digits)))

const FILTER_TYPE: Record<EqBandType, string> = { peak: 'PK', lowshelf: 'LSC', highshelf: 'HSC' }

export function filterLine(b: EqBand): string {
  return `Filter: ON ${FILTER_TYPE[b.type]} Fc ${num(b.hz, 0)} Hz Gain ${num(b.db, 1)} dB Q ${num(b.q, 2)}`
}

/**
 * The text of vizor.txt. Flat (no bands) is the empty text: EAPO then adds nothing. With a device the
 * preset applies to that device only (its GUID is the pattern), and `Device: all` ends the file so a
 * line after the Include in config.txt is not limited to it.
 */
export function eapoText(id: EqPresetId, custom: readonly EqBand[], device: EqDevice | null): string {
  const bands = bandsOf(id, custom)
  if (bands.length === 0) return ''
  const guid = device ? endpointGuid(device.id) : null
  if (device && !guid) throw new Error(`not a playback device id: ${device.id}`)
  const lines = [
    '# Written by Vizor. Vizor replaces this file whenever its Game EQ preset changes: edit the preset in Vizor, not here.',
    `# Preset: ${id}`
  ]
  if (device && guid) lines.push(`# Only for: ${device.name.replace(/[\r\n]/g, ' ')}`, `Device: ${guid}`)
  else lines.push('Device: all')
  lines.push(`Preamp: ${num(autoPreamp(bands), 1)} dB`, ...bands.map(filterLine))
  if (device) lines.push('Device: all')
  return `${lines.join('\r\n')}\r\n`
}

// ---- the Include line in config.txt -------------------------------------------------------------------

// hpeq: the helpers take the included file's name (the headphone EQ has its own file); vizor.txt stays the default.
const includeOf = (file: string) => {
  const want = file.toLowerCase()
  return (line: string): boolean => /^\s*include\s*:\s*(.*?)\s*$/i.exec(line)?.[1]?.toLowerCase() === want
}

export function hasInclude(config: string, file: string = EAPO_VIZOR_FILE): boolean {
  return config.split(/\r?\n/).some(includeOf(file))
}

/** config.txt with Vizor's line added at the end. Unchanged when it is already there. The file's line endings are kept. */
export function addInclude(config: string, file: string = EAPO_VIZOR_FILE): { text: string; changed: boolean } {
  if (hasInclude(config, file)) return { text: config, changed: false }
  const eol = config.includes('\r\n') || !config.includes('\n') ? '\r\n' : '\n'
  const body = config.length === 0 || config.endsWith('\n') ? config : `${config}${eol}`
  return { text: `${body}${file === EAPO_VIZOR_FILE ? EAPO_INCLUDE_LINE : `Include: ${file}`}${eol}`, changed: true }
}

/** config.txt without Vizor's line (every copy of exactly that line). Nothing else changes. */
export function removeInclude(config: string, file: string = EAPO_VIZOR_FILE): { text: string; changed: boolean } {
  if (!hasInclude(config, file)) return { text: config, changed: false }
  const isOurLine = includeOf(file)
  const parts = config.split(/(\r?\n)/)
  const out: string[] = []
  for (let i = 0; i < parts.length; i += 2) {
    const line = parts[i] ?? ''
    const eol = parts[i + 1] ?? ''
    if (isOurLine(line)) continue
    out.push(line, eol)
  }
  return { text: out.join(''), changed: true }
}
