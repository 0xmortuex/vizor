/**
 * The helper has no app connection when it starts the bypass at logon, so it
 * reads the stored bypass profiles straight from data.json. Only the
 * bypassProfiles part is read (other versions of the file keep working), and
 * every argument is validated against the winws allow-list before use.
 */
import path from 'node:path'
import { z } from 'zod'
import { DATA_FILE } from '../../shared/app'
import { bypassProfileSchema, type BypassProfile } from '../../shared/schemas'
import { InvalidDataFileError, parseWithSchema } from '../json-file'
import { readFileNoLinks } from '../helper/safe-file'

/** data.json is a few hundred KB at most; anything far larger is not ours. */
const MAX_DATA_BYTES = 16 * 1024 * 1024
const profilesOnlySchema = z.object({ bypassProfiles: z.array(bypassProfileSchema).max(30) })

export function readStoredProfiles(dataDir: string): BypassProfile[] {
  const file = path.join(dataDir, DATA_FILE)
  let text: string
  try {
    // The elevated helper reads a file the user owns: never through a link or junction (safe-file).
    text = readFileNoLinks(file, MAX_DATA_BYTES).toString('utf8')
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') throw new Error(`${file} does not exist, so there are no stored bypass profiles`, { cause: err })
    throw err
  }
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch (err) {
    throw new InvalidDataFileError(file, `not JSON (${(err as Error).message})`)
  }
  return parseWithSchema(file, raw, profilesOnlySchema).bypassProfiles
}
