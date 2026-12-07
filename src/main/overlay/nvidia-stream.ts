// light: the overlay's NVIDIA reading from ONE nvidia-smi that prints a line every second (its own loop mode,
// `-lms 1000`), instead of starting nvidia-smi (and a console host) every second. A read gives the newest line, at
// most about a second old, which is the overlay's own rate. The program runs only while the overlay reads (it is
// ended with the other counter programs when the overlay is hidden), and a stall or an exit is said in words.
import { spawn } from 'node:child_process'

/** The part of a child process this uses (tests pass a fake). */
export interface StreamChild {
  stdout: { on(event: 'data', fn: (chunk: Buffer | string) => void): unknown } | null
  stderr: { on(event: 'data', fn: (chunk: Buffer | string) => void): unknown } | null
  on(event: 'exit', fn: (code: number | null) => void): unknown
  on(event: 'error', fn: (err: Error) => void): unknown
  kill(): boolean
}

export interface NvidiaStreamDeps {
  exe: string
  spawn?: (exe: string, args: string[]) => StreamChild
  now?: () => number
  /** How often nvidia-smi prints (ms). */
  everyMs?: number
  /** How long a read waits for the first line of a new program. */
  firstLineMs?: number
}

/** A line older than this means nvidia-smi stopped answering. */
const STALE_FACTOR = 4

export class NvidiaSmiStream {
  private child: StreamChild | null = null
  private fieldsKey = ''
  private latest: { line: string; at: number } | null = null
  private failure: string | null = null
  private buf = ''
  private stderr = ''
  private waiters: { resolve: (line: string) => void; reject: (err: Error) => void; timer: ReturnType<typeof setTimeout> }[] = []

  constructor(private readonly d: NvidiaStreamDeps) {}

  private get now(): number {
    return (this.d.now ?? Date.now)()
  }

  private get everyMs(): number {
    return this.d.everyMs ?? 1000
  }

  /** The newest line for these fields; starts nvidia-smi when it is not running for them. */
  read(fields: readonly string[]): Promise<string> {
    const key = fields.join(',')
    if (this.failure !== null) {
      const why = this.failure
      this.stop()
      return Promise.reject(new Error(why))
    }
    if (this.child !== null && key === this.fieldsKey && this.latest !== null) {
      if (this.now - this.latest.at <= this.everyMs * STALE_FACTOR) return Promise.resolve(this.latest.line)
      const age = this.now - this.latest.at
      this.stop()
      return Promise.reject(new Error(`nvidia-smi printed nothing for ${Math.round(age / 1000)} s`))
    }
    if (this.child === null || key !== this.fieldsKey) this.start(fields)
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiters = this.waiters.filter((w) => w.timer !== timer)
        this.stop()
        reject(new Error(`nvidia-smi printed nothing in ${Math.round((this.d.firstLineMs ?? 5000) / 1000)} s`))
      }, this.d.firstLineMs ?? 5000)
      this.waiters.push({ resolve, reject, timer })
    })
  }

  /** Ends the program (overlay hidden, app quitting). The next read starts it again. */
  stop(): void {
    const c = this.child
    this.child = null
    this.latest = null
    this.failure = null
    this.buf = ''
    this.stderr = ''
    if (c !== null) c.kill()
  }

  private start(fields: readonly string[]): void {
    this.stop()
    this.fieldsKey = fields.join(',')
    const args = [`--query-gpu=${fields.join(',')}`, '--format=csv,noheader,nounits', '-lms', String(this.everyMs)]
    const c = (this.d.spawn ?? defaultSpawn)(this.d.exe, args)
    this.child = c
    c.stdout?.on('data', (chunk) => {
      if (this.child !== c) return
      this.buf += String(chunk)
      let i: number
      while ((i = this.buf.indexOf('\n')) >= 0) {
        const line = this.buf.slice(0, i).trim()
        this.buf = this.buf.slice(i + 1)
        if (line === '') continue
        this.latest = { line, at: this.now }
        for (const w of this.waiters.splice(0)) {
          clearTimeout(w.timer)
          w.resolve(line)
        }
      }
    })
    c.stderr?.on('data', (chunk) => {
      if (this.child === c) this.stderr = (this.stderr + String(chunk)).slice(-500)
    })
    const fail = (why: string): void => {
      if (this.child !== c) return
      this.failure = why
      for (const w of this.waiters.splice(0)) {
        clearTimeout(w.timer)
        w.reject(new Error(why))
      }
    }
    c.on('error', (err) => fail(`nvidia-smi could not run: ${err.message}`))
    c.on('exit', (code) => fail(`nvidia-smi ended (exit code ${code ?? 'none'})${this.stderr.trim() ? `: ${this.stderr.trim()}` : ''}${this.latest === null && this.buf.trim() ? `: ${this.buf.trim()}` : ''}`))
  }
}

function defaultSpawn(exe: string, args: string[]): StreamChild {
  return spawn(exe, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
}
