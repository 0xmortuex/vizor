/**
 * crash: the game crash finder. When a tracked game exits, main reads Windows' crash record for its exe from
 * the Application event log (Application Error 1000, Windows Error Reporting 1001 APPCRASH; read only,
 * src/main/sessions/crash-reader.ts) and the session keeps what failed (sessions.json version 6). Everything
 * that decides anything is a pure function here: which event is the game's crash, what the failing module
 * means in plain words, and the Doctor's grouping by cause. No event = no crash: a game closed normally or
 * killed shows nothing.
 */
import { z } from 'zod'
import type { Translate } from './i18n'
import { shownDriverVersion } from './driver'
import type { SessionRecord } from './sessions'

/** What Windows recorded about one crash of the session's game. */
export const crashSchema = z
  .object({
    /** When Windows logged it. */
    at: z.iso.datetime(),
    /** The faulting module's file name, e.g. "nvwgf2umx.dll" or the game's own exe. */
    module: z.string().min(1).max(260),
    /** Its full path; empty when only the Windows Error Reporting event was found (it has no path). */
    modulePath: z.string().max(520),
    /** The exception code, e.g. "0xc0000005"; empty when Windows did not give one. */
    code: z.string().max(20),
    /** The graphics driver changed since the last session that did not crash: the driver it changed to. */
    newDriver: z.string().min(1).max(40).optional()
  })
  .strict()
export type CrashInfo = z.infer<typeof crashSchema>

/** One event as the reader returns it: the event id, its provider, its time (ISO) and its properties as text. */
export interface RawCrashEvent {
  id: number
  provider: string
  at: string
  props: string[]
}

/** How far before the session's end a crash record still belongs to it (the game can hang a while before it is gone). */
export const CRASH_LOOKBACK_MS = 5 * 60_000

function code(raw: string | undefined): string {
  const c = (raw ?? '').trim().toLowerCase().replace(/^0x/, '')
  return /^[0-9a-f]{1,16}$/.test(c) ? `0x${c}` : ''
}

/** One event as a crash of `exe`, or null when it is about another program (or is not a crash record). */
export function crashFromEvent(e: RawCrashEvent, exe: string): CrashInfo | null {
  const want = exe.toLowerCase()
  if (e.id === 1000 && e.provider === 'Application Error') {
    // 0 app, 1 app version, 2 app time stamp, 3 module, 4 module version, 5 module time stamp, 6 exception code, ... 11 module path
    const [app, , , module, , , exc] = e.props
    if (app?.toLowerCase() !== want || !module) return null
    return { at: e.at, module: module.slice(0, 260), modulePath: (e.props[11] ?? '').slice(0, 520), code: code(exc) }
  }
  if (e.id === 1001 && e.provider === 'Windows Error Reporting' && e.props[2] === 'APPCRASH') {
    // 5 P1 app, 6 P2 app version, 7 P3 app time stamp, 8 P4 module, 9 P5, 10 P6, 11 P7 exception code
    const app = e.props[5]
    const module = e.props[8]
    if (app?.toLowerCase() !== want || !module) return null
    return { at: e.at, module: module.slice(0, 260), modulePath: '', code: code(e.props[11]) }
  }
  return null
}

/** The game's crash among the events read: the newest one; an Application Error (it has the path) beats a WER record of the same crash. */
export function pickCrash(events: readonly RawCrashEvent[], exe: string): CrashInfo | null {
  const all = events.map((e) => crashFromEvent(e, exe)).filter((c): c is CrashInfo => c !== null)
  const newest = all.reduce<CrashInfo | null>((a, c) => (a === null || Date.parse(c.at) > Date.parse(a.at) ? c : a), null)
  if (newest === null || newest.modulePath !== '') return newest
  return all.find((c) => c.modulePath !== '' && Math.abs(Date.parse(c.at) - Date.parse(newest.at)) <= 60_000) ?? newest
}

export type CrashCause =
  | { kind: 'gpu'; vendor: 'NVIDIA' | 'AMD' | 'Intel' }
  | { kind: 'game' }
  | { kind: 'windows' }
  | { kind: 'anticheat'; name: string }
  | { kind: 'overlay'; name: string }
  | { kind: 'other'; module: string }

const GPU: readonly [RegExp, 'NVIDIA' | 'AMD' | 'Intel'][] = [
  [/^(nvwgf2um|nvoglv|nvd3dum)/, 'NVIDIA'],
  [/^(atidxx|amdxx|atio6axx)/, 'AMD'],
  [/^(igd10|igdumd|igxel)/, 'Intel']
]
const WINDOWS = new Set(['ntdll.dll', 'kernelbase.dll', 'ucrtbase.dll'])
const ANTICHEAT: readonly [RegExp, string][] = [
  [/^easyanticheat/, 'Easy Anti-Cheat'],
  [/^beclient/, 'BattlEye']
]
const OVERLAY: readonly [RegExp, string][] = [
  [/^discordhook/, 'Discord'],
  [/^gameoverlayrenderer/, 'Steam'],
  [/^nvspcap/, 'NVIDIA'],
  [/^rtsshooks/, 'RivaTuner'],
  [/^graphics-hook/, 'OBS'],
  [/^ow-graphics-hook/, 'Overwolf']
]

/** What the failing module is, in plain words. */
export function crashCause(module: string, exe: string): CrashCause {
  const m = module.toLowerCase()
  if (m === exe.toLowerCase()) return { kind: 'game' }
  for (const [re, vendor] of GPU) if (re.test(m)) return { kind: 'gpu', vendor }
  if (WINDOWS.has(m)) return { kind: 'windows' }
  for (const [re, name] of ANTICHEAT) if (re.test(m)) return { kind: 'anticheat', name }
  for (const [re, name] of OVERLAY) if (re.test(m)) return { kind: 'overlay', name }
  return { kind: 'other', module }
}

/** The same cause, as one key (for grouping). */
export function causeKey(c: CrashCause): string {
  if (c.kind === 'gpu') return `gpu:${c.vendor}`
  if (c.kind === 'anticheat' || c.kind === 'overlay') return `${c.kind}:${c.name}`
  if (c.kind === 'other') return `other:${c.module.toLowerCase()}`
  return c.kind
}

/** "the NVIDIA graphics driver", "the game itself", ... */
export function causeText(t: Translate, c: CrashCause): string {
  switch (c.kind) {
    case 'gpu':
      return t('sessions.crash.cause.gpu', { vendor: c.vendor })
    case 'game':
      return t('sessions.crash.cause.game')
    case 'windows':
      return t('sessions.crash.cause.windows')
    case 'anticheat':
      return t('sessions.crash.cause.anticheat', { name: c.name })
    case 'overlay':
      return t('sessions.crash.cause.overlay', { name: c.name })
    case 'other':
      return c.module
  }
}

/** One line of advice for the cause. A graphics driver that changed before the crash: try the one before it. */
export function causeAdvice(t: Translate, c: CrashCause, newDriver?: string): string {
  if (c.kind === 'gpu') return newDriver ? t('sessions.crash.advice.gpuNew', { version: shownDriverVersion(newDriver) }) : t('sessions.crash.advice.gpu')
  if (c.kind === 'anticheat' || c.kind === 'overlay') return t(`sessions.crash.advice.${c.kind}`, { name: c.name })
  return t(`sessions.crash.advice.${c.kind}`)
}

/**
 * The driver the game crashed on, when it changed since the last session (any game) that did not crash.
 * `earlier` is the history before this session, oldest first. Unknown drivers are never a change.
 */
export function newDriverFor(earlier: readonly SessionRecord[], driver: string | undefined): string | undefined {
  if (!driver) return undefined
  for (let i = earlier.length - 1; i >= 0; i--) {
    const s = earlier[i] as SessionRecord
    if (s.crash || !s.context?.gpuDriver) continue
    return s.context.gpuDriver === driver ? undefined : driver
  }
  return undefined
}

/** Whether this is the first crash on `newDriver` in the history before it (oldest first). */
export function firstOnDriver(earlier: readonly SessionRecord[], newDriver: string): boolean {
  return !earlier.some((s) => s.crash?.newDriver === newDriver)
}

export interface CrashGroup {
  key: string
  cause: CrashCause
  count: number
  /** Each game with how often it crashed this way, most first. */
  games: { name: string; count: number }[]
  /** The modules seen (usually one). */
  modules: string[]
  /** Every crash of the group came after a change to this driver. */
  allSinceDriver: string | null
  /** Newest crash time (ISO). */
  last: string
}

/** How long the Doctor looks back. */
export const CRASH_RECENT_MS = 30 * 24 * 60 * 60_000

/** Recent crashes grouped by cause, the most frequent first (ties: the newest first). */
export function groupCrashes(sessions: readonly SessionRecord[], now: number): CrashGroup[] {
  const groups = new Map<string, CrashGroup>()
  for (const s of sessions) {
    if (!s.crash || now - Date.parse(s.crash.at) > CRASH_RECENT_MS) continue
    const cause = crashCause(s.crash.module, s.exe)
    const key = causeKey(cause)
    const g = groups.get(key) ?? { key, cause, count: 0, games: [], modules: [], allSinceDriver: s.crash.newDriver ?? null, last: s.crash.at }
    g.count++
    const game = g.games.find((x) => x.name === s.gameName)
    if (game) game.count++
    else g.games.push({ name: s.gameName, count: 1 })
    if (!g.modules.includes(s.crash.module)) g.modules.push(s.crash.module)
    if (g.allSinceDriver !== (s.crash.newDriver ?? null)) g.allSinceDriver = null
    if (Date.parse(s.crash.at) > Date.parse(g.last)) g.last = s.crash.at
    groups.set(key, g)
  }
  const out = [...groups.values()]
  for (const g of out) g.games.sort((a, b) => b.count - a.count)
  return out.sort((a, b) => b.count - a.count || Date.parse(b.last) - Date.parse(a.last))
}

// verify: begin
/** "Verify game files" is offered: this crash is the game's own, and that game crashed in its own files twice or more in the last 30 days (this one counted). */
export function suggestVerify(sessions: readonly SessionRecord[], s: SessionRecord, now: number): boolean {
  const ownRecent = (x: SessionRecord): boolean => !!x.crash && now - Date.parse(x.crash.at) <= CRASH_RECENT_MS && crashCause(x.crash.module, x.exe).kind === 'game'
  return ownRecent(s) && sessions.filter((x) => x.gameId === s.gameId && ownRecent(x)).length >= 2
}
// verify: end

/** "Copy details": the plain facts, for a forum post or a support ticket. */
export function crashDetails(t: Translate, s: SessionRecord, crash: CrashInfo): string {
  const cause = crashCause(crash.module, s.exe)
  return [
    `${s.gameName} (${s.exe})`,
    t('sessions.crash.copy.time', { time: crash.at }),
    t('sessions.crash.copy.module', { module: crash.module }),
    ...(crash.modulePath ? [t('sessions.crash.copy.path', { path: crash.modulePath })] : []),
    ...(crash.code ? [t('sessions.crash.copy.code', { code: crash.code })] : []),
    t('sessions.crash.copy.cause', { cause: causeText(t, cause) }),
    ...(s.context?.gpuDriver ? [t('sessions.crash.copy.driver', { version: withRaw(s.context.gpuDriver) })] : [])
  ].join('\n')
}

/** A copied report keeps Windows' form too (it is what search results and bug reports use): "591.44 (32.0.15.9144)". */
function withRaw(windowsVersion: string): string {
  const shown = shownDriverVersion(windowsVersion)
  return shown === windowsVersion ? shown : `${shown} (${windowsVersion})`
}
