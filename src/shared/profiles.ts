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
 * profaudio: two sound steps go with them: Windows' default output device and the voice changer (on/off
 * and a preset), each through the feature that owns it.
 * volmerge: a game's app volumes are NOT a profile step: they are the mixer's rule for that game (Audio ›
 * App volumes), which the profile panel edits too. v2.4.38 had a `volumes` step; what it left behind is
 * read only to be moved into the mixer rule at start-up (`legacyVolumes`) and to put back a step that
 * was on when the app stopped (the `volumes` record kind).
 *
 * Pure module (schemas, wording, bounds): the main process and the renderer use the same code.
 */
import { z } from 'zod'
import { MIC_PRESET_NAMES } from './mic'
import { resolutionSizeSchema } from './screen'
import { profileNameSchema } from './screen-color'
// profaudio: begin
import { describeEntries, MIXER_MAX_ENTRIES_PER_RULE, mixerRuleEntrySchema } from './mixer' // volmerge: only for the v2.4.38 `volumes` left-overs
import { voiceFxPresetIdSchema } from './voicefx-effects'
// profaudio: end
import { obsWantedCode, profileObsSchema } from './obs' // obs
import { cpuWantedCode, profileCpuSchema } from './corepark' // corepark
import { eqPresetIdSchema } from './footeq' // footeq

export const PROFILES_FILE = 'game-profiles.json'
export const PROFILES_FILE_VERSION = 1
/** Games that can have a profile. */
export const MAX_PROFILES = 500
/** Lines kept in the log (oldest dropped first). */
export const MAX_PROFILE_LOG = 300

/** The order steps are applied in. They are put back in the reverse order. */
export const PROFILE_STEP_KINDS = ['resolution', 'filter', 'eye', 'mic', 'output', 'voice', 'eq', 'boost', 'cpu', 'obs'] as const // profaudio: output, voice; footeq: eq; obs: last, so it is put back first; corepark: cpu after boost (which may switch the power plan), so it is put back before the boost
export type ProfileStepKind = (typeof PROFILE_STEP_KINDS)[number]
// volmerge: begin
/**
 * Kinds that are never applied any more but can still be in the file: a step that was on when v2.4.38
 * stopped (put back at the next start, or from History) and the log lines about it.
 */
export const LEGACY_PROFILE_KINDS = ['volumes'] as const
export const PROFILE_RECORD_KINDS = [...PROFILE_STEP_KINDS, ...LEGACY_PROFILE_KINDS] as const
export type ProfileRecordKind = (typeof PROFILE_RECORD_KINDS)[number]
// volmerge: end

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

// profaudio: begin
/** One playback device as Windows lists it. `id` is the endpoint id (stable while the device exists). */
export interface PlaybackDevice {
  id: string
  name: string
}
/** The roles of a default device. A profile switches console and multimedia, like "Set as default device". */
export type OutputRole = 'console' | 'multimedia' | 'communications'
export type ProfileOutputRole = 'console' | 'multimedia'
export const PROFILE_OUTPUT_ROLES: readonly ProfileOutputRole[] = ['console', 'multimedia']
export interface OutputDeviceList {
  devices: PlaybackDevice[]
  console: string | null
  multimedia: string | null
  communications: string | null
}
/** What the page reads for the output device choice. */
export interface OutputDevicesState {
  devices: PlaybackDevice[]
  /** The default (console) device now, or null. */
  defaultId: string | null
  /** Why the list could not be read, or null. */
  problem: string | null
  safeMode: boolean
}

/** The device by its id; the name is kept so the page and the log can say which device is meant when it is unplugged. */
export const profileOutputSchema = z.object({ id: z.string().min(1).max(300), name: z.string().min(1).max(120) }).strict()
export type ProfileOutput = z.infer<typeof profileOutputSchema>

/** The voice changer: off, or on with a preset (null = on with the voice as it is set now). */
export const profileVoiceSchema = z.union([
  z.object({ on: z.literal(false) }).strict(),
  z.object({ on: z.literal(true), preset: voiceFxPresetIdSchema.nullable() }).strict()
])
export type ProfileVoice = z.infer<typeof profileVoiceSchema>
// profaudio: end

// volmerge: begin
/** v2.4.38's app volumes of a profile (the mixer's rule entries). Read only to move them into the mixer rule. */
export const legacyProfileVolumesSchema = z.array(mixerRuleEntrySchema).min(1).max(MIXER_MAX_ENTRIES_PER_RULE)
export type LegacyProfileVolumes = z.infer<typeof legacyProfileVolumesSchema>
// volmerge: end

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
    // profaudio: begin (absent in files written before these steps existed: "Don't change")
    output: profileOutputSchema.nullable().default(null),
    voice: profileVoiceSchema.nullable().default(null),
    // profaudio: end
    /** 'on' = apply this game's boost (its preset, Safe when none is chosen). */
    boost: z.literal('on').nullable(),
    /** obs: start recording / the replay buffer and switch scene in OBS (optional: files from before have no key). */
    obs: profileObsSchema.nullable().optional(),
    /** corepark: core parking, boost mode, energy preference and processor state, AC and DC (optional: files from before have no key). */
    cpu: profileCpuSchema.nullable().optional(),
    /** footeq: the Game EQ preset through Equalizer APO (optional: files from before have no key). */
    eq: z.object({ preset: eqPresetIdSchema }).strict().nullable().optional()
  })
  .strict()
export type ProfileSettings = z.infer<typeof profileSettingsSchema>

// volmerge: begin
/**
 * A game's choices as game-profiles.json keeps them: a file from v2.4.38 can still hold `volumes` (null, or
 * the app volumes waiting to be moved into the mixer rule at the next start). Never written by this version
 * except to keep entries that could not be moved yet.
 */
export const storedProfileSettingsSchema = profileSettingsSchema.extend({ volumes: legacyProfileVolumesSchema.nullable().optional() }).strict()
export type StoredProfileSettings = z.infer<typeof storedProfileSettingsSchema>

/** The choices without the v2.4.38 left-over. */
export function withoutLegacy(p: StoredProfileSettings): ProfileSettings {
  const { volumes: _v, ...rest } = p
  void _v
  return rest
}
// volmerge: end

export function emptyProfile(): ProfileSettings {
  return { resolution: null, filter: null, eye: null, mic: null, output: null, voice: null, boost: null } // profaudio: output, voice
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
    kind: z.enum(PROFILE_RECORD_KINDS), // volmerge: a v2.4.38 `volumes` step can still be on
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
    steps: z.array(activeProfileStepSchema).max(PROFILE_RECORD_KINDS.length) // volmerge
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
    kind: z.enum(PROFILE_RECORD_KINDS).nullable(), // volmerge: older lines about `volumes`
    /** The value or the reason, already in words (an error message, "1920 x 1080"). */
    detail: z.string().max(600).nullable()
  })
  .strict()
export type ProfileLogEntry = z.infer<typeof profileLogEntrySchema>

export const profilesFileSchema = z
  .object({
    version: z.literal(PROFILES_FILE_VERSION),
    /** gameId -> the choices. */
    profiles: z.record(z.string().min(1).max(80), storedProfileSettingsSchema), // volmerge: may hold v2.4.38 `volumes`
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
    // profaudio: begin
    case 'output':
      return p.output ? `output ${p.output.name}` : ''
    case 'voice':
      if (!p.voice) return ''
      return p.voice.on ? (p.voice.preset ? `voice on ${p.voice.preset}` : 'voice on') : 'voice off'
    // profaudio: end
    case 'obs': // obs
      return p.obs ? obsWantedCode(p.obs) : ''
    case 'cpu': // corepark
      return p.cpu ? cpuWantedCode(p.cpu) : ''
    case 'eq': // footeq
      return p.eq ? `eq ${p.eq.preset}` : ''
  }
}

// volmerge: begin
/** "discord.exe 60%; spotify.exe muted": the mixer's wording, by program file name. */
export function volumesCode(entries: readonly { app: string; volume?: number | undefined; mute?: boolean | undefined }[]): string {
  return describeEntries(entries.map((e) => ({ name: e.app, volume: e.volume, mute: e.mute }))).slice(0, 200)
}
// volmerge: end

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
