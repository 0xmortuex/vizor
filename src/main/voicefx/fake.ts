/**
 * A vizor-voice-engine that lives inside this process and opens no audio device: safe mode
 * (GCC_SAFE_MODE=1) and the tests use it instead of the exe. It speaks the same line protocol over
 * in-memory streams, so the engine client, its parser and its watchdog run exactly as with the
 * real program. Nothing is played, recorded or synthesised.
 */
import { EventEmitter } from 'node:events'
import { PassThrough, Writable } from 'node:stream'
import { VOICEFX_PROTOCOL } from '../../shared/voicefx'
import type { EngineChild } from '../mic/engine-manager'

export interface FakeVoiceFxOptions {
  /** The output list has no "CABLE Input". */
  noCable?: boolean
  /** Exit with code 7 when this command arrives. */
  crashOn?: string
  /** Say this protocol in hello. */
  protocol?: number
  /** Never answer hello. */
  silent?: boolean
  /** Send a line that is not JSON right after hello. */
  garbage?: boolean
  /** How long a fake speech lasts. */
  speakMs?: number
  /** Ignore "quit" and the end of stdin (forces a terminate). */
  ignoreQuit?: boolean
}

export const FAKE_INPUTS = ['Microsoft Sound Mapper - Input', 'Microphone (Fake USB Mic)']
export const FAKE_OUTPUTS = ['Microsoft Sound Mapper - Output', 'Speakers (Fake)', 'CABLE Input (VB-Audio Virtual C']
export const FAKE_VOICES = [
  { name: 'Microsoft Zira Desktop', engine: 'sapi', language: 'en-US' },
  { name: 'Microsoft Tolga', engine: 'winrt', language: 'tr-TR' }
] as const

let nextPid = 900000

export class FakeVoiceFxChild extends EventEmitter implements EngineChild {
  readonly pid: number
  readonly stdin: Writable
  readonly stdout = new PassThrough()
  readonly stderr = new PassThrough()
  /** Every command received, oldest first (tests read it). */
  readonly received: Record<string, unknown>[] = []
  private running = false
  private monitor = false
  private speaking = false
  private exited = false
  private meter: NodeJS.Timeout | null = null
  private speech: NodeJS.Timeout | null = null
  private buffer = ''

  constructor(private readonly opts: FakeVoiceFxOptions = {}) {
    super()
    this.pid = nextPid++
    this.stdin = new Writable({
      write: (chunk: Buffer | string, _enc, done) => {
        this.buffer += chunk.toString()
        let nl = this.buffer.indexOf('\n')
        while (nl >= 0) {
          const line = this.buffer.slice(0, nl)
          this.buffer = this.buffer.slice(nl + 1)
          this.onLine(line)
          nl = this.buffer.indexOf('\n')
        }
        done()
      },
      final: (done) => {
        if (!this.opts.ignoreQuit) setImmediate(() => this.exit(0))
        done()
      }
    })
  }

  private outputs(): string[] {
    return this.opts.noCable ? FAKE_OUTPUTS.filter((o) => !o.startsWith('CABLE')) : [...FAKE_OUTPUTS]
  }

  private send(obj: object): void {
    if (!this.exited) this.stdout.write(`${JSON.stringify(obj)}\n`)
  }

  private state(id: unknown): object {
    return { event: 'state', id, running: this.running, monitor: this.monitor, speaking: this.speaking, error: null }
  }

  private onLine(line: string): void {
    if (this.exited || line.trim() === '') return
    let m: Record<string, unknown>
    try {
      m = JSON.parse(line) as Record<string, unknown>
    } catch (err) {
      this.send({ event: 'error', message: (err as Error).message, fatal: false })
      return
    }
    this.received.push(m)
    const id = m['id']
    const cmd = m['cmd']
    if (cmd === this.opts.crashOn) {
      this.exit(7)
      return
    }
    const fail = (message: string): void => this.send({ event: 'error', id, message, fatal: false })
    switch (cmd) {
      case 'hello':
        if (this.opts.silent) return
        this.send({ event: 'hello', id, version: '1.0.0-fake', protocol: this.opts.protocol ?? VOICEFX_PROTOCOL, audio: 'fake', error: null })
        if (this.opts.garbage) this.stdout.write('this is not json\n{"event":"level"}\n')
        return
      case 'devices':
        this.send({ event: 'devices', id, inputs: FAKE_INPUTS, outputs: this.outputs(), defaultInput: FAKE_INPUTS[1], defaultOutput: 'Speakers (Fake)' })
        return
      case 'voices':
        this.send({ event: 'voices', id, voices: FAKE_VOICES })
        return
      case 'start': {
        if (this.speaking) return fail('text-to-speech is playing; stop it first')
        if (!FAKE_INPUTS.includes(String(m['input']))) return fail(`the input device "${String(m['input'])}" was not found`)
        if (!this.outputs().includes(String(m['output']))) return fail(`the output device "${String(m['output'])}" was not found`)
        this.running = true
        this.meter ??= setInterval(() => this.send({ event: 'level', level: 0.2 + Math.random() * 0.3 }), 100)
        this.send(this.state(id))
        return
      }
      case 'stop':
        this.running = false
        this.monitor = false
        if (this.meter) clearInterval(this.meter)
        this.meter = null
        this.send(this.state(id))
        return
      case 'set':
        if (m['monitor'] === true && !this.running) return fail('start the voice changer first')
        if (typeof m['monitor'] === 'boolean') this.monitor = m['monitor']
        this.send(this.state(id))
        return
      case 'speak': {
        if (this.running) return fail('the voice changer is running; stop it first')
        const out = m['output']
        if (typeof out === 'string' && !this.outputs().includes(out)) return fail(`the output device "${out}" was not found`)
        this.speaking = true
        this.send(this.state(id))
        if (this.speech) clearTimeout(this.speech)
        this.speech = setTimeout(() => {
          this.speech = null
          this.speaking = false
          this.send({ event: 'spoken', id, error: null })
        }, this.opts.speakMs ?? 300)
        return
      }
      case 'stopSpeaking':
        if (this.speech) {
          clearTimeout(this.speech)
          this.speech = null
          this.speaking = false
          this.send({ event: 'spoken', id, error: null })
        }
        this.send(this.state(id))
        return
      case 'quit':
        if (!this.opts.ignoreQuit) setImmediate(() => this.exit(0))
        return
      default:
        fail(`unknown command ${JSON.stringify(cmd)}`)
    }
  }

  private exit(code: number | null, signal: NodeJS.Signals | null = null): void {
    if (this.exited) return
    this.exited = true
    if (this.meter) clearInterval(this.meter)
    if (this.speech) clearTimeout(this.speech)
    this.stdout.end()
    this.stderr.end()
    setImmediate(() => this.emit('exit', code, signal))
  }

  kill(): boolean {
    this.exit(null, 'SIGTERM')
    return true
  }
}
