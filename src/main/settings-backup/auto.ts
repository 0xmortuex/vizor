/**
 * Automatic backups (Settings › Back up and restore): the settings backup's own export, written by
 * itself at most once per period into `<data folder>\backups\auto\` (or a folder the person picked).
 *
 * - Runs only while no game runs: a timer looks every few minutes, and once shortly after the start
 *   (so an overdue backup is made then). It never runs inside an IPC call except "Back up now".
 * - The file is written atomically and read back (SettingsBackupService.writeBackupInto).
 * - A damaged data file never stops it: the file is left out, and a notice names it.
 * - A failure is never silent: a notice with the reason, the Doctor row, the card.
 * - Rotation deletes only names matching AUTO_FILE_PATTERN in the folder, oldest first, never the
 *   file just written. Manual backups and `before-restore-*` copies are never touched.
 */
import fs from 'node:fs'
import path from 'node:path'
import {
  AUTO_BACKUP_FILE,
  AUTO_BACKUP_FILE_VERSION,
  AUTO_BACKUP_SUBDIR,
  AUTO_MADE_MAX,
  autoBackupFileSchema,
  autoFileName,
  createDefaultAutoBackupFile,
  decide,
  parseAutoFileName,
  periodEnd,
  rotationVictims,
  sortAutoFiles,
  type AutoBackupDecision,
  type AutoBackupFile,
  type AutoBackupListed,
  type AutoBackupSettingsPatch,
  type AutoBackupState
} from '../../shared/auto-backup'
import type { DoctorCheck } from '../../shared/doctor'
import { BACKUP_AREAS, areaTickedByDefault, type BackupArea, type BackupPreview } from '../../shared/settings-backup'
import { fmt, t } from '../i18n'
import { VersionedStore, type VersionedFileSpec } from '../versioned-store'
import type { SettingsBackupService } from './service'

export const AUTO_BACKUP_SPEC: VersionedFileSpec<AutoBackupFile> = {
  label: AUTO_BACKUP_FILE,
  version: AUTO_BACKUP_FILE_VERSION,
  schema: autoBackupFileSchema,
  migrations: {},
  createDefault: createDefaultAutoBackupFile
}

/** How often the timer looks whether a backup is due (cheap: no disk access unless one is). */
export const AUTO_CHECK_EVERY_MS = 10 * 60 * 1000
/** The first look after the start: late enough not to slow the start down. */
export const AUTO_FIRST_CHECK_MS = 60 * 1000

export interface AutoBackupDeps {
  dataDir: string
  backup: Pick<SettingsBackupService, 'writeBackupInto' | 'previewPath'>
  now: () => Date
  /** A game is running now (the controller's running games). */
  gameRunning: () => boolean
  /** A notice in the notification centre and a Windows notification; its click opens the card. */
  notify: (title: string, body: string) => void
  /** The folder dialog; null = cancelled. */
  pickFolder: () => Promise<string | null>
  log: (line: string) => void
}

const cut = (s: string, max: number): string => (s.length <= max ? s : `${s.slice(0, max - 1)}…`)

export class AutoBackupService {
  private readonly store: VersionedStore<AutoBackupFile>
  private running = false
  private timers: NodeJS.Timeout[] = []

  constructor(private readonly deps: AutoBackupDeps) {
    this.store = VersionedStore.open(path.join(deps.dataDir, AUTO_BACKUP_FILE), AUTO_BACKUP_SPEC)
    if (this.store.loadError) deps.log(`autobackup: ${this.store.loadError}`)
  }

  get defaultFolder(): string {
    return path.join(this.deps.dataDir, ...AUTO_BACKUP_SUBDIR)
  }

  private folder(f: AutoBackupFile = this.store.get()): string {
    return f.settings.folder ?? this.defaultFolder
  }

  /** The areas an automatic backup holds: the button's defaults, plus play history when that is on. */
  private areas(f: AutoBackupFile): BackupArea[] {
    return BACKUP_AREAS.filter((a) => areaTickedByDefault(a) || (a === 'history' && f.settings.includeHistory))
  }

  // ---- the timer -----------------------------------------------------------------------

  /** Look once soon after the start, then every AUTO_CHECK_EVERY_MS. The timers never keep the app alive. */
  start(): void {
    const first = setTimeout(() => void this.tick(), AUTO_FIRST_CHECK_MS)
    const every = setInterval(() => void this.tick(), AUTO_CHECK_EVERY_MS)
    first.unref()
    every.unref()
    this.timers.push(first, every)
  }

  stop(): void {
    for (const tm of this.timers) clearTimeout(tm)
    this.timers = []
  }

  decision(): AutoBackupDecision {
    return decide(this.store.get(), this.deps.now(), this.deps.gameRunning(), this.running)
  }

  /** Make a backup when one is due and no game runs. Never raises: a failure is recorded and shown. */
  async tick(): Promise<AutoBackupDecision> {
    const d = this.decision()
    if (d.kind === 'run') {
      this.deps.log(`autobackup: due since ${d.dueAt}${d.overdue ? ' (overdue)' : ''}; backing up`)
      await this.runOnce()
    }
    return d
  }

  // ---- one run ----------------------------------------------------------------------------

  /** Back up now (also "Back up now" in the card). Records the result; raises nothing for a failed backup. */
  async runOnce(): Promise<AutoBackupState> {
    if (this.running) return this.state()
    this.running = true
    try {
      // Let the current event (an IPC call, the timer) finish before the synchronous work starts.
      await new Promise<void>((resolve) => setImmediate(resolve))
      this.backUp()
    } finally {
      this.running = false
    }
    return this.state()
  }

  private backUp(): void {
    const f = this.store.get()
    const dir = this.folder(f)
    const now = this.deps.now()
    let made: { file: string; bytes: number; damaged: { name: string; reason: string }[] }
    try {
      // A picked folder that went away (an unplugged drive, a OneDrive folder removed) is not created again: it is an error.
      if (f.settings.folder !== null) checkFolderWritable(f.settings.folder)
      const r = this.deps.backup.writeBackupInto(dir, { areas: this.areas(f), includeSoundFiles: f.settings.includeSoundFiles }, (n) => autoFileName(now, n))
      made = { file: path.basename(r.path), bytes: r.bytes, damaged: r.leftOut.map((l) => ({ name: l.name, reason: cut(l.reason, 400) })) }
    } catch (err) {
      this.fail(now, (err as Error).message)
      return
    }

    // Rotation: only after the new file is safely there, only our own names, never the new one.
    const rotationProblems: string[] = []
    let names: string[] = []
    try {
      names = fs.readdirSync(dir)
    } catch (err) {
      rotationProblems.push((err as Error).message)
    }
    const removed: string[] = []
    for (const victim of rotationVictims(names, f.settings.keep, made.file)) {
      try {
        // Only a plain file (never a folder or a link that happens to have the name).
        if (!fs.lstatSync(path.join(dir, victim)).isFile()) continue
        fs.rmSync(path.join(dir, victim))
        removed.push(victim)
      } catch (err) {
        rotationProblems.push(`${victim}: ${(err as Error).message}`)
      }
    }
    if (removed.length > 0) this.deps.log(`autobackup: removed the oldest automatic backups: ${removed.join(', ')}`)

    try {
      this.store.update((cur) => ({
        ...cur,
        lastSuccess: { at: now.toISOString(), file: made.file, folder: dir, bytes: made.bytes },
        lastFailure: null,
        made: [...cur.made.filter((m) => !removed.includes(m.file) && m.file !== made.file), { file: made.file, at: now.toISOString(), bytes: made.bytes, damaged: made.damaged }].slice(-AUTO_MADE_MAX)
      }))
    } catch (err) {
      // The backup file exists, but without the record the schedule would make one at every look: say so.
      this.deps.log(`autobackup: the backup was made (${made.file}) but auto-backup.json could not be saved: ${(err as Error).message}`)
      this.deps.notify(t('autobackup.notice.failTitle'), cut(t('autobackup.notice.recordFailed', { file: made.file, error: (err as Error).message }), 590))
      return
    }

    if (made.damaged.length > 0) {
      const names = made.damaged.map((d) => d.name).join(', ')
      this.deps.notify(t('autobackup.notice.damagedTitle'), cut(t('autobackup.notice.damagedBody', { files: names, reason: made.damaged[0]?.reason ?? '' }), 590))
    }
    if (rotationProblems.length > 0) {
      this.deps.log(`autobackup: rotation problems: ${rotationProblems.join('; ')}`)
      this.deps.notify(t('autobackup.notice.rotateTitle'), cut(t('autobackup.notice.rotateBody', { error: rotationProblems.join('; ') }), 590))
    }
  }

  private fail(now: Date, reason: string): void {
    this.deps.log(`autobackup: failed: ${reason}`)
    try {
      this.store.update((cur) => ({ ...cur, lastFailure: { at: now.toISOString(), reason: cut(reason, 1000) } }))
    } catch (err) {
      this.deps.log(`autobackup: the failure could not be recorded either: ${(err as Error).message}`)
    }
    this.deps.notify(t('autobackup.notice.failTitle'), cut(t('autobackup.notice.failBody', { reason }), 590))
  }

  // ---- settings -------------------------------------------------------------------------

  /** After a change the next look is now (a fixed folder is tried at once; a still-broken one fails again, with a notice). */
  private retrySoon(): void {
    setImmediate(() => void this.tick())
  }

  setSettings(patch: AutoBackupSettingsPatch): AutoBackupState {
    // A changed setting clears the retry wait, so a fixed problem is tried again at the next look.
    this.store.update((cur) => ({ ...cur, settings: { ...cur.settings, ...patch }, lastFailure: null }))
    this.deps.log(`autobackup: settings changed (${JSON.stringify(patch)})`)
    this.retrySoon()
    return this.state()
  }

  /** Choose another folder (e.g. OneDrive). It must exist and be writable; otherwise this raises with the reason. Null when cancelled. */
  async pickFolder(): Promise<AutoBackupState | null> {
    const picked = await this.deps.pickFolder()
    if (picked === null) return null
    return this.useFolder(picked)
  }

  useFolder(folder: string): AutoBackupState {
    if (!path.isAbsolute(folder)) throw new Error(t('autobackup.err.notAbsolute', { folder }))
    checkFolderWritable(folder)
    this.store.update((cur) => ({ ...cur, settings: { ...cur.settings, folder: path.resolve(folder) }, lastFailure: null }))
    this.deps.log(`autobackup: folder set to ${folder}`)
    this.retrySoon()
    return this.state()
  }

  useDefaultFolder(): AutoBackupState {
    this.store.update((cur) => ({ ...cur, settings: { ...cur.settings, folder: null }, lastFailure: null }))
    this.deps.log('autobackup: back to the default folder')
    this.retrySoon()
    return this.state()
  }

  resetBroken(): AutoBackupState {
    const aside = this.store.resetBroken()
    this.deps.log(`autobackup: unreadable auto-backup.json moved aside to ${aside}`)
    return this.state()
  }

  // ---- what the card shows --------------------------------------------------------------

  private list(f: AutoBackupFile): { files: AutoBackupListed[]; error: string | null } {
    const dir = this.folder(f)
    let names: string[]
    try {
      names = fs.readdirSync(dir)
    } catch (err) {
      // The default folder is made at the first backup: not there yet is not a problem.
      if ((err as NodeJS.ErrnoException).code === 'ENOENT' && f.settings.folder === null) return { files: [], error: null }
      return { files: [], error: (err as Error).message }
    }
    const files: AutoBackupListed[] = []
    for (const name of sortAutoFiles(names).reverse()) {
      let st: fs.Stats
      try {
        st = fs.lstatSync(path.join(dir, name))
      } catch (err) {
        return { files, error: (err as Error).message }
      }
      if (!st.isFile()) continue
      const p = parseAutoFileName(name)
      const record = f.made.find((m) => m.file === name)
      files.push({ file: name, at: (p?.at ?? st.mtime).toISOString(), bytes: st.size, damaged: record ? record.damaged : null })
    }
    return { files, error: null }
  }

  state(): AutoBackupState {
    const f = this.store.get()
    const { files, error } = this.list(f)
    const last = f.made.at(-1)
    return {
      settings: f.settings,
      folder: this.folder(f),
      defaultFolder: this.defaultFolder,
      decision: this.decision(),
      nextDueAt: f.settings.frequency === 'off' ? null : f.lastSuccess === null ? this.deps.now().toISOString() : periodEnd(new Date(f.lastSuccess.at), f.settings.frequency).toISOString(),
      gameRunning: this.deps.gameRunning(),
      lastSuccess: f.lastSuccess,
      lastFailure: f.lastFailure,
      lastDamaged: last && f.lastSuccess && last.file === f.lastSuccess.file ? last.damaged : [],
      files,
      listError: error,
      loadError: this.store.loadError
    }
  }

  /** The restore preview of one automatic backup in the folder (by its name only: nothing else can be opened this way). */
  preview(file: string): BackupPreview {
    if (parseAutoFileName(file) === null || path.basename(file) !== file) throw new Error(t('autobackup.err.notAuto', { file }))
    const full = path.join(this.folder(), file)
    if (!fs.existsSync(full)) throw new Error(t('autobackup.err.gone', { file }))
    return this.deps.backup.previewPath(full)
  }

  // ---- Doctor ----------------------------------------------------------------------------

  doctorCheck(): DoctorCheck {
    const id = 'auto-backup'
    const title = t('autobackup.doc.title')
    const s = this.state()
    const when = (iso: string): string => fmt().date(new Date(iso), { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
    if (s.loadError) return { id, group: 'data', title, status: 'warn', detail: t('autobackup.doc.loadError', { error: s.loadError }), todo: t('autobackup.doc.loadErrorTodo') }
    if (s.lastFailure) return { id, group: 'data', title, status: 'fail', detail: t('autobackup.doc.failed', { at: when(s.lastFailure.at), reason: s.lastFailure.reason }), todo: t('autobackup.doc.failedTodo') }
    if (s.settings.frequency === 'off') return { id, group: 'data', title, status: 'pass', detail: t('autobackup.doc.off'), todo: t('autobackup.doc.offTodo') } // the user's choice, not a fault
    if (s.lastDamaged.length > 0) {
      return { id, group: 'data', title, status: 'warn', detail: t('autobackup.doc.damaged', { files: s.lastDamaged.map((d) => d.name).join(', ') }), todo: t('autobackup.doc.damagedTodo') }
    }
    if (s.lastSuccess === null) return { id, group: 'data', title, status: 'pass', detail: t('autobackup.doc.none', { freq: t(`autobackup.freq.${s.settings.frequency}`) }), todo: null }
    return {
      id,
      group: 'data',
      title,
      status: 'pass',
      detail: t('autobackup.doc.ok', { at: when(s.lastSuccess.at), count: s.files.length, freq: t(`autobackup.freq.${s.settings.frequency}`) }),
      todo: null
    }
  }
}

/** The folder exists, is a folder, and a file can be written into it and removed again. Raises in words otherwise. */
export function checkFolderWritable(folder: string): void {
  let st: fs.Stats
  try {
    st = fs.statSync(folder)
  } catch (err) {
    throw new Error(t('autobackup.err.folderMissing', { folder, error: (err as Error).message }), { cause: err })
  }
  if (!st.isDirectory()) throw new Error(t('autobackup.err.notFolder', { folder }))
  const probe = path.join(folder, `vizor-write-test-${process.pid}-${Date.now()}.tmp`)
  try {
    fs.writeFileSync(probe, 'Vizor checks that it can write here. This file is removed at once.', { flag: 'wx' })
  } catch (err) {
    throw new Error(t('autobackup.err.notWritable', { folder, error: (err as Error).message }), { cause: err })
  }
  fs.rmSync(probe, { force: true })
}
