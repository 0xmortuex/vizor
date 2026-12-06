import fs from 'node:fs'
import path from 'node:path'
import { APP_ID, DATA_FILE, LEGACY_APP_ID } from '../shared/app'

/**
 * New installs use Vizor's directory. Existing installs retain their original directory, including
 * Electron's instance lock, so a rename cannot lose settings or bypass a running legacy instance.
 * Never copy, move or rewrite live profile files as a side effect of choosing the directory.
 */
export function defaultDataDir(appData: string, exists: (file: string) => boolean = fs.existsSync): string {
  const current = path.join(appData, APP_ID)
  const legacy = path.join(appData, LEGACY_APP_ID)
  if (exists(path.join(current, DATA_FILE))) return current
  if (exists(path.join(legacy, DATA_FILE))) return legacy
  return current
}
