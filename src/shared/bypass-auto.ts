/**
 * dashwarn: the bypass starts by itself while Roblox or Discord runs (one switch, on by default, one profile
 * for both), and stops again after the grace period once both have closed, but only when Vizor started it
 * this way. Only one winws can run, and the default profile gets both through (measured on the owner's PC).
 *
 * bypass-auto.json keeps the switch and the profile. A missing file means the defaults (on, the default
 * profile). Version 1 had a switch and a profile per app: see migrateBypassAutoV1.
 * The older "start at Windows sign-in" (a scheduled task, src/main/zapret/autostart.ts) is untouched: it
 * stays a separate, explicit choice on the Bypass page, off unless the person turned it on.
 *
 * The rules are pure (`matchTarget`, `nextAction`) and unit tested in tests/bypass-auto.test.ts; the
 * service in src/main/bypass-auto/ feeds them the process watcher's snapshots.
 */
import { z } from 'zod'
import { idSchema } from './schemas'
import { DEFAULT_BYPASS_PROFILE_ID, REMOVED_DISCORD_PROFILE_ID } from './zapret'

export const BYPASS_AUTO_FILE = 'bypass-auto.json'
export const BYPASS_AUTO_FILE_VERSION = 2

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

/** The profile used when none is chosen: the default one (Roblox + Discord). */
export const BYPASS_AUTO_DEFAULT_PROFILE = DEFAULT_BYPASS_PROFILE_ID

/** How long the last program must be gone before the bypass stops (a Roblox teleport relaunches the player). */
export const BYPASS_AUTO_GRACE_MS = 30_000
/** How long a program must have run before the bypass starts (a game profile with its own bypass goes first). */
export const BYPASS_AUTO_START_DELAY_MS = 4_000

export const bypassAutoFileSchema = z
  .object({
    version: z.literal(BYPASS_AUTO_FILE_VERSION),
    /** Start for Roblox and Discord. */
    enabled: z.boolean(),
    /** The profile to start; null = the default one (BYPASS_AUTO_DEFAULT_PROFILE). */
    profileId: idSchema.nullable()
  })
  .strict()
export type BypassAutoFile = z.infer<typeof bypassAutoFileSchema>

export function createDefaultBypassAutoFile(): BypassAutoFile {
  return { version: BYPASS_AUTO_FILE_VERSION, enabled: true, profileId: null }
}

const v1TargetSchema = z.object({ enabled: z.boolean(), profileId: idSchema.nullable() }).strict()
const bypassAutoV1Schema = z.object({ version: z.literal(1), roblox: v1TargetSchema, discord: v1TargetSchema }).strict()

/**
 * Version 1 had a switch and a profile per app: on when either was on; the Roblox profile is kept (the Discord
 * one is dropped: only one bypass runs). The removed built-in Discord profile means the default one (null).
 */
export function migrateBypassAutoV1(raw: unknown): BypassAutoFile {
  const v1 = bypassAutoV1Schema.parse(raw)
  const profileId = v1.roblox.profileId === REMOVED_DISCORD_PROFILE_ID ? null : v1.roblox.profileId
  return { version: 2, enabled: v1.roblox.enabled || v1.discord.enabled, profileId }
}

export const bypassAutoPatchSchema = z
  .object({
    enabled: z.boolean().optional(),
    profileId: idSchema.nullable().optional()
  })
  .strict()
export type BypassAutoPatch = z.infer<typeof bypassAutoPatchSchema>

export function applyBypassAutoPatch(file: BypassAutoFile, patch: BypassAutoPatch): BypassAutoFile {
  return {
    ...file,
    enabled: patch.enabled ?? file.enabled,
    profileId: patch.profileId === undefined ? file.profileId : patch.profileId
  }
}

/** Why the switched-on start would not start the bypass right now (shown on the Bypass page). */
export type BypassAutoWait = 'no-profile' | 'no-helper' | 'no-zapret' | 'safe-mode'

export interface BypassAutoState {
  enabled: boolean
  /** The chosen profile id, or null for the default. */
  profileId: string | null
  /** The profile that would be started (chosen or default), when it exists. */
  effectiveProfileId: string | null
  /** Which of the two have a program running now. */
  running: Readonly<Record<BypassAutoTarget, boolean>>
  wait: BypassAutoWait | null
  /** The bypass runs because Vizor started it when this one opened. */
  activeFor: BypassAutoTarget | null
  /** When the bypass stops if nothing reopens (ISO), while the grace period runs. */
  stopAt: string | null
  /** The start-at-sign-in task: true / false, 'blocked' = registered but the helper refuses it, null = could not be read. */
  atSignIn: boolean | 'blocked' | null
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
  /** A start was already tried while Roblox or Discord stayed open (tried once per run; a run ends when both closed). */
  tried: boolean
  /** When both were last seen closed (or the switch off) while ours ran (null: one runs, or nothing of ours). */
  goneSince: number | null
  graceMs: number
  startDelayMs: number
}

export type BypassAutoAction = { kind: 'none' } | { kind: 'start'; target: BypassAutoTarget } | { kind: 'stop' }

/** The target the bypass was started for by this feature (its label is what the manager keeps), or null. */
export function ourTarget(autoStartedFor: string | null): BypassAutoTarget | null {
  return BYPASS_AUTO_TARGETS.find((t) => BYPASS_AUTO_LABEL[t] === autoStartedFor) ?? null
}

/**
 * What to do after one snapshot:
 * - stop: the bypass is ours, runs, and neither Roblox nor Discord has run (with the switch on) for the whole
 *   grace period: one of them still open keeps it on;
 * - start: the switch is on, the bypass is stopped (or ended with an error), Roblox or Discord has run for the
 *   start delay and no start was tried in this run. It is started for the one that opened first;
 * - otherwise nothing. A bypass started by hand, by a game profile or outside Vizor is never stopped.
 */
export function nextAction(i: BypassAutoTick): BypassAutoAction {
  const ours = ourTarget(i.bypass.autoStartedFor)
  const anyOn = i.file.enabled && i.running.size > 0
  if (ours !== null && (i.bypass.state === 'running' || i.bypass.state === 'starting')) {
    if (anyOn || i.bypass.state !== 'running') return { kind: 'none' }
    return i.goneSince !== null && i.now - i.goneSince >= i.graceMs ? { kind: 'stop' } : { kind: 'none' }
  }
  if (!anyOn || i.tried || (i.bypass.state !== 'stopped' && i.bypass.state !== 'error')) return { kind: 'none' }
  let first: { target: BypassAutoTarget; since: number } | null = null
  for (const t of BYPASS_AUTO_TARGETS) {
    const since = i.since[t]
    if (i.running.has(t) && since !== undefined && (first === null || since < first.since)) first = { target: t, since }
  }
  return first !== null && i.now - first.since >= i.startDelayMs ? { kind: 'start', target: first.target } : { kind: 'none' }
}
