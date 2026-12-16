/**
 * Play from Vizor: the game's start steps (per-game profile, boost, the rest of the start) are
 * applied first, then the game is started through its store, then the ordinary game detection takes
 * over, so closing the game puts everything back exactly once.
 *
 * game-launch.json keeps only the programs the owner picked for games Vizor could not start by itself.
 */
import { z } from 'zod'

export const LAUNCH_FILE = 'game-launch.json'
export const LAUNCH_FILE_VERSION = 1
/** Games that can have a picked program. */
export const MAX_LAUNCH_EXES = 500
/** How long Vizor waits for the game to appear before it offers "Undo the preparation". */
export const LAUNCH_TIMEOUT_MS = 120_000
/** Launches kept for the Debug view. */
export const MAX_LAUNCH_RUNS = 10
/** Lines kept per launch in the step log. */
export const MAX_LAUNCH_LOG = 60

export const launchExePathSchema = z
  .string()
  .min(4)
  .max(400)
  .refine((p) => /^[a-zA-Z]:\\/.test(p) && /\.exe$/i.test(p) && !/[\r\n"<>|*?]/.test(p), 'must be a full path to a .exe file')

export const launchFileSchema = z.object({
  version: z.literal(LAUNCH_FILE_VERSION),
  /** gameId -> the program the owner picked ("Pick the game's program"). */
  exePaths: z.record(z.string().min(1).max(80), launchExePathSchema).refine((r) => Object.keys(r).length <= MAX_LAUNCH_EXES, `at most ${MAX_LAUNCH_EXES} games`)
})
export type LaunchFile = z.infer<typeof launchFileSchema>

export function createDefaultLaunchFile(): LaunchFile {
  return { version: LAUNCH_FILE_VERSION, exePaths: {} }
}

/** How a game is started. */
export type LaunchMethod = 'steam' | 'epic' | 'riot' | 'exe'

/** Where the method came from (shown in Debug). */
export type LaunchSource = 'picked' | 'steam-app-id' | 'steam-unmatched' | 'epic-manifest' | 'riot-client' | 'install-folder'

export interface LaunchCommand {
  method: LaunchMethod
  source: LaunchSource
  /** A store URL (steam://, com.epicgames.launcher://) or the full path of a program. */
  target: string
  /** Program arguments (only for a program). */
  args: string[]
  /** The working folder (only for a program): the program's own folder. */
  cwd: string | null
}

/** verify: how Vizor opens a launcher's own repair for a game: its verify URL, or its library page (the owner presses Verify / Repair there). */
export interface VerifyAction {
  launcher: 'Steam' | 'Epic Games Launcher'
  mode: 'verify' | 'library'
  url: string
}

export type LaunchPhase = 'preparing' | 'starting' | 'slow' | 'playing' | 'ended' | 'undone' | 'failed'

export interface LaunchLogLine {
  at: string
  text: string
}

export interface LaunchRun {
  id: number
  gameId: string
  gameName: string
  phase: LaunchPhase
  command: LaunchCommand
  /** The command as one line (Debug). */
  commandText: string
  startedAt: string
  /** How long the preparation took. */
  prepareMs: number | null
  /** When the launcher or program was asked to start. */
  launchedAt: string | null
  /** How long after that the game appeared. */
  appearedAfterMs: number | null
  endedAt: string | null
  error: string | null
  /** What could not be put back by "Undo the preparation". */
  problems: string[]
  log: LaunchLogLine[]
}

export interface LaunchState {
  /** Newest first: the launch in progress (preparing, starting, slow) is always the first. */
  runs: LaunchRun[]
  /** gameId -> the picked program. */
  exePaths: Record<string, string>
  safeMode: boolean
  loadError: string | null
}

/** What Play answers: started, or Vizor does not know how to start this game. */
export type LaunchPlayResult = { kind: 'started'; state: LaunchState } | { kind: 'unknown'; state: LaunchState }

/** True while the launch is still waiting for its game. */
export function isWaiting(phase: LaunchPhase): boolean {
  return phase === 'preparing' || phase === 'starting' || phase === 'slow'
}

/** The launch shown for a game: the newest one for it, when it is still waiting or playing. */
export function launchFor(state: LaunchState | null, gameId: string): LaunchRun | null {
  const run = state?.runs.find((r) => r.gameId === gameId) ?? null
  return run && (isWaiting(run.phase) || run.phase === 'playing' || run.phase === 'failed') ? run : null
}

/** The command as one line, quoted like a shell would need it. */
export function commandText(c: LaunchCommand): string {
  if (c.method !== 'exe' && c.method !== 'riot') return c.target
  const q = (s: string): string => (/\s/.test(s) ? `"${s}"` : s)
  return [q(c.target), ...c.args.map(q)].join(' ')
}
