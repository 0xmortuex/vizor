/**
 * startfail: checks a game that closed right after starting for Microsoft runtime DLLs it needs and the PC
 * does not have (src/shared/startfail.ts decides; this file reads). Read only: the game's .exe headers, file
 * existence, and the System event log's Application Popup 26 (Get-WinEvent). Safe mode reads nothing:
 * VIZOR_STARTFAIL_FIXTURE=[32:|64:]<dll>[,<dll>...] (safe mode only) makes every quick game exit read as
 * missing those DLLs, so the notification and the History row can be shown without a broken game.
 */
import fs from 'node:fs'
import path from 'node:path'
import {
  isResolvedByWindows,
  POPUP_WINDOW_MS,
  popupDlls,
  readPeImports,
  runtimeFor,
  startFailTrigger,
  type Bits,
  type RawPopupEvent,
  type ReadAt,
  type StartFailInfo
} from '../../shared/startfail'
import type { SessionRecord } from '../../shared/sessions'
import { runPowerShell } from '../exec'
import type { PowerShellRunner } from './crash-reader'

function psDate(ms: number): string {
  return `[DateTimeOffset]::Parse('${new Date(ms).toISOString()}').LocalDateTime`
}

/** The Get-WinEvent script: Application Popup 26 between the two times, as JSON (none is "[]"). */
export function popupEventsScript(fromMs: number, toMs: number): string {
  return [
    `$f = @{ LogName = 'System'; ProviderName = 'Application Popup'; Id = 26; StartTime = ${psDate(fromMs)}; EndTime = ${psDate(toMs)} }`,
    `$e = @(Get-WinEvent -FilterHashtable $f -ErrorAction SilentlyContinue -ErrorVariable bad)`,
    // "No events were found" is the normal answer; any other error is raised.
    `$bad = @($bad | Where-Object { $_.FullyQualifiedErrorId -notlike 'NoMatchingEventsFound*' })`,
    `if ($bad.Count -gt 0) { throw $bad[0] }`,
    `ConvertTo-Json -Compress -Depth 3 -InputObject @($e | ForEach-Object { @{ at = $_.TimeCreated.ToUniversalTime().ToString('o'); props = @($_.Properties | ForEach-Object { [string]$_.Value }) } })`
  ].join('\n')
}

/** The reader's JSON as events. Raises on anything that is not the expected shape. */
export function parsePopupEvents(stdout: string): RawPopupEvent[] {
  const text = stdout.trim()
  const raw: unknown = JSON.parse(text === '' ? '[]' : text)
  if (!Array.isArray(raw)) throw new Error(`unexpected event log answer: ${text.slice(0, 120)}`)
  return raw.map((r: unknown) => {
    const e = r as { at?: unknown; props?: unknown }
    if (typeof e.at !== 'string' || !Array.isArray(e.props)) throw new Error(`unexpected event log entry: ${JSON.stringify(r).slice(0, 120)}`)
    return { at: e.at, props: e.props.map((p) => String(p)) }
  })
}

/** Reads parts of a file (the import table of a 100 MB game is a few KB). */
function withFile<T>(file: string, fn: (read: ReadAt) => T): T {
  const fd = fs.openSync(file, 'r')
  try {
    return fn((offset, length) => {
      const b = Buffer.alloc(length)
      const n = fs.readSync(fd, b, 0, length, offset)
      return b.subarray(0, n)
    })
  } finally {
    fs.closeSync(fd)
  }
}

export interface DllLookup {
  /** The program's imports (raises when it is not an x86/x64 program). */
  imports: (file: string) => { bits: Bits; dlls: string[]; delayed: string[] }
  exists: (file: string) => boolean
  /** %SystemRoot%, e.g. C:\Windows. */
  windowsDir: string
  /** The PATH folders. */
  pathDirs: readonly string[]
}

/** The real lookup: the file's headers, fs.existsSync, the process environment. Raises when SystemRoot is not set. */
export function realDllLookup(): DllLookup {
  const windowsDir = process.env['SystemRoot']
  if (!windowsDir) throw new Error('SystemRoot is not set')
  return {
    imports: (file) => withFile(file, readPeImports),
    exists: (file) => fs.existsSync(file),
    windowsDir,
    pathDirs: (process.env['PATH'] ?? '').split(';').filter((d) => d.trim() !== '')
  }
}

/** At most this many of the game's own DLLs are opened to see what they need (one level deep). */
const MAX_OWN_DLLS = 64

/**
 * The DLLs `exe` (and the game's own DLLs next to it, one level deep) needs that are in none of the places
 * Windows looks: the game folder, System32 (64-bit) / SysWOW64 (32-bit), the Windows folder, PATH.
 * `extra` are names Windows' popup named. shortcut: DLLs found through an app manifest or a private
 * probing folder are reported missing, upgrade if a real game shows that.
 */
export function missingDlls(l: DllLookup, exe: string, extra: readonly string[]): { bits: Bits; missing: string[] } {
  const own = (file: string): { bits: Bits; dlls: string[] } => {
    const r = l.imports(file)
    // delay-loaded DLLs can be optional (loaded only if present): only the Microsoft runtimes among them count
    return { bits: r.bits, dlls: [...r.dlls, ...r.delayed.filter((n) => runtimeFor(n) !== null)] }
  }
  const { bits, dlls } = own(exe)
  const gameDir = path.dirname(exe)
  const systemDir = path.join(l.windowsDir, bits === 64 ? 'System32' : 'SysWOW64')
  const dirs = [gameDir, systemDir, l.windowsDir, ...l.pathDirs]
  const find = (dll: string): string | null => {
    for (const d of dirs) {
      const f = path.join(d, dll)
      if (l.exists(f)) return f
    }
    return null
  }
  const missing: string[] = []
  const seen = new Set<string>()
  let opened = 0
  const visit = (names: readonly string[], deeper: boolean): void => {
    for (const name of names) {
      const key = name.toLowerCase()
      if (seen.has(key) || isResolvedByWindows(key)) continue
      seen.add(key)
      const at = find(name)
      if (at === null) missing.push(key)
      else if (deeper && path.dirname(at).toLowerCase() === gameDir.toLowerCase() && opened < MAX_OWN_DLLS) {
        opened++
        visit(own(at).dlls, false)
      }
    }
  }
  visit([...dlls, ...extra], true)
  return { bits, missing }
}

export interface StartFailDeps {
  run: PowerShellRunner
  lookup: () => DllLookup
  now: () => number
  /** A game that could not be checked (its program path is not known): logged, not a problem to raise. */
  log: (line: string) => void
}

/** The start failure of a finished session, or null when it is not one (or nothing is missing). */
export async function findStartFail(d: StartFailDeps, rec: SessionRecord, exePath: string | null): Promise<StartFailInfo | null> {
  const trigger = startFailTrigger(rec)
  if (trigger === null) return null
  if (exePath === null) {
    d.log(`start check: ${rec.gameName} (${rec.exe}) closed right after starting, but its program path was not read at the start; not checked`)
    return null
  }
  const start = Date.parse(rec.startedAt)
  const from = start - 10_000
  const to = Math.min(Date.parse(rec.endedAt), start + POPUP_WINDOW_MS) + 10_000
  const stdout = await d.run(popupEventsScript(from, to), 15_000)
  const named = popupDlls(parsePopupEvents(stdout), rec.exe, from, to)
  if (trigger === 'popup' && named === null) return null
  const { bits, missing } = missingDlls(d.lookup(), exePath, named ?? [])
  if (missing.length === 0) return null
  return { at: new Date(d.now()).toISOString(), bits, missing: missing.slice(0, 32).map((dll) => ({ dll: dll.slice(0, 260), runtime: runtimeFor(dll) })) }
}

/** The fixture: "[32:|64:]a.dll,b.dll". Raises on an empty list. */
export function parseStartFailFixture(value: string): { bits: Bits; dlls: string[] } {
  const m = /^(?:(32|64):)?(.*)$/.exec(value.trim()) as RegExpExecArray
  const dlls = (m[2] ?? '').split(',').map((s) => s.trim().toLowerCase()).filter((s) => s !== '')
  if (dlls.length === 0) throw new Error(`VIZOR_STARTFAIL_FIXTURE names no DLL: "${value}"`)
  return { bits: m[1] === '64' ? 64 : 32, dlls }
}

/** The finder the app uses: the real check, nothing in safe mode, or the fixture's DLLs on every quick exit. */
export function startFailFinder(safeMode: boolean, fixture: string | undefined, log: (line: string) => void): (rec: SessionRecord, exePath: string | null) => Promise<StartFailInfo | null> {
  if (!safeMode) return (rec, exePath) => findStartFail({ run: runPowerShell, lookup: realDllLookup, now: () => Date.now(), log }, rec, exePath)
  if (!fixture) return () => Promise.resolve(null)
  const fx = parseStartFailFixture(fixture)
  return (rec) => Promise.resolve(startFailTrigger(rec) === 'quick' ? { at: rec.endedAt, bits: fx.bits, missing: fx.dlls.map((dll) => ({ dll, runtime: runtimeFor(dll) })) } : null)
}
