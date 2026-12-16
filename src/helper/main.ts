/**
 * Entry point of the elevated helper (the app exe started with --admin-helper
 * by the scheduled task). It serves one app session, then exits:
 *  - it connects to the pipe the APP created (retrying for a few seconds);
 *  - no connection in time        -> log why, exit 1
 *  - app says bye / disconnects   -> stop the winws/PresentMon it started, exit 0
 * Everything it does is written to helper.log (never the token).
 */
import fs from 'node:fs'
import path from 'node:path'
import { HELPER_FLAG, HELPER_LOG_FILE } from '../shared/app'
import { runFile } from '../main/exec'
import { HelperLog } from '../main/helper/log'
import { takeSession } from '../main/helper/session'
import { isElevatedFromWhoami, parseHelperArgs, type HelperArgs } from './args'
import { HelperHandlers, type HandlerContext } from './handlers'
import { connectToApp } from './link'
import { writableInstallPath } from '../main/helper/folder-acl'
import { realGateDeps } from './presentmon-deps'
import { preparePresentMon, shippedPresentMonPath } from '../main/overlay/presentmon-gate'
import type { HelperCommand } from '../main/helper/protocol'
// zapret: begin
import type { BypassProfile } from '../shared/schemas'
import { listProcesses } from '../main/processes/list'
import { BypassAutostart, type AutostartLaunch } from '../main/zapret/autostart'
import { readStoredProfiles } from '../main/zapret/stored-profiles'
import { randomNonce } from '../main/helper/setup'
import { parseStartBypass, runStandaloneBypass } from './standalone'
// zapret: end

/** What the helper does for commands and on exit; tests replace this. */
export interface HelperActions {
  handle(command: HelperCommand): Promise<unknown>
  stopAll(): Promise<void>
  /** Best effort at helper start: end leftover trace sessions of this app (logged). */
  sweep?(): Promise<void>
}

export interface RunHelperDeps {
  isElevated?: () => Promise<boolean>
  createActions?: (ctx: HandlerContext) => HelperActions
  /** Replaces the real PresentMon gate (tests). */
  presentMon?: HandlerContext['presentMon']
  log?: HelperLog
  connectTimeoutMs?: number
  /**
   * Why this exe (or its app files) could be changed by a normal program, or null when it cannot (tests replace
   * this). Default: the permissions of process.execPath, its folder and app files, and the app folder in development.
   */
  installProblem?: (argv: readonly string[]) => string | null
  /** When this process was created (ms since epoch), or null if unknown. Electron's process.getCreationTime by default. */
  processCreatedAt?: () => number | null
  // zapret: begin
  /** Stored bypass profiles (the logon mode and the autostart command read them from data.json). */
  loadProfiles?: (dataDir: string) => BypassProfile[]
  /** PIDs of running winws.exe processes (logon mode: do not start a second one). */
  findWinws?: () => Promise<number[]>
  /** Replaces the real logon-task registration (tests). */
  autostart?: HandlerContext['autostart']
  // zapret: end
}

function electronProcessCreatedAt(): number | null {
  // Only Electron adds getCreationTime; plain Node (tests) has no such function.
  const get = (process as { getCreationTime?: () => number | null }).getCreationTime
  return typeof get === 'function' ? get.call(process) : null
}

/** How long Windows took to get this process to its first line of JavaScript (a busy PC can take longer than the app waits). */
export function startupDelayText(createdAt: number | null, now: number): string {
  return createdAt === null ? 'process creation time unknown' : `${Math.max(0, Math.round(now - createdAt))} ms after the process was created`
}

/** The exe and (development) app folder this helper runs from, as launchFromArgv reads them, checked with folder-acl. */
export function realInstallProblem(argv: readonly string[]): string | null {
  const second = argv[1]
  const appPath = second !== undefined && second !== HELPER_FLAG && !second.startsWith('--') ? second : null
  const hit = writableInstallPath(process.execPath, appPath)
  return hit === null ? null : `${hit.path} can be changed by ${hit.who}`
}

async function whoamiElevated(): Promise<boolean> {
  const { stdout } = await runFile('whoami.exe', ['/groups', '/fo', 'csv', '/nh'])
  return isElevatedFromWhoami(stdout)
}

// zapret: begin
async function realFindWinws(): Promise<number[]> {
  return (await listProcesses()).filter((p) => p.name.toLowerCase() === 'winws.exe').map((p) => p.pid)
}

/** The exe (and, in development, app folder) this helper was started with: what the logon task must run too. */
export function launchFromArgv(argv: readonly string[], args: { dataDir: string; zapretDir: string; winwsSha256: string }): AutostartLaunch {
  const exePath = argv[0]
  if (!exePath || !path.isAbsolute(exePath)) throw new Error('cannot register the logon task: the helper was not started with a full exe path')
  const second = argv[1]
  const appPath = second !== undefined && second !== HELPER_FLAG && !second.startsWith('--') ? second : null
  if (appPath !== null && !path.isAbsolute(appPath)) throw new Error('cannot register the logon task: the app folder is not a full path')
  return { exePath, appPath, dataDir: args.dataDir, zapretDir: args.zapretDir, winwsSha256: args.winwsSha256 }
}

function realAutostart(argv: readonly string[], args: HelperArgs, log: HelperLog): NonNullable<HandlerContext['autostart']> {
  const make = (): BypassAutostart => {
    const { zapretDir, winwsSha256 } = args
    return new BypassAutostart({
      run: (file, a) => runFile(file, a),
      // No pin, no logon task: enable refuses; disable still works.
      launch: zapretDir !== null && winwsSha256 !== null ? launchFromArgv(argv, { dataDir: args.dataDir, zapretDir, winwsSha256 }) : null,
      profiles: () => readStoredProfiles(args.dataDir),
      tempDir: path.join(process.env['SystemRoot'] ?? 'C:\\Windows', 'Temp'),
      nonce: randomNonce,
      writeFile: (file, data) => fs.writeFileSync(file, data),
      removeFile: (file) => fs.rmSync(file, { force: true }),
      log: (line) => log.info(line)
    })
  }
  return { enable: (id) => make().enable(id), disable: () => make().disable() }
}
// zapret: end

/** The shipped PresentMon and the gate that makes a verified admin-only copy of it. */
export function realPresentMon(argv: readonly string[]): NonNullable<HandlerContext['presentMon']> {
  let sourceFile: string
  try {
    sourceFile = shippedPresentMonPath({ defaultApp: process.defaultApp === true, resourcesPath: process.resourcesPath, argv })
  } catch (err) {
    const reason = err as Error
    return { sourceFile: '', prepare: () => Promise.reject(reason) }
  }
  return { sourceFile, prepare: (note) => preparePresentMon(realGateDeps(sourceFile), note) }
}

function realActions(ctx: HandlerContext): HelperActions {
  const handlers = new HelperHandlers(ctx)
  return {
    handle: (cmd) => handlers.handle(cmd),
    sweep: async () => {
      // dpcdoc: begin (a stutter-test trace left by an earlier run is cancelled and its files deleted, even when the session sweep fails)
      try {
        await handlers.sweepSessions()
      } finally {
        await handlers.dpcDoc.sweep()
      }
      // dpcdoc: end
    },
    stopAll: async () => {
      // cpulimit: the app is gone or quitting, so no cap of the helper stays on (first: nothing else may hold it up)
      const { problems } = await handlers.cpuCaps.release(null)
      // dpcdoc: begin (a stutter test still recording is cancelled; a failure is raised after the rest has stopped)
      let dpcProblem: string | null = null
      try {
        await handlers.dpcDoc.cancel()
      } catch (err) {
        dpcProblem = `cancelling the stutter test trace failed: ${(err as Error).message}`
      }
      // dpcdoc: end
      await handlers.stopAllFps()
      await handlers.stopWinws()
      if (problems.length > 0) throw new Error(`turning CPU caps off failed: ${problems.join('; ')}${dpcProblem === null ? '' : `; ${dpcProblem}`}`) // cpulimit
      if (dpcProblem !== null) throw new Error(dpcProblem) // dpcdoc
    }
  }
}

export async function runHelper(argv: readonly string[], exit: (code: number) => void, deps: RunHelperDeps = {}): Promise<void> {
  const args = parseHelperArgs(argv)
  const log = deps.log ?? new HelperLog(path.join(args.dataDir, HELPER_LOG_FILE), 'helper')
  log.info(
    `helper starting (${startupDelayText((deps.processCreatedAt ?? electronProcessCreatedAt)(), Date.now())}): data-dir=${args.dataDir} ${args.winwsSha256 === null ? 'no winws pinned' : `zapret-dir=${args.zapretDir} winws-sha256=${args.winwsSha256.slice(0, 12)}...`} (${argv.length} arguments)`
  )
  // An exe that normal programs can change must not run with admin rights: refuse before anything else (also the logon task).
  let installProblem: string | null
  try {
    installProblem = (deps.installProblem ?? realInstallProblem)(argv)
  } catch (err) {
    installProblem = `its permissions could not be checked: ${(err as Error).message}`
  }
  if (installProblem !== null) {
    log.error(`helper refused to run: ${installProblem}; ordinary programs could use it to get admin rights. Install Vizor with its installer and set up the helper from that copy.`)
    log.info('helper exiting with code 1: unsafe install folder')
    exit(1)
    return
  }
  // zapret: begin
  const startBypass = parseStartBypass(argv)
  if (startBypass !== null) {
    await runStandaloneBypass(args, startBypass, {
      log,
      exit,
      isElevated: deps.isElevated ?? whoamiElevated,
      createActions: deps.createActions ?? realActions,
      loadProfiles: deps.loadProfiles ?? readStoredProfiles,
      findWinws: deps.findWinws ?? realFindWinws
    })
    return
  }
  // zapret: end
  let actions: HelperActions | null = null
  const stopAndExit = async (code: number, reason: string): Promise<void> => {
    let exitCode = code
    try {
      await actions?.stopAll()
    } catch (err) {
      log.error(`stopping what the helper started failed: ${(err as Error).message}`)
      if (exitCode === 0) exitCode = 1
    }
    log.info(`helper exiting with code ${exitCode}: ${reason}`)
    exit(exitCode)
  }

  try {
    const session = takeSession(args.dataDir)
    log.info(`session file read and deleted; pipe ${session.pipe}`)
    const elevated = await (deps.isElevated ?? whoamiElevated)()
    log.info(`elevated: ${elevated}`)

    let emit: (e: Parameters<HandlerContext['emit']>[0]) => void = () => undefined
    actions = (deps.createActions ?? realActions)({
      zapretDir: args.zapretDir,
      winwsSha256: args.winwsSha256,
      elevated,
      emit: (e) => emit(e),
      log: (line) => log.info(line),
      presentMon: deps.presentMon ?? realPresentMon(argv),
      // zapret: begin
      autostart: deps.autostart ?? realAutostart(argv, args, log)
      // zapret: end
    })
    // Leftover trace sessions of an earlier run are ended in the background; a failure is logged, not fatal.
    void actions.sweep?.().catch((err: unknown) => log.error(`trace session sweep failed: ${(err as Error).message}`))
    const link = await connectToApp({
      pipePath: session.pipe,
      token: session.token,
      handle: (cmd) => (actions as HelperActions).handle(cmd),
      log: (line) => log.info(line),
      connectTimeoutMs: deps.connectTimeoutMs
    })
    emit = (e) => link.emit(e)
    const reason = await link.closed
    await stopAndExit(0, reason)
  } catch (err) {
    log.error(`helper failed: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`)
    await stopAndExit(1, 'startup or connection failed')
  }
}
