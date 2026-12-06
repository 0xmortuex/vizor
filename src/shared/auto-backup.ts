/**
 * Automatic settings backups: the same `.vizor-backup.json` the "Back up my settings" button writes
 * (src/main/settings-backup), made by itself once a day, week or month while no game runs, into
 * `<data folder>\backups\auto\` or a folder the person picks. The newest N are kept.
 *
 * Its own file auto-backup.json holds the schedule settings and what the last runs did. The pure
 * schedule and rotation rules are here so they are tested without a clock or a disk.
 */
import { z } from 'zod'
import { BACKUP_FILE_SUFFIX } from './settings-backup'

export const AUTO_BACKUP_FILE = 'auto-backup.json'
export const AUTO_BACKUP_FILE_VERSION = 1

export const AUTO_BACKUP_FREQUENCIES = ['off', 'daily', 'weekly', 'monthly'] as const
export type AutoBackupFrequency = (typeof AUTO_BACKUP_FREQUENCIES)[number]

export const AUTO_KEEP_MIN = 1
export const AUTO_KEEP_MAX = 50
export const AUTO_KEEP_DEFAULT = 5
/** At most this many runs are remembered (the list of files and their damaged data files). */
export const AUTO_MADE_MAX = 60
/** After a failed run the next try waits this long (a notice each time would be noise). Changing a setting or "Back up now" tries at once. */
export const AUTO_RETRY_MS = 6 * 60 * 60 * 1000

/** `<data folder>\backups\auto` (the restore's own `before-restore-*` copies are one folder up). */
export const AUTO_BACKUP_SUBDIR = ['backups', 'auto'] as const

/**
 * The only files rotation may ever delete: `Vizor-auto-2026-12-07_10-00-00.vizor-backup.json`, with an
 * optional `-2` when two are made in the same second. The time is UTC. Anything else in the folder
 * (manual backups, `before-restore-*`, the person's own files) is never touched.
 */
export const AUTO_FILE_PATTERN = /^Vizor-auto-(\d{4})-(\d{2})-(\d{2})_(\d{2})-(\d{2})-(\d{2})(?:-([2-9]|[1-9]\d{1,2}))?\.vizor-backup\.json$/

const isoDate = z.iso.datetime()
const leftOutSchema = z.object({ name: z.string().min(1).max(100), reason: z.string().max(400) }).strict()

export const autoBackupFileSchema = z
  .object({
    version: z.literal(AUTO_BACKUP_FILE_VERSION),
    settings: z
      .object({
        frequency: z.enum(AUTO_BACKUP_FREQUENCIES),
        keep: z.number().int().min(AUTO_KEEP_MIN).max(AUTO_KEEP_MAX),
        /** null: `<data folder>\backups\auto`. Otherwise an absolute folder the person picked (checked writable when picked). */
        folder: z.string().min(3).max(1024).nullable(),
        includeHistory: z.boolean(),
        includeSoundFiles: z.boolean()
      })
      .strict(),
    lastSuccess: z.object({ at: isoDate, file: z.string().regex(AUTO_FILE_PATTERN), folder: z.string().max(1024), bytes: z.number().int().min(0) }).strict().nullable(),
    /** The last run that failed and has not been followed by a success (cleared by a success). */
    lastFailure: z.object({ at: isoDate, reason: z.string().max(1000) }).strict().nullable(),
    /** The runs that made a file, oldest first: which data files were damaged and left out. */
    made: z
      .array(z.object({ file: z.string().regex(AUTO_FILE_PATTERN), at: isoDate, bytes: z.number().int().min(0), damaged: z.array(leftOutSchema).max(100) }).strict())
      .max(AUTO_MADE_MAX)
  })
  .strict()
export type AutoBackupFile = z.infer<typeof autoBackupFileSchema>
export type AutoBackupSettings = AutoBackupFile['settings']

export function createDefaultAutoBackupFile(): AutoBackupFile {
  return {
    version: AUTO_BACKUP_FILE_VERSION,
    // Play history is in by default: it is what a damaged sessions.json loses. Sound files are big, so off.
    settings: { frequency: 'weekly', keep: AUTO_KEEP_DEFAULT, folder: null, includeHistory: true, includeSoundFiles: false },
    lastSuccess: null,
    lastFailure: null,
    made: []
  }
}

/** What the card may change in one call. The folder has its own calls (a dialog, then a write check). */
export interface AutoBackupSettingsPatch {
  frequency?: AutoBackupFrequency
  keep?: number
  includeHistory?: boolean
  includeSoundFiles?: boolean
}

// ---- schedule ------------------------------------------------------------------------------

/** When the period that began at `from` ends. A month is a calendar month (31 Jan + 1 month = 28/29 Feb). */
export function periodEnd(from: Date, frequency: Exclude<AutoBackupFrequency, 'off'>): Date {
  const day = 24 * 60 * 60 * 1000
  if (frequency === 'daily') return new Date(from.getTime() + day)
  if (frequency === 'weekly') return new Date(from.getTime() + 7 * day)
  const d = new Date(from.getTime())
  const wanted = (d.getUTCMonth() + 1) % 12
  d.setUTCMonth(d.getUTCMonth() + 1)
  // setUTCMonth rolls 31 Jan into March; step back to the last day of the month that was meant.
  if (d.getUTCMonth() !== wanted) d.setUTCDate(0)
  return d
}

export type AutoBackupDecision =
  | { kind: 'off' }
  | { kind: 'running' }
  /** Made this period already. */
  | { kind: 'notDue'; dueAt: string }
  /** Due, but a game is running: it waits until no game runs. */
  | { kind: 'waitGame'; dueAt: string }
  /** The last try failed a short while ago. */
  | { kind: 'retryLater'; at: string }
  | { kind: 'run'; dueAt: string; overdue: boolean }

/**
 * Whether an automatic backup runs now. At most once per period (from the last success), never while
 * a game runs, and not again within AUTO_RETRY_MS after a failure.
 */
export function decide(f: Pick<AutoBackupFile, 'settings' | 'lastSuccess' | 'lastFailure'>, now: Date, gameRunning: boolean, running: boolean): AutoBackupDecision {
  if (f.settings.frequency === 'off') return { kind: 'off' }
  if (running) return { kind: 'running' }
  const due = f.lastSuccess === null ? now : periodEnd(new Date(f.lastSuccess.at), f.settings.frequency)
  if (now.getTime() < due.getTime()) return { kind: 'notDue', dueAt: due.toISOString() }
  if (gameRunning) return { kind: 'waitGame', dueAt: due.toISOString() }
  if (f.lastFailure !== null) {
    const retryAt = new Date(new Date(f.lastFailure.at).getTime() + AUTO_RETRY_MS)
    if (now.getTime() < retryAt.getTime()) return { kind: 'retryLater', at: retryAt.toISOString() }
  }
  return { kind: 'run', dueAt: due.toISOString(), overdue: f.lastSuccess !== null && now.getTime() > due.getTime() }
}

// ---- file names and rotation ------------------------------------------------------------

/** `Vizor-auto-2026-12-07_10-00-00[-n].vizor-backup.json` (UTC). n >= 2. */
export function autoFileName(now: Date, n = 1): string {
  const stamp = now.toISOString().replace(/[:.]/g, '-').replace('T', '_').slice(0, 19)
  return `Vizor-auto-${stamp}${n >= 2 ? `-${n}` : ''}${BACKUP_FILE_SUFFIX}`
}

/** The time in an automatic backup's name and its same-second counter, or null for any other name. */
export function parseAutoFileName(name: string): { at: Date; n: number } | null {
  const m = AUTO_FILE_PATTERN.exec(name)
  if (!m) return null
  const [, y, mo, d, h, mi, s, n] = m
  const at = new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s)))
  // 2026-02-31 and the like are not names this app writes.
  if (Number.isNaN(at.getTime()) || at.getUTCDate() !== Number(d) || at.getUTCMonth() !== Number(mo) - 1) return null
  return { at, n: n === undefined ? 1 : Number(n) }
}

/** Automatic backup names, oldest first (by the time in the name, then the counter). Other names are dropped. */
export function sortAutoFiles(names: readonly string[]): string[] {
  return names
    .map((name) => ({ name, p: parseAutoFileName(name) }))
    .filter((x): x is { name: string; p: { at: Date; n: number } } => x.p !== null)
    .sort((a, b) => a.p.at.getTime() - b.p.at.getTime() || a.p.n - b.p.n)
    .map((x) => x.name)
}

/**
 * Which files rotation deletes so that `keep` remain: the oldest automatic backups only. Names that do
 * not match AUTO_FILE_PATTERN are never returned; `protect` (the file just written) never is either.
 */
export function rotationVictims(names: readonly string[], keep: number, protect: string): string[] {
  const mine = sortAutoFiles(names)
  const extra = mine.length - Math.max(AUTO_KEEP_MIN, keep)
  if (extra <= 0) return []
  return mine.slice(0, extra).filter((n) => n !== protect)
}

// ---- what the card shows ----------------------------------------------------------------

export interface AutoBackupListed {
  file: string
  /** From the name (UTC). */
  at: string
  bytes: number
  /** Data files that were damaged and left out of this backup; null when this PC has no record of the run. */
  damaged: { name: string; reason: string }[] | null
}

export interface AutoBackupState {
  settings: AutoBackupSettings
  /** The folder in use (the default one when settings.folder is null). */
  folder: string
  defaultFolder: string
  decision: AutoBackupDecision
  /** When the next one is due (null when off). */
  nextDueAt: string | null
  gameRunning: boolean
  lastSuccess: AutoBackupFile['lastSuccess']
  lastFailure: AutoBackupFile['lastFailure']
  /** The damaged data files of the newest backup made. */
  lastDamaged: { name: string; reason: string }[]
  /** The automatic backups in the folder, newest first. */
  files: AutoBackupListed[]
  /** The folder could not be listed (missing, no access): why. */
  listError: string | null
  /** auto-backup.json could not be read: why (the settings shown are the defaults and cannot be changed). */
  loadError: string | null
}
