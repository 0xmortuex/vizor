/**
 * The `.vizorbackup` file: ONE JSON document.
 *
 * Why JSON and not a zip: the app has no zip library, the Doctor's backup is already JSON with
 * SHA-256 hashes, and a JSON file can be opened and read by a person. The cost is the sound files:
 * they are stored as base64 text (a third bigger), so they have a size limit and can be left out.
 *
 *   { format: 'vizor-settings-backup', formatVersion, appVersion, createdAt,
 *     areas: [...ticked areas], dataParts: [...areas of data.json that are real],
 *     files: [{ name, areas, sha256, content }],          content = the file's JSON text
 *     soundFiles: [{ soundId, ext, bytes, sha256, data }], data = base64
 *     hash }                                               SHA-256 over all of the above
 *
 * The hash catches damage and hand edits. It is not a signature: every file inside is still
 * checked by its own schema before anything is restored.
 */
import { createHash } from 'node:crypto'
import { DATA_FILE } from '../../shared/app'
import { BACKUP_AREAS, type BackupArea } from '../../shared/settings-backup'
import { compareVersions } from '../../shared/updates'
import { t } from '../i18n'
import { BACKUP_FORMAT as LEGACY_FORMAT, parseBackup as parseLegacyBackup } from '../doctor/backup'
import { ruleFor } from './plan'

export const SETTINGS_BACKUP_FORMAT = 'vizor-settings-backup'
export const SETTINGS_BACKUP_FORMAT_VERSION = 1

export class SettingsBackupError extends Error {
  override name = 'SettingsBackupError'
}

export interface BackupDataFile {
  name: string
  areas: BackupArea[]
  sha256: string
  content: string
}

export interface BackupSoundFile {
  soundId: string
  /** Lower-case extension with the dot, e.g. ".mp3". */
  ext: string
  bytes: number
  sha256: string
  /** base64 */
  data: string
}

export interface SettingsBackup {
  format: typeof SETTINGS_BACKUP_FORMAT
  formatVersion: number
  appVersion: string
  createdAt: string
  areas: BackupArea[]
  dataParts: BackupArea[]
  files: BackupDataFile[]
  soundFiles: BackupSoundFile[]
  hash: string
}

export function sha256(data: string | Buffer): string {
  return createHash('sha256').update(data).digest('hex')
}

function overallHash(b: Omit<SettingsBackup, 'hash'>): string {
  return sha256(
    JSON.stringify([
      b.format,
      b.formatVersion,
      b.appVersion,
      b.createdAt,
      b.areas,
      b.dataParts,
      b.files.map((f) => [f.name, f.areas, f.sha256]),
      b.soundFiles.map((s) => [s.soundId, s.ext, s.bytes, s.sha256])
    ])
  )
}

export function serializeBackup(input: {
  appVersion: string
  now: Date
  areas: BackupArea[]
  dataParts: BackupArea[]
  files: { name: string; areas: BackupArea[]; content: string }[]
  soundFiles: { soundId: string; ext: string; data: Buffer }[]
}): { text: string; backup: SettingsBackup } {
  const head: Omit<SettingsBackup, 'hash'> = {
    format: SETTINGS_BACKUP_FORMAT,
    formatVersion: SETTINGS_BACKUP_FORMAT_VERSION,
    appVersion: input.appVersion,
    createdAt: input.now.toISOString(),
    areas: input.areas,
    dataParts: input.dataParts,
    files: input.files.map((f) => ({ name: f.name, areas: f.areas, sha256: sha256(f.content), content: f.content })),
    soundFiles: input.soundFiles.map((s) => ({ soundId: s.soundId, ext: s.ext, bytes: s.data.length, sha256: sha256(s.data), data: s.data.toString('base64') }))
  }
  const backup: SettingsBackup = { ...head, hash: overallHash(head) }
  return { text: JSON.stringify(backup), backup }
}

const isArea = (v: unknown): v is BackupArea => typeof v === 'string' && (BACKUP_AREAS as readonly string[]).includes(v)
const SOUND_EXT = /^\.[a-z0-9]{1,5}$/
const SOUND_ID = /^[A-Za-z0-9_-]{1,64}$/
const APP_VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/

/**
 * Read a backup file's text. Raises SettingsBackupError, in words, for anything that is not an
 * intact backup, or one made by a NEWER Vizor (`appVersion` is this app's version).
 * The files inside are NOT checked against their schemas here (see restore.ts).
 */
export function parseBackup(text: string, appVersion: string): SettingsBackup {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch (err) {
    throw new SettingsBackupError(t('backup.err.notJson', { error: (err as Error).message }))
  }
  if (typeof raw === 'object' && raw !== null && (raw as { format?: unknown }).format === LEGACY_FORMAT) return fromLegacy(text, appVersion)
  if (typeof raw !== 'object' || raw === null || (raw as { format?: unknown }).format !== SETTINGS_BACKUP_FORMAT) {
    throw new SettingsBackupError(t('backup.err.notBackup'))
  }
  const o = raw as Record<string, unknown>
  if (typeof o['appVersion'] !== 'string' || typeof o['createdAt'] !== 'string' || typeof o['formatVersion'] !== 'number') {
    throw new SettingsBackupError(t('backup.err.header'))
  }
  // A newer Vizor first: its files may have shapes this one cannot read, so nothing else is looked at.
  if (!APP_VERSION.test(o['appVersion'])) throw new SettingsBackupError(t('backup.err.header'))
  if (compareVersions(o['appVersion'], appVersion) > 0 || o['formatVersion'] > SETTINGS_BACKUP_FORMAT_VERSION) {
    throw new SettingsBackupError(t('backup.err.newerApp', { version: o['appVersion'], current: appVersion }))
  }
  if (typeof o['hash'] !== 'string' || !Array.isArray(o['files']) || !Array.isArray(o['soundFiles']) || !Array.isArray(o['areas']) || !Array.isArray(o['dataParts'])) {
    throw new SettingsBackupError(t('backup.err.header'))
  }
  if (!o['areas'].every(isArea) || !o['dataParts'].every(isArea)) throw new SettingsBackupError(t('backup.err.header'))

  const files: BackupDataFile[] = []
  const names = new Set<string>()
  for (const item of o['files']) {
    const f = item as Record<string, unknown>
    if (typeof f['name'] !== 'string' || typeof f['sha256'] !== 'string' || typeof f['content'] !== 'string' || !Array.isArray(f['areas']) || !f['areas'].every(isArea)) {
      throw new SettingsBackupError(t('backup.err.entry'))
    }
    if (names.has(f['name'])) throw new SettingsBackupError(t('backup.err.twice', { name: f['name'] }))
    names.add(f['name'])
    if (sha256(f['content']) !== f['sha256']) throw new SettingsBackupError(t('backup.err.fileHash', { name: f['name'] }))
    files.push({ name: f['name'], areas: f['areas'], sha256: f['sha256'], content: f['content'] })
  }
  const soundFiles: BackupSoundFile[] = []
  for (const item of o['soundFiles']) {
    const s = item as Record<string, unknown>
    if (
      typeof s['soundId'] !== 'string' ||
      !SOUND_ID.test(s['soundId']) ||
      typeof s['ext'] !== 'string' ||
      !SOUND_EXT.test(s['ext']) ||
      typeof s['bytes'] !== 'number' ||
      typeof s['sha256'] !== 'string' ||
      typeof s['data'] !== 'string'
    ) {
      throw new SettingsBackupError(t('backup.err.entry'))
    }
    const data = Buffer.from(s['data'], 'base64')
    if (data.length !== s['bytes'] || sha256(data) !== s['sha256']) throw new SettingsBackupError(t('backup.err.soundHash', { id: s['soundId'] }))
    soundFiles.push({ soundId: s['soundId'], ext: s['ext'], bytes: s['bytes'], sha256: s['sha256'], data: s['data'] })
  }
  const backup: SettingsBackup = {
    format: SETTINGS_BACKUP_FORMAT,
    formatVersion: o['formatVersion'],
    appVersion: o['appVersion'],
    createdAt: o['createdAt'],
    areas: o['areas'],
    dataParts: o['dataParts'],
    files,
    soundFiles,
    hash: o['hash']
  }
  if (overallHash({ format: backup.format, formatVersion: backup.formatVersion, appVersion: backup.appVersion, createdAt: backup.createdAt, areas: backup.areas, dataParts: backup.dataParts, files, soundFiles }) !== backup.hash) throw new SettingsBackupError(t('backup.err.hash'))
  return backup
}

/**
 * A `.gcc-backup.json` made by the Doctor before this format: every data file verbatim. Read with its
 * own checks (hashes, schemas), then only the files a backup carries today are kept, in their areas.
 */
function fromLegacy(text: string, appVersion: string): SettingsBackup {
  const head = JSON.parse(text) as { appVersion?: unknown }
  if (typeof head.appVersion === 'string' && APP_VERSION.test(head.appVersion) && compareVersions(head.appVersion, appVersion) > 0) {
    throw new SettingsBackupError(t('backup.err.newerApp', { version: head.appVersion, current: appVersion }))
  }
  const legacy = parseLegacyBackup(text)
  const files: BackupDataFile[] = []
  for (const f of legacy.files) {
    const rule = ruleFor(f.name)
    if (!rule || rule.kind !== 'area') continue // a per-machine file: never restored onto this PC
    files.push({ name: f.name, areas: [...rule.areas], sha256: f.sha256, content: f.content })
  }
  if (files.length === 0) throw new SettingsBackupError(t('backup.err.nothingInLegacy'))
  const areas = BACKUP_AREAS.filter((a) => files.some((f) => f.areas.includes(a)))
  const dataParts = files.some((f) => f.name === DATA_FILE) ? (['settings', 'games', 'crosshairs'] as BackupArea[]) : []
  const body: Omit<SettingsBackup, 'hash'> = { format: SETTINGS_BACKUP_FORMAT, formatVersion: SETTINGS_BACKUP_FORMAT_VERSION, appVersion: legacy.appVersion, createdAt: legacy.createdAt, areas, dataParts, files, soundFiles: [] }
  return { ...body, hash: overallHash(body) }
}
