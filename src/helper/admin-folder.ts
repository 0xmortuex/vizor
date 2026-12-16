/**
 * The admin helper's own folders under %ProgramFiles%\Vizor-helper (next to presentmon and dpcdoc): the helper
 * log and the verified copy of winws. Program Files, not ProgramData: a normal user may create folders in the
 * ProgramData root (and would own one made there first), but not in Program Files. Each folder is given an
 * explicit DACL (owner Administrators; SYSTEM and Administrators full; nothing inherited) and that DACL is read
 * back as SDDL (folder-acl) before the helper writes into it or runs anything from it.
 */
import fs from 'node:fs'
import path from 'node:path'
import { HELPER_LOG_FILE } from '../shared/app'
import { ancestors, readSddl, REPLACE_BITS, sddlWriter } from '../main/helper/folder-acl'
import { lockDownDirectory } from './presentmon-deps'

export function helperAdminRoot(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(env['ProgramFiles'] ?? 'C:\\Program Files', 'Vizor-helper')
}

/** helper.log of the ELEVATED helper. Users may read it (Settings > Open helper log); only admins can write. */
export function helperLogFile(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(helperAdminRoot(env), 'logs', HELPER_LOG_FILE)
}

export interface SecureDirDeps {
  exists(dir: string): boolean
  mkdir(dir: string): void
  /** Sets the explicit DACL (see lockDownDirectory). Must raise on failure. */
  harden(dir: string, usersRead: boolean): Promise<void>
  readSddl(dir: string): string
}

export const realSecureDirDeps: SecureDirDeps = {
  exists: (dir) => fs.existsSync(dir),
  mkdir: (dir) => void fs.mkdirSync(dir, { recursive: true }),
  harden: lockDownDirectory,
  readSddl
}

/** Who other than SYSTEM/Administrators/TrustedInstaller can change `dir`, or null; an unreadable DACL counts as someone. */
function writer(deps: SecureDirDeps, dir: string, bits?: number): string | null {
  try {
    return sddlWriter(deps.readSddl(dir), bits)
  } catch (err) {
    return (err as Error).message
  }
}

/**
 * Make sure `dir` exists and only SYSTEM and Administrators can change it (and its parent). A new folder gets the
 * explicit DACL; an existing one gets it again only when its DACL lets someone else write. Raises, naming who
 * could write, when that is still so afterwards. Every folder above it is checked too: one a user could rename or
 * delete entries in would let them swap the whole tree between the check and its use.
 */
export async function secureAdminDir(dir: string, usersRead: boolean, deps: SecureDirDeps = realSecureDirDeps): Promise<void> {
  const existed = deps.exists(dir)
  if (!existed) deps.mkdir(dir)
  for (const above of ancestors(dir)) {
    const who = writer(deps, above, REPLACE_BITS)
    if (who !== null) throw new Error(`the helper folder ${above} can be changed by ${who}, so the admin helper does not use it`)
  }
  if (!existed || writer(deps, dir) !== null) await deps.harden(dir, usersRead)
  const who = writer(deps, dir)
  if (who !== null) throw new Error(`the helper folder ${dir} can still be changed by ${who} after its permissions were set, so the admin helper does not use it`)
}
