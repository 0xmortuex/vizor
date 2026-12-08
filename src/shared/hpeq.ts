/**
 * hpeq: Headphone EQ by model. The owner picks their headphones; Vizor downloads the matching correction
 * from the AutoEq project (https://github.com/jaakkopasanen/AutoEq, MIT license, by Jaakko Pasanen; the
 * measurements are by the source named with each model) and plays it through Equalizer APO, the same way
 * the Game EQ (footeq) does.
 *
 * Nothing of AutoEq is bundled. At runtime Vizor reads, from the AutoEq repository on GitHub:
 *  - `results/INDEX.md`: one line per result, `- [Name](./<source>/<rig or type>/<Name>) by <source>[ on <rig>]`;
 *  - `results/<path>/<last folder> ParametricEQ.txt`: the correction in Equalizer APO's syntax
 *    (`Preamp: -6.0 dB`, then `Filter N: ON PK|LSC|HSC Fc <Hz> Hz Gain <dB> dB Q <Q>`).
 * Both are checked strictly before anything is written, then kept in Vizor's data folder (autoeq-cache).
 *
 * In EAPO's config folder the headphone EQ has its own file `vizor-headphone.txt` and its own line
 * `Include: vizor-headphone.txt` in config.txt (a copy of config.txt is kept first as
 * config.txt.vizor-hpeq-backup). It is a base layer: the Game EQ's vizor.txt stacks on top. Each file has its
 * own preamp large enough for its own boosts, and EAPO adds preamps up, so the two together never clip.
 *
 * Pure module: the main process and the renderer use the same code.
 */
import { z } from 'zod'
import { bandGainDb, eqDeviceSchema, endpointGuid, type EqDevice } from './footeq'

export const HPEQ_FILE = 'hpeq.json'
export const HPEQ_FILE_VERSION = 1
/** Vizor's headphone file in EAPO's config folder, and the copy of config.txt kept before its line is added. */
export const EAPO_HPEQ_FILE = 'vizor-headphone.txt'
export const EAPO_HPEQ_BACKUP_FILE = 'config.txt.vizor-hpeq-backup'
/** The folder in Vizor's data folder where the downloaded AutoEq files are kept. */
export const AUTOEQ_CACHE_DIR = 'autoeq-cache'
export const AUTOEQ_INDEX_CACHE = 'INDEX.md'

export const AUTOEQ_REPO_URL = 'https://github.com/jaakkopasanen/AutoEq'
export const AUTOEQ_RAW_BASE = 'https://raw.githubusercontent.com/jaakkopasanen/AutoEq/master/results/'
export const AUTOEQ_INDEX_URL = `${AUTOEQ_RAW_BASE}INDEX.md`
export const AUTOEQ_LICENSE = 'MIT'
/** INDEX.md is about 850 kB (2026); a much bigger answer is not the index. */
export const AUTOEQ_INDEX_MAX_BYTES = 8 * 1024 * 1024
/** A ParametricEQ.txt is a few hundred bytes. */
export const AUTOEQ_PROFILE_MAX_BYTES = 16 * 1024
export const HPEQ_SEARCH_LIMIT = 40

// ---- the models (INDEX.md) ----------------------------------------------------------------------------

const segment = z
  .string()
  .min(1)
  .max(200)
  .refine((s) => s !== '.' && s !== '..' && ![...s].some((c) => c === '/' || c === '\\' || c.charCodeAt(0) < 32), 'not a folder name')

export const hpModelSchema = z
  .object({
    name: z.string().min(1).max(200),
    /** Who measured it (oratory1990, crinacle, Rtings…). */
    source: z.string().min(1).max(120),
    /** The measurement rig, when the index names one. */
    rig: z.string().min(1).max(120).nullable(),
    /** The folder under results/, "/"-separated, not URL-encoded. */
    path: z
      .string()
      .min(3)
      .max(600)
      .refine((p) => p.split('/').every((s) => segment.safeParse(s).success) && p.split('/').length >= 2, 'not a results folder')
  })
  .strict()
export type HpModel = z.infer<typeof hpModelSchema>

const INDEX_LINE = /^- \[(.+)\]\(\.\/(.+)\) by (.+?)(?: on (.+))?$/

/**
 * The models in INDEX.md. Lines that are not list items (the heading, the intro) are skipped. A list item
 * that does not have the expected shape is counted; when there are no models at all, or more broken items
 * than good ones, the file is not AutoEq's index and this raises.
 */
export function parseIndex(text: string): HpModel[] {
  const out: HpModel[] = []
  let bad = 0
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line.startsWith('- [')) continue
    const m = INDEX_LINE.exec(line)
    if (!m) {
      bad++
      continue
    }
    let p: string
    try {
      p = decodeURIComponent(m[2] ?? '')
    } catch {
      bad++
      continue
    }
    const r = hpModelSchema.safeParse({ name: m[1], source: m[3], rig: m[4] ?? null, path: p })
    if (r.success) out.push(r.data)
    else bad++
  }
  if (out.length === 0) throw new Error('no headphone models in the file')
  if (bad > out.length) throw new Error(`${bad} lines of the list could not be read`)
  return out
}

const fold = (s: string): string => s.toLocaleLowerCase('en').normalize('NFKD').replace(/[̀-ͯ]/g, '')

/** The models whose name (and source) contain every word of `query`: names that start with it first, then shorter names. */
export function searchModels(models: readonly HpModel[], query: string, limit = HPEQ_SEARCH_LIMIT): { results: HpModel[]; total: number } {
  const words = fold(query).split(/\s+/).filter(Boolean)
  if (words.length === 0) return { results: [], total: 0 }
  const q = words.join(' ')
  const hits: { m: HpModel; score: number }[] = []
  for (const m of models) {
    const name = fold(m.name)
    const hay = `${name} ${fold(m.source)}`
    if (!words.every((w) => hay.includes(w))) continue
    const score = (name.startsWith(q) ? 0 : name.includes(q) ? 1 : 2) * 1000 + Math.min(name.length, 999)
    hits.push({ m, score })
  }
  hits.sort((a, b) => a.score - b.score || a.m.name.localeCompare(b.m.name, 'en') || a.m.source.localeCompare(b.m.source, 'en'))
  return { results: hits.slice(0, limit).map((h) => h.m), total: hits.length }
}

export const sameModel = (a: HpModel, b: HpModel): boolean => a.path === b.path && a.name === b.name && a.source === b.source

/** The URL of the model's ParametricEQ.txt: `<folder>/<last folder name> ParametricEQ.txt`. */
export function profileUrl(model: HpModel): string {
  const parts = model.path.split('/')
  const last = parts[parts.length - 1] ?? ''
  return `${AUTOEQ_RAW_BASE}${[...parts, `${last} ParametricEQ.txt`].map(encodeURIComponent).join('/')}`
}

/** The model's page on GitHub (for the credit link). */
export function modelPageUrl(model: HpModel): string {
  return `${AUTOEQ_REPO_URL}/tree/master/results/${model.path.split('/').map(encodeURIComponent).join('/')}`
}

// ---- the correction (ParametricEQ.txt) ----------------------------------------------------------------

export const HP_FILTER_TYPES = ['peak', 'lowshelf', 'highshelf'] as const
export const HP_LIMITS = {
  preamp: { min: -40, max: 0 },
  hz: { min: 10, max: 24000 },
  db: { min: -30, max: 30 },
  q: { min: 0.05, max: 20 },
  filters: { min: 1, max: 20 }
} as const

export const hpFilterSchema = z
  .object({
    type: z.enum(HP_FILTER_TYPES),
    hz: z.number().min(HP_LIMITS.hz.min).max(HP_LIMITS.hz.max),
    db: z.number().min(HP_LIMITS.db.min).max(HP_LIMITS.db.max),
    q: z.number().min(HP_LIMITS.q.min).max(HP_LIMITS.q.max)
  })
  .strict()
export type HpFilter = z.infer<typeof hpFilterSchema>

export const hpProfileSchema = z
  .object({
    /** The preamp the file gives (AutoEq computes it so the correction does not clip). */
    preamp: z.number().min(HP_LIMITS.preamp.min).max(HP_LIMITS.preamp.max),
    filters: z.array(hpFilterSchema).min(HP_LIMITS.filters.min).max(HP_LIMITS.filters.max)
  })
  .strict()
export type HpProfile = z.infer<typeof hpProfileSchema>

const NUM = '(-?\\d{1,5}(?:\\.\\d{1,4})?)'
const PREAMP_LINE = new RegExp(`^Preamp:\\s*${NUM}\\s*dB$`, 'i')
const FILTER_LINE = new RegExp(`^Filter(?:\\s+\\d{1,2})?:\\s*ON\\s+(PK|LSC|HSC)\\s+Fc\\s+${NUM}\\s*Hz\\s+Gain\\s+${NUM}\\s*dB\\s+Q\\s+${NUM}$`, 'i')
const TYPE_OF: Record<string, HpFilter['type']> = { PK: 'peak', LSC: 'lowshelf', HSC: 'highshelf' }

/** Why a downloaded file was refused: the line number (1-based, 0 for the whole file) and what is wrong. */
export class HpProfileError extends Error {
  constructor(
    readonly line: number,
    readonly why: string
  ) {
    super(line > 0 ? `line ${line}: ${why}` : why)
  }
}

/**
 * Read a ParametricEQ.txt strictly: one Preamp line first, then 1-20 Filter lines (PK, LSC or HSC) with
 * every value in a sane range. Blank lines are allowed; anything else (another command, an Include, a
 * Device line, a comment) refuses the whole file.
 */
export function parseParametricEq(text: string): HpProfile {
  if (text.length > AUTOEQ_PROFILE_MAX_BYTES) throw new HpProfileError(0, 'the file is too big')
  let preamp: number | null = null
  const filters: HpFilter[] = []
  const lines = (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text).split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    const line = (lines[i] ?? '').trim()
    if (line === '') continue
    const n = i + 1
    const p = PREAMP_LINE.exec(line)
    if (p) {
      if (preamp !== null || filters.length > 0) throw new HpProfileError(n, 'a second Preamp line, or Preamp after a filter')
      preamp = Number(p[1])
      if (!(preamp >= HP_LIMITS.preamp.min && preamp <= HP_LIMITS.preamp.max)) throw new HpProfileError(n, `preamp ${p[1]} dB is outside ${HP_LIMITS.preamp.min}…${HP_LIMITS.preamp.max} dB`)
      continue
    }
    const f = FILTER_LINE.exec(line)
    if (!f) throw new HpProfileError(n, 'not a Preamp or Filter line')
    if (preamp === null) throw new HpProfileError(n, 'a filter before the Preamp line')
    const r = hpFilterSchema.safeParse({ type: TYPE_OF[(f[1] ?? '').toUpperCase()], hz: Number(f[2]), db: Number(f[3]), q: Number(f[4]) })
    if (!r.success) throw new HpProfileError(n, `a value is outside the allowed range (Hz ${HP_LIMITS.hz.min}…${HP_LIMITS.hz.max}, dB ${HP_LIMITS.db.min}…${HP_LIMITS.db.max}, Q ${HP_LIMITS.q.min}…${HP_LIMITS.q.max})`)
    filters.push(r.data)
    if (filters.length > HP_LIMITS.filters.max) throw new HpProfileError(n, `more than ${HP_LIMITS.filters.max} filters`)
  }
  if (preamp === null) throw new HpProfileError(0, 'no Preamp line')
  if (filters.length === 0) throw new HpProfileError(0, 'no filters')
  return { preamp, filters }
}

// ---- the preamp ---------------------------------------------------------------------------------------

/** The total gain in dB of the correction's filters at `f` Hz (the same biquads as the Game EQ). */
export function hpGainDb(filters: readonly HpFilter[], f: number): number {
  return filters.reduce((s, b) => s + bandGainDb(b, f), 0)
}

/** The highest boost of the filters between 20 Hz and 20 kHz (0 when nothing is boosted). */
export function hpMaxBoostDb(filters: readonly HpFilter[]): number {
  let max = 0
  for (let i = 0; i <= 480; i++) max = Math.max(max, hpGainDb(filters, 20 * Math.pow(1000, i / 480)))
  return max
}

/**
 * The preamp Vizor writes: AutoEq's own, or lower when Vizor's check finds a higher boost (rounded down to
 * 0.1 dB). Never above 0.
 */
export function hpPreamp(profile: HpProfile): number {
  const own = -Math.ceil(hpMaxBoostDb(profile.filters) * 10) / 10
  return Math.min(profile.preamp, own, 0)
}

/** The response curve for the page: `points` frequencies from 20 Hz to 20 kHz (log spaced) with the gain in dB, preamp included. */
export function hpCurve(profile: HpProfile, points = 96): { hz: number; db: number }[] {
  const pre = hpPreamp(profile)
  const out: { hz: number; db: number }[] = []
  for (let i = 0; i < points; i++) {
    const hz = 20 * Math.pow(1000, i / (points - 1))
    out.push({ hz, db: hpGainDb(profile.filters, hz) + pre })
  }
  return out
}

// ---- the text of vizor-headphone.txt ------------------------------------------------------------------

const num = (n: number, digits: number): string => String(Number(n.toFixed(digits)))
const FILTER_TYPE: Record<HpFilter['type'], string> = { peak: 'PK', lowshelf: 'LSC', highshelf: 'HSC' }

export function hpFilterLine(f: HpFilter): string {
  return `Filter: ON ${FILTER_TYPE[f.type]} Fc ${num(f.hz, 1)} Hz Gain ${num(f.db, 2)} dB Q ${num(f.q, 3)}`
}

const oneLine = (s: string): string => s.replace(/[\r\n]/g, ' ')

/**
 * The text of vizor-headphone.txt. `bypass` (Compare) keeps only the comments, so EAPO adds nothing for a
 * moment. With a device the correction applies to that device only, and `Device: all` ends the file so the
 * lines after the Include in config.txt are not limited to it.
 */
export function hpEapoText(model: HpModel, profile: HpProfile, device: EqDevice | null, bypass = false): string {
  const guid = device ? endpointGuid(device.id) : null
  if (device && !guid) throw new Error(`not a playback device id: ${device.id}`)
  const lines = [
    '# Written by Vizor (Headphone EQ). Vizor replaces this file: change it in Vizor, not here.',
    `# Model: ${oneLine(model.name)}, measured by ${oneLine(model.source)}${model.rig ? ` on ${oneLine(model.rig)}` : ''}`,
    `# Correction from AutoEq (${AUTOEQ_REPO_URL}, ${AUTOEQ_LICENSE} license)`
  ]
  if (bypass) {
    lines.push('# Compare: the correction is off for a moment.')
    return `${lines.join('\r\n')}\r\n`
  }
  if (device && guid) lines.push(`# Only for: ${oneLine(device.name)}`, `Device: ${guid}`)
  else lines.push('Device: all')
  lines.push(`Preamp: ${num(hpPreamp(profile), 1)} dB`, ...profile.filters.map(hpFilterLine))
  if (device) lines.push('Device: all')
  return `${lines.join('\r\n')}\r\n`
}

// ---- hpeq.json ----------------------------------------------------------------------------------------

export const hpEqFileSchema = z
  .object({
    version: z.literal(HPEQ_FILE_VERSION),
    /** On: vizor-headphone.txt holds the correction and config.txt has its Include line. */
    enabled: z.boolean(),
    model: hpModelSchema.nullable(),
    /** The chosen model's correction, as checked when it was downloaded. */
    profile: hpProfileSchema.nullable(),
    /** null: every device EAPO is set up on. */
    device: eqDeviceSchema.nullable(),
    /** When the model list and the correction were downloaded (ISO). */
    indexFetchedAt: z.string().max(40).nullable(),
    profileFetchedAt: z.string().max(40).nullable()
  })
  .strict()
  .refine((f) => (f.model === null) === (f.profile === null), 'a model needs its correction')
  .refine((f) => !f.enabled || f.profile !== null, 'on without a model')
export type HpEqFile = z.infer<typeof hpEqFileSchema>

export function createDefaultHpEqFile(): HpEqFile {
  return { version: HPEQ_FILE_VERSION, enabled: false, model: null, profile: null, device: null, indexFetchedAt: null, profileFetchedAt: null }
}

// ---- what the page reads ------------------------------------------------------------------------------

export interface HpEqState {
  file: HpEqFile
  eapo: { status: 'found' | 'missing' | 'broken'; configDir: string | null; problem: string | null }
  /** The Include line is in config.txt now. null: config.txt was not read. */
  includePresent: boolean | null
  configProblem: string | null
  /** Compare is on: the correction is bypassed for now. */
  comparing: boolean
  /** The preamp Vizor writes (dB, ≤ 0), or null without a model. */
  preamp: number | null
  /** Debug: where things are, and the raw texts. */
  paths: { cacheDir: string; indexFile: string; profileFile: string | null; eapoFile: string | null }
  rawProfile: string | null
  written: string | null
  loadError: string | null
  safeMode: boolean
}

export interface HpSearchResult {
  results: HpModel[]
  total: number
  indexFetchedAt: string | null
}
