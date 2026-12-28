/**
 * The gate in front of winws, which the admin helper runs elevated. The Zapret folder is the user's (the app's
 * own copy lives in the data folder), so the helper never runs winws in place, the PresentMon pattern
 * (overlay/presentmon-gate.ts):
 *
 *   1. winws.exe and every library and driver next to it (what winws loads) are hashed in the Zapret folder;
 *      the pin of that list must equal the pin in the helper task (only an elevated process can set it);
 *   2. they are COPIED into a folder only SYSTEM and Administrators can change, and hashed again THERE, after
 *      the copy: each copy must have its file's hash and the copies' pin must equal the task's;
 *   3. the list files the arguments name (hostlists, ipsets, fake packets) are read without following links
 *      (safe-file) and copied next to them, and winws gets those copies; winws only reads them, but as admin;
 *   4. only then is winws started, from the copy, with the copy folder as its working folder.
 *
 * Everything touching the disk is injected, so a changed file, a swapped copy or a linked list is unit tested
 * with fakes (the real parts are in src/helper/handlers.ts).
 */
import crypto from 'node:crypto'
import path from 'node:path'
import { t } from '../i18n'
import { mapWinwsFileArgs, validateWinwsArgs, winwsBinDir, type WinwsCommand } from './winws-args'

export interface PinnedFile {
  name: string
  sha256: string
}

/** winws.exe and the libraries and drivers next to it: what winws loads from its own folder. */
export function isWinwsBinary(name: string): boolean {
  const n = name.toLowerCase()
  return n === 'winws.exe' || n.endsWith('.dll') || n.endsWith('.sys')
}

/** One SHA-256 for the whole list (names case-insensitive, sorted): what the helper task carries as --zapret-pin. */
export function manifestPin(files: readonly PinnedFile[]): string {
  const lines = files.map((f) => `${f.name.toLowerCase()} ${f.sha256}\n`).sort()
  return crypto.createHash('sha256').update(lines.join('')).digest('hex')
}

export class WinwsRefusedError extends Error {
  override name = 'WinwsRefusedError'
}

/** Windows refusing to read, copy or run a winws file is nearly always an antivirus: the person gets told that instead of "spawn UNKNOWN". */
export function blockedWinws(err: unknown): unknown {
  const code = (err as NodeJS.ErrnoException).code
  return code === 'UNKNOWN' || code === 'EACCES' || code === 'EPERM' || code === 'ENOENT'
    ? new WinwsRefusedError(t('bypass.gate.blocked', { error: (err as Error).message }), { cause: err })
    : err
}

/** The binaries in a winws folder with their hashes; raises when winws.exe is not there. */
export function readWinwsManifest(binDir: string, deps: { list(dir: string): string[]; sha256(file: string): string }): PinnedFile[] {
  const names = deps.list(binDir).filter(isWinwsBinary)
  if (!names.some((n) => n.toLowerCase() === 'winws.exe')) throw new WinwsRefusedError(t('bypass.gate.missing', { exe: path.join(binDir, 'winws.exe') }))
  return names.map((name) => ({ name, sha256: deps.sha256(path.join(binDir, name)) }))
}

/** The largest list file the helper copies for winws. */
export const MAX_WINWS_DATA_BYTES = 64 * 1024 * 1024

export interface WinwsGateDeps {
  /** %ProgramFiles%\Vizor-helper\zapret: one folder per pin is made in it. */
  targetRoot: string
  /** Names of the plain files in a folder. */
  list(dir: string): string[]
  exists(file: string): boolean
  copy(from: string, to: string): void
  rename(from: string, to: string): void
  remove(file: string): void
  /** Deletes a folder and everything in it (only ever one inside targetRoot). */
  removeDir(dir: string): void
  writeFile(file: string, data: Buffer): void
  sha256(file: string): string
  /** Creates the folder if needed and makes sure only SYSTEM and Administrators can change it (secureAdminDir). */
  secureDir(dir: string): Promise<void>
  /** Reads a file of the user's without following links (safe-file); raises for a link, junction or hard link. */
  readData(file: string): Buffer
}

/** What the helper task pinned: the Zapret folder and the pin of its winws binaries; outdated = an older version's winws-only pin. */
export interface WinwsPin {
  zapretDir: string | null
  zapretPin: string | null
  outdated: boolean
}

/**
 * Verify, copy and verify again; returns the command that runs the verified copy. Raises WinwsRefusedError
 * (i18n text) for every failed check; never returns a command that runs a file from the user's folders.
 */
export async function prepareWinws(deps: WinwsGateDeps, pin: WinwsPin, args: readonly string[]): Promise<WinwsCommand> {
  if (pin.zapretDir === null || pin.zapretPin === null) throw new WinwsRefusedError(t(pin.outdated ? 'bypass.gate.outdatedPin' : 'bypass.gate.noPin'))
  const zapretDir = pin.zapretDir
  const validated = validateWinwsArgs(args, zapretDir)
  const sourceDir = winwsBinDir(zapretDir)
  const source = readWinwsManifest(sourceDir, deps)
  if (manifestPin(source) !== pin.zapretPin) throw new WinwsRefusedError(t('bypass.gate.changed', { dir: sourceDir }))

  const dir = path.join(deps.targetRoot, pin.zapretPin.slice(0, 16))
  await deps.secureDir(dir)
  for (const f of source) {
    const target = path.join(dir, f.name)
    if (deps.exists(target) && deps.sha256(target) === f.sha256) continue
    const tmp = `${target}.tmp`
    if (deps.exists(tmp)) deps.remove(tmp)
    deps.copy(path.join(sourceDir, f.name), tmp)
    if (deps.exists(target)) deps.remove(target)
    deps.rename(tmp, target)
  }
  // Checked on the files that will actually be loaded, after the copy.
  const copies = source.map((f) => ({ name: f.name, sha256: deps.sha256(path.join(dir, f.name)) }))
  const bad = copies.find((c, i) => c.sha256 !== source[i]?.sha256)
  if (bad !== undefined || manifestPin(copies) !== pin.zapretPin) throw new WinwsRefusedError(t('bypass.gate.copyChanged', { file: path.join(dir, bad?.name ?? '') }))

  // List files: fresh copies each start, read from the user's folder without following links.
  const dataDir = path.join(dir, 'data')
  if (deps.exists(dataDir)) deps.removeDir(dataDir)
  await deps.secureDir(dataDir)
  let n = 0
  const finalArgs = mapWinwsFileArgs(validated, (file, option) => {
    let data: Buffer
    try {
      data = deps.readData(file)
    } catch (err) {
      throw new WinwsRefusedError(t('bypass.gate.dataRefused', { option, file, error: (err as Error).message }), { cause: err })
    }
    const copy = path.join(dataDir, `${n++}-${path.basename(file)}`)
    deps.writeFile(copy, data)
    return copy
  })
  return { exe: path.join(dir, 'winws.exe'), cwd: dir, args: finalArgs }
}
