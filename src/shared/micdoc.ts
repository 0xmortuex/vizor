/**
 * micdoc: "Windows audio is broken for this mic". Pure pieces shared by the main process and the page:
 *
 *  - the voice changer's loop guard: a microphone that is the recording end of the very cable the voice
 *    changer plays into ("CABLE Output" while it plays to "CABLE Input"; the same for Hi-Fi Cable and
 *    CABLE-A/B) would feed the changed voice back into itself;
 *  - plain words for a PortAudio open failure ("PaErrorCode -9996 ... WDM-KS error"): which device, that
 *    Windows refused to open it, and the next step. The raw text stays in the log and the Debug view;
 *  - the verdict over what was read (read-only) from the microphone's Windows endpoint: is it enabled, and
 *    which audio effect plugins (APOs) sit on it.
 * Nothing here touches the system (tests/micdoc.test.ts).
 */
import type { Translate } from './i18n'

// ---- the loop guard ----------------------------------------------------------------------------

/** 'vb' = the plain VB-Audio Virtual Cable, 'hifi' = VB-Audio Hi-Fi Cable, 'cable-a' ... = the A+B pack. */
export type MicDocCableKind = 'vb' | 'hifi' | `cable-${string}`

/** Which cable a device name belongs to and which end it is: 'input' = where sound is played in, 'output' = where it is recorded. */
export function cableEnd(name: string): { kind: MicDocCableKind; end: 'input' | 'output' } | null {
  const n = name.replace(/^\s*\[[^\]]+\]\s*/, '').toLowerCase()
  const hifi = /\bhi-fi cable (input|output)\b/.exec(n)
  if (hifi) return { kind: 'hifi', end: hifi[1] as 'input' | 'output' }
  const ab = /\bcable-([a-z]) (input|output)\b/.exec(n)
  if (ab) return { kind: `cable-${ab[1] as string}`, end: ab[2] as 'input' | 'output' }
  const vb = /(?:^|[^-\w])cable (input|output)\b/.exec(n)
  if (vb) return { kind: 'vb', end: vb[1] as 'input' | 'output' }
  return null
}

/** True when `input` records exactly what `output` plays: the recording end of the same cable. */
export function isOwnCableLoop(input: string, output: string): boolean {
  const i = cableEnd(input)
  const o = cableEnd(output)
  return i !== null && o !== null && i.end === 'output' && o.end === 'input' && i.kind === o.kind
}

/** The microphones from a list that would loop with `output` (none when output is unknown). */
export function loopInputs(inputs: readonly string[], output: string | null): string[] {
  return output === null ? [] : inputs.filter((i) => isOwnCableLoop(i, output))
}

// ---- PortAudio open failures -----------------------------------------------------------------------

export type MicDocOpenSide = 'input' | 'output' | 'both'

export interface PaOpenFailure {
  /** PortAudio's error number (-9996 invalid device, -9999 host error ...), null when the text has none. */
  code: number | null
  /** Which side failed, as far as the engine's text says. */
  side: MicDocOpenSide
}

/** -9993 ("Illegal combination of I/O devices") has its own explanation and Fix button (shared/friendly.ts); it is not this. */
const ILLEGAL_COMBINATION = /PaErrorCode -9993|Illegal combination of I\/O devices/i
const OPEN_FAILURE = /PaErrorCode\s*-?\d+|Error opening (?:Input|Output)?Stream|Unanticipated host error|Invalid device|Device unavailable|did not open the microphone/i

/** A PortAudio stream that Windows would not open, from the engine's error text; null for any other text. */
export function parsePaOpenFailure(raw: string | null | undefined): PaOpenFailure | null {
  if (!raw || ILLEGAL_COMBINATION.test(raw) || !OPEN_FAILURE.test(raw)) return null
  const m = /PaErrorCode\s*(-?\d+)/i.exec(raw)
  const code = m ? Number(m[1]) : null
  const input = /did not open the microphone|InputStream|could not open (?:the )?(?:input|microphone)/i.test(raw)
  const output = /the output "[^"]*" could not be opened|OutputStream|could not open (?:the )?output/i.test(raw)
  const together = /could not be opened together/i.test(raw)
  const side: MicDocOpenSide = together ? 'both' : input && !output ? 'input' : output && !input ? 'output' : 'both'
  return { code, side }
}

/** An engine device name without the "[Windows WASAPI] " in front, as people see it in Windows. */
export function bareDeviceName(name: string): string {
  return name.replace(/^\s*\[[^\]]+\]\s*/, '').trim()
}

/**
 * The plain sentence for a PortAudio open failure: which device, that Windows refused to open it, the next
 * step. Null when the text is not such a failure (it is then shown as it is).
 */
export function plainOpenError(raw: string | null | undefined, devices: { input: string | null; output: string | null }, t: Translate): string | null {
  const f = parsePaOpenFailure(raw)
  if (f === null) return null
  const input = devices.input === null ? t('micdoc.open.unknownMic') : bareDeviceName(devices.input)
  const output = devices.output === null ? t('micdoc.open.unknownOutput') : bareDeviceName(devices.output)
  if (f.side === 'output') return t('micdoc.open.output', { output })
  if (f.side === 'input') return t('micdoc.open.input', { input })
  return t('micdoc.open.both', { input, output })
}

// ---- the endpoint check ----------------------------------------------------------------------------

export type MicDocEndpointState = 'active' | 'disabled' | 'notPresent' | 'unplugged' | 'unknown'

/** MMDevices DeviceState: the low four bits (the high bits are flags). */
export function endpointState(deviceState: number | null): MicDocEndpointState {
  if (deviceState === null) return 'unknown'
  switch (deviceState & 0xf) {
    case 1:
      return 'active'
    case 2:
      return 'disabled'
    case 4:
      return 'notPresent'
    case 8:
      return 'unplugged'
    default:
      return 'unknown'
  }
}

export interface MicDocEffect {
  /** What people call it ("Voice Clarity", "Sonar APO"), or the raw name Windows has for it. */
  name: string
  /** The CLSID or the software component's instance id, for the Debug view. */
  ref: string
}

export interface MicDocEndpoint {
  /** The endpoint id under MMDevices\Audio\Capture ("{243ded93-...}"). */
  id: string
  /** The name apps see: "Kulaklık Mikrofon Bölümü (SteelSeries Arctis Nova 5)". */
  name: string
  state: MicDocEndpointState
  /** "Audio enhancements" switched off for this mic (Windows' Disable_SysFx). */
  enhancementsOff: boolean
  /** The effect plugins (APOs) listed in the endpoint's FxProperties, Windows' own ones left out. */
  effects: MicDocEffect[]
}

export interface MicDocCheck {
  /** The microphone that was checked (as the engine named it). */
  device: string
  /** null: Windows lists no recording device by that name. */
  endpoint: MicDocEndpoint | null
  /** Audio effect plugin packages installed on the PC (software components of the AudioProcessingObject class). */
  installed: string[]
  /** The read failed: said, never turned into "nothing found". */
  error: string | null
  at: string
}

export type MicDocProblemKind = 'openFailed' | 'silent'

export interface MicDocProblem {
  /** Which part of Vizor saw it. */
  source: 'voicefx' | 'mic'
  kind: MicDocProblemKind
  /** The microphone, as the engine named it. */
  device: string
  /** The engine's own text (Debug only). */
  detail: string
  at: string
}

export type MicDocRestartPhase = 'idle' | 'running' | 'ok' | 'failed'

export interface MicDocRestartStep {
  id: 'stopMic' | 'stopVoiceFx' | 'services' | 'startMic' | 'startVoiceFx'
  ok: boolean
  text: string
}

export interface MicDocRestart {
  phase: MicDocRestartPhase
  /** One plain sentence about the last restart, or null before one. */
  message: string | null
  steps: MicDocRestartStep[]
}

export interface MicDocState {
  problem: MicDocProblem | null
  check: MicDocCheck | null
  /** A check is running. */
  checking: boolean
  restart: MicDocRestart
  safeMode: boolean
}

export type MicDocVerdictKind = 'silent' | 'effects' | 'disabled' | 'notFound' | 'noEffects' | 'unreadable'

export interface MicDocVerdict {
  kind: MicDocVerdictKind
  /** The mic as people see it. */
  device: string
  /** The effect plugins named in the sentence. */
  found: string[]
  title: string
  text: string
  todo: string
}

/** Known effect plugins, matched on the name or the reference Windows has for them. */
const KNOWN_EFFECTS: readonly { test: RegExp; name: string }[] = [
  { test: /vocaeffectpack|voice clarity/i, name: 'Voice Clarity' },
  { test: /sonar/i, name: 'Sonar APO' },
  { test: /nahimic|a-volute/i, name: 'Nahimic' },
  { test: /dolby/i, name: 'Dolby' },
  { test: /\bdts\b/i, name: 'DTS' },
  { test: /waves|maxxaudio/i, name: 'Waves MaxxAudio' },
  { test: /realtek/i, name: 'Realtek Audio Effects' },
  { test: /nvidia broadcast|nvidia rtx voice/i, name: 'NVIDIA Broadcast' },
  { test: /krisp/i, name: 'Krisp' },
  { test: /equalizer ?apo/i, name: 'Equalizer APO' },
  { test: /blue vo!?ce|g hub/i, name: 'Logitech Blue VO!CE' },
  { test: /razer|thx spatial/i, name: 'Razer THX' }
]

/** The name people know an effect plugin by, from its Windows name and reference. */
export function knownEffectName(name: string, ref = ''): string {
  return KNOWN_EFFECTS.find((k) => k.test.test(name) || k.test.test(ref))?.name ?? name
}

/** Effects on the mic first, then plugins installed on the PC, each name once. */
export function foundEffects(check: MicDocCheck): string[] {
  const names = [...(check.endpoint?.effects.map((e) => knownEffectName(e.name, e.ref)) ?? []), ...check.installed.map((n) => knownEffectName(n))]
  return [...new Set(names.filter((n) => n.trim() !== ''))]
}

/** What the check says, in words; null before a problem was seen and checked. */
export function micDocVerdict(problem: MicDocProblem | null, check: MicDocCheck | null, t: Translate): MicDocVerdict | null {
  if (problem === null || check === null) return null
  const device = bareDeviceName(problem.device)
  if (check.error !== null) {
    return { kind: 'unreadable', device, found: [], title: t('micdoc.verdict.title', { device }), text: t('micdoc.verdict.unreadable', { error: check.error }), todo: t('micdoc.verdict.todoRestart') }
  }
  if (check.endpoint === null) {
    return { kind: 'notFound', device, found: [], title: t('micdoc.verdict.notFoundTitle', { device }), text: t('micdoc.verdict.notFound', { device }), todo: t('micdoc.verdict.todoNotFound') }
  }
  if (check.endpoint.state !== 'active') {
    return {
      kind: 'disabled',
      device,
      found: [],
      title: t('micdoc.verdict.disabledTitle', { device }),
      text: t('micdoc.verdict.disabled', { device, state: t(`micdoc.state.${check.endpoint.state}`) }),
      todo: t('micdoc.verdict.todoDisabled')
    }
  }
  // Opened fine but nothing but silence: most often a wireless headset that is off or asleep (it stays listed in Windows).
  if (problem.kind === 'silent') {
    return { kind: 'silent', device, found: [], title: t('micdoc.verdict.silentTitle', { device }), text: t('micdoc.verdict.silent'), todo: t('micdoc.verdict.todoSilent') }
  }
  const found = foundEffects(check)
  if (found.length > 0) {
    return {
      kind: 'effects',
      device,
      found,
      title: t('micdoc.verdict.title', { device }),
      text: t('micdoc.verdict.effects', { found: found.join(', ') }),
      todo: check.endpoint.enhancementsOff ? t('micdoc.verdict.todoEffectsOff') : t('micdoc.verdict.todoEffects')
    }
  }
  return { kind: 'noEffects', device, found: [], title: t('micdoc.verdict.title', { device }), text: t('micdoc.verdict.noEffects'), todo: t('micdoc.verdict.todoRestart') }
}

// ---- matching an engine name to a Windows endpoint ----------------------------------------------------

export interface RawEndpoint {
  id: string
  deviceState: number | null
  /** PKEY_Device_DeviceDesc: "Kulaklık Mikrofon Bölümü". */
  desc: string
  /** PKEY_DeviceInterface_FriendlyName: "SteelSeries Arctis Nova 5". */
  iface: string
}

/** The name apps see for an endpoint: "desc (iface)". */
export function endpointName(e: Pick<RawEndpoint, 'desc' | 'iface'>): string {
  return e.iface.trim() === '' ? e.desc.trim() : `${e.desc.trim()} (${e.iface.trim()})`
}

/** MME cuts names at 31 characters (30 when that leaves a space at the end). */
const MME_NAME_LENGTH = 30

/**
 * The endpoint an engine device name stands for: the exact name, else a unique endpoint whose name starts
 * with a cut (MME) name. Present endpoints win over ones Windows only remembers. Null when none fits.
 */
export function matchEndpoint<E extends RawEndpoint>(device: string, endpoints: readonly E[]): E | null {
  const want = bareDeviceName(device).toLowerCase()
  if (want === '') return null
  const rank = (e: E): number => (endpointState(e.deviceState) === 'active' ? 0 : 1)
  const exact = endpoints.filter((e) => endpointName(e).toLowerCase() === want).sort((a, b) => rank(a) - rank(b))
  if (exact[0]) return exact[0]
  if (want.length < MME_NAME_LENGTH) return null
  const cut = endpoints.filter((e) => endpointName(e).toLowerCase().startsWith(want)).sort((a, b) => rank(a) - rank(b))
  const best = cut.filter((e) => rank(e) === rank(cut[0] as E))
  return best.length === 1 ? (best[0] ?? null) : null
}
