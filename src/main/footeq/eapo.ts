/**
 * footeq: finding Equalizer APO and writing Vizor's two things in its config folder.
 *
 * Finding it (read only):
 *  - `HKLM\SOFTWARE\EqualizerAPO`: `ConfigPath` (the config folder), else `InstallPath` + `\config`.
 *  - Whether it is set up on a device: EAPO's Configurator keeps the device's original APO settings under
 *    `HKLM\SOFTWARE\EqualizerAPO\Child APOs\{device GUID}` when it installs itself on that device (its
 *    DeviceAPOInfo.cpp). A subkey for the default device's GUID = set up; none = not set up. A record can
 *    outlive a device or a Windows update that reset the device, so the page words it as "found EAPO's
 *    record", and says when it cannot tell.
 *
 * Writing (only after the owner clicks Connect):
 *  - `vizor.txt`, Vizor's own file, replaced whole;
 *  - `config.txt`: a copy is kept as `config.txt.vizor-backup`, then the one Include line is added at the
 *    end; Disconnect removes exactly that line. Line endings and everything else stay as they were.
 *
 * Safe mode uses `fakeEapo`: a pretend EAPO folder inside Vizor's data folder. The real one is never read or written.
 */
import fs from 'node:fs'
import path from 'node:path'
import { ExecError, runFile } from '../exec'
import { writeTextFileAtomic } from '../json-file'
import { t } from '../i18n'
import { addInclude, EAPO_BACKUP_FILE, EAPO_CONFIG_FILE, EAPO_VIZOR_FILE, removeInclude, type EapoStatus } from '../../shared/footeq'

export const EAPO_REG_KEY = 'HKLM\\SOFTWARE\\EqualizerAPO'
export const EAPO_CHILD_KEY = `${EAPO_REG_KEY}\\Child APOs`

export interface EapoLocation {
  status: EapoStatus
  configDir: string | null
  problem: string | null
}

/** How EAPO is found. Tests and safe mode pass a fake. */
export interface EapoFinder {
  locate(): Promise<EapoLocation>
  /** The device GUIDs EAPO keeps a record for ("{...}", lower case), or null when there is no such key. Raises when it cannot be read. */
  deviceGuids(): Promise<string[] | null>
}

/** A value of `reg query <key> /v <name>`: the text after REG_SZ / REG_EXPAND_SZ. */
export function parseRegValue(stdout: string, name: string): string | null {
  const re = new RegExp(`^\\s*${name}\\s+REG_(?:EXPAND_)?SZ\\s+(.+?)\\s*$`, 'im')
  const m = re.exec(stdout)
  return m?.[1] ? m[1] : null
}

/** The subkeys of `reg query <key>` that are GUIDs, lower case. */
export function parseGuidSubkeys(stdout: string): string[] {
  const out: string[] = []
  for (const line of stdout.split(/\r?\n/)) {
    const m = /\\(\{[0-9a-fA-F-]{36}\})\s*$/.exec(line.trim())
    if (m?.[1]) out.push(m[1].toLowerCase())
  }
  return out
}

/** reg.exe exits with 1 when the key or value is not there. */
const notThere = (err: unknown): boolean => err instanceof ExecError && err.exitCode === 1

async function regValue(key: string, name: string): Promise<string | null> {
  try {
    const { stdout } = await runFile('reg.exe', ['query', key, '/v', name], 8000)
    return parseRegValue(stdout, name)
  } catch (err) {
    if (notThere(err)) return null
    throw err
  }
}

/** Read from the registry and the disk; nothing is changed. */
export function realEapoFinder(exists: (p: string) => boolean = (p) => fs.existsSync(p)): EapoFinder {
  return {
    async locate(): Promise<EapoLocation> {
      let configPath: string | null
      let installPath: string | null
      try {
        configPath = await regValue(EAPO_REG_KEY, 'ConfigPath')
        installPath = configPath === null ? await regValue(EAPO_REG_KEY, 'InstallPath') : null
      } catch (err) {
        return { status: 'broken', configDir: null, problem: t('footeq.err.regRead', { error: (err as Error).message }) }
      }
      const dir = configPath ?? (installPath !== null ? path.win32.join(installPath, 'config') : null)
      if (dir === null) return { status: 'missing', configDir: null, problem: null }
      if (!exists(path.win32.join(dir, EAPO_CONFIG_FILE))) return { status: 'broken', configDir: dir, problem: t('footeq.err.noConfig', { dir }) }
      return { status: 'found', configDir: dir, problem: null }
    },
    async deviceGuids(): Promise<string[] | null> {
      try {
        const { stdout } = await runFile('reg.exe', ['query', EAPO_CHILD_KEY], 8000)
        return parseGuidSubkeys(stdout)
      } catch (err) {
        if (notThere(err)) return null
        throw err
      }
    }
  }
}

/** Safe mode: a pretend EAPO in `dir` (inside Vizor's data folder), set up on the devices given. */
export function fakeEapoFinder(dir: string | null, guids: () => string[]): EapoFinder {
  if (dir !== null && !fs.existsSync(path.join(dir, EAPO_CONFIG_FILE))) {
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, EAPO_CONFIG_FILE), 'Preamp: 0 dB\r\nInclude: example.txt\r\n')
  }
  return {
    locate: async () => (dir === null ? { status: 'missing', configDir: null, problem: null } : { status: 'found', configDir: dir, problem: null }),
    deviceGuids: async () => guids()
  }
}

// ---- the files ----------------------------------------------------------------------------------------

const fail = (key: 'footeq.err.read' | 'footeq.err.write', file: string, err: unknown): Error => new Error(t(key, { file, error: (err as Error).message }))

export function readConfig(dir: string): string {
  const file = path.join(dir, EAPO_CONFIG_FILE)
  try {
    return fs.readFileSync(file, 'utf8')
  } catch (err) {
    throw fail('footeq.err.read', file, err)
  }
}

/** Replace vizor.txt (hpeq: or another file of Vizor's, `name`) with `text`. */
export function writeVizorFile(dir: string, text: string, name: string = EAPO_VIZOR_FILE): void {
  const file = path.join(dir, name)
  try {
    writeTextFileAtomic(file, text)
  } catch (err) {
    throw fail('footeq.err.write', file, err)
  }
}

export function readVizorFile(dir: string, name: string = EAPO_VIZOR_FILE): string | null {
  const file = path.join(dir, name)
  try {
    return fs.readFileSync(file, 'utf8')
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw fail('footeq.err.read', file, err)
  }
}

/** Add the Include line (a copy of config.txt is kept first). Returns false when it was already there. hpeq: `name`/`backupName` for its own file. */
export function addIncludeLine(dir: string, name: string = EAPO_VIZOR_FILE, backupName: string = EAPO_BACKUP_FILE): boolean {
  const before = readConfig(dir)
  const next = addInclude(before, name)
  if (!next.changed) return false
  const backup = path.join(dir, backupName)
  try {
    writeTextFileAtomic(backup, before)
  } catch (err) {
    throw fail('footeq.err.write', backup, err)
  }
  const file = path.join(dir, EAPO_CONFIG_FILE)
  try {
    writeTextFileAtomic(file, next.text)
  } catch (err) {
    throw fail('footeq.err.write', file, err)
  }
  return true
}

/** Remove exactly the Include line. Returns false when it was not there. */
export function removeIncludeLine(dir: string, name: string = EAPO_VIZOR_FILE): boolean {
  const next = removeInclude(readConfig(dir), name)
  if (!next.changed) return false
  const file = path.join(dir, EAPO_CONFIG_FILE)
  try {
    writeTextFileAtomic(file, next.text)
  } catch (err) {
    throw fail('footeq.err.write', file, err)
  }
  return true
}
