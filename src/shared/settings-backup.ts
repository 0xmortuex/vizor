/**
 * Settings backup (Settings page): one `.vizorbackup` file with the person's own Vizor data, to move
 * it to another PC or keep it safe. The shapes the Settings page and the main process exchange.
 *
 * Which data file belongs to which area, and which are never part of a backup (and why), is decided
 * in src/main/settings-backup/plan.ts against the list in src/main/doctor/data-files.ts.
 */

/** The areas a person can tick. data.json is split over settings, games and crosshairs. */
export const BACKUP_AREAS = ['settings', 'games', 'crosshairs', 'audio', 'sounds', 'screen', 'history'] as const
export type BackupArea = (typeof BACKUP_AREAS)[number]

/** Ticked when the page opens. Play history can be big and personal, so it is opt-in. */
export function areaTickedByDefault(area: BackupArea): boolean {
  return area !== 'history'
}

/** A backup is `<name>.vizor-backup.json`. The older Doctor backups (`.gcc-backup.json`) are still read. */
export const BACKUP_FILE_SUFFIX = '.vizor-backup.json'

/** The sound files are ticked by default up to this total size (the person can still tick them above it). */
export const SOUND_FILES_DEFAULT_LIMIT_BYTES = 50 * 1024 * 1024
/** Never more than this in one backup (they are stored as base64 text inside the file). */
export const SOUND_FILES_MAX_BYTES = 150 * 1024 * 1024

export interface BackupOptions {
  areas: BackupArea[]
  includeSoundFiles: boolean
}

/** One of this PC's data files, as the Debug list shows it. */
export interface BackupFileInfo {
  name: string
  /** The areas it carries; empty for a file that is never backed up. */
  areas: BackupArea[]
  /** Why it is never backed up; null when it is. */
  excludedReason: string | null
  /** null when the file does not exist on this PC. */
  bytes: number | null
  version: number | null
  sha256: string | null
  /** The file exists but cannot be read as valid data (a backup with it would be refused). */
  problem: string | null
}

export interface BackupAreaInfo {
  area: BackupArea
  /** At least one of its files exists on this PC. */
  present: boolean
  bytes: number
}

/** What a backup made now would hold. Reads only. */
export interface BackupInventory {
  areas: BackupAreaInfo[]
  soundFiles: {
    /** Sound files that exist and would go into the backup. */
    count: number
    bytes: number
    /** Sounds whose file is not on disk (their settings are still backed up). */
    missing: number
    /** Ticked by default (small enough). */
    defaultOn: boolean
    /** Too big to fit at all. */
    tooBig: boolean
  }
  files: BackupFileInfo[]
  /** Things outside the data files that are never backed up, with the reason (for the Debug list). */
  neverIncluded: { what: string; reason: string }[]
  appVersion: string
}

export interface BackupExportResult {
  path: string
  bytes: number
  areas: BackupArea[]
  files: string[]
  soundFiles: number
  /** Files left out although their area was ticked, with the reason. */
  leftOut: BackupLeftOut[]
}

/**
 * A file left out of a backup. damaged: it cannot be read (repair: its Doctor row, or "Keep a copy and
 * start fresh" on its page); secret: it has a key that looks like a token or password.
 */
export interface BackupLeftOut {
  name: string
  kind: 'damaged' | 'secret'
  reason: string
}

export type BackupFileChange = 'added' | 'replaced' | 'identical'

export interface BackupPreviewFile {
  name: string
  label: string
  change: BackupFileChange
  /** The file version in the backup (older ones are upgraded by the normal migrations). */
  version: number
  currentVersion: number
  sha256: string
  bytes: number
  /** What the file holds after the restore, in counts ("3 games"). */
  after: string[]
}

export interface BackupPreviewArea {
  area: BackupArea
  files: BackupPreviewFile[]
}

/** What restoring a backup would do. Nothing has changed yet. */
export interface BackupPreview {
  /** Pass this back to apply. Only the latest preview can be applied. */
  id: string
  sourcePath: string
  appVersion: string
  createdAt: string
  /** The backup was made by an older Vizor: its files go through the normal upgrades. */
  olderApp: boolean
  /** Areas the backup holds, with their files. */
  areas: BackupPreviewArea[]
  /** Areas the backup does not hold: left exactly as they are. */
  notInBackup: BackupArea[]
  soundFiles: { count: number; bytes: number }
}

export interface BackupApplyResult {
  /** The copy of the current data, made before anything changed. Never deleted by the app. */
  autoBackupPath: string
  /** The data files that will be replaced when the app starts again. */
  files: string[]
  soundFilesAdded: number
  /** Safe mode never restarts the app by itself. */
  canRestart: boolean
}
