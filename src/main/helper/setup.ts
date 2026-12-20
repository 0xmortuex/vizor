/**
 * First-run setup of the admin helper: one scheduled task with "run with
 * highest privileges" and no trigger (it only runs when the app asks for it).
 *
 * The owner clicks "Set up admin helper"; the app then starts PowerShell,
 * which uses Start-Process -Verb RunAs (one UAC prompt) to run an elevated
 * PowerShell that writes the task XML to %SystemRoot%\Temp and calls
 * `schtasks /create /xml`. Everything here only BUILDS those strings; the one
 * function that runs them (runElevated) is only called from the setup button.
 */
import crypto from 'node:crypto'
import fs from 'node:fs'
import { t } from '../i18n'
import { HELPER_FLAG, HELPER_TASK_NAME } from '../../shared/app'
import { ExecError, runFile, runPowerShell } from '../exec'

/** Task Scheduler priority the helper task is registered with (4 = normal; 7, the default, is below normal). */
export const HELPER_TASK_PRIORITY = 4

export function xmlEscape(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')
}

/** PowerShell single-quoted literal. */
export function psQuote(s: string): string {
  return `'${s.replace(/'/g, "''")}'`
}

/** Quote one Windows command-line argument (CommandLineToArgvW rules). */
export function quoteArg(arg: string): string {
  if (arg !== '' && !/[\s"]/.test(arg)) return arg
  let out = '"'
  let backslashes = 0
  for (const ch of arg) {
    if (ch === '\\') {
      backslashes++
    } else if (ch === '"') {
      out += '\\'.repeat(backslashes * 2 + 1) + '"'
      backslashes = 0
    } else {
      out += '\\'.repeat(backslashes) + ch
      backslashes = 0
    }
  }
  return out + '\\'.repeat(backslashes * 2) + '"'
}

// rename: begin (reading back the data folder a registered task was given)
/** Split a Windows argument string (CommandLineToArgvW rules, as quoteArg writes them) into the arguments. */
export function splitArgs(s: string): string[] {
  const out: string[] = []
  const n = s.length
  let i = 0
  for (;;) {
    while (i < n && (s[i] === ' ' || s[i] === '\t')) i++
    if (i >= n) return out
    let arg = ''
    let quoted = false
    while (i < n && (quoted || (s[i] !== ' ' && s[i] !== '\t'))) {
      let backslashes = 0
      while (s[i] === '\\') {
        backslashes++
        i++
      }
      if (s[i] === '"') {
        arg += '\\'.repeat(Math.floor(backslashes / 2))
        if (backslashes % 2 === 1) arg += '"'
        else quoted = !quoted
        i++
      } else {
        arg += '\\'.repeat(backslashes)
        if (i < n && (quoted || (s[i] !== ' ' && s[i] !== '\t'))) arg += s[i++]
      }
    }
    out.push(arg)
  }
}

/** The value of --data-dir= in a task's arguments, or null when there is none. */
export function dataDirFromArguments(args: string): string | null {
  const hit = splitArgs(args).find((a) => a.startsWith('--data-dir='))
  return hit === undefined ? null : hit.slice('--data-dir='.length)
}

/** Read-only: the arguments the helper task runs the app with (UTF-8, so any folder name survives). */
export async function readHelperTaskArguments(): Promise<string> {
  return (
    await runPowerShell(
      [
        '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
        `$t = Get-ScheduledTask -TaskName ${psQuote(HELPER_TASK_NAME)} -ErrorAction Stop`,
        '[string]$t.Actions[0].Arguments'
      ].join('\n')
    )
  ).trim()
}
// rename: end

export interface HelperLaunchSpec {
  /** The exe the task runs: the installed app exe, or electron.exe in development. */
  exePath: string
  /** Development only: the app folder electron.exe should load. */
  appPath: string | null
  dataDir: string
  /**
   * The Zapret folder and the pin of its winws.exe and the libraries and drivers next to it (winws-gate
   * manifestPin), pinned in the task (which only an elevated process can change); the helper refuses other
   * files. Both null when no Zapret was there at setup: the helper then does everything except start winws.
   */
  zapretDir: string | null
  zapretPin: string | null
}

export function buildHelperArguments(spec: HelperLaunchSpec): string {
  const args = [
    ...(spec.appPath ? [spec.appPath] : []),
    HELPER_FLAG,
    `--data-dir=${spec.dataDir}`,
    ...(spec.zapretDir !== null && spec.zapretPin !== null ? [`--zapret-dir=${spec.zapretDir}`, `--zapret-pin=${spec.zapretPin}`] : [])
  ]
  return args.map(quoteArg).join(' ')
}

export function buildHelperTaskXml(spec: HelperLaunchSpec, userSid: string): string {
  if (!/^S-1-5-21(-\d+){3,4}$/.test(userSid)) throw new Error(`unexpected user SID: ${userSid}`)
  if ((spec.zapretDir === null) !== (spec.zapretPin === null)) throw new Error('the Zapret folder and the Zapret pin must be given together')
  if (spec.zapretPin !== null && !/^[0-9a-f]{64}$/.test(spec.zapretPin)) throw new Error('the Zapret pin must be 64 hex characters (a hash)')
  return [
    '<?xml version="1.0" encoding="UTF-16"?>',
    '<Task version="1.3" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">',
    '  <RegistrationInfo>',
    `    <Description>${xmlEscape('Elevated helper for Vizor. Runs only when the app starts it; accepts a fixed list of commands.')}</Description>`,
    `    <URI>\\${xmlEscape(HELPER_TASK_NAME)}</URI>`,
    '  </RegistrationInfo>',
    '  <Principals>',
    '    <Principal id="Author">',
    `      <UserId>${userSid}</UserId>`,
    '      <LogonType>InteractiveToken</LogonType>',
    '      <RunLevel>HighestAvailable</RunLevel>',
    '    </Principal>',
    '  </Principals>',
    '  <Settings>',
    '    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>',
    '    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>',
    '    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>',
    '    <AllowHardTerminate>true</AllowHardTerminate>',
    '    <StartWhenAvailable>false</StartWhenAvailable>',
    '    <AllowStartOnDemand>true</AllowStartOnDemand>',
    '    <Enabled>true</Enabled>',
    '    <Hidden>false</Hidden>',
    '    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>',
    // 4 = normal. Task Scheduler's default 7 starts the helper at below-normal CPU (and lower I/O) priority,
    // and on a busy PC that delayed its start past the app's connect window.
    `    <Priority>${HELPER_TASK_PRIORITY}</Priority>`,
    '  </Settings>',
    '  <Actions Context="Author">',
    '    <Exec>',
    `      <Command>${xmlEscape(spec.exePath)}</Command>`,
    `      <Arguments>${xmlEscape(buildHelperArguments(spec))}</Arguments>`,
    '    </Exec>',
    '  </Actions>',
    '</Task>',
    ''
  ].join('\r\n')
}

/** Script the ELEVATED PowerShell runs: write the XML somewhere users cannot edit, register, clean up. */
export function buildInstallScript(taskXml: string, nonce: string): string {
  if (!/^[0-9a-f]{16}$/.test(nonce)) throw new Error('nonce must be 16 hex characters')
  return [
    "$ErrorActionPreference = 'Stop'",
    `$xml = ${psQuote(taskXml)}`,
    `$path = Join-Path $env:SystemRoot ${psQuote(`Temp\\vizor-helper-task-${nonce}.xml`)}`,
    '[IO.File]::WriteAllText($path, $xml, [Text.Encoding]::Unicode)',
    `& schtasks.exe /create /tn ${psQuote(HELPER_TASK_NAME)} /xml $path /f`,
    '$code = $LASTEXITCODE',
    'Remove-Item -LiteralPath $path -Force',
    'exit $code'
  ].join('\n')
}

export function buildUninstallScript(): string {
  return [`& schtasks.exe /delete /tn ${psQuote(HELPER_TASK_NAME)} /f`, 'exit $LASTEXITCODE'].join('\n')
}

/** PowerShell -EncodedCommand payload (UTF-16LE, base64): no quoting problems, no script file. */
export function encodePowerShell(script: string): string {
  return Buffer.from(script, 'utf16le').toString('base64')
}

/** ERROR_CANCELLED: what Windows reports when the admin prompt is refused, in every language. */
export const UAC_CANCELLED_CODE = 1223

/**
 * Starts a program elevated (UAC prompt), waits and passes its exit code back. A refused prompt exits with
 * UAC_CANCELLED_CODE, read from Windows' error number: its text is in Windows' own language.
 */
export function elevatedStartScript(exe: string, args: string, hidden: boolean, verb = 'runas'): string {
  return [
    "$ErrorActionPreference = 'Stop'",
    '[Console]::OutputEncoding = [Text.Encoding]::UTF8',
    '$s = New-Object System.Diagnostics.ProcessStartInfo',
    `$s.FileName = ${psQuote(exe)}`,
    `$s.Arguments = ${psQuote(args)}`,
    '$s.UseShellExecute = $true',
    `$s.Verb = ${psQuote(verb)}`,
    ...(hidden ? ["$s.WindowStyle = 'Hidden'"] : []),
    'try { $p = [System.Diagnostics.Process]::Start($s) } catch {',
    '  $e = $_.Exception',
    '  while ($e -and -not ($e -is [System.ComponentModel.Win32Exception])) { $e = $e.InnerException }',
    `  if ($e -and $e.NativeErrorCode -eq ${UAC_CANCELLED_CODE}) { exit ${UAC_CANCELLED_CODE} }`,
    '  [Console]::Error.WriteLine($_.Exception.Message)',
    '  exit 1',
    '}',
    '$p.WaitForExit()',
    'exit $p.ExitCode'
  ].join('\n')
}

/**
 * Arguments for the NON-elevated powershell.exe that triggers the UAC prompt.
 * It waits for the elevated one and passes its exit code back.
 */
export function buildElevationArgs(elevatedScript: string): string[] {
  const encoded = encodePowerShell(elevatedScript)
  return ['-NoProfile', '-NonInteractive', '-Command', elevatedStartScript('powershell.exe', `-NoProfile -NonInteractive -ExecutionPolicy Bypass -EncodedCommand ${encoded}`, true)]
}

/** Runs a script elevated (shows UAC). ONLY called when the owner clicks the setup/remove buttons. */
export async function runElevated(elevatedScript: string): Promise<void> {
  try {
    await runFile('powershell.exe', buildElevationArgs(elevatedScript), 180000)
  } catch (err) {
    if (err instanceof ExecError) {
      if (err.exitCode === UAC_CANCELLED_CODE) throw new Error(t('main.helper.promptCancelled'), { cause: err })
      const detail = (err.stderr || err.stdout).trim()
      const code = err.exitCode ?? t('main.helper.unknownCode')
      throw new Error(detail === '' ? t('main.helper.elevatedFailed', { code }) : t('main.helper.elevatedFailedDetail', { code, detail }), { cause: err })
    }
    throw err
  }
}

/** Read-only: is the helper task registered? */
export async function isHelperTaskInstalled(): Promise<boolean> {
  try {
    await runFile('schtasks.exe', ['/query', '/tn', HELPER_TASK_NAME])
    return true
  } catch (err) {
    if (err instanceof ExecError && err.exitCode === 1) return false
    throw err
  }
}

/** What Task Scheduler says about the helper task (read when the helper did not connect in time). */
export interface HelperTaskState {
  /** Task Scheduler state, e.g. "Running" or "Ready". */
  state: string
  /** LastTaskResult (0x41301 = still running). */
  lastResult: number
  /** Settings.Priority the task was registered with. */
  priority: number
}

export function parseHelperTaskState(json: string): HelperTaskState {
  let raw: unknown
  try {
    raw = JSON.parse(json)
  } catch {
    throw new Error(`unexpected task state output: ${json.trim()}`)
  }
  const r = raw as Partial<Record<keyof HelperTaskState, unknown>> | null
  if (
    r === null ||
    typeof r !== 'object' ||
    typeof r.state !== 'string' ||
    typeof r.lastResult !== 'number' ||
    typeof r.priority !== 'number'
  ) {
    throw new Error(`unexpected task state output: ${json.trim()}`)
  }
  return { state: r.state, lastResult: r.lastResult, priority: r.priority }
}

/** Read-only: state, last result and priority of the helper task. */
export async function readHelperTaskState(): Promise<HelperTaskState> {
  const out = await runPowerShell(
    [
      `$t = Get-ScheduledTask -TaskName ${psQuote(HELPER_TASK_NAME)} -ErrorAction Stop`,
      '$i = $t | Get-ScheduledTaskInfo -ErrorAction Stop',
      '[pscustomobject]@{ state = [string]$t.State; lastResult = [int64]$i.LastTaskResult; priority = [int]$t.Settings.Priority } | ConvertTo-Json -Compress'
    ].join('\n')
  )
  return parseHelperTaskState(out)
}

/** Start the (already installed) task. Non-elevated callers may run a task; this is what triggers the helper. */
export async function runHelperTask(): Promise<void> {
  await runFile('schtasks.exe', ['/run', '/tn', HELPER_TASK_NAME])
}

export function parseWhoamiSid(csv: string): string {
  const m = /"(S-1-5-21(?:-\d+){3,4})"/.exec(csv)
  if (!m) throw new Error(`could not read the user SID from whoami output: ${csv.trim()}`)
  return m[1] as string
}

export async function currentUserSid(): Promise<string> {
  const { stdout } = await runFile('whoami.exe', ['/user', '/fo', 'csv', '/nh'])
  return parseWhoamiSid(stdout)
}

/**
 * `whoami /groups /fo csv /nh` lists the Administrators group for an administrator, elevated or not. On a standard
 * account it is missing, and Windows then runs the task without admin rights whoever confirms the prompt.
 */
export function isAdminAccount(csv: string): boolean {
  if (!csv.includes('"S-1-')) throw new Error(`could not read the groups from whoami output: ${csv.trim()}`)
  return csv.includes('"S-1-5-32-544"')
}

export async function currentUserIsAdmin(): Promise<boolean> {
  return isAdminAccount((await runFile('whoami.exe', ['/groups', '/fo', 'csv', '/nh'])).stdout)
}

export function sha256File(filePath: string): string {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex')
}

export function randomNonce(): string {
  return crypto.randomBytes(8).toString('hex')
}
