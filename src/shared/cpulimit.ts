/**
 * cpulimit: "Keep background apps light while playing" (Boost page, off by default).
 *
 * While a game runs, chosen background programs (a browser, Discord, an encoder) are held to a share of
 * the CPU with a Windows job object hard cap (JOBOBJECT_CPU_RATE_CONTROL_INFORMATION, CpuRate in 1/100 %).
 * Each program's processes and the processes they started go into the program's job; programs that start
 * later in the session are added on the next check. When the last game closes, the feature is turned off,
 * or Vizor quits, the cap is turned off and the job closed. A guard process turns it off when Vizor stops
 * without doing so (see src/main/cpulimit/guard.ts).
 *
 * Never capped, whatever the list says: the game and every process it started, the programs that started
 * the game, the games in the library, Vizor and its engines, Windows' own processes, the audio engine
 * (audiodg), anti-cheat programs, and the owner's never-touch list.
 *
 * Shapes, the file schema and pure planning only, so the renderer bundle stays free of Node modules.
 */
import { z } from 'zod'
import { exeNameSchema } from './schemas'
import { isAlwaysLeftAlone, matchProgram, type NeverTouchEntry } from './never-touch'

export const CPULIMIT_FILE = 'cpulimit.json'
export const CPULIMIT_FILE_VERSION = 1
/** What the guard writes when it had to turn caps off itself (Vizor stopped without doing it). */
export const CPULIMIT_GUARD_LOG = 'cpulimit-guard.log'

export const CAP_MIN = 5
export const CAP_MAX = 90
export const CAP_DEFAULT = 20
export const CPULIMIT_MAX_APPS = 30
/** How often a running session looks for new processes of the listed programs. */
export const CPULIMIT_POLL_MS = 4000

/** The list "Keep background apps light" starts with in Basic: the common browsers. */
export const DEFAULT_BROWSERS: readonly string[] = ['chrome.exe', 'msedge.exe', 'firefox.exe', 'opera.exe', 'brave.exe', 'vivaldi.exe']

export const capPercentSchema = z.number().int().min(CAP_MIN).max(CAP_MAX)

export const cpuLimitAppSchema = z.object({ exe: exeNameSchema, percent: capPercentSchema }).strict()
export type CpuLimitApp = z.infer<typeof cpuLimitAppSchema>

export const cpuLimitSettingsSchema = z
  .object({
    enabled: z.boolean().default(false),
    apps: z.array(cpuLimitAppSchema).max(CPULIMIT_MAX_APPS).default([])
  })
  .strict()
export type CpuLimitSettings = z.infer<typeof cpuLimitSettingsSchema>

/** Written when caps are about to be set, cleared when they are off: still there at start-up = Vizor stopped meanwhile. */
export const cpuLimitActiveSchema = z
  .object({
    startedAt: z.string(),
    gameName: z.string().max(120),
    guardPid: z.number().int().positive().nullable()
  })
  .strict()
export type CpuLimitActive = z.infer<typeof cpuLimitActiveSchema>

export const CPULIMIT_EVENTS = ['capped', 'failed', 'refused', 'lifted', 'lift-failed', 'game-joined', 'guard-lost', 'stopped-while-on'] as const
export type CpuLimitEvent = (typeof CPULIMIT_EVENTS)[number]

export const cpuLimitLogEntrySchema = z
  .object({
    at: z.string(),
    event: z.enum(CPULIMIT_EVENTS),
    app: z.string().max(128).nullable(),
    detail: z.string().max(600).nullable()
  })
  .strict()
export type CpuLimitLogEntry = z.infer<typeof cpuLimitLogEntrySchema>
export const CPULIMIT_LOG_MAX = 50

export const cpuLimitFileSchema = z
  .object({
    version: z.literal(CPULIMIT_FILE_VERSION),
    settings: cpuLimitSettingsSchema,
    active: cpuLimitActiveSchema.nullable(),
    log: z.array(cpuLimitLogEntrySchema).max(CPULIMIT_LOG_MAX)
  })
  .strict()
export type CpuLimitFile = z.infer<typeof cpuLimitFileSchema>

export function createDefaultCpuLimitFile(): CpuLimitFile {
  return { version: CPULIMIT_FILE_VERSION, settings: cpuLimitSettingsSchema.parse({}), active: null, log: [] }
}

export function appendCpuLimitLog(log: readonly CpuLimitLogEntry[], entry: CpuLimitLogEntry): CpuLimitLogEntry[] {
  return [...log, entry].slice(-CPULIMIT_LOG_MAX)
}

export const cpuLimitSettingsPatchSchema = z
  .object({ enabled: z.boolean().optional(), apps: z.array(cpuLimitAppSchema).max(CPULIMIT_MAX_APPS).optional() })
  .strict()
export type CpuLimitSettingsPatch = z.infer<typeof cpuLimitSettingsPatchSchema>

/** The default list (browsers at the default cap). */
export function defaultApps(): CpuLimitApp[] {
  return DEFAULT_BROWSERS.map((exe) => ({ exe, percent: CAP_DEFAULT }))
}

// ---- who is never capped ---------------------------------------------------------------------------

/** Why a listed program is not capped. */
export const APP_REFUSALS = ['protected', 'game', 'never-touch', 'starts-game'] as const
export type AppRefusal = (typeof APP_REFUSALS)[number]

/** By name alone: protected programs, the library's games and the never-touch list. Null = may be capped. */
export function refusalByName(exe: string, libraryExes: readonly string[], neverTouch: readonly NeverTouchEntry[]): AppRefusal | null {
  const key = exe.trim().toLowerCase()
  if (isAlwaysLeftAlone(key)) return 'protected'
  if (libraryExes.some((g) => g.trim().toLowerCase() === key)) return 'game'
  if (matchProgram(neverTouch, exe)) return 'never-touch'
  return null
}

/** The same program listed twice (any case). */
export function duplicateApp(apps: readonly CpuLimitApp[]): string | null {
  const seen = new Set<string>()
  for (const a of apps) {
    const k = a.exe.toLowerCase()
    if (seen.has(k)) return a.exe
    seen.add(k)
  }
  return null
}

// ---- planning (pure) -------------------------------------------------------------------------------

export interface PlanProcess {
  pid: number
  ppid: number
  name: string
}

export interface PlanContext {
  /** The exe names of the games running now. */
  runningGameExes: readonly string[]
  /** Every game in the library (never capped, running or not). */
  libraryExes: readonly string[]
  neverTouch: readonly NeverTouchEntry[]
  /** Vizor's own processes. */
  ownPids: ReadonlySet<number>
  /** When a process started (any steady unit), or null when it can not be read. Used to tell a real parent from a reused PID. */
  createdAt: (pid: number) => number | null
}

export interface AppPlan {
  exe: string
  percent: number
  /** Processes to put in the app's job: its own and the ones they started (minus everything excluded). */
  pids: number[]
  refused: AppRefusal | null
  running: boolean
}

export interface CapPlan {
  apps: AppPlan[]
  /** The game, everything it started and everything never capped: checked against the jobs on every pass. */
  gamePids: number[]
}

const MAX_DEPTH = 64

/**
 * True when `parent` really is the parent of `child` (and not a reused PID): it started no later. When a time
 * can not be read, `unknown` decides: false to cap (only proven children), true to exclude (any possible child).
 */
function realParent(ctx: PlanContext, parent: number, child: number, unknown: boolean): boolean {
  const p = ctx.createdAt(parent)
  const c = ctx.createdAt(child)
  if (p === null || c === null) return unknown
  return p <= c
}

/**
 * What a pass caps. Each listed program's processes, plus every process they started (a process with
 * another listed program's name belongs to that program). Excluded: PIDs 0-4, Vizor, protected programs,
 * the running games and every process they started; a program that started a running game is refused.
 */
export function planCaps(apps: readonly CpuLimitApp[], processes: readonly PlanProcess[], ctx: PlanContext): CapPlan {
  const byPid = new Map(processes.map((p) => [p.pid, p]))
  const children = new Map<number, PlanProcess[]>()
  for (const p of processes) {
    if (p.ppid === p.pid) continue
    const list = children.get(p.ppid)
    if (list) list.push(p)
    else children.set(p.ppid, [p])
  }
  const descendants = (roots: readonly number[], unknown: boolean): Set<number> => {
    const out = new Set<number>()
    let level = [...roots]
    for (let depth = 0; depth < MAX_DEPTH && level.length > 0; depth++) {
      const next: number[] = []
      for (const pid of level) {
        for (const c of children.get(pid) ?? []) {
          if (out.has(c.pid) || roots.includes(c.pid) || !realParent(ctx, pid, c.pid, unknown)) continue
          out.add(c.pid)
          next.push(c.pid)
        }
      }
      level = next
    }
    return out
  }

  const gameKeys = new Set(ctx.runningGameExes.map((e) => e.toLowerCase()))
  const gameRoots = processes.filter((p) => gameKeys.has(p.name.toLowerCase())).map((p) => p.pid)
  const gamePids = new Set([...gameRoots, ...descendants(gameRoots, true)])
  // Who started each game (up the parent chain): capping one of those would put the game's next start in the cap.
  const ancestors = new Set<number>()
  for (const g of gameRoots) {
    let cur = byPid.get(g)
    for (let depth = 0; cur && depth < MAX_DEPTH; depth++) {
      const parent = byPid.get(cur.ppid)
      if (!parent || parent.pid === cur.pid || !realParent(ctx, parent.pid, cur.pid, true)) break
      ancestors.add(parent.pid)
      cur = parent
    }
  }
  const excluded = (p: PlanProcess): boolean => p.pid <= 4 || ctx.ownPids.has(p.pid) || gamePids.has(p.pid) || isAlwaysLeftAlone(p.name)

  const listed = new Set(apps.map((a) => a.exe.toLowerCase()))
  const out: AppPlan[] = []
  for (const a of apps) {
    const key = a.exe.toLowerCase()
    const own = processes.filter((p) => p.name.toLowerCase() === key)
    const running = own.length > 0
    let refused = refusalByName(a.exe, [...ctx.libraryExes, ...ctx.runningGameExes], ctx.neverTouch)
    if (refused === null && own.some((p) => ancestors.has(p.pid))) refused = 'starts-game'
    if (refused !== null) {
      out.push({ exe: a.exe, percent: a.percent, pids: [], refused, running })
      continue
    }
    const roots = own.filter((p) => !excluded(p)).map((p) => p.pid)
    const kids = [...descendants(roots, false)].filter((pid) => {
      const p = byPid.get(pid)
      return p !== undefined && !excluded(p) && !listed.has(p.name.toLowerCase())
    })
    out.push({ exe: a.exe, percent: a.percent, pids: [...roots, ...kids], refused: null, running })
  }
  return { apps: out, gamePids: [...gamePids] }
}

// ---- what the page gets ----------------------------------------------------------------------------

/** Why processes of a program could not be capped. */
export const CAP_FAILURES = ['needs-admin', 'other-job', 'error'] as const
export type CapFailure = (typeof CAP_FAILURES)[number]

export interface AppCapStatus {
  exe: string
  percent: number
  state: 'capped' | 'partly' | 'failed' | 'not-running' | 'refused' | 'released'
  /** Processes in a Vizor job now. */
  capped: number
  /** Of those, how many sit in a job of their own (another program's job already held them). */
  ownJobs: number
  /** Of those, how many the admin helper capped. */
  viaHelper: number
  failures: { reason: CapFailure; count: number; code: number }[]
  refused: AppRefusal | null
  /** Why the cap was taken off this program in the middle of the session. */
  released: 'game-joined' | null
}

export interface CpuLimitSnapshot {
  settings: CpuLimitSettings
  /** A game runs and the caps are on (or being set). */
  active: boolean
  gameName: string | null
  apps: AppCapStatus[]
  /** The note when the last run stopped with caps on; null when that did not happen. */
  stoppedNote: string | null
  /** Newest first. */
  log: CpuLimitLogEntry[]
  loadError: string | null
  safeMode: boolean
}
