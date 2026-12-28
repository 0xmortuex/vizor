/**
 * What the elevated helper actually does for each allowed command.
 * Inputs were already schema-checked by the server; winws arguments are
 * re-validated against the allow-list, and winws runs only from a verified
 * admin-only copy of the files pinned in the helper task (see winwsGateDeps).
 */
import { spawn, type ChildProcess } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import readline from 'node:readline'
import path from 'node:path'
import type { HelperCommand, HelperEvent, HelperResults, WinwsStatus } from '../main/helper/protocol'
import type { FpsTestRaw } from '../shared/fps-diag'
import { blockedWinws, MAX_WINWS_DATA_BYTES, prepareWinws, type WinwsGateDeps } from '../main/bypass/winws-gate'
import { readFileNoLinks } from '../main/helper/safe-file'
import { t } from '../main/i18n'
import { helperAdminRoot, secureAdminDir } from './admin-folder'
import { listProcesses } from '../main/processes/list'
import { ExecError, explainWindowsCode, runFile, runPowerShell } from '../main/exec'
import { buildResetDnsScript, buildSetDnsScript, isOfferedDns } from '../main/network/dns'
import { sha256File } from '../main/helper/setup'
import {
  LIVE_SESSION_NAME,
  TEST_SESSION_NAME,
  isSafeExeName,
  parseOwnSessionName,
  presentMonCaptureArgs,
  sameProgram,
  uniqueSessionName
} from '../main/overlay/presentmon'
import { TEST_SECONDS } from '../main/overlay/fps-diag'
import { PresentMonCapture } from './fps-capture'
import type { PriorityLevel } from '../main/boost/executor'
// boost2: begin
import { POWER_SETTINGS } from '../shared/boost2'
import { setProcessDefaultCpuSets, setProcessPowerThrottling } from '../main/native/win32'
// boost2: end
import { processCreationTime, snapshotProcesses } from '../main/native/win32'
import { TreeMatcher, type CreatedAt, type TreeProcess } from '../main/processes/game-tree'
// diskindex: begin
import { MftScanCancelledError, locateMft, scanMft, type MftSource } from '../main/tools/mft/scan'
import { chunkByBytes } from '../main/tools/mft/chunks'
import { NtfsFormatError } from '../main/tools/mft/ntfs'
// diskindex: end
// zapret: begin
import type { BypassAutostart } from '../main/zapret/autostart'
// zapret: end
// devwatch: begin
import { isUsbInstanceId } from '../shared/devwatch'
import { buildUsbPowerSetScript, parseUsbPowerSetOutput } from '../main/devwatch/usb-power'
// devwatch: end
import { buildDoSetScript, doSetCommandSchema, parseDoSetOutput } from '../main/dlpause/policy' // dlpause
// msimode: begin
import { isPciInstanceId } from '../shared/msimode'
import { buildRestorePointScript, buildSetScript as buildMsiSetScript, msiSetCommandSchema, parseRestorePointOutput, parseSetOutput as parseMsiSetOutput } from '../main/msimode/registry'
// msimode: end
import { buildSchedSetScript, parseSchedSetOutput, schedSetCommandSchema } from '../main/schedab/registry' // schedab
import { buildCoreParkArgs } from '../main/corepark/powercfg' // corepark
// nvprofile: begin
import { applyDrs } from '../main/nvprofile/nvapi'
import { opsProblem, type NvOp, type NvScope } from '../shared/nvprofile'
// nvprofile: end
import { HelperCpuCaps } from '../main/cpulimit/helper-side' // cpulimit
import { nativeJobOps } from '../main/cpulimit/real' // cpulimit
// oldapp: begin
import { deleteOldHelperTask, type CommandRunner as OldTaskRunner } from '../main/oldapp/detect'
// oldapp: end
import { restartAudioServices } from '../main/micdoc/audio-services' // micdoc
// dpcdoc: begin
import { HelperDpcDoc, realDpcDocDeps, type DpcDocDeps } from './dpcdoc'
import { readDpcTrace } from './etl-read'
import { lockDownDirectory } from './presentmon-deps'
// dpcdoc: end
import { deleteAsHelper, nvCacheDir } from '../main/tools/cleaner' // shadercache
import { deleteFileNoLinks } from '../main/helper/safe-file' // shadercache

/** A live capture that is still silent after this long gets the trace-session check. */
const NO_OUTPUT_CHECK_MS = 8000
const LOGMAN_TIMEOUT_MS = 8000
/** How long a stopped PresentMon gets to exit before its trace session is ended anyway. */
const CHILD_EXIT_WAIT_MS = 3000
/** A sweep ends at most this many leftover sessions (ETW allows about 64 in all). */
const MAX_SWEEP_STOPS = 16

/** What logman said when it failed, with its exit code in words; nothing beyond what Windows' own text and the code say. */
export function describeLogmanFailure(err: unknown): string {
  if (err instanceof ExecError && err.exitCode !== null && !err.timedOut) {
    const words = explainWindowsCode(err.exitCode)
    const out = (err.stdout + ' ' + err.stderr).trim().replace(/\s+/g, ' ').slice(0, 200)
    return `logman exited with code ${words ?? err.exitCode}${words === null ? ' (no text for this code is known to this app)' : ''}${out === '' ? '' : `; it printed: ${out}`}`
  }
  return (err as Error).message
}

/** The real disk operations behind the winws gate (src/main/bypass/winws-gate.ts holds the rules). */
export function winwsGateDeps(targetRoot: string = path.join(helperAdminRoot(), 'zapret')): WinwsGateDeps {
  return {
    targetRoot,
    list: (dir) => fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isFile()).map((e) => e.name),
    exists: (file) => fs.existsSync(file),
    copy: (from, to) => fs.copyFileSync(from, to),
    rename: (from, to) => fs.renameSync(from, to),
    remove: (file) => fs.rmSync(file, { force: true }),
    removeDir: (dir) => fs.rmSync(dir, { recursive: true, force: true }),
    writeFile: (file, data) => fs.writeFileSync(file, data),
    sha256: sha256File,
    secureDir: (dir) => secureAdminDir(dir, false),
    readData: (file) => readFileNoLinks(file, MAX_WINWS_DATA_BYTES)
  }
}

/** Whether a PID is a running process (signal 0; EPERM means it exists). */
function defaultPidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM'
  }
}

export const PRIORITY_VALUES: Record<PriorityLevel, number> = {
  idle: os.constants.priority.PRIORITY_LOW,
  belowNormal: os.constants.priority.PRIORITY_BELOW_NORMAL,
  normal: os.constants.priority.PRIORITY_NORMAL,
  aboveNormal: os.constants.priority.PRIORITY_ABOVE_NORMAL,
  high: os.constants.priority.PRIORITY_HIGH
}

export interface HandlerContext {
  /** Pinned in the helper task (only an elevated process can change it); both null when no Zapret was pinned. */
  zapretDir: string | null
  /** The pin of winws.exe and the libraries and drivers next to it (winws-gate manifestPin). */
  zapretPin: string | null
  /** The task carries an older version's winws-only pin: winws.start says to set the helper up again. */
  outdatedPin?: boolean
  /** Replaces the real winws gate's disk operations (tests). */
  winwsGate?: WinwsGateDeps
  elevated: boolean
  emit: (event: HelperEvent) => void
  /** The helper's own log file (helper.log): every FPS capture line is written here as well, so a failure is readable from disk. */
  log?: (line: string) => void
  /**
   * PresentMon: the file shipped with the app and the gate that returns a verified copy of it
   * in an admin-only folder (raises with the reason when a check fails). Absent in tests that
   * do not exercise FPS.
   */
  presentMon?: { sourceFile: string; prepare: (note?: (line: string) => void) => Promise<string> }
  /** Replace the process list / process start for the FPS capture (tests). */
  fpsHooks?: {
    listProcesses?: () => Promise<{ name: string; pid: number }[]>
    spawn?: (file: string, args: string[]) => ChildProcess
    /** Length of a test capture in ms (default TEST_SECONDS). */
    testMs?: number
    /** Output of `logman query -ets`, or of `logman query <name> -ets` when called with the arguments (tests). */
    logman?: (args?: readonly string[]) => Promise<string>
    /** How long a live capture may be silent before the helper looks at the trace sessions (default 8 s). */
    noOutputMs?: number
    /** Whether a PID is a running process (default: signal 0); the sweep leaves sessions of other live helpers alone. */
    pidAlive?: (pid: number) => boolean
    /** The process list with parent PIDs and the start time of a PID, for following the game's child programs (tests). */
    processTree?: () => readonly TreeProcess[]
    createdAt?: CreatedAt
  }
  // diskindex: begin
  /** Opens a drive's raw volume for reading, by drive letter. Tests replace it with a volume built in memory. */
  openVolume?: (letter: string) => Promise<Pick<fs.promises.FileHandle, 'read' | 'close'>>
  // diskindex: end
  // devwatch: begin
  /** Runs the usbpower.set script (tests replace it; the real one is runPowerShell). */
  usbPowerRun?: (script: string) => Promise<string>
  // devwatch: end
  // dlpause: begin
  /** Runs the dlpause.doSet script (tests replace it; the real one is runPowerShell). */
  doSetRun?: (script: string) => Promise<string>
  // dlpause: end
  // msimode: begin
  /** Runs the msimode.set and msimode.restorePoint scripts (tests replace it; the real one is runPowerShell). */
  msiRun?: (script: string, timeoutMs: number) => Promise<string>
  // msimode: end
  // schedab: begin
  /** Runs the sched.set script (tests replace it; the real one is runPowerShell). */
  schedSetRun?: (script: string) => Promise<string>
  // schedab: end
  /** corepark: runs powercfg with one argument list (tests replace it; the real one is runFile). */
  powercfgRun?: (args: readonly string[]) => Promise<void> // corepark
  // nvprofile: begin
  /** Writes NVIDIA driver profile settings (tests replace it; the real one is applyDrs through NVAPI). */
  nvApply?: typeof applyDrs
  // nvprofile: end
  // zapret: begin
  /** Registers/removes the logon task. Absent in tests that do not exercise it. */
  autostart?: Pick<BypassAutostart, 'enable' | 'disable'>
  // zapret: end
  // oldapp: begin
  /** Runs schtasks for legacy.helperTask.delete (tests replace it; the real one is runFile). */
  oldTaskRun?: OldTaskRunner
  // oldapp: end
  /** micdoc: runs the audio.restartServices script (tests replace it; the real one is runPowerShell). */
  audioRestartRun?: (script: string) => Promise<string> // micdoc
  // dpcdoc: begin
  /** wpr.exe, the work folder and the trace reader of the stutter test (tests replace them). */
  dpcDoc?: DpcDocDeps
  // dpcdoc: end
  /** shadercache: the NV_Cache folder (tests point it at a temp folder; the real one is under %ProgramData%). */
  nvCacheDir?: string
}

// shadercache: the real file operations of cleaner.nvCacheDelete
const helperDeleteIo = {
  lstat: async (p: string) => {
    const s = await fs.promises.lstat(p)
    return { size: s.size, isFile: s.isFile(), isLink: s.isSymbolicLink() }
  },
  // Deleted through a handle checked not to be (or be reached through) a link or junction: closes the gap
  // between deleteAsHelper's checks and the delete, in which NV_Cache or a folder above could be swapped.
  unlink: (p: string) => Promise.resolve().then(() => void deleteFileNoLinks(p)),
  realpath: (p: string) => fs.realpathSync.native(p)
}

export class HelperHandlers {
  private winws: { child: ChildProcess; pid: number; startedAt: string } | null = null
  private fps: { child: ChildProcess; capture: PresentMonCapture; sessionName: string; log: (line: string) => void } | null = null
  /** The running test capture, if any (one at a time). */
  private fpsTest: PresentMonCapture | null = null
  /** Counter in the unique trace session names of this helper. */
  private sessionSeq = 0
  /** Trace sessions this helper started and has not ended yet: the sweep never touches them. */
  private readonly sessions = new Set<string>()
  /** Session cleanups still running (after a stop); a new start and the exit wait for them. */
  private readonly cleanups = new Set<Promise<void>>()
  /** The fixed session names older versions used were ended once already. */
  private legacyEnded = false
  /** Bumped by every start and stop, so a start that was overtaken by a stop knows it. */
  private fpsGeneration = 0
  /** Verifying and copying PresentMon is one job at a time: two starts must not fight over the same temporary file. */
  private prepareChain: Promise<unknown> = Promise.resolve()

  // cpulimit: begin (caps of processes the app can not open; all turned off in stopAll)
  readonly cpuCaps = new HelperCpuCaps(nativeJobOps, (pid) => snapshotProcesses().find((p) => p.pid === pid)?.name.toLowerCase() ?? null)
  // cpulimit: end

  constructor(private readonly ctx: HandlerContext) {}

  // dpcdoc: begin (made on first use, so helpers that never run the stutter test never touch its folder)
  private dpcDocInstance: HelperDpcDoc | null = null
  get dpcDoc(): HelperDpcDoc {
    this.dpcDocInstance ??= new HelperDpcDoc(
      this.ctx.dpcDoc ??
        realDpcDocDeps((line) => this.ctx.log?.(line), {
          prepareDir: async (dir) => {
            fs.mkdirSync(dir, { recursive: true })
            await lockDownDirectory(dir)
          },
          read: readDpcTrace
        })
    )
    return this.dpcDocInstance
  }
  // dpcdoc: end

  // shadercache: begin
  private nvCacheDir(): string {
    if (this.ctx.nvCacheDir !== undefined) return this.ctx.nvCacheDir
    const programData = process.env['ProgramData']
    if (!programData) throw new Error('ProgramData is not set, so the helper does not know where NV_Cache is')
    return nvCacheDir(programData)
  }
  // shadercache: end

  async handle(cmd: HelperCommand): Promise<HelperResults[HelperCommand['type']]> {
    switch (cmd.type) {
      case 'hello':
        return { elevated: this.ctx.elevated, zapretDir: this.ctx.zapretDir, presentMon: this.shippedPresentMon(), pid: process.pid }
      case 'winws.start':
        return this.startWinws(cmd.args)
      case 'winws.stop':
        return { stopped: await this.stopWinws() }
      case 'winws.status':
        return this.winwsStatus()
      case 'power.setActive':
        await runFile('powercfg.exe', ['/setactive', cmd.guid])
        return {}
      case 'process.setPriority':
        os.setPriority(cmd.pid, PRIORITY_VALUES[cmd.level])
        return {}
      // boost2: begin
      case 'process.setThrottling':
        setProcessPowerThrottling(cmd.pid, cmd.controlMask, cmd.stateMask)
        return {}
      case 'process.setCpuSets':
        setProcessDefaultCpuSets(cmd.pid, cmd.ids)
        return {}
      case 'power.setSetting': {
        const def = POWER_SETTINGS[cmd.setting]
        await runFile('powercfg.exe', ['/setacvalueindex', cmd.scheme, def.subgroup, def.setting, String(cmd.value)])
        // The value only takes effect when the scheme is activated again (it is already the active one).
        await runFile('powercfg.exe', ['/setactive', cmd.scheme])
        return {}
      }
      // boost2: end
      case 'dns.set':
        if (!isOfferedDns(cmd.servers)) throw new Error(`refused: ${cmd.servers.join(', ')} is not one of the DNS presets Vizor offers`)
        await runPowerShell(buildSetDnsScript(cmd.interfaceIndex, cmd.servers))
        return {}
      case 'dns.reset':
        await runPowerShell(buildResetDnsScript(cmd.interfaceIndex))
        return {}
      case 'fps.start':
        return this.startFps(cmd.pid)
      case 'fps.stop':
        return { stopped: this.stopFps() }
      case 'fps.test':
        return this.testFps(cmd.pid)
      // zapret: begin
      case 'bypass.autostart.enable':
        return this.requireAutostart().enable(cmd.profileId)
      case 'bypass.autostart.disable':
        return this.requireAutostart().disable()
      // zapret: end
      // diskindex: begin
      case 'space.mft':
        return this.spaceMft(cmd.job, cmd.drive)
      case 'space.cancel':
        return { cancelled: this.spaceCancel(cmd.job) }
      // diskindex: end
      // devwatch: begin
      case 'usbpower.set':
        return this.usbPowerSet(cmd.instanceId, cmd.allowPowerOff)
      // devwatch: end
      // dlpause: begin (the key and value name are constants in the script; only a checked number or null and a boolean come from the app)
      case 'dlpause.doSet':
        return this.doSet(cmd.value, cmd.removeEmptyKey)
      // dlpause: end
      // msimode: begin (only a checked PCI id and a DWORD or null come from the app; the scripts are fixed)
      case 'msimode.set':
        return this.msiSet(cmd.instanceId, cmd.value)
      case 'msimode.restorePoint':
        return this.msiRestorePoint()
      // msimode: end
      // schedab: begin (the key and value name are constants in the script; only a checked DWORD or null comes from the app)
      case 'sched.set':
        return this.schedSet(cmd.value)
      // schedab: end
      // corepark: begin (only the argument lists buildCoreParkArgs makes from the checked command)
      case 'corepark.set':
        for (const args of buildCoreParkArgs(cmd.scheme, cmd.values)) await (this.ctx.powercfgRun ?? (async (a) => void (await runFile('powercfg.exe', a))))(args)
        return {}
      // corepark: end
      // cpulimit: begin (the helper checks the PID is that program and not a protected one)
      case 'cpulimit.assign':
        return this.cpuCaps.assign(cmd.exe, cmd.percent, cmd.pid)
      case 'cpulimit.release':
        return this.cpuCaps.release(cmd.exe)
      // cpulimit: end
      // oldapp: begin (the task name is a constant; nothing from the app is part of the command)
      case 'legacy.helperTask.delete':
        return deleteOldHelperTask(this.ctx.oldTaskRun ?? ((file, args) => runFile(file, args)), (line) => this.ctx.log?.(line))
      // oldapp: end
      // micdoc: begin (the script is a constant; nothing from the app is part of the command)
      case 'audio.restartServices':
        return restartAudioServices(this.ctx.audioRestartRun ?? ((script) => runPowerShell(script, 60_000)), (line) => this.ctx.log?.(line))
      // micdoc: end
      // nvprofile: begin (only the setting ids allowed for that profile, each once; checked again here)
      case 'nvprofile.apply':
        return this.nvApply(cmd.exe, cmd.scope, cmd.ops)
      // nvprofile: end
      // dpcdoc: begin (fixed wpr commands and profile; only the checked length comes from the app)
      case 'dpcdoc.start':
        return this.dpcDoc.start(cmd.seconds)
      case 'dpcdoc.stop':
        return this.dpcDoc.stop()
      case 'dpcdoc.cancel':
        return this.dpcDoc.cancel()
      // dpcdoc: end
      // shadercache: begin (the folder is the helper's own; every path is re-checked against it before the delete)
      case 'cleaner.nvCacheDelete':
        return { rows: await deleteAsHelper(this.nvCacheDir(), cmd.paths, helperDeleteIo) }
      // shadercache: end
    }
  }

  // diskindex: begin
  /** The disk scan that is running (one at a time). */
  private space: { job: number; abort: AbortController } | null = null

  /**
   * Reads one drive's NTFS file table straight from the volume (read only; this is why the helper is needed: a raw volume opens only with
   * administrator rights) and sends the totals per folder to the app as events, a few hundred entries at a time. Nothing but a drive
   * letter comes in, and nothing is written anywhere. The folder names and sizes go only to the app that owns the pipe.
   */
  private async spaceMft(job: number, drive: string): Promise<HelperResults['space.mft']> {
    if (this.space) throw new Error('A disk scan is already running.')
    const abort = new AbortController()
    this.space = { job, abort }
    const letter = drive.toUpperCase()
    let handle: Pick<fs.promises.FileHandle, 'read' | 'close'> | null = null
    try {
      try {
        handle = await (this.ctx.openVolume ?? ((l) => fs.promises.open(`\\\\.\\${l}:`, 'r')))(letter)
      } catch (err) {
        const code = (err as NodeJS.ErrnoException).code
        throw new Error(code === 'ENOENT' ? `Drive ${letter}: was not found.` : `Drive ${letter}: could not be opened for reading (${(err as Error).message}).`, { cause: err })
      }
      const file = handle
      const source: MftSource = {
        async readAt(position, length) {
          const buf = Buffer.allocUnsafe(length)
          const { bytesRead } = await file.read(buf, 0, length, position)
          return buf.subarray(0, bytesRead)
        }
      }
      let located
      try {
        located = await locateMft(source)
      } catch (err) {
        if (err instanceof NtfsFormatError) throw new Error(`Drive ${letter}: is not an NTFS volume the disk index can read (${err.message})`, { cause: err })
        throw err
      }
      const data = await scanMft(source, located, {
        signal: abort.signal,
        onProgress: (p) => this.ctx.emit({ type: 'space.progress', job, records: p.records, total: p.total, files: p.files })
      })
      let sent = 0
      const pause = (): Promise<void> => new Promise((resolve) => setImmediate(resolve))
      for (const dirs of chunkByBytes(data.dirs)) {
        if (abort.signal.aborted) throw new MftScanCancelledError()
        this.ctx.emit({ type: 'space.dirs', job, dirs })
        if (++sent % 16 === 0) await pause() // let the pipe drain
      }
      for (const files of chunkByBytes(data.bigFiles)) {
        if (abort.signal.aborted) throw new MftScanCancelledError()
        this.ctx.emit({ type: 'space.files', job, files })
        if (++sent % 16 === 0) await pause()
      }
      return { records: data.stats.records, files: data.stats.files, dirs: data.stats.dirs, elapsedMs: data.stats.elapsedMs }
    } finally {
      if (handle) await handle.close()
      if (this.space?.job === job) this.space = null
    }
  }

  private spaceCancel(job: number): boolean {
    if (!this.space || this.space.job !== job) return false
    this.space.abort.abort()
    return true
  }
  // diskindex: end


  // devwatch: begin
  /**
   * Sets "allow the computer to turn off this device to save power" of ONE present USB device node and reads it back.
   * The id was schema-checked by the server; it is checked again here, and the script refuses a device that is not
   * connected, not USB, or has no such setting. Nothing else can be changed through this command.
   */
  private async usbPowerSet(instanceId: string, allowPowerOff: boolean): Promise<HelperResults['usbpower.set']> {
    if (!isUsbInstanceId(instanceId)) throw new Error('usbpower.set: not the instance id of a USB device')
    const result = parseUsbPowerSetOutput(await (this.ctx.usbPowerRun ?? runPowerShell)(buildUsbPowerSetScript(instanceId, allowPowerOff)))
    this.ctx.log?.(`usbpower.set ${instanceId}: allow power off ${result.before} -> ${result.after}`)
    return result
  }
  // devwatch: end

  // nvprofile: begin
  private nvApply(exe: string, scope: NvScope, ops: NvOp[]): HelperResults['nvprofile.apply'] {
    const problem = opsProblem(scope, ops)
    if (problem !== null) throw new Error(`nvprofile.apply: ${problem}`)
    const result = (this.ctx.nvApply ?? applyDrs)(exe, scope, ops)
    this.ctx.log?.(`nvprofile.apply ${scope === 'base' ? 'Base Profile' : exe}: ${ops.map((o) => (o.op === 'set' ? `0x${o.id.toString(16)}=${o.value}` : `0x${o.id.toString(16)} removed`)).join(', ')}${result.created ? ' (profile created)' : ''}`)
    return result
  }
  // nvprofile: end

  // dlpause: begin
  private async doSet(value: number | null, removeEmptyKey: boolean): Promise<HelperResults['dlpause.doSet']> {
    const { value: v, removeEmptyKey: r } = doSetCommandSchema.parse({ value, removeEmptyKey })
    const result = parseDoSetOutput(await (this.ctx.doSetRun ?? runPowerShell)(buildDoSetScript(v, r)))
    this.ctx.log?.(`dlpause.doSet: ${JSON.stringify(result.before)} -> ${JSON.stringify(result.after)}`)
    return result
  }
  // dlpause: end

  // msimode: begin
  /** Writes (or deletes) MSISupported of ONE PCI device and reads it back. The id is checked again here. */
  private async msiSet(instanceId: string, value: number | null): Promise<HelperResults['msimode.set']> {
    if (!isPciInstanceId(instanceId)) throw new Error('msimode.set: not the instance id of a PCI device')
    const c = msiSetCommandSchema.parse({ instanceId, value })
    const result = parseMsiSetOutput(await (this.ctx.msiRun ?? runPowerShell)(buildMsiSetScript(c.instanceId, c.value), 60_000))
    this.ctx.log?.(`msimode.set ${instanceId}: ${JSON.stringify(result.before)} -> ${JSON.stringify(result.after)}`)
    return result
  }

  /** A Windows restore point with a fixed description. Making one can take a few minutes. */
  private async msiRestorePoint(): Promise<HelperResults['msimode.restorePoint']> {
    const result = parseRestorePointOutput(await (this.ctx.msiRun ?? runPowerShell)(buildRestorePointScript(), 300_000))
    this.ctx.log?.(`msimode.restorePoint: created ${result.created}${result.newest ? `, newest ${result.newest.at}` : ''}${result.warning ? ` (${result.warning})` : ''}`)
    return result
  }
  // msimode: end
  // schedab: begin
  private async schedSet(value: number | null): Promise<HelperResults['sched.set']> {
    const { value: v } = schedSetCommandSchema.parse({ value })
    const result = parseSchedSetOutput(await (this.ctx.schedSetRun ?? runPowerShell)(buildSchedSetScript(v)))
    this.ctx.log?.(`sched.set: ${JSON.stringify(result.before)} -> ${JSON.stringify(result.after)}`)
    return result
  }
  // schedab: end

  // zapret: begin
  private requireAutostart(): Pick<BypassAutostart, 'enable' | 'disable'> {
    if (!this.ctx.autostart) throw new Error('bypass autostart is not available in this helper')
    return this.ctx.autostart
  }
  // zapret: end

  winwsStatus(): WinwsStatus {
    return this.winws
      ? { running: true, pid: this.winws.pid, startedAt: this.winws.startedAt }
      : { running: false, pid: null, startedAt: null }
  }

  private async startWinws(args: readonly string[]): Promise<{ pid: number }> {
    if (this.winws) throw new Error(t('bypass.manager.alreadyRunning', { pid: this.winws.pid }))
    const others = (await listProcesses()).filter((p) => p.name.toLowerCase() === 'winws.exe')
    if (others.length > 0) {
      throw new Error(t('bypass.manager.externalRefused', { pids: others.map((p) => p.pid).join(', ') }))
    }
    // Checked right before the start, against the pin in the helper task (not against anything the app sends),
    // on the admin-only copy that is then run.
    const pin = { zapretDir: this.ctx.zapretDir, zapretPin: this.ctx.zapretPin, outdated: this.ctx.outdatedPin === true }
    const cmd = await prepareWinws(this.ctx.winwsGate ?? winwsGateDeps(), pin, args).catch((err: unknown) => Promise.reject(blockedWinws(err)))
    this.ctx.log?.(`winws: running the verified copy ${cmd.exe}`)
    // A library winws does not find next to it must not be looked for in the user's PATH folders.
    const systemRoot = process.env['SystemRoot'] ?? 'C:\\Windows'
    const env = { ...process.env, PATH: `${path.join(systemRoot, 'System32')};${systemRoot}` }
    const child = spawn(cmd.exe, cmd.args, { cwd: cmd.cwd, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    await new Promise<void>((resolve, reject) => {
      child.once('spawn', () => resolve())
      child.once('error', (err) => reject(blockedWinws(err)))
    })
    const pid = child.pid
    if (pid === undefined) throw new Error('winws started without a PID')
    this.winws = { child, pid, startedAt: new Date().toISOString() }
    const forward = (stream: 'stdout' | 'stderr', source: NodeJS.ReadableStream | null): void => {
      if (!source) return
      readline.createInterface({ input: source }).on('line', (line) => this.ctx.emit({ type: 'winws.output', stream, line }))
    }
    forward('stdout', child.stdout)
    forward('stderr', child.stderr)
    child.on('exit', (code) => {
      if (this.winws?.child === child) this.winws = null
      this.ctx.emit({ type: 'winws.exit', pid, code })
    })
    return { pid }
  }

  /** Stops only the winws this helper started. */
  async stopWinws(): Promise<boolean> {
    const w = this.winws
    if (!w) return false
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`winws (PID ${w.pid}) did not exit within 5 s`)), 5000)
      w.child.once('exit', () => {
        clearTimeout(timer)
        resolve()
      })
      if (!w.child.kill()) {
        clearTimeout(timer)
        reject(new Error(`could not stop winws (PID ${w.pid})`))
      }
    })
    return true
  }

  private shippedPresentMon(): string | null {
    const file = this.ctx.presentMon?.sourceFile
    return file !== undefined && fs.existsSync(file) ? file : null
  }

  /**
   * Watch the frames of the program that owns `pid`. The program NAME is read here from the
   * process list (never taken from the app). PresentMon is not limited to that name: every row is
   * counted per program, and only the rows of the named program (or of that PID) become frames,
   * so a game that restarts under a new PID is still followed and "frames, but not from your
   * game" can be told apart from "no frames at all" (see src/helper/fps-capture.ts).
   */
  private preparePresentMon(log: (line: string) => void): Promise<string> {
    const gate = this.ctx.presentMon
    if (!gate) return Promise.reject(new Error('this helper was started without PresentMon support'))
    const job = this.prepareChain.catch(() => undefined).then(() => gate.prepare(log))
    this.prepareChain = job
    return job
  }

  private async startFps(pid: number): Promise<{ pid: number; exe: string; cancelled?: true }> {
    const gate = this.ctx.presentMon
    if (!gate) throw new Error('this helper was started without PresentMon support')
    const generation = ++this.fpsGeneration
    this.stopFpsProcess()
    const proc = (await (this.ctx.fpsHooks?.listProcesses ?? listProcesses)()).find((p) => p.pid === pid)
    if (!proc) throw new Error(`process ${pid} is not running, so there is nothing to capture`)
    if (!isSafeExeName(proc.name)) throw new Error(`refusing to capture "${proc.name}": not a plain program name`)
    const log = this.fpsLogger()
    log(`helper: capture requested for ${proc.name} (PID ${pid}); elevated: ${this.ctx.elevated ? 'yes' : 'no'}`)
    const file = await this.preparePresentMon(log)
    const started = await this.beginLiveCapture({ proc, pid, file, log, generation, attempt: 0 })
    if (started === null) {
      // A stop (or a newer start) arrived while this one was being verified: that is not a failure.
      log('helper: capture start was superseded by a stop or a newer start; nothing was started')
      return { pid: -1, exe: proc.name, cancelled: true }
    }
    return { pid: started.pid, exe: proc.name }
  }

  /**
   * Start one live PresentMon. Order: wait for the cleanup of earlier captures, end leftover trace
   * sessions in a step of their own, and only then start PresentMon under a session name that did
   * not exist before. Returns null when a stop or a newer start overtook this one.
   */
  private async beginLiveCapture(job: {
    proc: { name: string; pid: number }
    pid: number
    file: string
    log: (line: string) => void
    generation: number
    attempt: number
  }): Promise<{ pid: number } | null> {
    const { proc, pid, file, log, generation, attempt } = job
    await Promise.all([...this.cleanups])
    await this.endLegacySessions(log)
    if (generation !== this.fpsGeneration) return null
    const sessionName = this.newSessionName(LIVE_SESSION_NAME)
    const args = presentMonCaptureArgs(sessionName)
    log(`helper: starting ${path.basename(file)} ${args.join(' ')} (attempt ${attempt + 1}; trace session ${sessionName})`)
    const child = this.spawnPresentMon(file, args)
    const capture = new PresentMonCapture(child, {
      target: proc.name,
      targetPid: pid,
      tree: this.treeFor(proc),
      sink: {
        frames: (streams) => this.ctx.emit({ type: 'fps.frames', streams }),
        stats: (stats) => this.ctx.emit({ type: 'fps.stats', stats }),
        log,
        exit: (code, reason) => this.ctx.emit({ type: 'fps.exit', code, reason })
      }
    })
    this.fps = { child, capture, sessionName, log }
    // A capture that has produced nothing after a few seconds: say what the PC's trace sessions look like, once,
    // and (first attempt only) start it again under a fresh session name.
    const silent = setTimeout(() => {
      if (this.fps?.capture !== capture || capture.hasEnded || capture.stats().rows > 0) return
      void this.onSilentCapture(job, capture)
    }, this.ctx.fpsHooks?.noOutputMs ?? NO_OUTPUT_CHECK_MS)
    silent.unref()
    void capture.done.then(() => {
      clearTimeout(silent)
      if (this.fps?.capture !== capture) return
      // PresentMon ended on its own (nobody stopped it): its trace session may be left behind.
      this.fps = null
      this.trackCleanup(this.terminateSession(sessionName, log))
    })
    return { pid: child.pid ?? -1 }
  }

  /** The capture is silent: record why, and once per start try again with a fresh session. */
  private async onSilentCapture(job: Parameters<HelperHandlers['beginLiveCapture']>[0], capture: PresentMonCapture): Promise<void> {
    const { proc, pid, log, generation, attempt } = job
    await this.logSilentCapture(capture, pid, log)
    const stillCurrent = (): boolean => this.fps?.capture === capture && !capture.hasEnded && generation === this.fpsGeneration && capture.stats().rows === 0
    if (!stillCurrent()) return
    if (attempt > 0) {
      log('helper: the second capture is silent too; not starting a third (see the trace session lines above)')
      return
    }
    let gameRuns: boolean
    try {
      gameRuns = (await (this.ctx.fpsHooks?.listProcesses ?? listProcesses)()).some((p) => p.pid === pid)
    } catch (err) {
      log(`helper: not restarting the silent capture: could not list the running programs: ${(err as Error).message}`)
      return
    }
    if (!gameRuns) {
      log(`helper: not restarting the silent capture: ${proc.name} (PID ${pid}) is no longer running`)
      return
    }
    if (!stillCurrent()) return
    log(`helper: capture of ${proc.name} (PID ${pid}) received nothing for ${Math.round((this.ctx.fpsHooks?.noOutputMs ?? NO_OUTPUT_CHECK_MS) / 1000)} s while the game runs; ending its trace session and starting once more under a fresh session name`)
    this.stopFpsProcess()
    await Promise.all([...this.cleanups])
    if (generation !== this.fpsGeneration) {
      log('helper: restart cancelled: a stop or a newer start arrived meanwhile')
      return
    }
    try {
      const again = await this.beginLiveCapture({ ...job, attempt: attempt + 1 })
      if (again === null) log('helper: restart cancelled: a stop or a newer start arrived meanwhile')
    } catch (err) {
      log(`helper: the restart failed: ${(err as Error).message}`)
      this.ctx.emit({ type: 'fps.exit', code: null, reason: `restart of PresentMon failed: ${(err as Error).message}` })
    }
  }

  /** One logger for the capture: the app's capture log (fps.log events) and helper.log. */
  private fpsLogger(prefix = ''): (line: string) => void {
    return (line) => {
      const text = `${prefix}${line}`
      this.ctx.emit({ type: 'fps.log', line: text })
      this.ctx.log?.(`fps: ${text}`)
    }
  }

  private newSessionName(base: string): string {
    const name = uniqueSessionName(base, process.pid, ++this.sessionSeq)
    this.sessions.add(name)
    return name
  }

  private trackCleanup(job: Promise<void>): void {
    this.cleanups.add(job)
    void job.finally(() => this.cleanups.delete(job))
  }

  /**
   * End one ETW trace session by name (`logman stop <name> -ets`). Its exit code and text are
   * logged either way; "not running" is the normal answer for a session that already ended. Never raises.
   */
  private async terminateSession(name: string, log: (line: string) => void): Promise<void> {
    try {
      const out = await this.logman(['stop', name, '-ets'])
      const text = out.trim().replace(/\s+/g, ' ').slice(0, 160)
      log(`helper: trace session ${name} ended (logman stop -ets, exit code 0)${text === '' ? '' : `: ${text}`}`)
    } catch (err) {
      log(`helper: trace session ${name}: ${describeLogmanFailure(err)} (a session that was not running gives this too)`)
    } finally {
      this.sessions.delete(name)
    }
  }

  /** The fixed session names of older versions: ended once per helper, before the first start. */
  private async endLegacySessions(log: (line: string) => void): Promise<void> {
    if (this.legacyEnded) return
    this.legacyEnded = true
    await Promise.all([LIVE_SESSION_NAME, TEST_SESSION_NAME].map((n) => this.terminateSession(n, log)))
  }

  /**
   * Best effort: end every trace session of this app that no live helper owns (left by a PresentMon
   * that was killed, or by a helper that is gone). Sessions of this helper and of other running
   * helpers are left alone, and so is anything whose name is not exactly one of ours. Logged.
   */
  async sweepSessions(): Promise<number> {
    const log = this.fpsLogger()
    let listing: string
    try {
      listing = await this.logman(['query', '-ets'])
    } catch (err) {
      log(`helper: session sweep: could not list the ETW trace sessions: ${describeLogmanFailure(err)}`)
      return 0
    }
    const alive = this.ctx.fpsHooks?.pidAlive ?? defaultPidAlive
    const stale: string[] = []
    for (const line of listing.split(/\r?\n/)) {
      const first = line.trim().split(/\s+/)[0] ?? ''
      const own = parseOwnSessionName(first)
      if (!own || this.sessions.has(own.name)) continue
      if (own.helperPid !== null && own.helperPid !== process.pid && alive(own.helperPid)) continue
      stale.push(own.name)
    }
    if (stale.length === 0) {
      log('helper: session sweep: no leftover Vizor trace session')
      return 0
    }
    log(`helper: session sweep: ending ${Math.min(stale.length, MAX_SWEEP_STOPS)} of ${stale.length} leftover trace session(s): ${stale.slice(0, MAX_SWEEP_STOPS).join(', ')}`)
    for (const name of stale.slice(0, MAX_SWEEP_STOPS)) await this.terminateSession(name, log)
    return Math.min(stale.length, MAX_SWEEP_STOPS)
  }

  /**
   * A bounded capture of the program that owns `pid`, to answer "does FPS capture work on this
   * PC right now?". It uses its own trace session name, so the live capture keeps running, and it
   * ends after TEST_SECONDS. Returns what was counted; the app words the verdict.
   */
  private async testFps(pid: number): Promise<FpsTestRaw> {
    const gate = this.ctx.presentMon
    if (!gate) throw new Error('this helper was started without PresentMon support')
    if (this.fpsTest) throw new Error('an FPS test is already running')
    const proc = (await (this.ctx.fpsHooks?.listProcesses ?? listProcesses)()).find((p) => p.pid === pid)
    if (!proc) throw new Error(`process ${pid} is not running, so there is nothing to test`)
    if (!isSafeExeName(proc.name)) throw new Error(`refusing to capture "${proc.name}": not a plain program name`)
    const log = this.fpsLogger('test: ')
    const testMs = this.ctx.fpsHooks?.testMs ?? TEST_SECONDS * 1000
    log(`capture of ${proc.name} (PID ${pid}) for ${testMs / 1000} s`)
    const file = await this.preparePresentMon(log)
    if (this.fpsTest) throw new Error('an FPS test is already running')
    await this.endLegacySessions(log)
    const sessionName = this.newSessionName(TEST_SESSION_NAME)
    const args = presentMonCaptureArgs(sessionName)
    log(`starting ${path.basename(file)} ${args.join(' ')} (trace session ${sessionName})`)
    const child = this.spawnPresentMon(file, args)
    let spawned = false
    child.once('spawn', () => {
      spawned = true
    })
    const capture = new PresentMonCapture(child, {
      target: proc.name,
      targetPid: pid,
      tree: this.treeFor(proc),
      sink: { frames: () => undefined, stats: () => undefined, log, exit: () => undefined }
    })
    this.fpsTest = capture
    try {
      const ended = await Promise.race([capture.done, new Promise<null>((resolve) => setTimeout(() => resolve(null), testMs))])
      let result = ended
      if (ended === null) {
        capture.stop()
        result = await Promise.race([capture.done, new Promise<null>((resolve) => setTimeout(() => resolve(null), 3000))])
      }
      const endedEarly = ended !== null
      if (!endedEarly && capture.stats().rows === 0) await this.logSilentCapture(capture, pid, log)
      const stats = capture.stats()
      log(`finished: ${stats.rows} rows, ${stats.matchedRows} for the game, ${stats.bytes} bytes${endedEarly ? `, PresentMon ended by itself (exit code ${ended.code ?? 'none'})` : ''}`)
      return {
        exe: proc.name,
        targetPid: pid,
        seconds: testMs / 1000,
        spawned,
        startError: ended !== null && !spawned ? (ended.error ?? 'PresentMon could not be started') : null,
        endedEarly,
        exitCode: endedEarly ? ended.code : (result?.code ?? null),
        stderr: capture.recentStderr(),
        preamble: capture.recentPreamble(),
        stats,
        avgFps: capture.averageFps()
      }
    } finally {
      this.fpsTest = null
      // PresentMon was stopped with TerminateProcess, which cannot close its ETW session: end it here.
      await this.terminateSession(sessionName, log)
    }
  }

  /**
   * PresentMon has been running without printing a row. Records the facts that tell why, each
   * from its own source: the PresentMon process, the ETW trace sessions that mention PresentMon
   * or this app (`logman query -ets`, bounded), and other PresentMon programs that are running.
   * Never changes anything.
   */
  private async logSilentCapture(capture: PresentMonCapture, targetPid: number, log: (line: string) => void): Promise<void> {
    const p = capture.stats().process
    log(
      `helper: no output from PresentMon yet: ${p ? `process ${p.alive ? 'running' : 'exited'}${p.pid ? ` (PID ${p.pid})` : ''}, ${Math.round(p.ageMs / 1000)} s old` : 'process state unknown'}, ${capture.stats().bytes} bytes, CSV header ${capture.stats().headerSeen ? 'received' : 'not received'}; game PID ${targetPid}`
    )
    try {
      const out = await this.logman(['query', '-ets'])
      const lines = out.split(/\r?\n/).map((l) => l.trim()).filter((l) => l !== '')
      const sessions = lines.filter((l) => /\bRunning\s*$/i.test(l))
      const mine = lines.filter((l) => /presentmon|vizor|gamecontrolcenter/i.test(l))
      log(
        mine.length === 0
          ? `helper: ETW trace sessions (logman query -ets): ${sessions.length} running, none mentions PresentMon or Vizor`
          : `helper: ETW trace sessions (logman query -ets): ${sessions.length} running; mentioning PresentMon/Vizor: ${mine.slice(0, 8).map((l) => l.slice(0, 120)).join(' | ')}`
      )
    } catch (err) {
      log(`helper: could not list the ETW trace sessions: ${describeLogmanFailure(err)}`)
      // The full listing failed; asking for this app's own two sessions by name is a different question that logman may still answer.
      for (const name of [LIVE_SESSION_NAME, TEST_SESSION_NAME]) {
        try {
          await this.logman(['query', name, '-ets'])
          log(`helper: logman query ${name} -ets: the session exists`)
        } catch (named) {
          log(`helper: logman query ${name} -ets: ${describeLogmanFailure(named)}`)
        }
      }
    }
    try {
      const others = (await (this.ctx.fpsHooks?.listProcesses ?? listProcesses)()).filter((x) => /presentmon/i.test(x.name) && x.pid !== (p?.pid ?? -1))
      log(
        others.length === 0
          ? 'helper: no other PresentMon program is running'
          : `helper: other PresentMon programs running: ${others.slice(0, 8).map((x) => `${x.name} (PID ${x.pid})`).join(', ')}; they can hold the trace`
      )
    } catch (err) {
      log(`helper: could not list the running programs: ${(err as Error).message}`)
    }
  }

  /** Which presenting programs count as the game's children: those that descend from the watched program. */
  private treeFor(proc: { name: string; pid: number }): { match: (pid: number) => number | null } {
    const hooks = this.ctx.fpsHooks
    return new TreeMatcher({
      read: hooks?.processTree ?? snapshotProcesses,
      createdAt: hooks?.createdAt ?? processCreationTime,
      now: Date.now,
      isGameName: (name) => sameProgram(name, proc.name),
      knownPids: [proc.pid]
    })
  }

  private async logman(args: readonly string[]): Promise<string> {
    const hook = this.ctx.fpsHooks?.logman
    return hook ? hook(args) : (await runFile('logman.exe', args, LOGMAN_TIMEOUT_MS)).stdout
  }

  private spawnPresentMon(file: string, args: string[]): ChildProcess {
    const hook = this.ctx.fpsHooks?.spawn
    return hook ? hook(file, args) : spawn(file, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
  }

  /** Stops the live capture (a running test capture is left alone). */
  stopFps(): boolean {
    this.fpsGeneration++
    return this.stopFpsProcess()
  }

  /** Stops the live capture and a test capture: the app is going away. */
  async stopAllFps(): Promise<void> {
    this.stopFps()
    this.fpsTest?.stop()
    await Promise.all([...this.cleanups])
    // A test capture ends its own session in its finally block; any session still listed is ended here.
    const log = this.fpsLogger()
    await Promise.all([...this.sessions].map((n) => this.terminateSession(n, log)))
  }

  private stopFpsProcess(): boolean {
    if (!this.fps) return false
    const { capture, sessionName, log } = this.fps
    this.fps = null
    const stopped = capture.stop()
    // The stopped PresentMon cannot close its own ETW session: end it once PresentMon is gone (bounded wait).
    this.trackCleanup(
      (async () => {
        await Promise.race([capture.done, new Promise<void>((resolve) => setTimeout(resolve, CHILD_EXIT_WAIT_MS).unref())])
        await this.terminateSession(sessionName, log)
      })()
    )
    return stopped
  }
}
