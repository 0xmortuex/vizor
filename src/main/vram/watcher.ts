/**
 * vram: watches dedicated graphics memory while a game runs. One reading every few seconds (the app ticks
 * it), one reader for all games, started with the first running game and stopped with the last. Each
 * game's tally is handed to its session record when the session ends (SessionsService.vramFor).
 *
 * The real reader: typeperf streaming "\GPU Adapter Memory(*)\Dedicated Usage" (CounterStream, the same
 * long-lived process the overlay uses) and the card's dedicated memory size, read once per start from
 * the display adapters' registry keys. Safe mode reads nothing (VIZOR_VRAM_FIXTURE=1 feeds made-up readings).
 *
 * leak: the same reader also samples each game's own memory for the leak watch (shared/leak.ts): its dedicated
 * graphics memory ("\GPU Process Memory(*)\Dedicated Usage", in the same typeperf) and its private bytes
 * (the `privateBytes` dep). Each game's samples are handed to its session record too (leakFor).
 */
import { CounterStream, STALE_MS, type SpawnFn } from '../overlay/counters'
import { ExecError, runFile } from '../exec'
import { regValue } from '../drift/os-info'
import { t } from '../i18n'
import { VramTally, type FramePart, type VramNote, type VramReading } from '../../shared/vram'
import { LeakTally, type LeakNote } from '../../shared/leak' // leak

export const DEDICATED_USAGE_EN = '\\GPU Adapter Memory(*)\\Dedicated Usage'
/** leak: one instance per process and adapter, "pid_1234_luid_0x..._0x..._phys_0". */
export const PROCESS_DEDICATED_EN = '\\GPU Process Memory(*)\\Dedicated Usage'
/** Seconds between two readings. */
export const VRAM_INTERVAL_SEC = 5
/** A run whose game vanished but whose session never took it is dropped after this long. */
const ORPHAN_MS = 60_000

export interface VramSource {
  /** Start reading. Problems go to the watcher's `report`. */
  start(): void
  stop(): void
  /** The latest reading, or null while there is none. */
  read(): VramReading | null
  /** leak: the dedicated graphics memory these processes use together (bytes), or null while there is no reading for any. */
  processUsed(pids: readonly number[]): number | null
}

export interface VramWatcherDeps {
  now: () => number
  running: () => { gameId: string; exe: string; pids: number[] }[]
  source: VramSource
  /** leak: the private bytes of these processes together. Raises when none could be read. */
  privateBytes: (pids: readonly number[]) => number
  /** leak: a read that failed (said once per game run). */
  report: (message: string) => void
  /** The game's frame totals so far (FrameCollector.frameTotals), null without frame capture. */
  frames: (exe: string) => FramePart | null
  /** The live bar's chip: the reading while memory has been full for 30 s, else null. Sent when it changes. */
  onLive: (live: VramReading | null) => void
}

export class VramWatcher {
  private readonly runs = new Map<string, { tally: VramTally; seenAt: number }>()
  private readonly leaks = new Map<string, { tally: LeakTally; seenAt: number; ramFailed: boolean }>() // leak
  private started = false
  private lastLive = 'null'

  constructor(private readonly d: VramWatcherDeps) {}

  tick(): void {
    const now = this.d.now()
    const games = this.d.running()
    if (games.length > 0 && !this.started) {
      this.d.source.start()
      this.started = true
    } else if (games.length === 0 && this.started) {
      this.d.source.stop()
      this.started = false
    }
    const reading = games.length > 0 ? this.d.source.read() : null
    let live: VramReading | null = null
    for (const g of games) {
      let run = this.runs.get(g.gameId)
      if (!run) {
        run = { tally: new VramTally(), seenAt: now }
        this.runs.set(g.gameId, run)
      }
      run.seenAt = now
      const frames = this.d.frames(g.exe)
      run.tally.push(now, reading, frames)
      live ??= run.tally.live(now)
      // leak: begin
      let leak = this.leaks.get(g.gameId)
      if (!leak) {
        leak = { tally: new LeakTally(), seenAt: now, ramFailed: false }
        this.leaks.set(g.gameId, leak)
      }
      leak.seenAt = now
      if (leak.tally.due(now)) leak.tally.push(now, this.ram(leak, g.pids), this.d.source.processUsed(g.pids), frames)
      // leak: end
    }
    for (const [id, run] of this.runs) if (now - run.seenAt > ORPHAN_MS) this.runs.delete(id)
    for (const [id, run] of this.leaks) if (now - run.seenAt > ORPHAN_MS) this.leaks.delete(id) // leak
    const key = JSON.stringify(live)
    if (key !== this.lastLive) {
      this.lastLive = key
      this.d.onLive(live)
    }
  }

  /** leak: the game's private bytes, null (and said once per run) when they cannot be read. */
  private ram(run: { ramFailed: boolean }, pids: readonly number[]): number | null {
    try {
      return this.d.privateBytes(pids)
    } catch (err) {
      if (!run.ramFailed) this.d.report(t('sessions.leak.err.ram', { detail: err instanceof Error ? err.message : String(err) }))
      run.ramFailed = true
      return null
    }
  }

  /** The app is quitting: the reader ends. */
  stop(): void {
    if (this.started) this.d.source.stop()
    this.started = false
  }

  /** The note of a game's run (null when memory was not full long enough). The run is forgotten. */
  noteFor(gameId: string): VramNote | null {
    const run = this.runs.get(gameId)
    this.runs.delete(gameId)
    return run ? run.tally.note() : null
  }

  /** leak: the leak note of a game's run (null when its memory did not climb steadily). The run is forgotten. */
  leakFor(gameId: string): LeakNote | null {
    const run = this.leaks.get(gameId)
    this.leaks.delete(gameId)
    return run ? run.tally.note() : null
  }
}

// ---- the real reader -----------------------------------------------------------------

const ADAPTERS_KEY = 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}'
const MEMORY_VALUE = 'HardwareInformation.qwMemorySize'

/**
 * The largest dedicated memory size of the display adapters (bytes). Each adapter subkey (0000, 0001 ...) is
 * read on its own: the class key has subkeys a normal user may not read. Raises when no adapter reports one.
 */
export async function readDedicatedTotal(run: typeof runFile = runFile): Promise<number> {
  const list = await run('reg.exe', ['query', ADAPTERS_KEY], 10000)
  const subkeys = list.stdout.split(/\r?\n/).map((l) => l.trim()).filter((l) => /\\\d{4}$/.test(l))
  let best = 0
  for (const key of subkeys) {
    // An adapter without the value (Microsoft Basic Display) makes reg.exe exit 1.
    const out = await run('reg.exe', ['query', key, '/v', MEMORY_VALUE], 10000).then(
      (r) => regValue(r.stdout, MEMORY_VALUE),
      (err: unknown) => {
        if (err instanceof ExecError && err.exitCode === 1) return null
        throw err
      }
    )
    const n = out !== null && /^0x[0-9a-f]+$/i.test(out) ? Number(BigInt(out)) : NaN
    if (Number.isFinite(n) && n > best) best = n
  }
  if (best <= 0) throw new Error(t('sessions.vram.err.noSize'))
  return best
}

export interface RealVramDeps {
  localPath: (english: string) => string
  now: () => number
  report: (message: string) => void
  readTotal?: () => Promise<number>
  spawnFn?: SpawnFn
}

/** leak: typeperf expands `(*)` once when it starts; a game that had not used the GPU yet then has no column, so the stream is restarted at most this often until it has one. */
const PROCESS_REFRESH_MS = 60_000
const PID_RE = /\(pid_(\d+)_/

/**
 * Used = the busiest adapter's dedicated use (the game's card; an integrated GPU uses little dedicated memory).
 * shortcut: compared with the largest card's size, not that adapter's own; on a PC with two large cards in use, map the adapter LUID to its registry key.
 */
export class RealVramSource implements VramSource {
  private stream: CounterStream | null = null
  private total: number | null = null
  private last: { at: number; used: number } | null = null
  // leak: begin
  private paths: string[] = []
  private startedAt = 0
  private perPid: { at: number; used: Map<number, number> } | null = null
  // leak: end

  constructor(private readonly d: RealVramDeps) {}

  start(): void {
    if (this.stream) return
    let local: string
    try {
      local = this.d.localPath(DEDICATED_USAGE_EN)
    } catch (err) {
      this.d.report(t('sessions.vram.err.counter', { detail: (err as Error).message }))
      return
    }
    // leak: begin (without this counter the leak watch judges RAM only; said once per start)
    const paths = [local]
    try {
      paths.push(this.d.localPath(PROCESS_DEDICATED_EN))
    } catch (err) {
      this.d.report(t('sessions.leak.err.counter', { detail: (err as Error).message }))
    }
    this.paths = paths
    // leak: end
    const readTotal = this.d.readTotal ?? (() => readDedicatedTotal())
    if (this.total === null) {
      void readTotal().then(
        (n) => {
          this.total = n
        },
        (err: unknown) => this.d.report(t('sessions.vram.err.size', { detail: err instanceof Error ? err.message : String(err) }))
      )
    }
    this.spawn()
  }

  private spawn(): void {
    this.startedAt = this.d.now()
    this.stream = new CounterStream(
      {
        onValues: (values, paths) => {
          let used: number | null = null
          const perPid = new Map<number, number>() // leak
          for (let i = 0; i < values.length; i++) {
            const v = values[i]
            if (v === null || v === undefined) continue
            const pid = PID_RE.exec(paths[i] ?? '')?.[1]
            if (pid !== undefined) perPid.set(Number(pid), (perPid.get(Number(pid)) ?? 0) + v) // leak: one column per adapter
            else if (used === null || v > used) used = v
          }
          const at = this.d.now()
          if (used !== null) this.last = { at, used }
          this.perPid = { at, used: perPid } // leak
        },
        onProblem: (m) => this.d.report(t('sessions.vram.err.counter', { detail: m }))
      },
      this.d.spawnFn
    )
    this.stream.start(this.paths, VRAM_INTERVAL_SEC)
  }

  stop(): void {
    this.stream?.stop()
    this.stream = null
    this.last = null
    this.perPid = null // leak
  }

  read(): VramReading | null {
    if (this.total === null || !this.last || this.d.now() - this.last.at > STALE_MS + VRAM_INTERVAL_SEC * 1000) return null
    return { usedBytes: this.last.used, totalBytes: this.total }
  }

  // leak: begin
  processUsed(pids: readonly number[]): number | null {
    if (!this.stream?.running || this.paths.length < 2) return null
    const fresh = this.perPid && this.d.now() - this.perPid.at <= STALE_MS + VRAM_INTERVAL_SEC * 1000 ? this.perPid.used : null
    const seen = fresh ? pids.filter((p) => fresh.has(p)) : []
    if (fresh && seen.length === 0 && this.d.now() - this.startedAt >= PROCESS_REFRESH_MS) {
      // Restart to pick up the game's column; the adapter reading is kept meanwhile (within its stale limit).
      this.stream.stop()
      this.spawn()
    }
    return fresh && seen.length > 0 ? seen.reduce((sum, p) => sum + (fresh.get(p) as number), 0) : null
  }
  // leak: end
}

/** Safe-mode demo only (VIZOR_VRAM_FIXTURE=1): an 8 GB card, full (7.9 GB) for one minute out of every two. */
export class FixtureVramSource implements VramSource {
  private n = 0
  start(): void {
    this.n = 0
  }
  stop(): void {}
  read(): VramReading | null {
    const gb = 2 ** 30
    return { usedBytes: (this.n++ % 24 < 12 ? 7.9 : 5.2) * gb, totalBytes: 8 * gb }
  }
  /** leak: the game's own graphics memory, a steady 3 GB. */
  processUsed(): number | null {
    return 3 * 2 ** 30
  }
}

/** leak: safe-mode demo only (VIZOR_VRAM_FIXTURE=1): the game's RAM climbs 1.8 GB an hour from 3 GB. */
export function fixturePrivateBytes(now: () => number): (pids: readonly number[]) => number {
  const start = now()
  return () => (3 + ((now() - start) / 3_600_000) * 1.8) * 2 ** 30
}
