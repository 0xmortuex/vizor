/**
 * vram: watches dedicated graphics memory while a game runs. One reading every few seconds (the app ticks
 * it), one reader for all games, started with the first running game and stopped with the last. Each
 * game's tally is handed to its session record when the session ends (SessionsService.vramFor).
 *
 * The real reader: typeperf streaming "\GPU Adapter Memory(*)\Dedicated Usage" (CounterStream, the same
 * long-lived process the overlay uses) and the card's dedicated memory size, read once per start from
 * the display adapters' registry keys. Safe mode reads nothing (VIZOR_VRAM_FIXTURE=1 feeds made-up readings).
 */
import { CounterStream, STALE_MS, type SpawnFn } from '../overlay/counters'
import { ExecError, runFile } from '../exec'
import { regValue } from '../drift/os-info'
import { t } from '../i18n'
import { VramTally, type FramePart, type VramNote, type VramReading } from '../../shared/vram'

export const DEDICATED_USAGE_EN = '\\GPU Adapter Memory(*)\\Dedicated Usage'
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
}

export interface VramWatcherDeps {
  now: () => number
  running: () => { gameId: string; exe: string }[]
  source: VramSource
  /** The game's frame totals so far (FrameCollector.frameTotals), null without frame capture. */
  frames: (exe: string) => FramePart | null
  /** The live bar's chip: the reading while memory has been full for 30 s, else null. Sent when it changes. */
  onLive: (live: VramReading | null) => void
}

export class VramWatcher {
  private readonly runs = new Map<string, { tally: VramTally; seenAt: number }>()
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
      run.tally.push(now, reading, this.d.frames(g.exe))
      live ??= run.tally.live(now)
    }
    for (const [id, run] of this.runs) if (now - run.seenAt > ORPHAN_MS) this.runs.delete(id)
    const key = JSON.stringify(live)
    if (key !== this.lastLive) {
      this.lastLive = key
      this.d.onLive(live)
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

/**
 * Used = the busiest adapter's dedicated use (the game's card; an integrated GPU uses little dedicated memory).
 * shortcut: compared with the largest card's size, not that adapter's own; on a PC with two large cards in use, map the adapter LUID to its registry key.
 */
export class RealVramSource implements VramSource {
  private stream: CounterStream | null = null
  private total: number | null = null
  private last: { at: number; used: number } | null = null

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
    const readTotal = this.d.readTotal ?? (() => readDedicatedTotal())
    if (this.total === null) {
      void readTotal().then(
        (n) => {
          this.total = n
        },
        (err: unknown) => this.d.report(t('sessions.vram.err.size', { detail: err instanceof Error ? err.message : String(err) }))
      )
    }
    this.stream = new CounterStream(
      {
        onValues: (values) => {
          let used: number | null = null
          for (const v of values) if (v !== null && (used === null || v > used)) used = v
          if (used !== null) this.last = { at: this.d.now(), used }
        },
        onProblem: (m) => this.d.report(t('sessions.vram.err.counter', { detail: m }))
      },
      this.d.spawnFn
    )
    this.stream.start([local], VRAM_INTERVAL_SEC)
  }

  stop(): void {
    this.stream?.stop()
    this.stream = null
    this.last = null
  }

  read(): VramReading | null {
    if (this.total === null || !this.last || this.d.now() - this.last.at > STALE_MS + VRAM_INTERVAL_SEC * 1000) return null
    return { usedBytes: this.last.used, totalBytes: this.total }
  }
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
}
