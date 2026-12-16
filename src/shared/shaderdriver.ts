/**
 * shaderdriver: after a graphics driver update, one notification (never while a game runs), then a note on
 * top of Tools › Cleaner with the shader caches ticked. Vizor keeps its own last-seen driver version in
 * shader-driver.json (src/main/shaderdriver/service.ts); the PC Black Box does not need to be on.
 * The decisions are pure functions here so they can be tested without a file or a PC.
 */
import { z } from 'zod'

export const SHADERDRIVER_FILE = 'shader-driver.json'
export const SHADERDRIVER_FILE_VERSION = 1

const driverVersion = z.string().min(1).max(40)

export const shaderDriverFileSchema = z
  .object({
    version: z.literal(SHADERDRIVER_FILE_VERSION),
    /** The driver version Vizor last read; null until the first read. */
    lastSeen: driverVersion.nullable(),
    /** The new version the Cleaner note is about; null when there is no note (dismissed or cleaned). */
    note: driverVersion.nullable(),
    /** The Windows notification about `note` still waits (it is held while a game runs). */
    notify: z.boolean()
  })
  .strict()
export type ShaderDriverFile = z.infer<typeof shaderDriverFileSchema>

export function createDefaultShaderDriverFile(): ShaderDriverFile {
  return { version: SHADERDRIVER_FILE_VERSION, lastSeen: null, note: null, notify: false }
}

/** What one read of the driver version means. A version that could not be read is never a change. */
export type DriverChange = 'baseline' | 'changed' | 'unchanged' | 'unknown'

export function driverChange(lastSeen: string | null, read: string | null): DriverChange {
  if (read === null) return 'unknown'
  if (lastSeen === null) return 'baseline'
  return read === lastSeen ? 'unchanged' : 'changed'
}

/** The file after one read: the first read only saves a baseline; a new version sets the note and its notification. */
export function afterDriverRead(file: ShaderDriverFile, read: string | null): ShaderDriverFile {
  switch (driverChange(file.lastSeen, read)) {
    case 'baseline':
      return { ...file, lastSeen: read }
    case 'changed':
      return { ...file, lastSeen: read, note: read, notify: true }
    default:
      return file
  }
}

/** The file once the note is gone (Dismiss, or a clean that included the shader caches). */
export function withoutNote(file: ShaderDriverFile): ShaderDriverFile {
  return { ...file, note: null, notify: false }
}

/** What the Cleaner page shows. */
export interface ShaderDriverState {
  /** The new driver version the note is about, or null for no note. */
  note: string | null
}
