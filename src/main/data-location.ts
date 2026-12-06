import fs from 'node:fs'
import path from 'node:path'
import { APP_ID, DATA_FILE, HELPER_LOG_FILE, HELPER_SESSION_FILE, LEGACY_APP_ID } from '../shared/app'
import type { DoctorCheck } from '../shared/doctor'
import { t } from './i18n'

/**
 * Where Vizor keeps its data: %APPDATA%\vizor.
 *
 * Before the rename the folder was %APPDATA%\game-control-center. On the first start of a version with
 * this code, when the Vizor folder has no data.json and the old folder has one, the old folder's
 * contents are COPIED into the Vizor folder (never moved; nothing in the old folder is changed or
 * deleted, a marker file is only added), every copied file is compared byte for byte with its
 * original, and only then is data.json put in place, so a Vizor folder with a data.json is always a
 * complete copy. If any step fails, nothing is deleted and Vizor keeps using the old folder for this
 * start (it tries again at the next one); the reason is logged and shown on the Doctor page.
 * The marker in the old folder makes sure the copy is never made twice.
 */

/** Written into the old folder after a verified copy; its presence means "copied already, never again". */
export const MOVED_MARKER_FILE = 'moved-to-vizor.json'

/**
 * Not copied (top level of the old folder only):
 *  - electron: Electron's own profile (HTTP/GPU caches, the instance lock). Electron makes a new one; the
 *    only app state in it is whether the audio guide card was dismissed, so that card may show once more.
 *  - helper.log and helper.log.1: diagnostics only, no settings. The old ones stay in the old folder, and
 *    a helper task that still runs from the old folder may be appending to them, which would make the
 *    byte-for-byte check fail for no good reason.
 *  - helper-session.json: a one-time pipe token for a single helper start; useless anywhere else.
 */
export const NOT_COPIED: readonly string[] = ['electron', HELPER_LOG_FILE, `${HELPER_LOG_FILE}.1`, HELPER_SESSION_FILE, MOVED_MARKER_FILE]

/** data.json is copied under this name first and renamed into place last. */
const DATA_FILE_COPYING = `${DATA_FILE}.copying`

export type DataDirChoice =
  /** The Vizor folder already has a data.json (a new install of Vizor, or a copy made before). */
  | { kind: 'current'; dir: string }
  /** Neither folder has a data.json: a first start. */
  | { kind: 'new'; dir: string }
  /** The old folder was copied at an earlier start (its marker is there), but the Vizor folder has no data.json now. Not copied again. */
  | { kind: 'moved-before'; dir: string; legacyDir: string }
  /** Copied and verified on this start. `markerError`: the marker could not be written (the copy itself is complete). */
  | { kind: 'copied'; dir: string; legacyDir: string; files: number; bytes: number; markerError: string | null }
  /** The copy failed: `dir` is the OLD folder, used for this start; nothing was deleted. */
  | { kind: 'copy-failed'; dir: string; target: string; error: string }

/** The file operations the copy uses; tests replace some of them to make a step fail. */
export interface DataMoveFs {
  existsSync(p: string): boolean
  readdirSync(p: string, o: { withFileTypes: true }): fs.Dirent[]
  statSync(p: string): { size: number }
  mkdirSync(p: string, o: { recursive: true }): unknown
  copyFileSync(src: string, dst: string): void
  openSync(p: string, flags: 'r'): number
  readSync(fd: number, buffer: Buffer, offset: number, length: number, position: number | null): number
  closeSync(fd: number): void
  renameSync(from: string, to: string): void
  writeFileSync(p: string, data: string): void
}

const CHUNK = 1 << 20

/** Byte-for-byte comparison of two files, a chunk at a time (sound files can be large). */
export function sameBytes(a: string, b: string, f: DataMoveFs = fs): boolean {
  const fa = f.openSync(a, 'r')
  try {
    const fb = f.openSync(b, 'r')
    try {
      const ba = Buffer.alloc(CHUNK)
      const bb = Buffer.alloc(CHUNK)
      for (;;) {
        const na = f.readSync(fa, ba, 0, CHUNK, null)
        const nb = f.readSync(fb, bb, 0, CHUNK, null)
        if (na !== nb) return false
        if (na === 0) return true
        if (!ba.subarray(0, na).equals(bb.subarray(0, nb))) return false
      }
    } finally {
      f.closeSync(fb)
    }
  } finally {
    f.closeSync(fa)
  }
}

/** Every file below `dir` as a path relative to it, skipping NOT_COPIED at the top level. Raises on anything that is not a file or a folder. */
function listFiles(dir: string, f: DataMoveFs, rel = ''): string[] {
  const out: string[] = []
  for (const e of f.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
    if (rel === '' && NOT_COPIED.includes(e.name)) continue
    const r = rel === '' ? e.name : path.join(rel, e.name)
    if (e.isDirectory()) out.push(...listFiles(dir, f, r))
    else if (e.isFile()) out.push(r)
    else throw new Error(`${path.join(dir, r)} is not a plain file or folder (a link?), so the folder was not copied`)
  }
  return out
}

/** Copy one file and compare the copy with the original; returns its size. */
function copyVerified(src: string, dst: string, f: DataMoveFs): number {
  f.mkdirSync(path.dirname(dst), { recursive: true })
  f.copyFileSync(src, dst)
  if (!sameBytes(src, dst, f)) throw new Error(`the copy of ${src} is not identical to the original`)
  return f.statSync(src).size
}

/** Whether prepareDataDir would copy the old folder now (the caller locks the old folder first, see app.ts). */
export function copyDue(appData: string, exists: (p: string) => boolean = fs.existsSync): boolean {
  const legacy = path.join(appData, LEGACY_APP_ID)
  return !exists(path.join(appData, APP_ID, DATA_FILE)) && exists(path.join(legacy, DATA_FILE)) && !exists(path.join(legacy, MOVED_MARKER_FILE))
}

/**
 * Chooses the data folder for this start, copying the old folder first when that is due (see the top of
 * this file). Only for the default location: an explicit VIZOR_DATA_DIR is used as it is.
 */
export function prepareDataDir(appData: string, f: DataMoveFs = fs, now: () => Date = () => new Date()): DataDirChoice {
  const current = path.join(appData, APP_ID)
  const legacy = path.join(appData, LEGACY_APP_ID)
  if (f.existsSync(path.join(current, DATA_FILE))) return { kind: 'current', dir: current }
  if (!f.existsSync(path.join(legacy, DATA_FILE))) return { kind: 'new', dir: current }
  if (f.existsSync(path.join(legacy, MOVED_MARKER_FILE))) return { kind: 'moved-before', dir: current, legacyDir: legacy }
  // From here on the old folder is copied (copyDue is true).
  let files = 0
  let bytes = 0
  try {
    for (const rel of listFiles(legacy, f)) {
      if (rel === DATA_FILE) continue
      bytes += copyVerified(path.join(legacy, rel), path.join(current, rel), f)
      files++
    }
    // data.json last: once it is in the Vizor folder that folder is used, so it may only appear after everything else is verified.
    const staged = path.join(current, DATA_FILE_COPYING)
    bytes += copyVerified(path.join(legacy, DATA_FILE), staged, f)
    f.renameSync(staged, path.join(current, DATA_FILE))
    files++
  } catch (err) {
    return { kind: 'copy-failed', dir: legacy, target: current, error: (err as Error).message }
  }
  let markerError: string | null = null
  try {
    f.writeFileSync(path.join(legacy, MOVED_MARKER_FILE), `${JSON.stringify({ copiedTo: current, at: now().toISOString(), files, bytes }, null, 2)}\n`)
  } catch (err) {
    markerError = (err as Error).message
  }
  return { kind: 'copied', dir: current, legacyDir: legacy, files, bytes, markerError }
}

/** One log line about the choice, or null for an ordinary start. */
export function dataDirLogLine(c: DataDirChoice): string | null {
  switch (c.kind) {
    case 'current':
    case 'new':
      return null
    case 'moved-before':
      return `data folder: ${c.legacyDir} was copied to ${c.dir} at an earlier start (${MOVED_MARKER_FILE}); it is not copied again`
    case 'copied':
      return `data folder: copied ${c.files} files (${c.bytes} bytes) from ${c.legacyDir} to ${c.dir}, every file verified byte for byte; the old folder is kept${c.markerError ? `; the marker ${MOVED_MARKER_FILE} could not be written: ${c.markerError}` : ''}`
    case 'copy-failed':
      return `data folder: copying ${c.dir} to ${c.target} failed; nothing was deleted and the old folder is used for this start: ${c.error}`
  }
}

/** The Doctor row about the data folder (group "data"). */
export function dataDirCheck(c: DataDirChoice): DoctorCheck {
  const base = { id: 'data-folder', group: 'data' as const, title: t('datamove.doc.title') }
  switch (c.kind) {
    case 'current':
    case 'new':
      return { ...base, status: 'pass', info: true, detail: t('datamove.doc.here', { dir: c.dir }), todo: null }
    case 'moved-before':
      return { ...base, status: 'pass', info: true, detail: t('datamove.doc.movedBefore', { dir: c.dir, legacy: c.legacyDir }), todo: null }
    case 'copied':
      return c.markerError
        ? { ...base, status: 'warn', detail: t('datamove.doc.copiedNoMarker', { dir: c.dir, legacy: c.legacyDir, error: c.markerError }), todo: t('datamove.doc.copiedNoMarkerTodo') }
        : { ...base, status: 'pass', detail: t('datamove.doc.copied', { dir: c.dir, legacy: c.legacyDir, files: c.files }), todo: null }
    case 'copy-failed':
      return { ...base, status: 'warn', detail: t('datamove.doc.failed', { dir: c.dir, target: c.target, error: c.error }), todo: t('datamove.doc.failedTodo') }
  }
}

/** Windows paths: the same folder whatever the letter case and a trailing separator. */
export function samePath(a: string, b: string): boolean {
  const norm = (p: string): string => path.resolve(p).replace(/[\\/]+$/, '').toLowerCase()
  return norm(a) === norm(b)
}

/**
 * The Zapret folder setting after the copy: a data.json copied from the old folder still names the old
 * folder's own Zapret copy (<old>\zapret). When the Vizor folder has its own copy (<vizor>\zapret), the
 * setting should name that one. Returns the new value, or null when nothing should change.
 */
export function movedZapretDir(zapretDir: string, legacyDir: string, dataDir: string, exists: (p: string) => boolean = fs.existsSync): string | null {
  if (!samePath(zapretDir, path.join(legacyDir, 'zapret'))) return null
  if (samePath(dataDir, legacyDir)) return null
  const mine = path.join(dataDir, 'zapret')
  return exists(mine) ? mine : null
}
