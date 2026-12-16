/**
 * Per-session handoff between the app and the helper. The app writes a fresh
 * random pipe name + 256-bit token to helper-session.json (after it has
 * created that pipe itself), then starts the task; the helper reads the file
 * once, deletes it and CONNECTS to that pipe, sending the token first.
 */
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import { APP_ID, HELPER_SESSION_FILE } from '../../shared/app'
import { parseWithSchema, writeJsonFile } from '../json-file'
import { readFileNoLinks } from './safe-file'

export const SESSION_MAX_AGE_MS = 60_000

const pipeRe = new RegExp(`^\\\\\\\\\\.\\\\pipe\\\\${APP_ID}-[0-9a-f]{16}$`)

export const helperSessionSchema = z.object({
  pipe: z.string().regex(pipeRe),
  token: z.string().regex(/^[0-9a-f]{64}$/),
  createdAt: z.string()
})
export type HelperSession = z.infer<typeof helperSessionSchema>

export function newSession(now: Date = new Date()): HelperSession {
  return {
    pipe: `\\\\.\\pipe\\${APP_ID}-${crypto.randomBytes(8).toString('hex')}`,
    token: crypto.randomBytes(32).toString('hex'),
    createdAt: now.toISOString()
  }
}

export function writeSession(dataDir: string, session: HelperSession): void {
  writeJsonFile(path.join(dataDir, HELPER_SESSION_FILE), session)
}

/**
 * Helper side: read once, delete, reject stale files. The data folder is the user's, so the file is read and
 * deleted through one handle that is checked not to be (or be reached through) a link or junction (safe-file).
 */
export function takeSession(dataDir: string, now: Date = new Date()): HelperSession {
  const file = path.join(dataDir, HELPER_SESSION_FILE)
  let text: string
  try {
    text = readFileNoLinks(file, 64 * 1024, true).toString('utf8')
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') throw new Error(`no helper session file at ${file}; the helper must be started by the app`, { cause: err })
    throw err
  }
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch (err) {
    throw new Error(`helper session file ${file} is not JSON (${(err as Error).message})`, { cause: err })
  }
  const session = parseWithSchema(file, raw, helperSessionSchema)
  const age = now.getTime() - Date.parse(session.createdAt)
  if (!(age >= -5000 && age <= SESSION_MAX_AGE_MS)) throw new Error('helper session file is stale; start the helper from the app again')
  return session
}

export function sessionFileExists(dataDir: string): boolean {
  return fs.existsSync(path.join(dataDir, HELPER_SESSION_FILE))
}
