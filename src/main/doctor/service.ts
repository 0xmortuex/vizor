/**
 * Ties the Doctor pieces to the app: one object the IPC handlers call.
 *
 * Reads only. The one thing it changes on this PC is a file the person chose in a save
 * dialog (diagnostics) and removing a staged restore (`restore-staged\`, see backup.ts).
 * Its own last result (doctor-last.json) is saved through `recordLast`.
 */
import fs from 'node:fs'
import path from 'node:path'
import type { DiagnosticsResult, DoctorReport } from '../../shared/doctor'
import type { FpsDiagState, FpsTestResult } from '../../shared/fps-diag'
import type { HelperStatus, HotkeyStatus } from '../../shared/types'
import type { LegacyReport } from '../../shared/zapret'
import { cancelStagedRestore, stagedRestoreExists } from './backup'
import { buildReport, probe, systemRows /* optimize */, type DataFileProbe, type DoctorSnapshot, type FpsCaptureFacts, type MicEngineFacts, type ZapretFacts } from './checks'
import { DATA_FILES, inspectDataFile } from './data-files'
import { buildDiagnostics, LOG_TAIL_LINES, tailLines, type DiagnosticsEnv } from './diagnostics'
import { createRedactor, type Redactor } from './redact'
import { t } from '../i18n'
import { gameReadyChecks, type GameReadyFacts } from '../extras/game-ready' // extras
// acgate: begin
import type { DoctorCheck } from '../../shared/doctor'
import type { DriverScanResult, GateGameRow } from '../../shared/acgate'
import { driverScanChecks, gameAntiCheatCheck } from '../acgate/doctor-rows'
// acgate: end
import { blackBoxCheck } from '../blackbox/doctor' // blackbox
import type { BlackBoxFacts } from '../../shared/blackbox' // blackbox

/** Everything the checks read from this PC. Each is called at most once per run and may reject. */
export interface DoctorReaders {
  status(): { helper: HelperStatus; hotkeys: HotkeyStatus }
  cableDevices(): Promise<string[]>
  micEngine(): Promise<MicEngineFacts>
  zapret(): Promise<ZapretFacts>
  legacy(): Promise<LegacyReport>
  fpsCapture(): Promise<FpsCaptureFacts>
  /** What the live FPS capture is doing and the capture log (in memory, no disk or process access). */
  fpsDiag(): FpsDiagState
  /** A 5-second capture of the running game through the helper; raises with the reason when it cannot run. */
  fpsTest(): Promise<FpsTestResult>
  powerPlan(): Promise<{ guid: string; name: string }>
  gameMode(): Promise<number | null>
  freeSpace(): Promise<{ drive: string; freeBytes: number; totalBytes: number }>
  // extras: begin (game-readiness rows; optional so a test without them still builds)
  gameReady?(): Promise<GameReadyFacts>
  /** File names of the games on the Games page. */
  gameExes?(): string[]
  // extras: end
  // acgate: begin (risky-driver scan and the per-game anti-cheat summary; optional so a test without them still builds)
  acDrivers?(): Promise<DriverScanResult>
  acGames?(): GateGameRow[]
  // acgate: end
  // devwatch: begin (audio device disconnects; optional so a test without it still builds)
  devwatch?(): DoctorCheck
  // devwatch: end
  micdoc?(): Promise<DoctorCheck> // micdoc: "Windows audio is broken for this mic" (optional so a test without it still builds)
  mouseCheck?(): DoctorCheck // mousecheck: the last mouse test (optional so a test without it still builds)
  /** mouseaccel: the row while Windows' mouse acceleration is on; null while it is off. May raise. */
  mouseAccel?(): DoctorCheck | null
  /** driververdict: the driver before/after row; null when no game got clearly slower or faster. */
  driverVerdict?(): DoctorCheck | null
  padCheck?(): DoctorCheck | null // mousecheck: the last controller test; null when the mouse row already reports an unreadable file
  /** temptrend: a part runs 8 °C or more hotter at high load than 3 months before; null otherwise. */
  tempTrend?(): DoctorCheck | null
  /** guard: Windows Security rows (real-time protection off, ransomware protection blocked a game); none when all is fine. May raise. */
  guard?(): Promise<DoctorCheck[]>
  // blackbox: begin (the PC Black Box row; optional so a test without it still builds)
  blackbox?(): BlackBoxFacts
  // blackbox: end
  /** The data folder row (src/main/data-location.ts); absent when VIZOR_DATA_DIR names the folder. */
  dataFolder?(): DoctorCheck // rename
  autoBackup?(): DoctorCheck // autobackup: the automatic backup row (optional so a test without it still builds)
  /** onedrive: game install or save folders inside OneDrive; null when nothing is read (safe mode). May raise. */
  oneDrive?(): Promise<DoctorCheck | null>
  /** driverswap: a row per sound or network driver change of the last 14 days; none otherwise. May raise. */
  driverSwaps?(): DoctorCheck[]
}

export interface DoctorServiceDeps {
  safeMode: boolean
  dataDir: string
  appVersion: string
  now: () => Date
  readers: DoctorReaders
  env: DiagnosticsEnv
  /** Names to mask in the diagnostics. */
  identity: { userName: string; homeDir: string; computerName: string | null }
  /** The app's and the elevated helper's logs, each as the file and the older rotated one (current first). */
  logFiles: string[]
  /** The restore points as report lines (unmasked; the redactor runs over them). */
  restoreLines?: () => string[] // restore
  /** PC Black Box lines for the diagnostics (counts and the latest kinds; unmasked, the redactor runs over them). */
  blackboxLines?: () => string[] // blackbox
  /** The Save dialog; null = cancelled. Raises in safe mode (see app.ts). */
  pickSavePath: (opts: { title: string; defaultName: string; filterName: string; extensions: string[] }) => Promise<string | null>
  /** Shows a file in its folder. Raises in safe mode. */
  showInFolder: (file: string) => void
  log: (line: string) => void
  /** Keeps the finished report's time and counts (doctor-last.json); optional so a test without it still builds. */
  recordLast?: (report: DoctorReport) => void
}

function dayStamp(d: Date): string {
  return d.toISOString().slice(0, 10)
}

export class DoctorService {
  private lastDiagnostics: string | null = null

  constructor(private readonly deps: DoctorServiceDeps) {}

  // ---- reading the data folder ---------------------------------------------------

  private readData(name: string): string | null {
    try {
      return fs.readFileSync(path.join(this.deps.dataDir, name), 'utf8')
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null
      throw err
    }
  }

  private currentTexts(): Map<string, string | null> {
    return new Map(DATA_FILES.map((f) => [f.name, this.readData(f.name)] as const))
  }

  // ---- the checks ----------------------------------------------------------------

  private async snapshot(): Promise<DoctorSnapshot> {
    const r = this.deps.readers
    const { helper, hotkeys } = r.status()
    const [cable, micEngine, zapret, legacy, fpsCapture, powerPlan, gameMode, freeSpace] = await Promise.all([
      probe(() => r.cableDevices()),
      probe(() => r.micEngine()),
      probe(() => r.zapret()),
      probe(() => r.legacy()),
      probe(() => r.fpsCapture()),
      probe(() => r.powerPlan()),
      probe(() => r.gameMode()),
      probe(() => r.freeSpace())
    ])
    const dataFiles: DataFileProbe[] = await Promise.all(
      DATA_FILES.map(async (spec) => ({
        name: spec.name,
        label: spec.label,
        required: spec.required,
        result: await probe(() => {
          const text = this.readData(spec.name)
          return text === null ? null : inspectDataFile(spec, text)
        })
      }))
    )
    return { appVersion: this.deps.appVersion, safeMode: this.deps.safeMode, helper, hotkeys, cable, micEngine, zapret, legacy, fpsCapture, dataFiles, powerPlan, gameMode, freeSpace }
  }

  // optimize: begin
  /** Only the power plan, Game Mode and disk space rows (what "Optimize my PC" links to). Reads only. */
  async systemChecks(): Promise<DoctorCheck[]> {
    const r = this.deps.readers
    const [powerPlan, gameMode, freeSpace] = await Promise.all([probe(() => r.powerPlan()), probe(() => r.gameMode()), probe(() => r.freeSpace())])
    return systemRows({ powerPlan, gameMode, freeSpace })
  }
  // optimize: end

  async run(): Promise<DoctorReport> {
    const now = this.deps.now()
    const report = buildReport(await this.snapshot(), now)
    // extras: begin (read-only game-readiness rows)
    const r = this.deps.readers
    if (r.gameReady) {
      const gameReady = r.gameReady.bind(r)
      const facts = await probe(() => gameReady())
      const rows = gameReadyChecks({ facts, gameExes: r.gameExes?.() ?? [], now })
      report.checks.push(...rows)
      for (const c of rows) report.counts[c.status] += 1
    }
    // extras: end
    // acgate: begin (anti-cheat rows in the same "Game readiness" group; read-only)
    if (r.acDrivers) {
      const scan = r.acDrivers.bind(r)
      const probed = await probe(() => scan())
      const rows: DoctorCheck[] = probed.ok
        ? driverScanChecks(probed.value, r.acGames?.() ?? []) // uxfix: the games decide whether the block list matters
        : [
            {
              id: 'acgate-drivers',
              group: 'game-ready',
              title: t('doctor.service.driverScanTitle'),
              status: 'warn',
              detail: t('doctor.checks.unreadable', { error: probed.error }),
              todo: t('doctor.service.driverScanTodo')
            }
          ]
      if (r.acGames) rows.push(gameAntiCheatCheck(r.acGames()))
      report.checks.push(...rows)
      for (const c of rows) report.counts[c.status] += 1
    }
    // acgate: end
    // devwatch: begin (read-only: counts from the Windows device log)
    if (r.devwatch) {
      const d = r.devwatch()
      report.checks.push(d)
      report.counts[d.status] += 1
    }
    // devwatch: end
    // micdoc: begin (reads the mic's Windows endpoint only after a mic failed)
    if (r.micdoc) {
      const read = r.micdoc.bind(r)
      const probed = await probe(() => read())
      const row: DoctorCheck = probed.ok
        ? probed.value
        : { id: 'micdoc', group: 'audio', title: t('micdoc.doctor.title'), status: 'warn', detail: t('doctor.checks.unreadable', { error: probed.error }), todo: t('micdoc.doctor.unreadableTodo') }
      report.checks.push(row)
      report.counts[row.status] += 1
    }
    // micdoc: end
    // mousecheck: begin (reads mouse-check.json only)
    if (r.mouseCheck) {
      const m = r.mouseCheck()
      report.checks.push(m)
      report.counts[m.status] += 1
    }
    const p = r.padCheck?.() ?? null
    if (p) {
      report.checks.push(p)
      report.counts[p.status] += 1
    }
    // mousecheck: end
    // mouseaccel: begin (reads the pointer setting; a row only while acceleration is on)
    if (r.mouseAccel) {
      const read = r.mouseAccel.bind(r)
      const probed = await probe(() => read())
      const row: DoctorCheck | null = probed.ok
        ? probed.value
        : { id: 'mouse-accel', group: 'system', title: t('mousecheck.accel.title'), status: 'warn', detail: t('doctor.checks.unreadable', { error: probed.error }), todo: null }
      if (row) {
        report.checks.push(row)
        report.counts[row.status] += 1
      }
    }
    // mouseaccel: end
    // driververdict: begin (reads the session history only)
    const dv = r.driverVerdict?.() ?? null
    if (dv) {
      report.checks.push(dv)
      report.counts[dv.status] += 1
    }
    // driververdict: end
    // temptrend: begin (reads temp-trend.json only)
    const tt = r.tempTrend?.() ?? null
    if (tt) {
      report.checks.push(tt)
      report.counts[tt.status] += 1
    }
    // temptrend: end
    // guard: begin (one PowerShell read of Windows Security; rows only when something is off)
    if (r.guard) {
      const read = r.guard.bind(r)
      const probed = await probe(() => read())
      const rows: DoctorCheck[] = probed.ok
        ? probed.value
        : [{ id: 'guard-rtp', group: 'system', title: t('doctor.guard.rtpUnreadTitle'), status: 'warn', detail: t('doctor.checks.unreadable', { error: probed.error }), todo: t('doctor.guard.rtpTodo') }]
      report.checks.push(...rows)
      for (const c of rows) report.counts[c.status] += 1
    }
    // guard: end
    // blackbox: begin (read-only)
    if (r.blackbox) {
      const b = blackBoxCheck(r.blackbox())
      report.checks.push(b)
      report.counts[b.status] += 1
    }
    // blackbox: end
    // rename: begin (where the data lives and whether the copy from the old folder worked)
    if (r.dataFolder) {
      const d = r.dataFolder()
      report.checks.push(d)
      report.counts[d.status] += 1
    }
    // rename: end
    // autobackup: begin (reads auto-backup.json and lists the backup folder)
    if (r.autoBackup) {
      const a = r.autoBackup()
      report.checks.push(a)
      report.counts[a.status] += 1
    }
    // autobackup: end
    // onedrive: begin (the game and save folders, the OneDrive folders in the environment, and the process list)
    if (r.oneDrive) {
      const read = r.oneDrive.bind(r)
      const probed = await probe(() => read())
      const row: DoctorCheck | null = probed.ok
        ? probed.value
        : { id: 'onedrive', group: 'system', title: t('doctor.onedrive.titleOk'), status: 'warn', detail: t('doctor.checks.unreadable', { error: probed.error }), todo: null }
      if (row) {
        report.checks.push(row)
        report.counts[row.status] += 1
      }
    }
    // onedrive: end
    // driverswap: begin (reads driver-swap.json only)
    if (r.driverSwaps) {
      const read = r.driverSwaps.bind(r)
      const probed = await probe(() => read())
      const rows: DoctorCheck[] = probed.ok
        ? probed.value
        : [{ id: 'driverswap', group: 'system', title: t('doctor.driverswap.titleUnread'), status: 'warn', detail: t('doctor.checks.unreadable', { error: probed.error }), todo: null }]
      report.checks.push(...rows)
      for (const c of rows) report.counts[c.status] += 1
    }
    // driverswap: end
    const done = { ...report, restoreStaged: stagedRestoreExists(this.deps.dataDir) }
    this.deps.recordLast?.(done)
    return done
  }

  // ---- FPS capture -----------------------------------------------------------------

  fpsDiag(): FpsDiagState {
    return this.deps.readers.fpsDiag()
  }

  /** The state now and the capture log, as lines for the diagnostics report (masked with the rest of it). */
  private captureSection(): string[] {
    const s = this.deps.readers.fpsDiag()
    const lines = [t('doctor.report.now', { text: s.diagnosis.headline }), ...s.diagnosis.details.map((d) => `  ${d}`)]
    if (s.diagnosis.todo) lines.push(`  ${t('doctor.report.toDo', { text: s.diagnosis.todo })}`)
    if (s.overlayWindow) lines.push(`  ${s.overlayWindow.summary}`)
    if (s.overlayWindow?.exclusiveNotice) lines.push(`  ${s.overlayWindow.exclusiveNotice}`)
    return [...lines, ...(s.log.length === 0 ? [t('doctor.report.noCapture')] : s.log)]
  }

  async fpsTest(): Promise<FpsTestResult> {
    const result = await this.deps.readers.fpsTest()
    this.deps.log(`doctor: FPS test: ${result.verdict} (${result.rows} rows, ${result.frames} frames for ${result.exe})`)
    return result
  }

  // ---- backup ----------------------------------------------------------------------
  // Backing up and restoring is src/main/settings-backup (the Settings and Doctor pages share it); a
  // restore it stages is applied at the next start by backup.ts and can be cancelled here.

  /** Remove a staged restore that has not been applied yet. */
  cancelRestore(): void {
    cancelStagedRestore(this.deps.dataDir)
    this.deps.log('doctor: staged restore cancelled')
  }

  // ---- diagnostics -------------------------------------------------------------------

  private readLogTail(): { lines: string[]; source: string } {
    const lines: string[] = []
    const current = this.deps.logFiles[0]
    for (const file of this.deps.logFiles) {
      let text: string
      try {
        text = fs.readFileSync(file, 'utf8')
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') continue
        throw err
      }
      lines.push(...tailLines(text, LOG_TAIL_LINES))
    }
    // Every line starts with its ISO time, so sorting puts the two logs' lines in order (stable for equal times).
    lines.sort((a, b) => a.slice(0, 24).localeCompare(b.slice(0, 24)))
    return { lines: lines.slice(-LOG_TAIL_LINES), source: current ? path.basename(current) : 'log' }
  }

  /** Write a masked text report to a file the person chooses. Null when the dialog is cancelled. Never uploads. */
  async writeDiagnostics(): Promise<DiagnosticsResult | null> {
    const now = this.deps.now()
    const report = await this.run()
    const log = this.readLogTail()
    const redact: Redactor = createRedactor({ ...this.deps.identity, forPublic: true })
    const text = buildDiagnostics({
      report,
      env: this.deps.env,
      log: { lines: log.lines, lineLimit: LOG_TAIL_LINES, source: log.source },
      captureLog: this.captureSection(),
      ...(this.deps.restoreLines ? { restoreLog: this.deps.restoreLines() } : {}), // restore
      ...(this.deps.blackboxLines ? { blackboxLog: this.deps.blackboxLines() } : {}), // blackbox
      now,
      redact
    })
    const target = await this.deps.pickSavePath({
      title: t('doctor.service.saveDiagTitle'),
      defaultName: `vizor-diagnostics-${dayStamp(now)}.txt`,
      filterName: t('doctor.service.textFilter'),
      extensions: ['txt']
    })
    if (target === null) return null
    fs.writeFileSync(target, text, 'utf8')
    this.lastDiagnostics = target
    this.deps.log('doctor: diagnostics report written')
    return { path: target, lines: text.split(/\r?\n/).length, masked: [...redact.used] }
  }

  showDiagnostics(): void {
    // Windows does nothing, silently, for a file that is not there.
    if (this.lastDiagnostics === null || !fs.existsSync(this.lastDiagnostics)) throw new Error(t('doctor.service.reportGone'))
    this.deps.showInFolder(this.lastDiagnostics)
  }

  // restore: begin
  /** Write just the restore points as a masked text report to a file the person chooses. Null when cancelled. */
  async writeRestoreReport(): Promise<DiagnosticsResult | null> {
    if (!this.deps.restoreLines) throw new Error(t('doctor.service.noHistory'))
    const now = this.deps.now()
    const redact: Redactor = createRedactor(this.deps.identity)
    const head = [
      t('doctor.report.historyTitle', { app: this.deps.env.appName }),
      t('doctor.report.made', { at: now.toISOString() }),
      t('doctor.report.historyPrivacy'),
      ''
    ]
    const body = redact(this.deps.restoreLines().join('\r\n'))
    const text = `${head.join('\r\n')}\r\n${body}\r\n`
    const target = await this.deps.pickSavePath({
      title: t('doctor.service.saveHistoryTitle'),
      defaultName: `vizor-history-${dayStamp(now)}.txt`,
      filterName: t('doctor.service.textFilter'),
      extensions: ['txt']
    })
    if (target === null) return null
    fs.writeFileSync(target, text, 'utf8')
    this.deps.log('doctor: change history written')
    return { path: target, lines: text.split(/\r?\n/).length, masked: [...redact.used] }
  }
  // restore: end
}
