/**
 * dashwarn: the bypass starts by itself while Roblox (on by default) or Discord (off by default) runs, and
 * stops again after the last of their programs closed, but only when Vizor started it this way.
 *
 * bypass-auto.json keeps the two switches and the profile each one starts. A missing file means the
 * defaults (Roblox on, Discord off), so every install, old or new, gets them without a data migration.
 * The older "start at Windows sign-in" (a scheduled task, src/main/zapret/autostart.ts) is untouched: it
 * stays a separate, explicit choice on the Bypass page, off unless the person turned it on.
 *
 * The rules are pure (`matchTarget`, `nextAction`) and unit tested in tests/bypass-auto.test.ts; the
 * service in src/main/bypass-auto/ feeds them the process watcher's snapshots.
 */
import { z } from 'zod'
import { idSchema } from './schemas'

export const BYPASS_AUTO_FILE = 'bypass-auto.json'
export const BYPASS_AUTO_FILE_VERSION = 1

export const BYPASS_AUTO_TARGETS = ['roblox', 'discord'] as const
export type BypassAutoTarget = (typeof BYPASS_AUTO_TARGETS)[number]

/**
 * The programs that count as "Roblox is open" and "Discord is open", in one place. Names are compared
 * in lower case. `prefixes` match `<prefix>*.exe` (Corestrap ships with a version in its file name).
 * `uwp` names count only when the program's folder is the target's Microsoft Store package.
 */
export const BYPASS_AUTO_PROCESSES: Readonly<Record<BypassAutoTarget, { names: readonly string[]; prefixes: readonly string[]; uwp: readonly { name: string; folder: RegExp }[] }>> = {
  roblox: {
    names: ['robloxplayerbeta.exe', 'robloxplayerlauncher.exe', 'bloxstrap.exe', 'fishstrap.exe', 'voidstrap.exe'],
    prefixes: ['corestrap'],
    // The Microsoft Store Roblox: C:\Program Files\WindowsApps\ROBLOXCORPORATION.ROBLOX_<version>_x64__<id>\Windows10Universal.exe
    uwp: [{ name: 'windows10universal.exe', folder: /\\WindowsApps\\ROBLOXCORPORATION\.ROBLOX_[^\\]*\\/i }]
  },
  discord: {
    names: ['discord.exe', 'discordptb.exe', 'discordcanary.exe'],
    prefixes: [],
    uwp: []
  }
}

/** The name the notifications and the Bypass page use, and what the bypass status shows as "started for". */
export const BYPASS_AUTO_LABEL: Readonly<Record<BypassAutoTarget, string>> = { roblox: 'Roblox', discord: 'Discord' }

/** The profile used when none is chosen: the Roblox preset and the built-in Discord profile. */
export const BYPASS_AUTO_DEFAULT_PROFILE: Readonly<Record<BypassAutoTarget, string>> = { roblox: 'roblox', discord: 'discord' }

/** How long the last program must be gone before the bypass stops (a Roblox teleport relaunches the player). */
export const BYPASS_AUTO_GRACE_MS = 30_000
/** How long a program must have run before the bypass starts (a game profile with its own bypass goes first). */
export const BYPASS_AUTO_START_DELAY_MS = 4_000

const targetSettingsSchema = z
  .object({
    enabled: z.boolean(),
    /** The profile to start; null = the default one (BYPASS_AUTO_DEFAULT_PROFILE). */
    profileId: idSchema.nullable()
  })
  .strict()

export const bypassAutoFileSchema = z
  .object({
    version: z.literal(BYPASS_AUTO_FILE_VERSION),
    roblox: targetSettingsSchema,
    discord: targetSettingsSchema
  })
  .strict()
export type BypassAutoFile = z.infer<typeof bypassAutoFileSchema>

export function createDefaultBypassAutoFile(): BypassAutoFile {
  return { version: BYPASS_AUTO_FILE_VERSION, roblox: { enabled: true, profileId: null }, discord: { enabled: false, profileId: null } }
}

export const bypassAutoPatchSchema = z
  .object({
    target: z.enum(BYPASS_AUTO_TARGETS),
    enabled: z.boolean().optional(),
    profileId: idSchema.nullable().optional()
  })
  .strict()
export type BypassAutoPatch = z.infer<typeof bypassAutoPatchSchema>

export function applyBypassAutoPatch(file: BypassAutoFile, patch: BypassAutoPatch): BypassAutoFile {
  const cur = file[patch.target]
  return {
    ...file,
    [patch.target]: {
      enabled: patch.enabled ?? cur.enabled,
      profileId: patch.profileId === undefined ? cur.profileId : patch.profileId
    }
  }
}

/** Why a switched-on target would not start the bypass right now (shown on the Bypass page). */
export type BypassAutoWait = 'no-profile' | 'no-helper' | 'safe-mode'

export interface BypassAutoTargetState {
  enabled: boolean
  /** The chosen profile id, or null for the default. */
  profileId: string | null
  /** The profile that would be started (chosen or default), when it exists. */
  effectiveProfileId: string | null
  /** One of its programs runs now. */
  running: boolean
  wait: BypassAutoWait | null
}

export interface BypassAutoState {
  roblox: BypassAutoTargetState
  discord: BypassAutoTargetState
  /** The bypass runs because Vizor started it for this target. */
  activeFor: BypassAutoTarget | null
  /** When the bypass stops if nothing reopens (ISO), while the grace period runs. */
  stopAt: string | null
  /** The start-at-sign-in task: true / false, or null when it could not be read. */
  atSignIn: boolean | null
  /** Why changes are refused (bypass-auto.json could not be read), or null. */
  loadError: string | null
}

/** Which target a running program belongs to. `pathOf` is asked only for the Store names (null = unknown, does not count). */
export function matchTarget(name: string, pathOf: () => string | null): BypassAutoTarget | null {
  const n = name.toLowerCase()
  for (const target of BYPASS_AUTO_TARGETS) {
    const p = BYPASS_AUTO_PROCESSES[target]
    if (p.names.includes(n)) return target
    if (p.prefixes.some((pre) => n.startsWith(pre) && n.endsWith('.exe'))) return target
    const uwp = p.uwp.find((u) => u.name === n)
    if (uwp) {
      const where = pathOf()
      if (where !== null && uwp.folder.test(where)) return target
    }
  }
  return null
}

/** Whether a name is one of the Store names whose folder decides (so the service reads its path). */
export function needsPath(name: string): boolean {
  const n = name.toLowerCase()
  return BYPASS_AUTO_TARGETS.some((t) => BYPASS_AUTO_PROCESSES[t].uwp.some((u) => u.name === n))
}

export interface BypassAutoTick {
  now: number
  file: BypassAutoFile
  /** Targets with a program running in this snapshot. */
  running: ReadonlySet<BypassAutoTarget>
  /** When each target's programs were first seen in the current run of snapshots (absent: not running). */
  since: Readonly<Partial<Record<BypassAutoTarget, number>>>
  /** The bypass state as the manager reports it. */
  bypass: { state: 'stopped' | 'starting' | 'running' | 'stopping' | 'error' | 'external'; autoStartedFor: string | null }
  /** Targets already tried while their programs kept running (a start is tried once per run). */
  tried: ReadonlySet<BypassAutoTarget>
  /** When no switched-on target was last seen running while ours ran (null: one runs, or nothing of ours). */
  goneSince: number | null
  graceMs: number
  startDelayMs: number
}

export type BypassAutoAction = { kind: 'none' } | { kind: 'start'; target: BypassAutoTarget } | { kind: 'stop'; target: BypassAutoTarget }

/** The target the bypass was started for by this feature (its label is what the manager keeps), or null. */
export function ourTarget(autoStartedFor: string | null): BypassAutoTarget | null {
  return BYPASS_AUTO_TARGETS.find((t) => BYPASS_AUTO_LABEL[t] === autoStartedFor) ?? null
}

/**
 * What to do after one snapshot:
 * - stop: the bypass is ours, runs, and no switched-on target has run for the whole grace period (another
 *   switched-on target still open keeps it on);
 * - start: the bypass is stopped (or ended with an error), a switched-on target has run for the start delay
 *   and was not tried in this run. Roblox goes first when both are open;
 * - otherwise nothing. A bypass started by hand, by a game profile or outside Vizor is never stopped.
 */
export function nextAction(i: BypassAutoTick): BypassAutoAction {
  const ours = ourTarget(i.bypass.autoStartedFor)
  const anyOn = BYPASS_AUTO_TARGETS.some((t) => i.file[t].enabled && i.running.has(t))
  if (ours !== null && (i.bypass.state === 'running' || i.bypass.state === 'starting')) {
    if (anyOn || i.bypass.state !== 'running') return { kind: 'none' }
    return i.goneSince !== null && i.now - i.goneSince >= i.graceMs ? { kind: 'stop', target: ours } : { kind: 'none' }
  }
  if (i.bypass.state !== 'stopped' && i.bypass.state !== 'error') return { kind: 'none' }
  for (const t of BYPASS_AUTO_TARGETS) {
    const since = i.since[t]
    if (!i.file[t].enabled || !i.running.has(t) || since === undefined || i.tried.has(t)) continue
    if (i.now - since >= i.startDelayMs) return { kind: 'start', target: t }
  }
  return { kind: 'none' }
}
