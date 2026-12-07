/**
 * schedab A/B test as the app sees it: while the game keeps running it switches Win32PrioritySeparation between
 * preset A and preset B in the parts of AB_PLAN (the Boost Quick test's plan), measures each part with the Quick
 * test's part accumulator (steady 10 s blocks, frame-time 1% low), and at the end says in one sentence which one
 * was smoother, or that there was no real difference.
 *
 * At the end (finished, stopped, game closed, readings gone, app quitting) the value goes back to what it was
 * before the test. Then the person keeps one of the two: "Keep A" / "Keep B" applies it, the other is undone.
 * Every change goes through SchedService (journal first, admin helper, exact original kept); this class never
 * touches the registry itself. Nothing is stored on disk: a result lives until the app ends or the next test.
 */
import { presetState, sameBehaviour, sameSched, type AbArm, type AbProgress, type AbResult, type AbSnapshot, type SchedPresetId, type SchedState } from '../../shared/schedab'
import { NO_FPS_END_SECONDS, PartAccumulator, partPhase, type PartResult } from '../boost2/quick-logic'
import { readingFromMetrics, type MetricsLike } from '../boost2/service'
import { t } from '../i18n'
import { AB_PLAN, abProgressOf, abSentence, abVerdict, quickArmOf } from './ab-logic'

/** The part of SchedService the test uses. */
export interface AbSched {
  read(): Promise<SchedState>
  original(): Promise<SchedState>
  switchTo(target: SchedState, preset: SchedPresetId): Promise<void>
}

export interface AbDeps {
  sched: AbSched
  games: () => { id: string; name: string }[]
  runningPids: (gameId: string) => number[]
  /** Another test that changes the PC is measuring this game (the Boost Quick test, Auto-tune, a compare run): its reason, or null. */
  otherTest: (gameId: string) => string | null
  changed: () => void
  reportError: (message: string) => void
  every?: (ms: number, fn: () => void) => () => void
  now?: () => Date
}

const FPS_FRESH_MS = 3000

type EndKind = 'stopped' | 'gameExit' | 'noFps' | 'shutdown'

interface RunningTest {
  gameId: string
  gameName: string
  a: SchedPresetId
  b: SchedPresetId
  states: Record<AbArm, SchedState>
  /** The value before the test: it is put back at the end. */
  before: SchedState
  part: number
  partStartMs: number
  switching: boolean
  acc: PartAccumulator | null
  parts: PartResult[]
}

const msg = (err: unknown): string => (err instanceof Error ? err.message : String(err))
const presetName = (id: SchedPresetId): string => t(`schedab.preset.${id}.name`)

export class SchedAbService {
  private run: RunningTest | null = null
  private readonly finished = new Map<string, { result: AbResult; states: Record<AbArm, SchedState> }>()
  private lastFpsMs = Number.NEGATIVE_INFINITY
  private stopTimer: (() => void) | null = null
  private chain: Promise<unknown> = Promise.resolve()
  private tickQueued = false

  constructor(private readonly d: AbDeps) {}

  private nowMs(): number {
    return (this.d.now ?? (() => new Date()))().getTime()
  }

  private game(gameId: string): { id: string; name: string } {
    const g = this.d.games().find((x) => x.id === gameId)
    if (!g) throw new Error(`game "${gameId}" does not exist`)
    return g
  }

  private running(gameId: string): boolean {
    return this.d.runningPids(gameId).length > 0
  }

  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const p = this.chain.then(fn)
    this.chain = p.then(
      () => undefined,
      () => undefined
    )
    return p
  }

  /** While a test runs, the page's presets and Undo are refused with this reason (SchedService's guard). */
  guardReason(): string | null {
    return this.run ? t('schedab.err.abRunning', { game: this.run.gameName }) : null
  }

  // ---- what the page sees -----------------------------------------------------------------------------

  private blockedReason(gameId: string): string | null {
    const game = this.game(gameId)
    if (this.run) return this.run.gameId === gameId ? t('schedab.ab.why.running') : t('schedab.ab.why.otherGame', { game: this.run.gameName })
    if (!this.running(gameId)) return t('schedab.ab.why.notRunning', { game: game.name })
    const other = this.d.otherTest(gameId)
    if (other) return other
    if (this.nowMs() - this.lastFpsMs > FPS_FRESH_MS) return t('schedab.ab.why.noFps')
    return null
  }

  snapshot(gameId: string): AbSnapshot {
    const blocked = this.blockedReason(gameId)
    const r = this.run
    let progress: AbProgress | null = null
    if (r && r.gameId === gameId) {
      const blocks = r.parts.reduce((s, p) => s + p.blocks, 0) + (r.acc?.blocks ?? 0)
      progress = abProgressOf(r.part, r.switching ? 0 : (this.nowMs() - r.partStartMs) / 1000, r.switching, blocks)
    }
    return {
      gameId,
      canStart: blocked === null,
      blocked,
      progress,
      running: r && r.gameId === gameId ? { a: r.a, b: r.b } : null,
      result: this.finished.get(gameId)?.result ?? null
    }
  }

  // ---- readings -----------------------------------------------------------------------------------------

  /** Called once per metrics tick (the same readings the overlay shows). */
  onMetrics(m: MetricsLike): void {
    const reading = readingFromMetrics(m)
    const now = this.nowMs()
    if (reading.fpsAvg !== null) this.lastFpsMs = now
    const r = this.run
    if (!r || r.switching || !r.acc || !this.running(r.gameId)) return
    r.acc.push(now, reading, m.frametimesMs)
  }

  // ---- start / stop -------------------------------------------------------------------------------------

  start(gameId: string, a: SchedPresetId, b: SchedPresetId): Promise<void> {
    return this.serial(async () => {
      const game = this.game(gameId)
      const why = this.blockedReason(gameId)
      if (why) throw new Error(why)
      if (a === b) throw new Error(t('schedab.ab.err.samePreset'))
      const original = await this.d.sched.original()
      const states = { a: presetState(a, original), b: presetState(b, original) }
      if (sameSched(states.a, states.b)) throw new Error(t('schedab.ab.err.sameValue'))
      const before = await this.d.sched.read()
      if (before.kind === 'other') throw new Error(t('schedab.err.otherType'))
      const r: RunningTest = { gameId, gameName: game.name, a, b, states, before, part: 0, partStartMs: this.nowMs(), switching: true, acc: null, parts: [] }
      this.finished.delete(gameId)
      this.run = r
      if (this.d.every) {
        this.stopTimer = this.d.every(1000, () => {
          this.tick().catch((err: unknown) => this.d.reportError(t('schedab.ab.err.tick', { error: msg(err) })))
        })
      }
      this.d.changed()
      await this.enterPart(r, 0)
    })
  }

  stop(gameId: string): Promise<void> {
    return this.serial(async () => {
      const r = this.run
      if (!r || r.gameId !== gameId) throw new Error(t('schedab.ab.err.notRunning'))
      await this.endWith(r, 'stopped')
    })
  }

  /** Once a second while a test runs (the timer; the tests call it directly). */
  tick(): Promise<void> {
    if (this.tickQueued || !this.run) return Promise.resolve()
    this.tickQueued = true
    return this.serial(async () => {
      this.tickQueued = false
      const r = this.run
      if (!r || r.switching) return
      await this.step(r)
    })
  }

  private async step(r: RunningTest): Promise<void> {
    if (!this.running(r.gameId)) return this.endWith(r, 'gameExit')
    const now = this.nowMs()
    if (now - this.lastFpsMs > NO_FPS_END_SECONDS * 1000) return this.endWith(r, 'noFps')
    const phase = partPhase((now - r.partStartMs) / 1000)
    if (phase === 'measuring' && !r.acc) {
      r.acc = new PartAccumulator(quickArmOf(AB_PLAN[r.part] as AbArm), now)
      this.d.changed()
      return
    }
    if (phase !== 'done') return
    const arm = AB_PLAN[r.part] as AbArm
    r.parts.push(r.acc ? r.acc.result() : { arm: quickArmOf(arm), blocks: 0, avgFps: null, low1: null, rejected: { warmup: 0, idle: 0, stall: 0, capped: 0, gap: 0 } })
    r.acc = null
    if (r.part + 1 < AB_PLAN.length) await this.enterPart(r, r.part + 1)
    else await this.complete(r)
    this.d.changed()
  }

  private async enterPart(r: RunningTest, part: number): Promise<void> {
    r.part = part
    r.switching = true
    r.acc = null
    const arm = AB_PLAN[part] as AbArm
    try {
      await this.d.sched.switchTo(r.states[arm], arm === 'a' ? r.a : r.b)
    } catch (err) {
      if (this.run === r) await this.endWith(r, 'failed', t('schedab.ab.end.switchFailed', { name: presetName(arm === 'a' ? r.a : r.b), error: msg(err) }))
      return
    }
    if (this.run !== r) return
    r.partStartMs = this.nowMs()
    r.switching = false
    this.d.changed()
  }

  // ---- the end ------------------------------------------------------------------------------------------

  private clearRun(): void {
    this.run = null
    this.stopTimer?.()
    this.stopTimer = null
  }

  /** The value as it was before the test; a failure is returned in plain words (and reported). */
  private async putBack(r: RunningTest): Promise<string[]> {
    try {
      const now = await this.d.sched.read()
      if (!sameSched(now, r.before)) {
        const original = await this.d.sched.original()
        const preset = sameSched(r.before, original) ? 'original' : sameSched(r.before, r.states.a) ? r.a : r.b
        await this.d.sched.switchTo(r.before, preset)
      }
      return []
    } catch (err) {
      const text = t('schedab.ab.putBackFailed', { error: msg(err) })
      this.d.reportError(text)
      return [text]
    }
  }

  private endText(kind: EndKind, game: string): string {
    switch (kind) {
      case 'stopped':
        return t('schedab.ab.end.stopped')
      case 'gameExit':
        return t('schedab.ab.end.gameExit', { game })
      case 'noFps':
        return t('schedab.ab.end.noFps', { seconds: String(NO_FPS_END_SECONDS) })
      case 'shutdown':
        return t('schedab.ab.end.shutdown')
    }
  }

  private emptyResult(r: RunningTest, sentence: string, problems: string[]): AbResult {
    return { gameId: r.gameId, gameName: r.gameName, a: r.a, b: r.b, outcome: 'ended', sentence, lowA: null, lowB: null, lowDiffPct: null, avgA: null, avgB: null, usablePairs: 0, kept: null, problems }
  }

  private async endWith(r: RunningTest, kind: EndKind | 'failed', sentence?: string): Promise<void> {
    if (this.run !== r) return
    this.clearRun()
    const problems = await this.putBack(r)
    const text = sentence ?? this.endText(kind as EndKind, r.gameName)
    this.finished.set(r.gameId, { result: this.emptyResult(r, text, problems), states: r.states })
    this.d.changed()
  }

  private async complete(r: RunningTest): Promise<void> {
    this.clearRun()
    const v = abVerdict(r.parts)
    const problems = await this.putBack(r)
    let sentence = abSentence(v, presetName(r.a), presetName(r.b))
    if (v.outcome === 'same' && r.states.a.kind === 'dword' && r.states.b.kind === 'dword' && sameBehaviour(r.states.a.value ?? 0, r.states.b.value ?? 0)) {
      sentence = `${sentence} ${t('schedab.ab.v.sameBehaviour')}`
    }
    this.finished.set(r.gameId, {
      result: {
        gameId: r.gameId,
        gameName: r.gameName,
        a: r.a,
        b: r.b,
        outcome: v.outcome,
        sentence,
        lowA: v.lowA,
        lowB: v.lowB,
        lowDiffPct: v.lowDiffPct,
        avgA: v.avgA,
        avgB: v.avgB,
        usablePairs: v.usablePairs,
        kept: null,
        problems
      },
      states: r.states
    })
  }

  // ---- after the result ---------------------------------------------------------------------------------

  /** Keep one of the two: it is applied (through the presets, journal first); the other is undone. */
  keep(gameId: string, arm: AbArm): Promise<void> {
    return this.serial(async () => {
      if (this.run) throw new Error(t('schedab.ab.why.running'))
      const f = this.finished.get(gameId)
      if (!f) throw new Error(t('schedab.ab.err.noResult'))
      const preset = arm === 'a' ? f.result.a : f.result.b
      // "Original" is whatever this PC had before Vizor's first change (read again: it may have been undone meanwhile).
      const target = preset === 'original' ? await this.d.sched.original() : f.states[arm]
      await this.d.sched.switchTo(target, preset)
      this.finished.set(gameId, { ...f, result: { ...f.result, kept: arm } })
      this.d.changed()
    })
  }

  /** The app is quitting: a running test ends and the value goes back to what it was before it. */
  shutdown(): Promise<string[]> {
    return this.serial(async () => {
      const r = this.run
      if (!r) return []
      this.clearRun()
      const problems = await this.putBack(r)
      this.finished.set(r.gameId, { result: this.emptyResult(r, this.endText('shutdown', r.gameName), problems), states: r.states })
      return problems
    })
  }
}
