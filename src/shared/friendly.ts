/**
 * The "friendly" layer: pure rules the interface uses to stay calm and plain. Nothing here touches
 * the system; every function takes what it needs and returns data, so it is unit tested
 * (tests/friendly-*.test.ts).
 *
 *  - The Dashboard "Ready check": Ready / Almost / Needs attention, with one next step.
 *  - Plain-language error text: "what happened / what to do", technical detail kept apart.
 *  - The glossary for the <Term> helper.
 * The detail levels are in levels.ts, the navigation in nav.ts, the search in search.ts and the setup
 * wizard in wizard.ts.
 */
import { notedFix, type FoundFix } from './error-text'
import { fixRank, type FixId } from './error-fixes'
import type { I18n, Translate } from './i18n'

// ---- Ready check -------------------------------------------------------------------------------

export type ReadyState = 'ready' | 'almost' | 'attention'

export interface ReadyInput {
  helper: 'safe-mode' | 'not-installed' | 'installed' | 'starting' | 'connected' | 'error'
  /** Number of games the person configured (the seeded Roblox profile counts). */
  gameCount: number
  /** What the overlay's FPS source reports. */
  overlayFps: 'presentmon' | 'unavailable'
  /** A hotkey the app could not register (taken by another program), or null. */
  hotkeyProblem: string | null
  /** Counts from the Doctor, or null while they have not been read yet or could not be read. */
  doctor: { fail: number; warn: number; audioFail: number; audioWarn: number } | null
  /** A background problem the app recorded, or null. */
  lastError: string | null
  safeMode: boolean
}

export type ReadyTarget =
  | { kind: 'page'; page: 'settings' | 'doctor' | 'library' | 'games' | 'overlay' | 'microphone' | 'boost' }
  | { kind: 'none' }

export interface ReadyReason {
  id: string
  severity: 'attention' | 'almost'
  text: string
}

export interface ReadyResult {
  state: ReadyState
  headline: string
  reasons: ReadyReason[]
  /** The single most useful next step, or null when everything is ready. */
  next: { label: string; target: ReadyTarget } | null
}

export function deriveReadyCheck(i: ReadyInput, t: Translate): ReadyResult {
  // Ordered by how useful the fix is: the first reason decides the one button.
  const reasons: (ReadyReason & { label: string; target: ReadyTarget })[] = []
  const add = (r: ReadyReason & { label: string; target: ReadyTarget }): void => {
    reasons.push(r)
  }

  if (i.helper === 'error') {
    add({ id: 'helper-error', severity: 'attention', text: t('dashboard.ready.helperError'), label: t('dashboard.ready.fixHelper'), target: { kind: 'page', page: 'settings' } })
  }
  if (i.doctor && i.doctor.audioFail > 0) {
    add({ id: 'mic-engine', severity: 'attention', text: t('dashboard.ready.micEngine'), label: t('dashboard.ready.openMic'), target: { kind: 'page', page: 'microphone' } })
  }
  if (i.doctor && i.doctor.fail - i.doctor.audioFail > 0) {
    add({ id: 'doctor-fail', severity: 'attention', text: t('dashboard.ready.doctorFail'), label: t('dashboard.ready.openDoctor'), target: { kind: 'page', page: 'doctor' } })
  }
  if (i.lastError) {
    add({ id: 'last-error', severity: 'attention', text: t('dashboard.ready.lastError'), label: t('dashboard.ready.openDoctor'), target: { kind: 'page', page: 'doctor' } })
  }
  if (i.helper === 'not-installed') {
    add({ id: 'helper-missing', severity: 'almost', text: t('dashboard.ready.helperMissing'), label: t('dashboard.ready.setUpHelper'), target: { kind: 'page', page: 'settings' } })
  }
  if (i.gameCount === 0) {
    add({ id: 'no-games', severity: 'almost', text: t('dashboard.ready.noGames'), label: t('dashboard.ready.addGame'), target: { kind: 'page', page: 'library' } })
  }
  // Safe mode switches every global hotkey off by design; that is not a problem to fix.
  if (i.hotkeyProblem && !i.safeMode) {
    add({ id: 'hotkey', severity: 'almost', text: t('dashboard.ready.hotkey'), label: t('dashboard.ready.changeHotkey'), target: { kind: 'page', page: 'settings' } })
  }
  if (i.overlayFps === 'unavailable' && i.helper !== 'not-installed' && i.helper !== 'safe-mode') {
    add({ id: 'fps', severity: 'almost', text: t('dashboard.ready.fps'), label: t('dashboard.ready.testFps'), target: { kind: 'page', page: 'doctor' } })
  }
  if (i.doctor && i.doctor.warn - i.doctor.audioWarn > 0) {
    add({ id: 'doctor-warn', severity: 'almost', text: t('dashboard.ready.doctorWarn'), label: t('dashboard.ready.openDoctor'), target: { kind: 'page', page: 'doctor' } })
  }

  const attention = reasons.some((r) => r.severity === 'attention')
  const first = reasons[0]
  if (!first) {
    return { state: 'ready', headline: t('dashboard.ready.ready'), reasons: [], next: null }
  }
  return {
    state: attention ? 'attention' : 'almost',
    headline: attention ? t('dashboard.ready.attention') : t('dashboard.ready.almost'),
    reasons: reasons.map(({ id, severity, text }) => ({ id, severity, text })),
    next: { label: first.label, target: first.target }
  }
}

// ---- Plain-language errors ---------------------------------------------------------------------

export interface PlainError {
  /** What happened, in a short sentence. */
  what: string
  /** What to do about it. */
  todo: string
  /** The original technical text, shown behind a "Details" control. */
  detail: string
}

/** The texts of a rule are `errors.rule.<id>.what` and `errors.rule.<id>.todo`. */
type ErrorRuleId = 'micSystems' | 'processList' | 'protected' | 'signature' | 'access' | 'missing' | 'helper' | 'timeout' | 'network' | 'busy' | 'disk'

interface ErrorRule {
  test: RegExp
  id: ErrorRuleId
}

/** PortAudio refusing a microphone and an output that are on different Windows audio systems. The Audio page shows the same thing with a Fix button. */
const MIC_SYSTEMS_RULE: ErrorRule = { test: /Illegal combination of I\/O devices|PaErrorCode -9993/i, id: 'micSystems' }

/** The engine's own error text, for the places that show it without a label. Only the audio-systems refusal is reworded; any other text comes back as it is. */
export function plainMicEngineError(raw: string, t: Translate): string {
  return MIC_SYSTEMS_RULE.test.test(raw) ? `${t('errors.rule.micSystems.what')} ${t('errors.rule.micSystems.todo')}` : raw
}

const ERROR_RULES: readonly ErrorRule[] = [
  MIC_SYSTEMS_RULE,
  { test: /could not read the process list/i, id: 'processList' },
  { test: /Win32 error 5(?!\d)|NTSTATUS 0xc0000022/i, id: 'protected' },
  { test: /signature not re-verified/i, id: 'signature' },
  { test: /\bEACCES\b|\bEPERM\b|access is denied|operation not permitted/i, id: 'access' },
  { test: /\bENOENT\b|no such file or directory|cannot find the (?:file|path)/i, id: 'missing' },
  { test: /helper (?:is )?not (?:connected|running|installed)/i, id: 'helper' },
  { test: /\bETIMEDOUT\b|\bERR_(?:CONNECTION_)?TIMED_OUT\b|operation timed out|did not finish in time/i, id: 'timeout' },
  { test: /\bECONNREFUSED\b|\bECONNRESET\b|\bENETUNREACH\b|\bENOTFOUND\b|\bERR_(?:INTERNET|NETWORK|NAME|CONNECTION|PROXY|ADDRESS)_\w+|network is unreachable|\bgetaddrinfo\b/i, id: 'network' },
  { test: /\bEBUSY\b|being used by another process/i, id: 'busy' },
  { test: /\bENOSPC\b|not enough space on the disk/i, id: 'disk' }
]

/** Text that was written for programmers: error codes, stack frames, Windows paths, HRESULTs. */
const TECHNICAL = /\bE[A-Z]{3,9}\b|\bERR_[A-Z_]+|0x[0-9a-f]{4,}|\bat \S+ \(|\b[A-Za-z]:\\|\bHRESULT\b|exit code \d+|\b\w*Error:|\bspawn\b/

/** Turn a technical message into a "what happened / what to do" pair; the original stays in `detail`. */
export function explainError(label: string, raw: string, t: Translate): PlainError {
  const detail = raw.trim()
  const rule = ERROR_RULES.find((r) => r.test.test(detail))
  const subject = label.trim()
  const failed = subject === '' ? t('errors.failedNoLabel') : t('errors.failed', { subject })
  if (rule) return { what: `${failed} ${t(`errors.rule.${rule.id}.what`)}`, todo: t(`errors.rule.${rule.id}.todo`), detail }
  return { what: failed, todo: t('errors.genericTodo'), detail }
}

/**
 * The pair to show for a failure, or null when the message is already written for people (the
 * main process words most of its errors that way) and should be shown as it is.
 */
export function plainErrorOrNull(label: string, raw: string, t: Translate): PlainError | null {
  const known = ERROR_RULES.some((r) => r.test.test(raw))
  if (!known && !TECHNICAL.test(raw)) return null
  return explainError(label, raw, t)
}

const RULE_FIX: Record<ErrorRuleId, FixId> = {
  micSystems: 'micSystems',
  processList: 'processList',
  protected: 'protected',
  signature: 'signature',
  access: 'access',
  missing: 'missing',
  helper: 'helper',
  timeout: 'timeout',
  network: 'network',
  busy: 'fileBusy',
  disk: 'disk'
}

/** The fix for an error text: by the key it was made with, else by a system error code in it, else null. */
export function errorFixFor(text: string): FoundFix | null {
  const noted = notedFix(text)
  const rule = ERROR_RULES.find((r) => r.test.test(text))
  // A code inside one of our texts ("could not be read: EACCES ...") says more than its general steps.
  return rule && (!noted || fixRank(noted.id) < fixRank('own')) ? { id: RULE_FIX[rule.id], area: null } : noted
}

/** The better of two answers for one text (this window's and the main process's): a real fix, then "says it all", then general steps.
 * "Start fresh" loses to any other real fix: it comes from the words around the error, and the error itself may say the file is fine.
 * Of two alike the one from a noted text wins (it has an area) over one from a code in it. */
export function betterFix(a: FoundFix | null, b: FoundFix | null): FoundFix | null {
  const rank = (f: FoundFix | null): number => (f === null ? -1 : fixRank(f.id) - (f.id === 'startFresh' ? 0.5 : 0))
  return rank(b) > rank(a) || (rank(b) === rank(a) && a?.area === null && b?.area !== null) ? b : a
}

// ---- Glossary ----------------------------------------------------------------------------------

export const GLOSSARY = {
  helper: { label: 'admin helper', text: 'A small background task you set up once with one admin prompt. It does the few things that need admin rights: the bypass, FPS capture, the power plan and a game\'s priority, DNS, power throttling and CPU sets, and the disk scan.' },
  bypass: { label: 'bypass', text: 'A program (Zapret) that changes how your connection is described to your network so blocked games and sites load. It does not change your IP address.' },
  bypassProfile: { label: 'bypass profile', text: 'A saved set of settings for the bypass. One profile can suit Roblox, another Discord.' },
  hostlist: { label: 'hostlist', text: 'A list of site names. The bypass only acts on traffic to the names on the list.' },
  windivert: { label: 'WinDivert', text: 'A Windows driver the bypass uses to look at network packets. It is why starting the bypass needs admin rights.' },
  dnsPreset: { label: 'DNS preset', text: 'DNS turns site names into addresses. A preset is a ready-made choice of DNS server, such as Cloudflare or Google. Your original setting can always be restored.' },
  dns: { label: 'DNS', text: 'The phone book of the internet: it turns a name like discord.com into the address your PC connects to.' },
  presentmon: { label: 'PresentMon', text: 'A small Intel tool that counts the frames a game shows. The overlay uses it to show FPS.' },
  etw: { label: 'ETW', text: 'Event Tracing for Windows: the part of Windows that PresentMon listens to for frame timings. Needs admin rights.' },
  fps: { label: 'FPS', text: 'Frames per second: how many pictures the game shows each second. Higher is smoother.' },
  low1: { label: '1% low', text: 'The FPS of the slowest 1% of frames. It shows stutter that the average hides. Close to your average is good.' },
  low01: { label: '0.1% low', text: 'The FPS of the very slowest frames. It catches rare, short freezes.' },
  ecoqos: { label: 'EcoQoS', text: 'A Windows power mode that runs a program on slower, energy-saving settings. Games should not be in it.' },
  jitter: { label: 'jitter', text: 'How much your ping jumps around. Low jitter feels steady even when ping is a little higher.' },
  packetLoss: { label: 'packet loss', text: 'The share of messages that never arrive. Even a small amount causes rubber-banding in online games.' },
  ping: { label: 'ping', text: 'How long a message takes to reach a server and come back, in milliseconds. Lower is better.' },
  gamma: { label: 'gamma', text: 'How bright the dark and middle tones look. Raising it makes dark games easier to see. Your original value always comes back.' },
  priority: { label: 'priority', text: 'How much attention Windows gives a program. The boost raises the game\'s priority while it runs.' },
  powerPlan: { label: 'power plan', text: 'A Windows setting that trades speed for energy saving. High performance keeps the CPU fast.' },
  safeMode: { label: 'safe mode', text: 'A mode used for demos and tests. Nothing on the PC is changed; the app only writes what it would have done.' },
  // acgate: begin
  kernelAntiCheat: { label: 'kernel-level anti-cheat', text: 'An anti-cheat that loads its own driver and watches the whole PC, not only the game. It is stricter about drivers and tools that touch other programs.' },
  testSigning: { label: 'test-signing mode', text: 'A Windows setting that lets unsigned drivers load. Several kernel anti-cheats refuse to run while it is on.' },
  secureBoot: { label: 'Secure Boot', text: 'A firmware setting that only lets trusted software start with Windows. Some newer games require it.' }
  // acgate: end
} as const

export type GlossaryId = keyof typeof GLOSSARY

// isp: begin (ISP evidence and route check wording)
// ---- ISP evidence and route check ----------------------------------------------------------------

export interface IspSummaryInput {
  measuredWindows: number
  problemWindows: number
  days: number
}

export interface IspSummaryText {
  tone: 'info' | 'ok' | 'warn'
  title: string
  text: string
}

/** One plain sentence for the top of the ISP report tab. Never says "your ISP is at fault". */
export function ispSummaryText(i: IspSummaryInput, l: Pick<I18n, 't' | 'fmt'>): IspSummaryText {
  const { t, fmt } = l
  if (i.measuredWindows === 0) {
    return { tone: 'info', title: t('network.isp.noEvidenceTitle'), text: t('network.isp.noEvidenceText') }
  }
  const share = (i.problemWindows / i.measuredWindows) * 100
  const span = t('network.isp.days', { count: i.days })
  if (i.problemWindows === 0) {
    return { tone: 'ok', title: t('network.isp.okTitle'), text: t('network.isp.okText', { minutes: i.measuredWindows, span }) }
  }
  const pct = fmt.percent(share, share < 10 && share % 1 !== 0 ? 1 : 0)
  return {
    tone: 'warn',
    title: t('network.isp.warnTitle', { count: i.problemWindows }),
    text: t('network.isp.warnText', { problems: i.problemWindows, measured: i.measuredWindows, share: pct, span })
  }
}

/** The colour of a route verdict: real problems are red, hints yellow, "fine" green, the rest neutral. */
export function routeTone(kind: 'fine' | 'real-loss' | 'real-latency' | 'suspect-loss' | 'transient' | 'inconclusive'): 'ok' | 'warn' | 'danger' | 'info' {
  switch (kind) {
    case 'fine':
    case 'transient':
      return 'ok'
    case 'real-loss':
    case 'real-latency':
      return 'danger'
    case 'suspect-loss':
      return 'warn'
    case 'inconclusive':
      return 'info'
  }
}

export function routeZoneText(zone: 'home' | 'isp' | 'internet' | 'unknown', t: Translate): string {
  return t(`network.isp.zone.${zone}`)
}

/** Why a route check failed. The main process puts the code in front of the message ("[route:busy] ..."); the words are never matched. */
export const ROUTE_FAILURES = ['cancelled', 'busy', 'unreadable', 'unresolved', 'failed'] as const
export type RouteFailure = (typeof ROUTE_FAILURES)[number]

/** The message the main process raises for a failed route check: the code, then the detail. */
export function routeFailureMessage(code: RouteFailure, detail: string): string {
  return `[route:${code}] ${detail}`
}

/** A failed or stopped route check in words a person can act on. A message without a known code is a plain failure. */
export function explainRouteFailure(raw: string, t: Translate): PlainError {
  const m = /^\[route:([a-z]+)\] ?([\s\S]*)$/.exec(raw.trim())
  const code: RouteFailure = m && (ROUTE_FAILURES as readonly string[]).includes(m[1] ?? '') ? (m[1] as RouteFailure) : 'failed'
  const detail = (m ? (m[2] ?? '') : raw).trim()
  return { what: t(`network.route.${code}.what`), todo: t(`network.route.${code}.todo`), detail }
}
// isp: end
