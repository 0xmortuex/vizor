/**
 * Back up and restore Vizor's own data: "Back up my settings" and "Restore from a backup" on the
 * Settings page (Basic) and the Doctor page. The only backup of the app; it replaced the Doctor's own.
 *
 * A restore never writes over a live data file (the running app keeps its own copy in memory and
 * would write it back). In this order:
 *   1. every file of the backup is checked by its own schema and upgraded by the normal migrations,
 *      and what it will become is worked out; the first problem stops everything, naming the file;
 *   2. the CURRENT data is saved as an automatic backup in `<data folder>\backups\` (never deleted);
 *   3. the sound files are added to the soundboard folder (an existing file is never replaced);
 *   4. the data files are staged with the Doctor's restore (src/main/doctor/backup.ts), which checks
 *      them again and replaces them at the next start, before any file is opened.
 * Steps 3 and 4 are undone when one of them fails; the automatic backup of step 2 stays.
 */
import fs from 'node:fs'
import path from 'node:path'
import { DATA_FILE } from '../../shared/app'
import { SOUNDS_FILE, soundsFileSchema } from '../../shared/sounds'
import {
  BACKUP_AREAS,
  BACKUP_FILE_SUFFIX,
  SOUND_FILES_DEFAULT_LIMIT_BYTES,
  SOUND_FILES_MAX_BYTES,
  type BackupApplyResult,
  type BackupArea,
  type BackupExportResult,
  type BackupFileInfo,
  type BackupInventory,
  type BackupLeftOut,
  type BackupOptions,
  type BackupPreview
} from '../../shared/settings-backup'
import { compareVersions } from '../../shared/updates'
import { buildBackup, planRestore, stageRestore } from '../doctor/backup'
import { DATA_FILES, dataFileSpec, inspectDataFile } from '../doctor/data-files'
import { fmt, t } from '../i18n'
import { areasOf, damagedReason, dataPartPreview, exportContents, isDataJsonPart, planSoundFiles, restoredFiles, type DataTexts, type SoundPlacement } from './core'
import { parseBackup, serializeBackup, SettingsBackupError, sha256, type SettingsBackup } from './format'
import { FILE_RULES, NEVER_INCLUDED } from './plan'
import { writeTextFileAtomic } from '../json-file' // autobackup

export const AUTO_BACKUP_DIR = 'backups'
/** A backup file bigger than this is not opened (the sound files have their own, smaller limit). */
const MAX_BACKUP_FILE_BYTES = Math.ceil((SOUND_FILES_MAX_BYTES * 4) / 3) + 30 * 1024 * 1024

export interface SettingsBackupDeps {
  dataDir: string
  appVersion: string
  safeMode: boolean
  now: () => Date
  /** The Save dialog; null = cancelled. */
  pickSavePath: (opts: { title: string; defaultName: string; filterName: string; extensions: string[] }) => Promise<string | null>
  /** The Open dialog; null = cancelled. */
  pickOpenPath: (opts: { title: string; filterName: string; extensions: string[] }) => Promise<string | null>
  /** Restart the app (so the staged files are applied). Never called in safe mode. */
  restart: () => void
  log: (line: string) => void
}

function stamp(d: Date): string {
  return d.toISOString().replace(/[:.]/g, '-').replace('T', '_').slice(0, 19)
}

interface SoundOnDisk {
  soundId: string
  ext: string
  file: string
  bytes: number
}

export class SettingsBackupService {
  private pending: { id: string; backup: SettingsBackup; sourcePath: string } | null = null
  private counter = 0

  constructor(private readonly deps: SettingsBackupDeps) {}

  private get soundsDir(): string {
    return path.join(this.deps.dataDir, 'sounds', 'files')
  }

  private read(name: string): string | null {
    try {
      return fs.readFileSync(path.join(this.deps.dataDir, name), 'utf8')
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null
      throw err
    }
  }

  private currentTexts(): Map<string, string | null> {
    return new Map(DATA_FILES.map((f) => [f.name, this.read(f.name)] as const))
  }

  /** The sound files the current sounds.json points to that exist (missing ones are counted). */
  private soundsOnDisk(texts: DataTexts): { found: SoundOnDisk[]; missing: number } {
    const text = texts.get(SOUNDS_FILE) ?? null
    if (text === null) return { found: [], missing: 0 }
    const parsed = soundsFileSchema.safeParse(JSON.parse(text))
    if (!parsed.success) return { found: [], missing: 0 } // the inventory reports the damaged file itself
    const found: SoundOnDisk[] = []
    let missing = 0
    for (const s of parsed.data.sounds) {
      let st: fs.Stats
      try {
        st = fs.statSync(s.file.path)
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err
        missing++
        continue
      }
      if (!st.isFile()) {
        missing++
        continue
      }
      found.push({ soundId: s.id, ext: path.extname(s.file.path).toLowerCase(), file: s.file.path, bytes: st.size })
    }
    return { found, missing }
  }

  // ---- what would be backed up -----------------------------------------------------------

  inventory(): BackupInventory {
    const texts = this.currentTexts()
    const files: BackupFileInfo[] = DATA_FILES.map((spec) => {
      const rule = FILE_RULES[spec.name]
      if (!rule) throw new Error(`Internal error: ${spec.name} has no backup decision in settings-backup/plan.ts.`)
      const text = texts.get(spec.name) ?? null
      const r = text === null ? null : inspectDataFile(spec, text)
      return {
        name: spec.name,
        areas: rule.kind === 'area' ? [...rule.areas] : [],
        excludedReason: rule.kind === 'excluded' ? t(`backup.why.${rule.reason}`) : null,
        bytes: text === null ? null : Buffer.byteLength(text, 'utf8'),
        version: r && r.state !== 'invalid' ? r.version : null,
        sha256: text === null ? null : sha256(text),
        problem: r === null || r.state === 'ok' || text === null ? null : damagedReason(text, r)
      }
    })
    const sounds = this.soundsOnDisk(texts)
    const soundBytes = sounds.found.reduce((n, s) => n + s.bytes, 0)
    return {
      areas: BACKUP_AREAS.map((area) => {
        const mine = files.filter((f) => f.areas.includes(area) && f.bytes !== null)
        return { area, present: mine.length > 0, bytes: mine.reduce((n, f) => n + (f.bytes ?? 0), 0) }
      }),
      soundFiles: {
        count: sounds.found.length,
        bytes: soundBytes,
        missing: sounds.missing,
        defaultOn: soundBytes <= SOUND_FILES_DEFAULT_LIMIT_BYTES,
        tooBig: soundBytes > SOUND_FILES_MAX_BYTES
      },
      files,
      neverIncluded: NEVER_INCLUDED.map((n) => ({ what: n.what, reason: t(`backup.why.${n.reason}`) })),
      appVersion: this.deps.appVersion
    }
  }

  // ---- back up -------------------------------------------------------------------------

  /** The backup file's text for the given areas (no dialog, nothing written). Damaged files are left out and listed. */
  private buildExport(opts: BackupOptions): { text: string; backup: SettingsBackup; leftOut: BackupLeftOut[]; soundFiles: number } {
    if (opts.areas.length === 0) throw new SettingsBackupError(t('backup.err.noArea'))
    const texts = this.currentTexts()
    const contents = exportContents(texts, opts.areas)
    if (contents.files.length === 0) throw new SettingsBackupError(t('backup.err.nothingToBackUp'))
    const soundFiles: { soundId: string; ext: string; data: Buffer }[] = []
    if (opts.includeSoundFiles && contents.sounds !== null) {
      const { found } = this.soundsOnDisk(texts)
      const total = found.reduce((n, s) => n + s.bytes, 0)
      if (total > SOUND_FILES_MAX_BYTES) {
        throw new SettingsBackupError(t('backup.err.soundsTooBig', { mb: fmt().number(Math.round(total / 1048576)), max: fmt().number(SOUND_FILES_MAX_BYTES / 1048576) }))
      }
      for (const s of found) soundFiles.push({ soundId: s.soundId, ext: s.ext, data: fs.readFileSync(s.file) })
    }
    const { text, backup } = serializeBackup({ appVersion: this.deps.appVersion, now: this.deps.now(), areas: [...opts.areas], dataParts: contents.dataParts, files: contents.files, soundFiles })
    return { text, backup, leftOut: contents.leftOut, soundFiles: soundFiles.length }
  }

  /** Write one .vizorbackup file the person chooses. Null when the dialog is cancelled. */
  async exportBackup(opts: BackupOptions): Promise<BackupExportResult | null> {
    // Built before the dialog, so a damaged file is reported at once and not after choosing a place.
    const { text, backup, leftOut, soundFiles } = this.buildExport(opts)
    const now = new Date(backup.createdAt)
    const target = await this.deps.pickSavePath({
      title: t('backup.dialog.saveTitle'),
      defaultName: `Vizor-${now.toISOString().slice(0, 10)}${BACKUP_FILE_SUFFIX}`,
      filterName: t('backup.dialog.filter'),
      extensions: ['json']
    })
    if (target === null) return null
    writeTextFileAtomic(target, text) // autobackup: flushed and renamed into place, never a half-written file
    this.deps.log(`backup: settings backup written (${backup.files.map((f) => f.name).join(', ')}; ${soundFiles} sound files)`)
    return {
      path: target,
      bytes: Buffer.byteLength(text, 'utf8'),
      areas: [...opts.areas],
      files: backup.files.map((f) => f.name),
      soundFiles,
      leftOut
    }
  }

  // autobackup: begin
  /**
   * The automatic backup: the same export, written into `dir` as `name(n)` (the first name not taken),
   * atomically (temp file, flush, rename), then read back. Raises in words when it cannot be made.
   */
  writeBackupInto(dir: string, opts: BackupOptions, name: (n: number) => string): BackupExportResult {
    const { text, backup, leftOut, soundFiles } = this.buildExport(opts)
    fs.mkdirSync(dir, { recursive: true })
    let target = path.join(dir, name(1))
    for (let n = 2; fs.existsSync(target); n++) target = path.join(dir, name(n))
    writeTextFileAtomic(target, text)
    // Read back: a copy that cannot be read is no copy.
    parseBackup(fs.readFileSync(target, 'utf8'), this.deps.appVersion)
    this.deps.log(`backup: automatic backup written to ${target} (${backup.files.map((f) => f.name).join(', ')}; ${soundFiles} sound files; left out: ${leftOut.map((l) => l.name).join(', ') || 'none'})`)
    return { path: target, bytes: Buffer.byteLength(text, 'utf8'), areas: [...opts.areas], files: backup.files.map((f) => f.name), soundFiles, leftOut }
  }
  // autobackup: end

  // ---- restore -------------------------------------------------------------------------

  /** Where each sound goes: the backup's sound files, and sounds already in this PC's soundboard folder. */
  private placement(backup: SettingsBackup): { placed: Map<string, string>; toWrite: { target: string; data: Buffer }[] } {
    const plan = planSoundFiles(backup, this.soundsDir)
    const sounds = backup.files.find((f) => f.name === SOUNDS_FILE)
    if (sounds) {
      const parsed = soundsFileSchema.safeParse(JSON.parse(sounds.content))
      // A sound without its file in the backup but already in this PC's own folder (the backup was made here) stays an owned copy.
      const own = path.resolve(this.soundsDir).toLowerCase() + path.sep
      if (parsed.success) {
        for (const s of parsed.data.sounds) {
          if (!plan.placed.has(s.id) && path.resolve(s.file.path).toLowerCase().startsWith(own) && fs.existsSync(s.file.path)) plan.placed.set(s.id, s.file.path)
        }
      }
    }
    return plan
  }

  /** Choose a backup, check every file in it, and say what restoring would change. Changes nothing. */
  async preview(): Promise<BackupPreview | null> {
    // .json covers both .vizor-backup.json and the older .gcc-backup.json.
    const source = await this.deps.pickOpenPath({ title: t('backup.dialog.openTitle'), filterName: t('backup.dialog.filter'), extensions: ['json'] })
    if (source === null) return null
    return this.previewPath(source)
  }

  /** The same preview for a known file (an automatic backup chosen in the card). Changes nothing. */
  previewPath(source: string): BackupPreview {
    const size = fs.statSync(source).size
    if (size > MAX_BACKUP_FILE_BYTES) throw new SettingsBackupError(t('backup.err.tooBig', { mb: fmt().number(Math.round(size / 1048576)) }))
    const backup = parseBackup(fs.readFileSync(source, 'utf8'), this.deps.appVersion)
    const held = areasOf(backup)
    const current = this.currentTexts()
    const files = restoredFiles(backup, current, held, this.placement(backup).placed)
    const id = `backup-${++this.counter}`
    this.pending = { id, backup, sourcePath: source }
    return {
      id,
      sourcePath: source,
      appVersion: backup.appVersion,
      createdAt: backup.createdAt,
      olderApp: compareVersions(backup.appVersion, this.deps.appVersion) < 0,
      areas: held.map((area) => ({
        area,
        files: files
          .filter((f) => f.areas.includes(area))
          .map((f) => {
            const entry = backup.files.find((b) => b.name === f.name)
            // data.json is in three areas: each shows only its own part.
            const dataPart = f.name === DATA_FILE && isDataJsonPart(area) ? area : null
            const part = dataPart ? dataPartPreview(current.get(DATA_FILE) ?? null, f.content, dataPart) : null
            return {
              name: f.name,
              label: dataPart ? t(`backup.dataPart.${dataPart}`) : (dataFileSpec(f.name)?.label ?? f.name),
              change: part ? part.change : f.change,
              version: f.version,
              currentVersion: f.currentVersion,
              sha256: entry?.sha256 ?? '',
              bytes: Buffer.byteLength(entry?.content ?? '', 'utf8'),
              after: part ? part.after : f.after
            }
          })
      })),
      notInBackup: BACKUP_AREAS.filter((a) => !held.includes(a)),
      soundFiles: { count: backup.soundFiles.length, bytes: backup.soundFiles.reduce((n, s) => n + s.bytes, 0) }
    }
  }

  /**
   * The current data of every backed-up area, verbatim. A damaged file is not in it (a backup holding
   * it could not be restored); it is still kept, as the `.bak` copy the staged restore makes of every
   * file it replaces.
   */
  private writeAutoBackup(texts: DataTexts): string {
    const readable = (name: string): boolean => {
      const text = texts.get(name) ?? null
      const spec = dataFileSpec(name)
      return text !== null && spec !== null && inspectDataFile(spec, text).state === 'ok'
    }
    const files = Object.entries(FILE_RULES)
      .filter(([name, rule]) => rule.kind === 'area' && readable(name))
      .map(([name, rule]) => ({ name, areas: rule.kind === 'area' ? [...rule.areas] : [], content: texts.get(name) as string }))
    const now = this.deps.now()
    const { text } = serializeBackup({ appVersion: this.deps.appVersion, now, areas: [...BACKUP_AREAS], dataParts: files.some((f) => f.name === DATA_FILE) ? ['settings', 'games', 'crosshairs'] : [], files, soundFiles: [] })
    const dir = path.join(this.deps.dataDir, AUTO_BACKUP_DIR)
    fs.mkdirSync(dir, { recursive: true })
    let target = path.join(dir, `before-restore-${stamp(now)}${BACKUP_FILE_SUFFIX}`)
    for (let n = 2; fs.existsSync(target); n++) target = path.join(dir, `before-restore-${stamp(now)}-${n}${BACKUP_FILE_SUFFIX}`)
    fs.writeFileSync(target, text, { encoding: 'utf8', flag: 'wx' })
    // Read back: a copy that cannot be read is no copy.
    parseBackup(fs.readFileSync(target, 'utf8'), this.deps.appVersion)
    return target
  }

  /** Restore the previewed backup (only the latest preview), for the chosen areas. */
  apply(id: string, areas: BackupArea[]): BackupApplyResult {
    const p = this.pending
    if (!p || p.id !== id) throw new SettingsBackupError(t('backup.err.previewStale'))
    const chosen = areasOf(p.backup).filter((a) => areas.includes(a))
    if (chosen.length === 0) throw new SettingsBackupError(t('backup.err.noArea'))
    const texts = this.currentTexts()
    const sounds = chosen.includes('sounds') ? this.placement(p.backup) : { placed: new Map<string, string>() as SoundPlacement, toWrite: [] }

    // 1. Everything checked and worked out. Raises before anything is written.
    const files = restoredFiles(p.backup, texts, chosen, sounds.placed)
    const changed = files.filter((f) => f.change !== 'identical')
    if (changed.length === 0 && sounds.toWrite.length === 0) throw new SettingsBackupError(t('backup.err.allSame'))
    // The Doctor's own check runs over the staged files too (it refuses anything that is not valid current-or-older data).
    const staged = changed.length > 0 ? buildBackup({ files: changed.map((f) => ({ name: f.name, content: f.content })), appVersion: p.backup.appVersion, now: this.deps.now() }) : null

    // 2. The current data, kept.
    const autoBackupPath = this.writeAutoBackup(texts)
    this.deps.log(`backup: current data saved as ${autoBackupPath} before a restore`)

    // 3 and 4. Sound files, then the staged data files; undone together.
    const written: string[] = []
    try {
      if (sounds.toWrite.length > 0) fs.mkdirSync(this.soundsDir, { recursive: true })
      for (const s of sounds.toWrite) {
        fs.writeFileSync(s.target, s.data, { flag: 'wx' })
        written.push(s.target)
      }
      if (staged) stageRestore(this.deps.dataDir, staged.envelope, planRestore(staged.envelope, texts, p.sourcePath, p.id), this.deps.now())
    } catch (err) {
      for (const f of written) fs.rmSync(f, { force: true })
      throw err
    }
    this.pending = null
    this.deps.log(`backup: restore staged for the next start (${changed.map((f) => f.name).join(', ') || 'no data files'}; ${written.length} sound files added)`)
    return { autoBackupPath, files: changed.map((f) => f.name), soundFilesAdded: written.length, canRestart: !this.deps.safeMode }
  }

  restart(): void {
    if (this.deps.safeMode) throw new Error(t('backup.err.safeRestart'))
    this.deps.restart()
  }
}

