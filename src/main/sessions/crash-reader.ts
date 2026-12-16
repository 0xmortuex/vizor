/**
 * crash: reads the Application event log for a game's crash record, read only (Get-WinEvent). Safe mode never
 * reads the log: VIZOR_CRASH_FIXTURE=<module> (safe mode only) makes every game exit read as a crash in that
 * module, so the notification, the History row and the Doctor view can be shown without a crash.
 */
import { CRASH_LOOKBACK_MS, pickCrash, type CrashInfo, type RawCrashEvent } from '../../shared/crash'
import type { SessionRecord } from '../../shared/sessions'
import { runPowerShell } from '../exec'

/** Runs a PowerShell script and returns its output (runPowerShell in the app; a stub in tests). */
export type PowerShellRunner = (script: string, timeoutMs: number) => Promise<string>

function psDate(ms: number): string {
  return `[DateTimeOffset]::Parse('${new Date(ms).toISOString()}').LocalDateTime`
}

/** The Get-WinEvent script: Application Error 1000 and WER 1001 between the two times, as JSON (an empty log window is "[]"). */
export function crashEventsScript(fromMs: number, toMs: number): string {
  return [
    `$f = @{ LogName = 'Application'; ProviderName = 'Application Error', 'Windows Error Reporting'; Id = 1000, 1001; StartTime = ${psDate(fromMs)}; EndTime = ${psDate(toMs)} }`,
    `$e = @(Get-WinEvent -FilterHashtable $f -ErrorAction SilentlyContinue -ErrorVariable bad)`,
    // "No events were found" is the normal answer; any other error is raised.
    `$bad = @($bad | Where-Object { $_.FullyQualifiedErrorId -notlike 'NoMatchingEventsFound*' })`,
    `if ($bad.Count -gt 0) { throw $bad[0] }`,
    `ConvertTo-Json -Compress -Depth 3 -InputObject @($e | ForEach-Object { @{ id = $_.Id; provider = $_.ProviderName; at = $_.TimeCreated.ToUniversalTime().ToString('o'); props = @($_.Properties | ForEach-Object { [string]$_.Value }) } })`
  ].join('\n')
}

/** The reader's JSON as events. Raises on anything that is not the expected shape. */
export function parseCrashEvents(stdout: string): RawCrashEvent[] {
  const text = stdout.trim()
  const raw: unknown = JSON.parse(text === '' ? '[]' : text)
  if (!Array.isArray(raw)) throw new Error(`unexpected event log answer: ${text.slice(0, 120)}`)
  return raw.map((r: unknown) => {
    const e = r as { id?: unknown; provider?: unknown; at?: unknown; props?: unknown }
    if (typeof e.id !== 'number' || typeof e.provider !== 'string' || typeof e.at !== 'string' || !Array.isArray(e.props)) throw new Error(`unexpected event log entry: ${JSON.stringify(r).slice(0, 120)}`)
    const at = new Date(e.at)
    if (Number.isNaN(at.getTime())) throw new Error(`unexpected event time: ${e.at}`)
    return { id: e.id, provider: e.provider, at: at.toISOString(), props: e.props.map((p) => String(p)) }
  })
}

/** The crash record of a session's game, or null when Windows has none (closed normally, or killed). */
export async function findCrash(run: PowerShellRunner, rec: SessionRecord, nowMs: number): Promise<CrashInfo | null> {
  const end = Date.parse(rec.endedAt)
  const from = Math.max(Date.parse(rec.startedAt), end - CRASH_LOOKBACK_MS)
  const stdout = await run(crashEventsScript(from, Math.max(end, nowMs) + 60_000), 15_000)
  return pickCrash(parseCrashEvents(stdout), rec.exe)
}

/** The reader the app uses: the real log, nothing in safe mode, or the fixture crash. */
export function crashFinder(safeMode: boolean, fixtureModule: string | undefined, now: () => number): (rec: SessionRecord) => Promise<CrashInfo | null> {
  if (!safeMode) return (rec) => findCrash(runPowerShell, rec, now())
  if (!fixtureModule) return () => Promise.resolve(null)
  return (rec) => Promise.resolve({ at: rec.endedAt, module: fixtureModule, modulePath: `C:\\Windows\\System32\\${fixtureModule}`, code: '0xc0000005' })
}
