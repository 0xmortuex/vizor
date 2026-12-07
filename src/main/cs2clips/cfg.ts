/**
 * cs2clips: finding CS2 and writing / removing Vizor's GSI cfg file in its `game\csgo\cfg` folder.
 *
 * - CS2 is found through Steam's own library list (the same reading as the game library: SteamPath,
 *   libraryfolders.vdf, appmanifest_730.acf). Read-only.
 * - Install writes one file, gamestate_integration_vizor.cfg, and remembers its path and the SHA-256 of
 *   its text. It never overwrites a file of that name that someone else wrote.
 * - Remove deletes exactly that path, and only while its text is still what Vizor wrote. A changed file
 *   is left alone and the reason is raised.
 */
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { CS2_APP_ID, GSI_CFG_NAME, type Cs2CfgState, type Cs2Installed } from '../../shared/cs2clips'
import { steamLibraries, type DetectContext } from '../library/detect'
import { parseAppManifest } from '../library/vdf'
import { removeFile, writeTextFileAtomic } from '../json-file'
import { t } from '../i18n'

const win = path.win32

/** The file operations of the cfg file (the real disk, or memory in safe mode and tests). */
export interface CfgFs {
  /** The text, or null when the file does not exist. Other errors are raised. */
  readText(file: string): string | null
  writeText(file: string, text: string): void
  /** Delete the file (a missing file is not an error). */
  remove(file: string): void
}

export const realCfgFs: CfgFs = {
  readText(file) {
    try {
      return fs.readFileSync(file, 'utf8')
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null
      throw err
    }
  },
  writeText: (file, text) => writeTextFileAtomic(file, text),
  remove: (file) => removeFile(file)
}

/** Safe mode and tests: files kept in memory. */
export function memoryCfgFs(): CfgFs & { files: Map<string, string> } {
  const files = new Map<string, string>()
  return {
    files,
    readText: (file) => files.get(file.toLowerCase()) ?? null,
    writeText: (file, text) => {
      files.set(file.toLowerCase(), text)
    },
    remove: (file) => {
      files.delete(file.toLowerCase())
    }
  }
}

export function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

/** The first line of Vizor's cfg text (gsiCfgText): a file that starts with it was written by Vizor. */
const OWN_HEADER = '"Vizor clips"'

/**
 * CS2's cfg folder (…\steamapps\common\<installdir>\game\csgo\cfg), or null when CS2 is not installed.
 * Unreadable Steam files are raised.
 */
export function findCs2CfgDir(ctx: DetectContext): string | null {
  let steamPath: string | null = null
  if (ctx.steamPathFromRegistry && ctx.fs.isDir(ctx.steamPathFromRegistry)) steamPath = ctx.steamPathFromRegistry
  else {
    const fallback = win.join(ctx.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)', 'Steam')
    if (ctx.fs.isDir(fallback)) steamPath = fallback
  }
  if (steamPath === null) return null
  const problems: string[] = []
  for (const lib of steamLibraries(ctx, steamPath, problems)) {
    const manifest = win.join(lib, 'steamapps', `appmanifest_${CS2_APP_ID}.acf`)
    const text = ctx.fs.readText(manifest)
    if (text === null) continue
    const m = parseAppManifest(text)
    if (m.appId !== CS2_APP_ID || /[\\/:*?"<>|]/.test(m.installDir) || m.installDir === '..' || m.installDir === '.') continue
    const dir = win.join(lib, 'steamapps', 'common', m.installDir, 'game', 'csgo', 'cfg')
    if (ctx.fs.isDir(dir)) return dir
  }
  if (problems.length > 0) throw new Error(problems.join(' '))
  return null
}

export function cfgPathIn(dir: string): string {
  return win.join(dir, GSI_CFG_NAME)
}

/** Whether Vizor's file is in the folder. */
export function cfgState(f: CfgFs, file: string, installed: Cs2Installed | null): Cs2CfgState {
  const text = f.readText(file)
  if (text === null) return 'absent'
  if (installed !== null && installed.path.toLowerCase() === file.toLowerCase() && sha256(text) === installed.sha256) return 'present'
  return 'changed'
}

/** Write the cfg file. Raises when a file of that name is there and was not written by Vizor. */
export function installCfg(f: CfgFs, file: string, text: string): Cs2Installed {
  const before = f.readText(file)
  if (before !== null && !before.trimStart().startsWith(OWN_HEADER)) throw new Error(t('cs2clips.err.notOurs', { path: file }))
  f.writeText(file, text)
  return { path: file, sha256: sha256(text) }
}

/**
 * Delete exactly the file Vizor wrote. A file already gone is fine; a file whose text changed is left
 * and raised.
 */
export function removeCfg(f: CfgFs, installed: Cs2Installed): void {
  const text = f.readText(installed.path)
  if (text === null) return
  if (sha256(text) !== installed.sha256) throw new Error(t('cs2clips.err.changed', { path: installed.path }))
  f.remove(installed.path)
}
