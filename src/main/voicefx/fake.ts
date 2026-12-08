/**
 * A vizor-voice-engine that lives inside this process and opens no audio device: safe mode
 * (VIZOR_SAFE_MODE=1) and the tests use it instead of the exe. It speaks the same line protocol over
 * in-memory streams, so the engine client, its parser and its watchdog run exactly as with the
 * real program. Nothing is played, recorded or synthesised.
 */
import { EventEmitter } from 'node:events'
import { PassThrough, Writable } from 'node:stream'
import { VOICEFX_PROTOCOL } from '../../shared/voicefx'
import { isVirtualOutput, TEAMMATES_SUPPRESSORS, type TeammatesSuppressor } from '../../shared/teammates' // mate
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
  // vfxpresets: begin
  /** hello.features (default: every feature of engine 1.1.0). [] acts like the 1.0 engine. */
  features?: string[]
  /** How long a fake preview lasts. */
  previewMs?: number
  /** The Windows default output is the cable: a preview is refused, like the real engine does. */
  defaultOutputIsCable?: boolean
  // vfxpresets: end
  /** noise: rnnoise "did not load": hello has this noiseError and no "noise" feature, and set refuses noise: true. */
  noiseError?: string
  // dfn: begin
  /** deep_filter_ladspa "did not load": hello has this deepfilterError and no "deepfilter" feature, and set refuses it. */
  deepfilterError?: string
  /** hello.version (default '1.0.0-fake'). */
  version?: string
  // dfn: end
  /** mate: the second cable Windows lists (Clean up teammates): VB-Audio Hi-Fi Cable, the A+B pack, or none (default). */
  teammateCable?: 'hifi' | 'ab' | 'none'
  /** micdoc: every start fails with this text (like the real engine when Windows will not open the microphone). */
  startError?: string
  /** micdoc: extra recording devices listed (e.g. the cable's "CABLE Output"). */
  extraInputs?: string[]
}

/** vfxpresets: the features the fake engine reports by default (engine 1.4.0; vfxlat: "latency"; noise: "noise"; dfn: "deepfilter"). */
export const FAKE_FEATURES = ['effects', 'preview', 'stats', 'latency', 'noise', 'deepfilter', 'incoming'] // mate: incoming (1.5.0)

export const FAKE_INPUTS = ['Microsoft Sound Mapper - Input', 'Microphone (Fake USB Mic)']
export const FAKE_OUTPUTS = ['Microsoft Sound Mapper - Output', 'Speakers (Fake)', 'CABLE Input (VB-Audio Virtual C']
export const FAKE_VOICES = [
  { name: 'Microsoft Zira Desktop', engine: 'sapi', language: 'en-US' },
  { name: 'Microsoft Tolga', engine: 'winrt', language: 'tr-TR' }
] as const

// mate: begin (the second cables' two ends, as WASAPI names them)
export const FAKE_HIFI = { recording: 'Hi-Fi Cable Output (VB-Audio Hi-Fi Cable)', playback: 'Hi-Fi Cable Input (VB-Audio Hi-Fi Cable)' }
export const FAKE_CABLE_A = { recording: 'CABLE-A Output (VB-Audio Cable A)', playback: 'CABLE-A Input (VB-Audio Cable A)' }
export const FAKE_CABLE_B = { recording: 'CABLE-B Output (VB-Audio Cable B)', playback: 'CABLE-B Input (VB-Audio Cable B)' }
// mate: end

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
  private previewing = false // vfxpresets
  private preview: NodeJS.Timeout | null = null // vfxpresets
  private noise = { on: false, strength: 100, suppressor: 'rnnoise', attenLimit: 100, loaded: false } // noise; dfn: suppressor, attenLimit, loaded
  private exited = false
  private incoming = { running: false, input: null as string | null, output: null as string | null, suppressor: 'rnnoise' as TeammatesSuppressor } // mate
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
    const base = this.opts.noCable ? FAKE_OUTPUTS.filter((o) => !o.startsWith('CABLE')) : [...FAKE_OUTPUTS]
    return [...base, ...this.secondCables().map((c) => c.playback)] // mate
  }

  // mate: begin
  private secondCables(): { recording: string; playback: string }[] {
    const k = this.opts.teammateCable ?? 'none'
    return k === 'hifi' ? [FAKE_HIFI] : k === 'ab' ? [FAKE_CABLE_A, FAKE_CABLE_B] : []
  }

  private inputs(): string[] {
    return [...FAKE_INPUTS, ...this.secondCables().map((c) => c.recording), ...(this.opts.extraInputs ?? [])] // micdoc: extraInputs
  }

  /** Engine 1.5.0's "incoming" event: the delay is the suppressor's, the stream 21.3 ms. */
  private incomingEvent(id: unknown): object {
    const i = this.incoming
    const delay = !i.running ? 0 : i.suppressor === 'rnnoise' ? 10 : i.suppressor === 'deepfilter' ? 40 : 0
    const measured = i.running ? 21.3 : null
    return {
      event: 'incoming',
      ...(id === undefined ? {} : { id }),
      running: i.running,
      input: i.input,
      output: i.output,
      suppressor: i.suppressor,
      attenLimit: 100,
      error: null,
      level: i.running ? 0.35 : 0,
      stats: { rate: 48000, blockMs: 10, procMsAvg: i.running ? 0.39 : 0, procMsMax: i.running ? 0.84 : 0, loadPercent: i.running ? 3.9 : 0, delayMs: delay, streamLatencyMs: i.running ? { input: 10, output: 10 } : null, measuredMs: measured, addedMs: measured === null ? null : measured + delay, underruns: 0, loadMs: null, inputOverflows: 0, outputUnderflows: 0 }
    }
  }

  /** Tests: the incoming stream dies by itself (the cable was removed), as the real engine reports it. */
  dropIncoming(): void {
    this.incoming.running = false
    this.send({ ...this.incomingEvent(undefined), error: "the teammates' audio stream stopped by itself (was a device unplugged or the cable removed?)" })
  }
  // mate: end

  private send(obj: object): void {
    if (!this.exited) this.stdout.write(`${JSON.stringify(obj)}\n`)
  }

  private state(id: unknown): object {
    return { event: 'state', id, running: this.running, monitor: this.monitor, speaking: this.speaking, previewing: this.previewing, error: null }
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
        this.send({ event: 'hello', id, version: this.opts.version ?? '1.0.0-fake', protocol: this.opts.protocol ?? VOICEFX_PROTOCOL, features: this.features(), audio: 'fake', error: null, noiseError: this.opts.noiseError ?? null, ...(this.has('deepfilter') || this.opts.deepfilterError ? { deepfilterError: this.opts.deepfilterError ?? null } : {}) }) // dfn: version, deepfilterError
        if (this.opts.garbage) this.stdout.write('this is not json\n{"event":"level"}\n')
        return
      case 'devices':
        this.send({ event: 'devices', id, inputs: this.inputs(), outputs: this.outputs(), defaultInput: FAKE_INPUTS[1], defaultOutput: 'Speakers (Fake)' })
        return
      case 'voices':
        this.send({ event: 'voices', id, voices: FAKE_VOICES })
        return
      case 'start': {
        if (this.speaking) return fail('text-to-speech is playing; stop it first')
        if (this.opts.startError !== undefined) return fail(this.opts.startError) // micdoc
        if (!this.inputs().includes(String(m['input']))) return fail(`the input device "${String(m['input'])}" was not found`)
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
      case 'set': {
        if (m['monitor'] === true && !this.running) return fail('start the voice changer first')
        // noise: begin (the engine's own checks)
        const nz = m['noise']
        const ns = m['noiseStrength']
        if (nz !== undefined && typeof nz !== 'boolean') return fail('noise must be true or false')
        if (ns !== undefined && (typeof ns !== 'number' || ns < 0 || ns > 100)) return fail('noiseStrength must be a number from 0 to 100')
        // dfn: begin (engine 1.4.0: "suppressor" and "attenLimit")
        const sup = m['suppressor']
        const al = m['attenLimit']
        let on = typeof nz === 'boolean' ? nz : undefined
        let kind = this.noise.suppressor
        if (sup !== undefined) {
          if (!this.has('deepfilter') && !this.opts.deepfilterError) return fail('unknown key suppressor')
          if (nz !== undefined) return fail('give noise or suppressor, not both')
          if (sup !== 'off' && sup !== 'rnnoise' && sup !== 'deepfilter') return fail('suppressor must be "off", "rnnoise" or "deepfilter"')
          on = sup !== 'off'
          if (sup !== 'off') kind = sup
        }
        if (al !== undefined && (typeof al !== 'number' || al < 0 || al > 100)) return fail('attenLimit must be a number from 0 to 100')
        if (on === true && kind === 'deepfilter' && this.opts.deepfilterError) return fail(this.opts.deepfilterError)
        if (on === true && kind === 'rnnoise' && this.opts.noiseError) return fail(this.opts.noiseError)
        if (on !== undefined) this.noise.on = on
        this.noise.suppressor = kind
        if (on === true && kind === 'deepfilter') this.noise.loaded = true
        if (typeof al === 'number') this.noise.attenLimit = al
        // dfn: end
        if (typeof ns === 'number') this.noise.strength = ns
        // noise: end
        if (typeof m['monitor'] === 'boolean') this.monitor = m['monitor']
        this.send(this.state(id))
        return
      }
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
      // vfxpresets: begin (unknown to an engine without the feature, like the 1.0 exe)
      case 'preview': {
        if (!this.has('preview')) return fail(`unknown command 'preview'`)
        if (typeof m['text'] !== 'string' || m['text'].trim() === '') return fail('a preview needs a sample text')
        if (typeof m['effects'] !== 'object' || m['effects'] === null) return fail('a preview needs its effects')
        if (this.speaking) return fail('text-to-speech is playing; stop it first')
        if (this.opts.defaultOutputIsCable) return fail('the Windows default output is the cable (CABLE Input (VB-Audio Virtual Cable)); a preview would go into the call, so it was not played')
        if (this.preview) {
          clearTimeout(this.preview)
          this.send({ event: 'previewed', id: this.previewId, error: null })
        }
        this.previewing = true
        this.previewId = id
        this.send(this.state(id))
        this.preview = setTimeout(() => {
          this.preview = null
          this.previewing = false
          this.send({ event: 'previewed', id, error: null })
        }, this.opts.previewMs ?? 300)
        return
      }
      case 'stopPreview':
        if (!this.has('preview')) return fail(`unknown command 'stopPreview'`)
        if (this.preview) {
          clearTimeout(this.preview)
          this.preview = null
          this.send({ event: 'previewed', id: this.previewId, error: null })
        }
        this.previewing = false
        this.send(this.state(id))
        return
      case 'prepareSample':
        if (!this.has('preview')) return fail(`unknown command 'prepareSample'`)
        if (typeof m['text'] !== 'string' || m['text'].trim() === '') return fail('prepareSample needs a sample text')
        this.send(this.state(id))
        setTimeout(() => this.send({ event: 'sampleReady', id, error: null, ms: 5 }), 5)
        return
      case 'stats':
        if (!this.has('stats')) return fail(`unknown command 'stats'`)
        this.send({
          event: 'stats',
          id,
          running: this.running,
          rate: 44100,
          blockMs: 23.22,
          procMsAvg: 1.5,
          procMsMax: 3.2,
          pitchDelayMs: 18.1,
          streamLatencyMs: this.running ? { input: 46.4, output: 46.4 } : null,
          lastPreview: null,
          // vfxlat: engine 1.2.0 numbers
          ...(this.has('latency') ? { hostApi: 'WASAPI', measuredMs: this.running ? 31.5 : null } : {}),
          // noise: engine 1.3.0 numbers
          ...(this.has('noise')
            ? {
                noise: this.noiseStats(), // dfn: moved into noiseStats()
                cpuPercent: this.running ? 4.2 : null
              }
            : {})
        })
        return
      // vfxpresets: end
      // mate: begin (engine 1.5.0)
      case 'incomingStart':
      case 'incomingSet': {
        if (!this.has('incoming')) return fail(`unknown command '${String(cmd)}'`)
        const sup = m['suppressor']
        if (sup !== undefined && !(TEAMMATES_SUPPRESSORS as readonly unknown[]).includes(sup)) return fail('suppressor must be "off", "rnnoise" or "deepfilter"')
        if (sup === 'deepfilter' && this.opts.deepfilterError) return fail(this.opts.deepfilterError)
        if (sup === 'rnnoise' && this.opts.noiseError) return fail(this.opts.noiseError)
        if (cmd === 'incomingStart') {
          const input = String(m['input'])
          const output = String(m['output'])
          if (isVirtualOutput(output)) return fail(`the output "${output}" is a virtual cable; the cleaned voices would go into a call or back into the cable. Choose your headphones or speakers`)
          if (/cable output \(vb-audio virtual cable\)/i.test(input)) return fail(`"${input}" is the voice changer's cable; use a second cable (Hi-Fi Cable or CABLE-A) for the voice app's output`)
          if (!this.inputs().includes(input)) return fail(`the input device "${input}" was not found`)
          if (!this.outputs().includes(output)) return fail(`the output device "${output}" was not found`)
          this.incoming = { ...this.incoming, running: true, input, output }
        }
        if (typeof sup === 'string') this.incoming.suppressor = sup as TeammatesSuppressor
        this.send(this.incomingEvent(id))
        return
      }
      case 'incomingStop':
      case 'incomingStatus':
        if (!this.has('incoming')) return fail(`unknown command '${String(cmd)}'`)
        if (cmd === 'incomingStop') this.incoming = { ...this.incoming, running: false, input: null, output: null }
        this.send(this.incomingEvent(id))
        return
      // mate: end
      case 'quit':
        if (!this.opts.ignoreQuit) setImmediate(() => this.exit(0))
        return
      default:
        fail(`unknown command ${JSON.stringify(cmd)}`)
    }
  }

  // vfxpresets: begin
  private previewId: unknown = null

  private has(feature: string): boolean {
    return this.features().includes(feature)
  }

  /** noise: an engine whose rnnoise did not load does not list "noise". dfn: nor "deepfilter" when its DLL did not. */
  private features(): string[] {
    const f = this.opts.features ?? FAKE_FEATURES
    return f.filter((x) => !(x === 'noise' && this.opts.noiseError) && !(x === 'deepfilter' && this.opts.deepfilterError))
  }

  /** noise: engine 1.3.0's numbers; dfn: engine 1.4.0's for DeepFilterNet (40 ms, no voice probability, the model load). */
  private noiseStats(): Record<string, unknown> {
    const n = this.noise
    const deep = this.has('deepfilter') && n.suppressor === 'deepfilter'
    const base = {
      on: n.on,
      strength: n.strength,
      delayMs: n.on ? (deep ? 40 : 10) : 0,
      msAvg: n.on ? (deep ? 0.05 : 0.3) : 0,
      msMax: n.on ? (deep ? 0.4 : 0.9) : 0,
      speech: n.on && !deep && this.running ? 0.82 : null
    }
    if (!this.has('deepfilter')) return base
    return { ...base, suppressor: n.suppressor, attenLimit: n.attenLimit, underruns: 0, loadMs: n.loaded ? 590.2 : null }
  }
  // vfxpresets: end

  private exit(code: number | null, signal: NodeJS.Signals | null = null): void {
    if (this.exited) return
    this.exited = true
    if (this.preview) clearTimeout(this.preview) // vfxpresets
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
