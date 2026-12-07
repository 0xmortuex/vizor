/**
 * vizor-voice-engine's line protocol: one JSON object per line, UTF-8, both ways (the engine's own
 * docstring, src/vizor_voice_engine/main.py in the engine project). Parsing is defensive: a line
 * that is not JSON, or an event with the wrong shape, becomes a problem the engine client logs,
 * never an exception.
 */
import type { VoiceFxDevices, VoiceFxSuppressor, VoiceFxVoice } from '../../shared/voicefx' // dfn: VoiceFxSuppressor
import type { VoiceFxEffects, VoiceFxNoiseStats, VoiceFxPreviewTiming, VoiceFxStats } from '../../shared/voicefx-effects' // vfxpresets; noise: VoiceFxNoiseStats
import { TEAMMATES_SUPPRESSORS, type TeammatesEngineState, type TeammatesSuppressor } from '../../shared/teammates' // mate

export type VoiceFxCommand =
  | { cmd: 'hello' }
  | { cmd: 'devices' }
  | { cmd: 'start'; input: string; output: string }
  | { cmd: 'stop' }
  | ({ cmd: 'set'; monitor?: boolean; monitorVolume?: number; noise?: boolean; noiseStrength?: number; suppressor?: 'off' | VoiceFxSuppressor; attenLimit?: number } & Partial<VoiceFxEffects>) // noise: noise, noiseStrength (1.3.0); dfn: suppressor, attenLimit (1.4.0)
  | { cmd: 'voices' }
  | { cmd: 'speak'; text: string; voice: string | null; rate: number; output: string | null; hear: boolean }
  | { cmd: 'stopSpeaking' }
  // vfxpresets: begin (engine 1.1.0: hello.features lists "preview" and "stats")
  | { cmd: 'preview'; text: string; voice: string | null; effects: Partial<VoiceFxEffects> }
  | { cmd: 'stopPreview' }
  | { cmd: 'prepareSample'; text: string; voice: string | null }
  | { cmd: 'stats' }
  // vfxpresets: end
  // mate: begin (engine 1.5.0, feature "incoming": Clean up teammates)
  | { cmd: 'incomingStart'; input: string; output: string; suppressor: TeammatesSuppressor }
  | { cmd: 'incomingStop' }
  | { cmd: 'incomingSet'; suppressor: TeammatesSuppressor }
  | { cmd: 'incomingStatus' }
  // mate: end
  | { cmd: 'quit' }

export interface VoiceFxEngineState {
  running: boolean
  monitor: boolean
  speaking: boolean
  /** vfxpresets: false from an engine older than 1.1.0 (it never previews). */
  previewing: boolean
  error: string | null
}

export type VoiceFxEvent =
  | { event: 'hello'; id?: number | string; version: string; protocol: number; error: string | null; features: string[]; noiseError: string | null; deepfilterError: string | null } // noise: noiseError; dfn: deepfilterError
  | ({ event: 'devices'; id?: number | string } & VoiceFxDevices)
  | ({ event: 'state'; id?: number | string } & VoiceFxEngineState)
  | { event: 'voices'; id?: number | string; voices: VoiceFxVoice[] }
  | { event: 'level'; level: number }
  | { event: 'spoken'; id?: number | string; error: string | null }
  | { event: 'error'; id?: number | string; message: string; fatal: boolean }
  // vfxpresets: begin
  | { event: 'previewed'; id?: number | string; error: string | null }
  | { event: 'sampleReady'; id?: number | string; error: string | null }
  | ({ event: 'stats'; id?: number | string } & VoiceFxStats)
  // vfxpresets: end
  | ({ event: 'incoming'; id?: number | string } & TeammatesEngineState) // mate

export type ParsedVoiceFxLine = { ok: true; event: VoiceFxEvent } | { ok: false; message: string; sample: string }

const MAX_LINE_CHARS = 200_000

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isStringArray = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string')
const strOrNull = (v: unknown): string | null => (typeof v === 'string' ? v : null)

function sampleOf(line: string): string {
  // eslint-disable-next-line no-control-regex -- stripping control characters from a log sample on purpose
  return line.replace(/[\u0000-\u001f]/g, ' ').slice(0, 120)
}

function bad(message: string, line: string): ParsedVoiceFxLine {
  return { ok: false, message, sample: sampleOf(line) }
}

function idOf(o: Record<string, unknown>): { id?: number | string } {
  const id = o['id']
  return typeof id === 'string' || (typeof id === 'number' && Number.isFinite(id)) ? { id } : {}
}

export function parseVoiceFxLine(rawLine: string): ParsedVoiceFxLine {
  const line = (rawLine.charCodeAt(0) === 0xfeff ? rawLine.slice(1) : rawLine).trim()
  if (line === '') return bad('empty line', rawLine)
  if (line.length > MAX_LINE_CHARS) return bad(`line is ${line.length} characters, over the ${MAX_LINE_CHARS} limit`, line)
  let value: unknown
  try {
    value = JSON.parse(line)
  } catch (err) {
    return bad(`not JSON (${(err as Error).message})`, line)
  }
  if (!isRecord(value)) return bad('a line must be a JSON object', line)
  const name = value['event']
  if (typeof name !== 'string') return bad('the object has no "event" string', line)
  const id = idOf(value)
  switch (name) {
    case 'hello': {
      const protocol = value['protocol']
      if (typeof value['version'] !== 'string') return bad('hello without a version string', line)
      if (typeof protocol !== 'number' || !Number.isInteger(protocol)) return bad('hello without an integer protocol', line)
      // vfxpresets: an engine older than 1.1.0 sends no features
      const features = value['features'] ?? []
      if (!isStringArray(features)) return bad('hello "features" must be an array of strings', line)
      return { ok: true, event: { event: 'hello', ...id, version: value['version'], protocol, error: strOrNull(value['error']), features, noiseError: strOrNull(value['noiseError']), deepfilterError: strOrNull(value['deepfilterError']) } } // dfn: deepfilterError
    }
    case 'devices': {
      const inputs = value['inputs']
      const outputs = value['outputs']
      if (!isStringArray(inputs) || !isStringArray(outputs)) return bad('devices needs "inputs" and "outputs" arrays of strings', line)
      return { ok: true, event: { event: 'devices', ...id, inputs, outputs, defaultInput: strOrNull(value['defaultInput']), defaultOutput: strOrNull(value['defaultOutput']) } }
    }
    case 'state': {
      if (typeof value['running'] !== 'boolean') return bad('state without a boolean "running"', line)
      const error = value['error']
      if (error !== null && error !== undefined && typeof error !== 'string') return bad('state "error" must be null or a string', line)
      return {
        ok: true,
        event: { event: 'state', ...id, running: value['running'], monitor: value['monitor'] === true, speaking: value['speaking'] === true, previewing: value['previewing'] === true, error: strOrNull(error) }
      }
    }
    case 'voices': {
      const list = value['voices']
      if (!Array.isArray(list)) return bad('voices without a "voices" array', line)
      const voices: VoiceFxVoice[] = []
      for (const v of list) {
        if (!isRecord(v) || typeof v['name'] !== 'string' || v['name'] === '' || (v['engine'] !== 'sapi' && v['engine'] !== 'winrt')) {
          return bad('a voice needs a "name" and an "engine" of sapi or winrt', line)
        }
        const language = v['language']
        if (language !== undefined && (typeof language !== 'string' || !/^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/.test(language) || language.length > 80)) {
          return bad('a voice language must be a BCP-47 language tag', line)
        }
        voices.push({ name: v['name'], engine: v['engine'], ...(typeof language === 'string' ? { language } : {}) })
      }
      return { ok: true, event: { event: 'voices', ...id, voices } }
    }
    case 'level': {
      const level = value['level']
      if (typeof level !== 'number' || !Number.isFinite(level)) return bad('level without a number', line)
      return { ok: true, event: { event: 'level', level: Math.max(0, Math.min(1, level)) } }
    }
    case 'spoken':
      return { ok: true, event: { event: 'spoken', ...id, error: strOrNull(value['error']) } }
    case 'error': {
      if (typeof value['message'] !== 'string') return bad('error without a message string', line)
      return { ok: true, event: { event: 'error', ...id, message: value['message'], fatal: value['fatal'] === true } }
    }
    // vfxpresets: begin
    case 'previewed':
    case 'sampleReady':
      return { ok: true, event: { event: name, ...id, error: strOrNull(value['error']) } }
    case 'stats':
      return parseStats(value, id, line)
    // vfxpresets: end
    case 'incoming': // mate
      return parseIncoming(value, id, line)
    default:
      return bad(`unknown event "${name.slice(0, 40)}"`, line)
  }
}

// vfxpresets: begin
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

function parseStats(value: Record<string, unknown>, id: { id?: number | string }, line: string): ParsedVoiceFxLine {
  const nums = ['rate', 'blockMs', 'procMsAvg', 'procMsMax', 'pitchDelayMs'] as const
  for (const k of nums) if (!isNum(value[k])) return bad(`stats without a number "${k}"`, line)
  const lat = value['streamLatencyMs']
  let streamLatencyMs: VoiceFxStats['streamLatencyMs'] = null
  if (lat !== null && lat !== undefined) {
    if (!isRecord(lat) || !isNum(lat['input']) || !isNum(lat['output'])) return bad('stats "streamLatencyMs" must be null or {input, output}', line)
    streamLatencyMs = { input: lat['input'], output: lat['output'] }
  }
  const lp = value['lastPreview']
  let lastPreview: VoiceFxPreviewTiming | null = null
  if (lp !== null && lp !== undefined) {
    if (!isRecord(lp) || !isNum(lp['sampleMs']) || !isNum(lp['renderMs']) || !isNum(lp['seconds']) || typeof lp['output'] !== 'string') {
      return bad('stats "lastPreview" has the wrong shape', line)
    }
    lastPreview = {
      sampleMs: lp['sampleMs'],
      cached: lp['cached'] === true,
      renderMs: lp['renderMs'],
      seconds: lp['seconds'],
      output: lp['output'],
      outputLatencyMs: isNum(lp['outputLatencyMs']) ? lp['outputLatencyMs'] : null
    }
  }
  // vfxlat: begin (engine 1.2.0; absent from older engines)
  const hostApi = value['hostApi']
  if (hostApi !== undefined && hostApi !== null && typeof hostApi !== 'string') return bad('stats "hostApi" must be a string or null', line)
  const measured = value['measuredMs']
  if (measured !== undefined && measured !== null && !isNum(measured)) return bad('stats "measuredMs" must be a number or null', line)
  // vfxlat: end
  // noise: begin (engine 1.3.0; absent from older engines)
  const nz = value['noise']
  let noise: VoiceFxNoiseStats | null = null
  if (nz !== undefined && nz !== null) {
    if (!isRecord(nz) || typeof nz['on'] !== 'boolean' || !isNum(nz['strength']) || !isNum(nz['delayMs']) || !isNum(nz['msAvg']) || !isNum(nz['msMax'])) {
      return bad('stats "noise" has the wrong shape', line)
    }
    const speech = nz['speech']
    if (speech !== undefined && speech !== null && !isNum(speech)) return bad('stats "noise.speech" must be a number or null', line)
    // dfn: begin (engine 1.4.0; absent from 1.3.0)
    const sup = nz['suppressor']
    if (sup !== undefined && sup !== null && typeof sup !== 'string') return bad('stats "noise.suppressor" must be a string or null', line)
    for (const k of ['attenLimit', 'underruns', 'loadMs']) {
      const v = nz[k]
      if (v !== undefined && v !== null && !isNum(v)) return bad(`stats "noise.${k}" must be a number or null`, line)
    }
    const num = (k: string): number | null => (isNum(nz[k]) ? (nz[k] as number) : null)
    // dfn: end
    noise = {
      on: nz['on'],
      strength: nz['strength'],
      delayMs: nz['delayMs'],
      msAvg: nz['msAvg'],
      msMax: nz['msMax'],
      speech: isNum(speech) ? speech : null,
      // dfn: begin
      suppressor: typeof sup === 'string' ? sup : null,
      attenLimit: num('attenLimit'),
      underruns: num('underruns'),
      loadMs: num('loadMs')
      // dfn: end
    }
  }
  const cpu = value['cpuPercent']
  if (cpu !== undefined && cpu !== null && !isNum(cpu)) return bad('stats "cpuPercent" must be a number or null', line)
  // noise: end
  return {
    ok: true,
    event: {
      event: 'stats',
      ...id,
      running: value['running'] === true,
      rate: value['rate'] as number,
      blockMs: value['blockMs'] as number,
      procMsAvg: value['procMsAvg'] as number,
      procMsMax: value['procMsMax'] as number,
      pitchDelayMs: value['pitchDelayMs'] as number,
      streamLatencyMs,
      lastPreview,
      hostApi: typeof hostApi === 'string' ? hostApi : null, // vfxlat
      measuredMs: isNum(measured) ? measured : null, // vfxlat
      noise, // noise
      cpuPercent: isNum(cpu) ? cpu : null // noise
    }
  }
}
// vfxpresets: end

// mate: begin (engine 1.5.0: the "incoming" event of Clean up teammates)
function parseIncoming(value: Record<string, unknown>, id: { id?: number | string }, line: string): ParsedVoiceFxLine {
  if (typeof value['running'] !== 'boolean') return bad('incoming without a boolean "running"', line)
  const sup = value['suppressor']
  if (typeof sup !== 'string' || !(TEAMMATES_SUPPRESSORS as readonly string[]).includes(sup)) return bad('incoming "suppressor" must be off, rnnoise or deepfilter', line)
  for (const k of ['input', 'output', 'error']) {
    const v = value[k]
    if (v !== null && v !== undefined && typeof v !== 'string') return bad(`incoming "${k}" must be null or a string`, line)
  }
  const st = value['stats']
  if (!isRecord(st)) return bad('incoming without "stats"', line)
  for (const k of ['blockMs', 'procMsAvg', 'procMsMax', 'loadPercent', 'delayMs', 'underruns', 'inputOverflows', 'outputUnderflows']) {
    if (!isNum(st[k])) return bad(`incoming stats without a number "${k}"`, line)
  }
  for (const k of ['measuredMs', 'addedMs']) {
    const v = st[k]
    if (v !== null && v !== undefined && !isNum(v)) return bad(`incoming stats "${k}" must be a number or null`, line)
  }
  const level = value['level']
  const n = (k: string): number => st[k] as number
  const opt = (k: string): number | null => (isNum(st[k]) ? (st[k] as number) : null)
  return {
    ok: true,
    event: {
      event: 'incoming',
      ...id,
      running: value['running'],
      input: strOrNull(value['input']),
      output: strOrNull(value['output']),
      suppressor: sup as TeammatesSuppressor,
      error: strOrNull(value['error']),
      level: isNum(level) ? Math.max(0, Math.min(1, level)) : 0,
      stats: {
        blockMs: n('blockMs'),
        procMsAvg: n('procMsAvg'),
        procMsMax: n('procMsMax'),
        loadPercent: n('loadPercent'),
        delayMs: n('delayMs'),
        measuredMs: opt('measuredMs'),
        addedMs: opt('addedMs'),
        underruns: n('underruns'),
        inputOverflows: n('inputOverflows'),
        outputUnderflows: n('outputUnderflows')
      }
    }
  }
}
// mate: end
