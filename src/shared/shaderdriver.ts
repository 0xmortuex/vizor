/**
 * shaderdriver: after a graphics driver update, one notification (never while a game runs), then a note on
 * top of Tools › Cleaner with the shader caches ticked. Vizor keeps its own last-seen driver version in
 * shader-driver.json (src/main/shaderdriver/service.ts); the PC Black Box does not need to be on.
 * The decisions are pure functions here so they can be tested without a file or a PC.
 */
import { z } from 'zod'

export const SHADERDRIVER_FILE = 'shader-driver.json'
export const SHADERDRIVER_FILE_VERSION = 2 // warmup: 1 -> 2

const driverVersion = z.string().min(1).max(40)

// warmup: begin
/** Why the games' next sessions are warm-ups: a clean that included the shader caches, or a new driver. */
export type WarmupReason = 'clean' | 'driver'
export const warmupSchema = z
  .object({
    reason: z.enum(['clean', 'driver']),
    /** The games whose warm-up session already started since then (each game is marked once). */
    done: z.array(z.string().min(1).max(64)).max(2000)
  })
  .strict()
// warmup: end

export const shaderDriverFileSchema = z
  .object({
    version: z.literal(SHADERDRIVER_FILE_VERSION),
    /** The driver version Vizor last read; null until the first read. */
    lastSeen: driverVersion.nullable(),
    /** The new version the Cleaner note is about; null when there is no note (dismissed or cleaned). */
    note: driverVersion.nullable(),
    /** The Windows notification about `note` still waits (it is held while a game runs). */
    notify: z.boolean(),
    /** warmup (version 2): the last shader clean or driver change; null before the first one. */
    warmup: warmupSchema.nullable()
  })
  .strict()
export type ShaderDriverFile = z.infer<typeof shaderDriverFileSchema>

/** Upgrade steps from older shader-driver.json versions. */
export const SHADERDRIVER_MIGRATIONS: Record<number, (raw: unknown) => unknown> = {
  /** 1 -> 2: no warm-up is waiting (the last clean or driver change is not known). */
  1: (raw) => (typeof raw === 'object' && raw !== null ? { ...(raw as object), version: 2, warmup: null } : raw)
}

export function createDefaultShaderDriverFile(): ShaderDriverFile {
  return { version: SHADERDRIVER_FILE_VERSION, lastSeen: null, note: null, notify: false, warmup: null }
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
      return { ...file, lastSeen: read, note: read, notify: true, warmup: { reason: 'driver', done: [] } } // warmup: every game's next session
    default:
      return file
  }
}

/** The file once the note is gone (Dismiss, or a clean that included the shader caches). */
export function withoutNote(file: ShaderDriverFile): ShaderDriverFile {
  return { ...file, note: null, notify: false }
}

// warmup: begin
/** A finished clean that included the shader caches: the note goes, and every game's next session is a warm-up. */
export function afterShaderClean(file: ShaderDriverFile): ShaderDriverFile {
  return { ...withoutNote(file), warmup: { reason: 'clean', done: [] } }
}

/** A game started: the file with it marked, and why, when this session is its warm-up; null when it is not. */
export function takeWarmup(file: ShaderDriverFile, gameId: string): { file: ShaderDriverFile; reason: WarmupReason } | null {
  const w = file.warmup
  if (w === null || w.done.includes(gameId)) return null
  return { file: { ...file, warmup: { ...w, done: [...w.done, gameId] } }, reason: w.reason }
}
// warmup: end

/** What the Cleaner page shows. */
export interface ShaderDriverState {
  /** The new driver version the note is about, or null for no note. */
  note: string | null
}
