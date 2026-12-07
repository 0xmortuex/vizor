/**
 * Game profiles: per game, what Vizor switches when that game starts (screen resolution, picture
 * filter, eye protection, microphone preset, boost; the crosshair is the existing per-game choice) and puts back when it closes.
 *
 * Nothing here is a new capability: each step is applied through the feature that already owns
 * that setting. game-profiles.json keeps the choices, what is on right now (enough to put every
 * step back after a crash) and a bounded log of what was applied and restored.
 *
 * Rule for two games: the first profiled game that starts wins. While its profile is on, another
 * profiled game that starts is NOT applied; the page and a notification say so. When the first game
 * closes its profile is put back; the second game's profile is applied the next time it starts.
 *
 * Pure module (schemas, wording, bounds): the main process and the renderer use the same code.
 */
import { z } from 'zod'
import { MIC_PRESET_NAMES } from './mic'
import { resolutionSizeSchema } from './screen'
import { profileNameSchema } from './screen-color'
import { obsWantedCode, profileObsSchema } from './obs' // obs

export const PROFILES_FILE = 'game-profiles.json'
export const PROFILES_FILE_VERSION = 1
/** Games that can have a profile. */
export const MAX_PROFILES = 500
/** Lines kept in the log (oldest dropped first). */
export const MAX_PROFILE_LOG = 300

/** The order steps are applied in. They are put back in the reverse order. */
export const PROFILE_STEP_KINDS = ['resolution', 'filter', 'eye', 'mic', 'boost', 'obs'] as const // obs: last, so it is put back first
export type ProfileStepKind = (typeof PROFILE_STEP_KINDS)[number]

/** The looks a profile can pick ("Normal" is the filter off, which is its own choice). */
export const PROFILE_LOOKS = ['vivid', 'dark', 'sharp', 'cine'] as const
export type ProfileLook = (typeof PROFILE_LOOKS)[number]

export const profileFilterSchema = z.union([
  z.object({ kind: z.literal('off') }).strict(),
  z.object({ kind: z.literal('look'), look: z.enum(PROFILE_LOOKS) }).strict(),
  z.object({ kind: z.literal('profile'), name: profileNameSchema }).strict()
])
export type ProfileFilter = z.infer<typeof profileFilterSchema>

export const profileEyeSchema = z.union([
  z.object({ on: z.literal(false) }).strict(),
  z.object({ on: z.literal(true), level: z.number().int().min(0).max(100) }).strict()
])
export type ProfileEye = z.infer<typeof profileEyeSchema>

/**
 * One game's choices. null everywhere = "Don't change". The crosshair is not here: a game's crosshair
 * is the existing `GameProfile.crosshair` (shown by the controller when the game starts, hidden when
 * it exits); the "When I play this game" section edits that field.
 */
export const profileSettingsSchema = z
  .object({
    resolution: resolutionSizeSchema.nullable(),
    filter: profileFilterSchema.nullable(),
    eye: profileEyeSchema.nullable(),
    mic: z.enum(MIC_PRESET_NAMES).nullable(),
    /** 'on' = apply this game's boost (its preset, Safe when none is chosen). */
    boost: z.literal('on').nullable(),
    /** obs: start recording / the replay buffer and switch scene in OBS (optional: files from before have no key). */
    obs: profileObsSchema.nullable().optional()
  })
  .strict()
export type ProfileSettings = z.infer<typeof profileSettingsSchema>

export function emptyProfile(): ProfileSettings {
  return { resolution: null, filter: null, eye: null, mic: null, boost: null }
}

/** The kinds this profile changes, in apply order. */
export function chosenKinds(p: ProfileSettings): ProfileStepKind[] {
  return PROFILE_STEP_KINDS.filter((k) => p[k] !== null && p[k] !== undefined) // obs: an absent key is "Don't change"
}

export function isEmptyProfile(p: ProfileSettings): boolean {
  return chosenKinds(p).length === 0
}

/** A step that is on: enough to put it back, even after a restart. */
export const activeProfileStepSchema = z
  .object({
    kind: z.enum(PROFILE_STEP_KINDS),
    /** The value before, as a fixed code (see `valueCode`). */
    before: z.string().max(200),
    after: z.string().max(200),
    /** Owner-specific facts needed to undo exactly this step. */
    token: z.record(z.string(), z.unknown()),
    journalId: z.string().max(80)
  })
  .strict()
export type ActiveProfileStep = z.infer<typeof activeProfileStepSchema>

export const activeProfileSchema = z
  .object({
    gameId: z.string().min(1).max(80),
    gameName: z.string().max(80),
    startedAt: z.string().max(40),
    steps: z.array(activeProfileStepSchema).max(PROFILE_STEP_KINDS.length)
  })
  .strict()
export type ActiveProfile = z.infer<typeof activeProfileSchema>

export const PROFILE_LOG_EVENTS = [
  /** The game started and its profile is being applied. */
  'start',
  'applied',
  /** Already as wanted: nothing was changed, nothing will be put back. */
  'already',
  /** The game's anti-cheat documents this as risky: left alone. */
  'blocked',
  'apply-failed',
  'restored',
  'restore-failed',
  /** Another game's profile is on: this game's profile was not applied. */
  'busy',
  /** The game closed and its profile was put back (summary line). */
  'end',
  /** Put back at start-up: the app had stopped while the profile was on. */
  'recovered',
  /** A note (a step the next start cannot put back the same way, for example). */
  'note'
] as const
export type ProfileLogEvent = (typeof PROFILE_LOG_EVENTS)[number]

export const profileLogEntrySchema = z
  .object({
    at: z.string().max(40),
    gameId: z.string().max(80),
    gameName: z.string().max(80),
    event: z.enum(PROFILE_LOG_EVENTS),
    kind: z.enum(PROFILE_STEP_KINDS).nullable(),
    /** The value or the reason, already in words (an error message, "1920 x 1080"). */
    detail: z.string().max(600).nullable()
  })
  .strict()
export type ProfileLogEntry = z.infer<typeof profileLogEntrySchema>

export const profilesFileSchema = z
  .object({
    version: z.literal(PROFILES_FILE_VERSION),
    /** gameId -> the choices. */
    profiles: z.record(z.string().min(1).max(80), profileSettingsSchema),
    active: activeProfileSchema.nullable(),
    log: z.array(profileLogEntrySchema).max(MAX_PROFILE_LOG)
  })
  .strict()
  .superRefine((f, ctx) => {
    if (Object.keys(f.profiles).length > MAX_PROFILES) ctx.addIssue({ code: 'custom', path: ['profiles'], message: `at most ${MAX_PROFILES} games can have a profile` })
  })
export type ProfilesFile = z.infer<typeof profilesFileSchema>

export function createDefaultProfilesFile(): ProfilesFile {
  return { version: PROFILES_FILE_VERSION, profiles: {}, active: null, log: [] }
}

/** What the Games page reads. */
export interface ProfilesState {
  profiles: Record<string, ProfileSettings>
  active: ActiveProfile | null
  /** Newest first. */
  log: ProfileLogEntry[]
  loadError: string | null
  safeMode: boolean
}

// ---- wording ------------------------------------------------------------------------------------------

/**
 * A value as a fixed code ("1920 x 1080", "look vivid", "eye on 50", "preset Clear", "boost on"). It is kept in the change journal and compared with what is read back, so it
 * is never translated.
 */
export function wantedCode(kind: ProfileStepKind, p: ProfileSettings): string {
  switch (kind) {
    case 'resolution':
      return p.resolution ? `${p.resolution.width} x ${p.resolution.height}` : ''
    case 'filter':
      if (!p.filter) return ''
      return p.filter.kind === 'off' ? 'filter off' : p.filter.kind === 'look' ? `look ${p.filter.look}` : `profile ${p.filter.name}`
    case 'eye':
      if (!p.eye) return ''
      return p.eye.on ? `eye on ${p.eye.level}` : 'eye off'
    case 'mic':
      return p.mic ? `preset ${p.mic}` : ''
    case 'boost':
      return p.boost ? 'boost on' : ''
    case 'obs': // obs
      return p.obs ? obsWantedCode(p.obs) : ''
  }
}

/** Drop the oldest lines so the log fits. */
export function appendLog(log: readonly ProfileLogEntry[], add: readonly ProfileLogEntry[]): ProfileLogEntry[] {
  const all = [...log, ...add]
  return all.length > MAX_PROFILE_LOG ? all.slice(all.length - MAX_PROFILE_LOG) : all
}

/**
 * The lines of a game's most recent run (from its last "start" or "busy" line on), oldest first.
 * The page shows the failures among them.
 */
export function lastRunOf(log: readonly ProfileLogEntry[], gameId: string): ProfileLogEntry[] {
  const mine = log.filter((e) => e.gameId === gameId)
  let from = -1
  for (let i = mine.length - 1; i >= 0; i--) {
    const ev = (mine[i] as ProfileLogEntry).event
    if (ev === 'start' || ev === 'busy') {
      from = i
      break
    }
  }
  return from < 0 ? [] : mine.slice(from)
}

/** The failed lines of a game's last run (apply or restore), oldest first. */
export function lastRunProblems(log: readonly ProfileLogEntry[], gameId: string): ProfileLogEntry[] {
  return lastRunOf(log, gameId).filter((e) => e.event === 'apply-failed' || e.event === 'restore-failed')
}
