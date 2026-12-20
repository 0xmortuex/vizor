/**
 * The client for vizor-filter-engine.exe, the private engine that does the picture filter's maths (the performance
 * mode's matrix fit, the full-mode overlay, previews). This app never contains that maths: it finds the exe by path,
 * like micboost-engine.exe, and talks to it with one JSON object per line on stdin/stdout.
 *
 * Owns: finding the exe, spawning it (shell:false, hidden), the hello handshake, request/answer by id, timeouts,
 * and a clean shutdown that only ever ends the child this client spawned.
 */
import { spawn as nodeSpawn, spawnSync, type ChildProcess } from 'node:child_process'
import path from 'node:path'
import { StringDecoder } from 'node:string_decoder'
import type { Readable, Writable } from 'node:stream'
import type { Affine, FilterEngineLocation, FilterEngineSource, FilterMode, FilterParams, FilterPreview } from '../../shared/screen-color'
import { engineTempEnv } from '../engine-temp'
import { ENGINE_STARTUP_MS } from '../mic/engine-manager'
import { t } from '../i18n'

export const FILTER_ENGINE_EXE = 'vizor-filter-engine.exe'
export const FILTER_ENGINE_PROTOCOL = 1
/** The build of vizor-filter-engine.exe this page was written and tested against (engine 1.0.0, 2026-12-06). scripts/stage-filter-engine.mjs ships only this build. */
export const KNOWN_FILTER_ENGINE_SHA256 = '56BD2E2125D01BE9E83C53BF8FB04D0A53AB680CCB2266FC5B117FA0FC530929'
/** Where the engine project builds the exe on the owner's PC. */
export const FILTER_ENGINE_DIST = path.join('C:\\Claude code free', 'vizor-filter-engine', 'dist', FILTER_ENGINE_EXE)

/** setting -> <resources>\engine\vizor-filter-engine.exe -> the engine project's dist folder. First that exists wins. */
export function locateFilterEngine(opts: { setting: string | null; resourcesDir: string; distPath?: string; exists: (p: string) => boolean }): FilterEngineLocation {
  const candidates: { source: FilterEngineSource; path: string }[] = []
  if (opts.setting && opts.setting.trim() !== '') candidates.push({ source: 'setting', path: opts.setting })
  candidates.push({ source: 'resources', path: path.join(opts.resourcesDir, 'engine', FILTER_ENGINE_EXE) })
  candidates.push({ source: 'dist', path: opts.distPath ?? FILTER_ENGINE_DIST })
  const tried = candidates.map((c) => ({ ...c, exists: opts.exists(c.path) }))
  const hit = tried.find((c) => c.exists)
  return { path: hit?.path ?? null, source: hit?.source ?? null, tried }
}

// ---- the line protocol --------------------------------------------------------------------------------------------

export interface OverlayInfo {
  running: boolean
  error: string | null
  stage: string
  frames: number
}

export type FilterEngineEvent =
  | { event: 'hello'; id?: number; version: string; protocol: number }
  | { event: 'fit'; id?: number; small: boolean; matrix: Affine }
  | { event: 'preview'; id?: number; png: string; exact: boolean }
  | ({ event: 'overlay'; id?: number } & OverlayInfo)
  | { event: 'error'; id?: number; message: string }

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

function isAffine(v: unknown): v is Affine {
  return Array.isArray(v) && v.length === 4 && v.every((r) => Array.isArray(r) && r.length === 3 && r.every((x) => typeof x === 'number' && Number.isFinite(x)))
}

/** One line from the engine, or a sentence saying what is wrong with it (never an exception). */
export function parseFilterEngineLine(raw: string): { ok: true; event: FilterEngineEvent } | { ok: false; problem: string } {
  const line = raw.trim()
  let v: unknown
  try {
    v = JSON.parse(line)
  } catch (err) {
    return { ok: false, problem: `not JSON (${(err as Error).message})` }
  }
  if (!isRecord(v) || typeof v['event'] !== 'string') return { ok: false, problem: 'not an object with an "event" string' }
  const id = typeof v['id'] === 'number' ? { id: v['id'] } : {}
  switch (v['event']) {
    case 'hello':
      if (typeof v['version'] !== 'string' || typeof v['protocol'] !== 'number') return { ok: false, problem: 'hello without version and protocol' }
      return { ok: true, event: { event: 'hello', ...id, version: v['version'], protocol: v['protocol'] } }
    case 'fit':
      if (!isAffine(v['matrix'])) return { ok: false, problem: 'fit without a 4 x 3 matrix' }
      return { ok: true, event: { event: 'fit', ...id, small: v['small'] === true, matrix: v['matrix'] } }
    case 'preview':
      if (typeof v['png'] !== 'string') return { ok: false, problem: 'preview without a png string' }
      return { ok: true, event: { event: 'preview', ...id, png: v['png'], exact: v['exact'] !== false } }
    case 'overlay':
      if (typeof v['running'] !== 'boolean') return { ok: false, problem: 'overlay without a boolean "running"' }
      return {
        ok: true,
        event: {
          event: 'overlay',
          ...id,
          running: v['running'],
          error: typeof v['error'] === 'string' ? v['error'] : null,
          stage: typeof v['stage'] === 'string' ? v['stage'] : '',
          frames: typeof v['frames'] === 'number' ? v['frames'] : 0
        }
      }
    case 'error':
      if (typeof v['message'] !== 'string') return { ok: false, problem: 'error without a message' }
      return { ok: true, event: { event: 'error', ...id, message: v['message'] } }
    default:
      return { ok: false, problem: `unknown event "${String(v['event']).slice(0, 40)}"` }
  }
}

// ---- the client ---------------------------------------------------------------------------------------------------

/** What the client needs from a child process (a ChildProcess satisfies it). */
export interface FilterEngineChild {
  readonly pid: number | undefined
  readonly stdin: Writable | null
  readonly stdout: Readable | null
  readonly stderr: Readable | null
  on(event: 'exit', listener: (code: number | null, signal: NodeJS.Signals | null) => void): this
  on(event: 'error', listener: (err: Error) => void): this
  kill(): boolean
}

/** What the filter service uses; the tests give a fake. */
export interface FilterEngineApi {
  location(): FilterEngineLocation
  readonly version: string | null
  readonly error: string | null
  readonly running: boolean
  fitFast(p: FilterParams): Promise<Affine>
  fit(p: FilterParams): Promise<Affine>
  preview(p: FilterParams, mode: FilterMode, scene: number, width: number, height: number, split: boolean): Promise<FilterPreview>
  /** `params` carries the eye multipliers (eye_r, eye_g, eye_b) as well. */
  overlayStart(params: Record<string, number>): Promise<OverlayInfo>
  overlayParams(params: Record<string, number>): Promise<OverlayInfo>
  overlayStop(): Promise<OverlayInfo>
  /** Quit the engine and wait; returns problems worth telling the user about. */
  shutdown(): Promise<string[]>
}

export interface FilterEngineOptions {
  locate: () => FilterEngineLocation
  log: (line: string) => void
  /** The overlay stopped or failed on its own (an event without an id), or the engine ended while it ran. */
  onOverlay: (info: OverlayInfo) => void
  requestTimeoutMs?: number
  /** A one-file exe unpacks itself first: the handshake gets longer. */
  startupTimeoutMs?: number
  fitTimeoutMs?: number
  spawn?: (command: string) => FilterEngineChild
  killTree?: (pid: number) => void
}

interface Pending {
  resolve: (e: FilterEngineEvent) => void
  reject: (err: Error) => void
  timer: NodeJS.Timeout
}

export class FilterEngineClient implements FilterEngineApi {
  private child: FilterEngineChild | null = null
  private starting: Promise<void> | null = null
  private pending = new Map<number, Pending>()
  private seq = 0
  private expectedExit = false
  private overlayRunning = false
  version: string | null = null
  error: string | null = null

  constructor(private readonly o: FilterEngineOptions) {}

  location(): FilterEngineLocation {
    return this.o.locate()
  }

  get running(): boolean {
    return this.child !== null
  }

  private ensure(): Promise<void> {
    if (this.child && !this.starting) return Promise.resolve()
    if (this.starting) return this.starting
    this.starting = this.spawnAndHello().finally(() => {
      this.starting = null
    })
    return this.starting
  }

  private async spawnAndHello(): Promise<void> {
    const loc = this.o.locate()
    if (!loc.path) {
      this.error = t('screen.engine.notFound', { tried: loc.tried.map((c) => c.path).join('; ') })
      throw new Error(this.error)
    }
    let child: FilterEngineChild
    try {
      child = (this.o.spawn ?? defaultSpawn)(loc.path)
    } catch (err) {
      this.error = t('screen.engine.couldNotStart', { message: (err as Error).message })
      throw new Error(this.error, { cause: err })
    }
    this.child = child
    this.expectedExit = false
    this.attach(child)
    this.o.log(`filter engine: started ${loc.path} (pid ${child.pid ?? '?'})`)
    try {
      const hello = await this.request({ cmd: 'hello' }, this.o.startupTimeoutMs ?? ENGINE_STARTUP_MS)
      if (hello.event !== 'hello') throw new Error('unexpected reply to hello')
      if (hello.protocol !== FILTER_ENGINE_PROTOCOL) throw new Error(t('screen.engine.protocol', { engine: hello.protocol, app: FILTER_ENGINE_PROTOCOL }))
      this.version = hello.version
      this.error = null
    } catch (err) {
      this.error = (err as Error).message
      this.end(child)
      this.child = null
      throw err
    }
  }

  private attach(child: FilterEngineChild): void {
    const dec = new StringDecoder('utf8')
    let buf = ''
    child.stdout?.on('data', (chunk: Buffer | string) => {
      buf += typeof chunk === 'string' ? chunk : dec.write(chunk)
      let nl = buf.indexOf('\n')
      while (nl >= 0) {
        const line = buf.slice(0, nl)
        buf = buf.slice(nl + 1)
        if (line.trim() !== '') this.onLine(line)
        nl = buf.indexOf('\n')
      }
    })
    const errDec = new StringDecoder('utf8')
    let errBuf = ''
    child.stderr?.on('data', (chunk: Buffer | string) => {
      errBuf += typeof chunk === 'string' ? chunk : errDec.write(chunk)
      let nl = errBuf.indexOf('\n')
      while (nl >= 0) {
        const line = errBuf.slice(0, nl).trim()
        errBuf = errBuf.slice(nl + 1)
        if (line !== '') this.o.log(`filter engine stderr: ${line.slice(0, 500)}`)
        nl = errBuf.indexOf('\n')
      }
      if (errBuf.length > 20000) errBuf = errBuf.slice(-2000)
    })
    child.stdin?.on('error', (err: Error) => this.o.log(`filter engine: stdin error: ${err.message}`))
    child.on('error', (err) => {
      this.o.log(`filter engine: process error: ${err.message}`)
      if (this.child === child && child.pid === undefined) this.onExit(child, err.message)
    })
    child.on('exit', (code, signal) => this.onExit(child, signal ? t('screen.engine.whySignal', { signal }) : t('screen.engine.whyExitCode', { code: String(code ?? '?') })))
  }

  private onLine(line: string): void {
    const parsed = parseFilterEngineLine(line)
    if (!parsed.ok) {
      this.o.log(`filter engine: protocol error: ${parsed.problem}: ${line.slice(0, 120)}`)
      return
    }
    const e = parsed.event
    if (e.event === 'overlay') this.overlayRunning = e.running
    const p = e.id === undefined ? undefined : this.pending.get(e.id)
    if (!p) {
      if (e.event === 'overlay') this.o.onOverlay({ running: e.running, error: e.error, stage: e.stage, frames: e.frames })
      else if (e.event === 'error') this.o.log(`filter engine: ${e.message}`)
      return
    }
    this.pending.delete(e.id as number)
    clearTimeout(p.timer)
    if (e.event === 'error') p.reject(new Error(e.message))
    else p.resolve(e)
  }

  private onExit(child: FilterEngineChild, why: string): void {
    if (this.child !== child) return
    this.child = null
    for (const [id, p] of this.pending) {
      clearTimeout(p.timer)
      p.reject(new Error(t('screen.engine.stopped', { why })))
      this.pending.delete(id)
    }
    if (this.expectedExit) {
      this.o.log('filter engine: exited')
      return
    }
    this.error = t('screen.engine.stopped', { why })
    this.o.log(`filter engine: ended unexpectedly (${why})`)
    if (this.overlayRunning) {
      this.overlayRunning = false
      this.o.onOverlay({ running: false, error: this.error, stage: '', frames: 0 })
    }
  }

  private request(cmd: Record<string, unknown> & { cmd: string }, timeoutMs = this.o.requestTimeoutMs ?? 10000): Promise<FilterEngineEvent> {
    const child = this.child
    if (!child?.stdin || child.stdin.destroyed || !child.stdin.writable) return Promise.reject(new Error(t('screen.engine.notRunning')))
    const stdin = child.stdin
    return new Promise<FilterEngineEvent>((resolve, reject) => {
      const id = ++this.seq
      const timer = setTimeout(() => {
        if (this.pending.delete(id)) reject(new Error(t('screen.engine.noAnswer', { cmd: cmd.cmd, ms: timeoutMs })))
      }, timeoutMs)
      this.pending.set(id, { resolve, reject, timer })
      stdin.write(`${JSON.stringify({ ...cmd, id })}\n`, 'utf8')
    })
  }

  private async ask(cmd: Record<string, unknown> & { cmd: string }, timeoutMs?: number): Promise<FilterEngineEvent> {
    await this.ensure()
    return this.request(cmd, timeoutMs)
  }

  private static overlayOf(e: FilterEngineEvent): OverlayInfo {
    if (e.event !== 'overlay') throw new Error(`unexpected reply ${e.event}`)
    return { running: e.running, error: e.error, stage: e.stage, frames: e.frames }
  }

  async fitFast(p: FilterParams): Promise<Affine> {
    const e = await this.ask({ cmd: 'fitFast', params: p })
    if (e.event !== 'fit') throw new Error(`unexpected reply ${e.event}`)
    return e.matrix
  }

  async fit(p: FilterParams): Promise<Affine> {
    const e = await this.ask({ cmd: 'fit', params: p }, this.o.fitTimeoutMs ?? 60000)
    if (e.event !== 'fit') throw new Error(`unexpected reply ${e.event}`)
    return e.matrix
  }

  async preview(p: FilterParams, mode: FilterMode, scene: number, width: number, height: number, split: boolean): Promise<FilterPreview> {
    const e = await this.ask({ cmd: 'preview', params: p, mode, scene, width, height, split })
    if (e.event !== 'preview') throw new Error(`unexpected reply ${e.event}`)
    return { png: e.png, exact: e.exact }
  }

  async overlayStart(params: Record<string, number>): Promise<OverlayInfo> {
    return FilterEngineClient.overlayOf(await this.ask({ cmd: 'overlayStart', params }))
  }

  async overlayParams(params: Record<string, number>): Promise<OverlayInfo> {
    return FilterEngineClient.overlayOf(await this.ask({ cmd: 'overlayParams', params }))
  }

  async overlayStop(): Promise<OverlayInfo> {
    if (!this.child) return { running: false, error: null, stage: '', frames: 0 }
    return FilterEngineClient.overlayOf(await this.ask({ cmd: 'overlayStop' }))
  }

  async shutdown(): Promise<string[]> {
    const child = this.child
    if (!child) return []
    this.expectedExit = true
    const exited = new Promise<void>((r) => child.on('exit', () => r()))
    try {
      child.stdin?.write(`${JSON.stringify({ cmd: 'quit' })}\n`, 'utf8')
      child.stdin?.end()
    } catch (err) {
      this.o.log(`filter engine: closing stdin failed: ${(err as Error).message}`)
    }
    if (await raceMs(exited, 3000)) return []
    this.o.log(`filter engine: pid ${child.pid ?? '?'} did not quit in 3000 ms; ending it`)
    this.end(child)
    return (await raceMs(exited, 3000)) ? [] : [t('screen.engine.didNotStop', { pid: String(child.pid ?? '?') })]
  }

  /** Only ever the process this client spawned, by its PID; the whole tree because the exe is a one-file launcher. */
  private end(child: FilterEngineChild): void {
    this.expectedExit = true
    const pid = child.pid
    const killTree = this.o.killTree ?? (process.platform === 'win32' ? taskkillTree : null)
    if (pid !== undefined && killTree) {
      try {
        killTree(pid)
        return
      } catch (err) {
        this.o.log(`filter engine: ending the process tree failed (${(err as Error).message}); ending the process only`)
      }
    }
    child.kill()
  }
}

async function raceMs(p: Promise<void>, ms: number): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined
  const r = await Promise.race([p.then(() => true), new Promise<boolean>((res) => (timer = setTimeout(() => res(false), ms)))])
  if (timer) clearTimeout(timer)
  return r
}

function taskkillTree(pid: number): void {
  if (!Number.isInteger(pid) || pid <= 0) throw new Error(`invalid pid ${pid}`)
  const r = spawnSync('taskkill.exe', ['/T', '/F', '/PID', String(pid)], { windowsHide: true, shell: false, timeout: 5000 })
  if (r.error) throw r.error
}

function defaultSpawn(command: string): FilterEngineChild {
  const child: ChildProcess = nodeSpawn(command, [], { shell: false, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, ...engineTempEnv() } })
  return child as unknown as FilterEngineChild
}
