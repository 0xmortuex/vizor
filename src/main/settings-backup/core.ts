/**
 * The two halves of a settings backup, without dialogs:
 *
 * - `exportContents`: which files go into a backup for the ticked areas, with the per-machine
 *   fields blanked (plan.ts) and only the ticked parts of data.json.
 * - `restoredFiles`: what each data file will be after a restore, every one checked by its own
 *   schema (and upgraded by the normal migrations) BEFORE anything is written. The first problem
 *   raises, naming the file; nothing has been written at that point.
 */
import fs from 'node:fs'
import path from 'node:path'
import { DATA_FILE } from '../../shared/app'
import { appDataSchema, appDataV1Schema, appDataV2Schema, appDataV3Schema, APP_DATA_VERSION, type AppData } from '../../shared/schemas'
import { SOUNDS_FILE, soundsFileSchema, type SoundsFile } from '../../shared/sounds'
import { BACKUP_AREAS, type BackupArea, type BackupFileChange, type BackupLeftOut } from '../../shared/settings-backup'
import { dataFileSpec, inspectDataFile, type DataFileInspection } from '../doctor/data-files'
import { migrateToCurrent } from '../data-migration'
import { createDefaultData } from '../store'
import { SESSIONS_FILE } from '../../shared/sessions'
import { SESSIONS_MIGRATIONS } from '../sessions/service'
import { t } from '../i18n'
import { SettingsBackupError, sha256, type SettingsBackup } from './format'
import { blankMachineFields, DATA_JSON_AREAS, FILE_RULES, keepMachineFields, looksLikeSecret, ruleFor } from './plan'

export type DataTexts = ReadonlyMap<string, string | null>

/** Upgrade steps of the files with per-machine fields and more than one version (`steps[n]`: version n to n + 1). */
const UPGRADES: Readonly<Record<string, Record<number, (raw: unknown) => unknown>>> = {
  [SESSIONS_FILE]: SESSIONS_MIGRATIONS
}

function firstZodIssue(err: unknown): string {
  const issues = (err as { issues?: { path: (string | number)[]; message: string }[] }).issues
  const issue = issues?.[0]
  return issue ? `${issue.path.join('.') || '(root)'}: ${issue.message}` : (err as Error).message
}

// ---- data.json parts ------------------------------------------------------------------------

type DataPart = (typeof DATA_JSON_AREAS)[number]
const isDataPart = (a: BackupArea): a is DataPart => (DATA_JSON_AREAS as readonly BackupArea[]).includes(a)

/** Copy the given parts of data.json from `from` onto `onto`. settings.zapretDir is a folder on THIS PC and always stays. */
export function mergeDataParts(onto: AppData, from: AppData, parts: readonly BackupArea[]): AppData {
  let out: AppData = structuredClone(onto)
  if (parts.includes('settings')) out = { ...out, settings: { ...from.settings, crosshair: out.settings.crosshair, zapretDir: out.settings.zapretDir } }
  if (parts.includes('games')) out = { ...out, games: from.games, bypassProfiles: from.bypassProfiles, library: from.library }
  if (parts.includes('crosshairs')) out = { ...out, crosshairs: from.crosshairs, settings: { ...out.settings, crosshair: from.settings.crosshair } }
  return appDataSchema.parse(out)
}

/** The fields of data.json one area owns, for comparing a part before and after a restore. */
function dataPartOf(d: AppData, part: DataPart): unknown {
  if (part === 'settings') return { ...d.settings, crosshair: undefined, zapretDir: undefined }
  if (part === 'games') return [d.games, d.bypassProfiles, d.library]
  return [d.crosshairs, d.settings.crosshair]
}

/** How one part of data.json changes, and what it holds afterwards (for the preview). */
export function dataPartPreview(currentText: string | null, finalText: string, part: DataPart): { change: BackupFileChange; after: string[] } {
  const after = upgradeAppData(finalText)
  let change: BackupFileChange = 'added'
  if (currentText !== null) {
    const before = upgradeAppData(currentText)
    change = JSON.stringify(dataPartOf(before, part)) === JSON.stringify(dataPartOf(after, part)) ? 'identical' : 'replaced'
  }
  const lines =
    part === 'games'
      ? [t('doctor.files.n.game', { count: after.games.length }), t('doctor.files.n.bypassProfile', { count: after.bypassProfiles.length })]
      : part === 'crosshairs'
        ? [t('doctor.files.n.savedCrosshair', { count: after.crosshairs.length })]
        : []
  return { change, after: lines }
}

export const isDataJsonPart = (a: BackupArea): a is DataPart => isDataPart(a)

/** A data.json text of any version this app knows, upgraded to the current one. Raises for anything else. */
export function upgradeAppData(text: string): AppData {
  const raw = JSON.parse(text) as { version?: unknown }
  if (raw.version === 1) return migrateToCurrent(appDataV1Schema.parse(raw))
  if (raw.version === 2) return migrateToCurrent(appDataV2Schema.parse(raw))
  if (raw.version === 3) return migrateToCurrent(appDataV3Schema.parse(raw))
  if (raw.version === APP_DATA_VERSION) return appDataSchema.parse(raw)
  throw new Error(t('backup.err.dataVersion', { version: String(raw.version) }))
}

/** In words why a file cannot be read. A file of only zero bytes is a write cut off (a crash or power cut). */
export function damagedReason(text: string, r: Exclude<DataFileInspection, { state: 'ok' }>): string {
  if ([...text.trim()].every((c) => c === '\u0000')) return t('backup.why.zeroFilled')
  return r.state === 'invalid' ? r.reason : t('backup.err.fileNewer', { version: r.version, known: r.known })
}

// ---- export -------------------------------------------------------------------------------

export interface ExportContents {
  files: { name: string; areas: BackupArea[]; content: string }[]
  dataParts: BackupArea[]
  leftOut: BackupLeftOut[]
  /** The sounds.json that goes into the backup (null when the sounds area is not ticked or there is none). */
  sounds: SoundsFile | null
}

/** A ticked file that cannot be read (damaged, or written by a newer app) is left out and listed, never backed up as it is. */
export function exportContents(current: DataTexts, areas: readonly BackupArea[]): ExportContents {
  const ticked = new Set(areas)
  const out: ExportContents = { files: [], dataParts: [], leftOut: [], sounds: null }
  for (const [name, rule] of Object.entries(FILE_RULES)) {
    if (rule.kind !== 'area') continue
    const fileAreas = rule.areas.filter((a) => ticked.has(a))
    if (fileAreas.length === 0) continue
    const text = current.get(name) ?? null
    if (text === null) continue
    const spec = dataFileSpec(name)
    if (!spec) throw new Error(`Internal error: ${name} is in the backup plan but not a data file.`)
    const r = inspectDataFile(spec, text)
    // One damaged file (e.g. a torn write after a power cut) never blocks the backup: it is left out and named.
    if (r.state !== 'ok') {
      out.leftOut.push({ name, kind: 'damaged', reason: damagedReason(text, r) })
      continue
    }
    const raw: unknown = JSON.parse(text)
    const secret = looksLikeSecret(raw)
    if (secret) {
      out.leftOut.push({ name, kind: 'secret', reason: t('backup.why.tokenKey', { key: secret }) })
      continue
    }
    let content = text
    if (name === DATA_FILE) {
      const mine = upgradeAppData(text)
      const parts = fileAreas.filter(isDataPart)
      // Parts that are not ticked are the defaults of a new install, never this PC's data.
      const base = createDefaultData(mine.settings.zapretDir, mine.settings.language ?? 'en')
      content = JSON.stringify(mergeDataParts(base, mine, parts), null, 2)
      out.dataParts = parts
    } else if (rule.machineFields.length > 0) {
      content = JSON.stringify(blankMachineFields(raw, rule.machineFields), null, 2)
    }
    if (name === SOUNDS_FILE) out.sounds = soundsFileSchema.parse(JSON.parse(content))
    out.files.push({ name, areas: fileAreas, content })
  }
  return out
}

// ---- restore -----------------------------------------------------------------------------

export interface RestoredFile {
  name: string
  areas: BackupArea[]
  /** The text that will be written. */
  content: string
  change: BackupFileChange
  version: number
  currentVersion: number
  /** The file's counts after the restore ("3 games"). */
  after: string[]
}

/** Where each sound file of the backup goes in this PC's data folder (soundId -> absolute path). */
export type SoundPlacement = ReadonlyMap<string, string>

function refuse(name: string, reason: string): never {
  throw new SettingsBackupError(t('backup.err.fileRefused', { name, reason }))
}

/** sounds.json from a backup: sounds whose file came along point to their new copy; the others are no longer "owned copies". */
function placeSounds(file: unknown, placed: SoundPlacement): unknown {
  const f = file as SoundsFile
  return {
    ...f,
    sounds: f.sounds.map((s) => {
      const target = placed.get(s.id)
      // A copy in the OTHER PC's data folder is not a copy this app owns here (removing the sound must not try to delete it).
      return target ? { ...s, file: { path: target, copied: true } } : { ...s, file: { path: s.file.path, copied: false } }
    })
  }
}

/**
 * Every data file the restore writes, for the chosen areas of `backup`. Each is checked (schema,
 * upgrade from an older version, refused when newer) before this returns; nothing is written here.
 */
export function restoredFiles(backup: SettingsBackup, current: DataTexts, chosen: readonly BackupArea[], placed: SoundPlacement): RestoredFile[] {
  const want = new Set(chosen)
  const out: RestoredFile[] = []
  for (const f of backup.files) {
    const areas = f.areas.filter((a) => want.has(a))
    if (areas.length === 0) continue
    const rule = ruleFor(f.name)
    const spec = dataFileSpec(f.name)
    if (!rule || rule.kind !== 'area' || !spec) refuse(f.name, t('backup.err.notBackupFile'))
    if (!f.areas.every((a) => rule.areas.includes(a))) refuse(f.name, t('backup.err.wrongArea'))
    const check = inspectDataFile(spec, f.content)
    if (check.state === 'newer') refuse(f.name, t('backup.err.fileNewer', { version: check.version, known: check.known }))
    if (check.state === 'invalid') refuse(f.name, check.reason)

    const now = current.get(f.name) ?? null
    let content = f.content
    try {
      if (f.name === DATA_FILE) {
        const fromBackup = upgradeAppData(f.content)
        const parts = areas.filter((a) => isDataPart(a) && backup.dataParts.includes(a))
        const mine = now === null ? null : upgradeAppData(now)
        // No data.json here (it is created at the first start, so this is rare): the backup's whole file, minus the parts not chosen.
        const base = mine ?? createDefaultData(fromBackup.settings.zapretDir, fromBackup.settings.language ?? 'en')
        content = JSON.stringify(mergeDataParts(base, fromBackup, parts), null, 2)
      } else if (rule.machineFields.length > 0 || f.name === SOUNDS_FILE) {
        // Upgraded first (the same steps the app runs at start), so the per-machine fields are where this version has them.
        let fromBackup: unknown = JSON.parse(f.content)
        for (let at = check.version; at < spec.currentVersion; at++) {
          const step = UPGRADES[f.name]?.[at]
          if (!step) refuse(f.name, t('backup.err.noMachineUpgrade', { version: check.version }))
          fromBackup = step(fromBackup)
        }
        let mine: unknown = null
        if (now !== null && inspectDataFile(spec, now).state === 'ok') mine = JSON.parse(now)
        let next = keepMachineFields(fromBackup, mine, rule.machineFields)
        if (f.name === SOUNDS_FILE) next = placeSounds(next, placed)
        content = JSON.stringify(next, null, 2)
      }
    } catch (err) {
      if (err instanceof SettingsBackupError) throw err
      refuse(f.name, firstZodIssue(err))
    }
    const final = inspectDataFile(spec, content)
    if (final.state !== 'ok') refuse(f.name, final.state === 'invalid' ? final.reason : t('backup.err.fileNewer', { version: final.version, known: final.known }))
    out.push({
      name: f.name,
      areas,
      content,
      change: now === null ? 'added' : now === content ? 'identical' : 'replaced',
      version: check.version,
      currentVersion: spec.currentVersion,
      after: final.summary
    })
  }
  return out
}

/** The areas a backup holds, in the page's order. */
export function areasOf(backup: SettingsBackup): BackupArea[] {
  const held = new Set(backup.files.flatMap((f) => f.areas))
  if (backup.soundFiles.length > 0) held.add('sounds')
  return BACKUP_AREAS.filter((a) => held.has(a))
}

// ---- sound files ----------------------------------------------------------------------------

/**
 * Decide where each sound file of the backup goes in `filesDir` (the soundboard's own folder).
 * An existing file is NEVER replaced: the same bytes are reused, different bytes get a new name.
 */
export function planSoundFiles(backup: SettingsBackup, filesDir: string): { placed: Map<string, string>; toWrite: { target: string; data: Buffer }[] } {
  const placed = new Map<string, string>()
  const toWrite: { target: string; data: Buffer }[] = []
  const taken = new Set<string>()
  for (const s of backup.soundFiles) {
    const data = Buffer.from(s.data, 'base64')
    let n = 0
    for (;;) {
      const target = path.join(filesDir, `${s.soundId}${n === 0 ? '' : `-r${n}`}${s.ext}`)
      const key = target.toLowerCase()
      if (!taken.has(key)) {
        if (!fs.existsSync(target)) {
          toWrite.push({ target, data })
          taken.add(key)
          placed.set(s.soundId, target)
          break
        }
        if (sha256(fs.readFileSync(target)) === s.sha256) {
          taken.add(key)
          placed.set(s.soundId, target)
          break
        }
      }
      n++
    }
  }
  return { placed, toWrite }
}
