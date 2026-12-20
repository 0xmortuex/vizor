/**
 * Read-only detection of the old "Game Control Center" install, and the checks that decide whether its
 * uninstaller may be run. Nothing here changes the PC; the commands are injected so tests use fakes.
 */
import path from 'node:path'
import { z } from 'zod'
import { HELPER_FLAG, HELPER_TASK_NAME } from '../../shared/app'
import { BYPASS_TASK_NAME } from '../../shared/zapret'
import {
  ALLOWED_UNINSTALL_FLAGS,
  DELETE_APP_DATA_FLAG,
  LEGACY_EXE_NAME,
  LEGACY_LAST_CHECKED_VERSION,
  LEGACY_PRODUCT_NAME,
  LEGACY_UNINSTALL_KEY,
  LEGACY_UNINSTALLER_NAME,
  LEGACY_TASK_NAMES,
  compareVersions,
  splitCommandLine,
  type OldAppEntry,
  type OldAppTask
} from '../../shared/oldapp'
import { ExecError, type ExecResult } from '../exec'
import { parseAutostartTaskXml } from '../zapret/autostart'
import { psQuote } from '../helper/setup'
import { t } from '../i18n'

if (LEGACY_TASK_NAMES.some((n: string) => n === HELPER_TASK_NAME || n === BYPASS_TASK_NAME)) throw new Error('the old task names must differ from the current ones')

export type CommandRunner = (file: string, args: readonly string[]) => Promise<ExecResult>

/**
 * Lists the old app's uninstall entries: the key electron-builder named after the old appId, or a
 * DisplayName of the old product ("Game Control Center 2.4.35"). Values are read with RegistryKey.GetValue,
 * so an odd entry of another program cannot make the read fail.
 */
export function buildUninstallQueryScript(): string {
  return [
    "$ErrorActionPreference = 'Stop'",
    `$key = ${psQuote(LEGACY_UNINSTALL_KEY)}`,
    `$product = ${psQuote(LEGACY_PRODUCT_NAME)}`,
    '$roots = @(',
    "  @('HKLM', '64', 'Registry::HKEY_LOCAL_MACHINE\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall'),",
    "  @('HKLM', '32', 'Registry::HKEY_LOCAL_MACHINE\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall'),",
    "  @('HKCU', '64', 'Registry::HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall')",
    ')',
    '$out = @()',
    'foreach ($r in $roots) {',
    '  if (-not (Test-Path -LiteralPath $r[2])) { continue }',
    '  foreach ($k in Get-ChildItem -LiteralPath $r[2]) {',
    "    $name = [string]$k.GetValue('DisplayName')",
    "    if ($k.PSChildName -ieq $key -or $name -eq $product -or $name.StartsWith($product + ' ')) {",
    '      $out += [pscustomobject]@{',
    '        hive = $r[0]; view = $r[1]; key = [string]$k.Name; displayName = $name',
    "        displayVersion = [string]$k.GetValue('DisplayVersion'); publisher = [string]$k.GetValue('Publisher')",
    "        installLocation = [string]$k.GetValue('InstallLocation'); uninstallString = [string]$k.GetValue('UninstallString')",
    "        quietUninstallString = [string]$k.GetValue('QuietUninstallString')",
    '      }',
    '    }',
    '  }',
    '}',
    'ConvertTo-Json -InputObject @($out) -Compress -Depth 3'
  ].join('\n')
}

const entrySchema = z.object({
  hive: z.enum(['HKLM', 'HKCU']),
  view: z.enum(['64', '32']),
  key: z.string().max(400),
  displayName: z.string().max(400),
  displayVersion: z.string().max(100),
  publisher: z.string().max(400),
  installLocation: z.string().max(1000),
  uninstallString: z.string().max(2000),
  quietUninstallString: z.string().max(2000)
})

export function parseUninstallEntries(json: string): OldAppEntry[] {
  let raw: unknown
  try {
    raw = JSON.parse(json.trim() === '' ? '[]' : json)
  } catch {
    throw new Error(`unexpected registry output: ${json.trim().slice(0, 200)}`)
  }
  const parsed = z.array(entrySchema).safeParse(Array.isArray(raw) ? raw : [raw])
  if (!parsed.success) throw new Error(`unexpected registry output: ${parsed.error.issues[0]?.message ?? 'bad format'}`)
  return parsed.data
}

/** True when the task's action is the old app's exe started in admin-helper mode. */
export function looksLikeOldHelper(command: string | null, args: string | null): boolean {
  if (!command || !args) return false
  const exe = command.trim().replace(/^"|"$/g, '')
  return path.win32.basename(exe).toLowerCase() === LEGACY_EXE_NAME.toLowerCase() && args.split(/\s+/).includes(HELPER_FLAG)
}

/**
 * The old app's task (helper or sign-in bypass), or null when neither is registered (schtasks exits 1).
 * With both there, one that does not run the old app comes first, so the removal refuses.
 */
export async function readOldTask(run: CommandRunner): Promise<OldAppTask | null> {
  const found: OldAppTask[] = []
  for (const name of LEGACY_TASK_NAMES) {
    const task = await readTaskNamed(run, name)
    if (task) found.push(task)
  }
  return found.find((x) => !x.looksLikeHelper) ?? found[0] ?? null
}

async function readTaskNamed(run: CommandRunner, name: string): Promise<OldAppTask | null> {
  let xml: string
  try {
    xml = (await run('schtasks.exe', ['/query', '/tn', name, '/xml'])).stdout
  } catch (err) {
    if (err instanceof ExecError && err.exitCode === 1) return null
    throw err
  }
  const p = parseAutostartTaskXml(xml)
  return { name, command: p.command, arguments: p.arguments, runLevel: p.runLevel, looksLikeHelper: looksLikeOldHelper(p.command, p.arguments) }
}

/** Is this old task registered? (Used by the elevated helper before and after deleting it.) */
export async function oldTaskExists(run: CommandRunner, name: (typeof LEGACY_TASK_NAMES)[number]): Promise<boolean> {
  try {
    await run('schtasks.exe', ['/query', '/tn', name])
    return true
  } catch (err) {
    if (err instanceof ExecError && err.exitCode === 1) return false
    throw err
  }
}

/**
 * The ONE thing the admin helper's `legacy.helperTask.delete` command does: delete the tasks named exactly
 * "Game Control Center Helper" and "Game Control Center Bypass" and check they are gone. Nothing from the app becomes part of the command.
 */
export async function deleteOldHelperTask(run: CommandRunner, log: (line: string) => void): Promise<{ removed: boolean }> {
  let removed = false
  for (const name of LEGACY_TASK_NAMES) {
    if (!(await oldTaskExists(run, name))) {
      log(`old task "${name}" is not registered; nothing to delete`)
      continue
    }
    await run('schtasks.exe', ['/delete', '/tn', name, '/f'])
    if (await oldTaskExists(run, name)) throw new Error(`the task "${name}" is still registered after deleting it`)
    log(`old task "${name}" deleted`)
    removed = true
  }
  return { removed }
}

/** What will be run for one entry, or why it is refused (plain words). */
export type UninstallPlan = { ok: true; exe: string; args: string[]; source: 'QuietUninstallString' | 'UninstallString' } | { ok: false; reason: string }

/**
 * Builds the silent uninstall command from the entry's own registry values (never a guessed path) and
 * refuses anything that could delete the settings or is not the old app's own electron-builder uninstaller.
 */
export function planUninstall(entry: OldAppEntry, exists: (file: string) => boolean): UninstallPlan {
  const version = entry.displayVersion.trim()
  const cmp = compareVersions(version, LEGACY_LAST_CHECKED_VERSION)
  if (cmp === null) return { ok: false, reason: t('oldapp.refuse.version', { version: version || '?', checked: LEGACY_LAST_CHECKED_VERSION }) }
  if (cmp > 0) return { ok: false, reason: t('oldapp.refuse.newer', { version, checked: LEGACY_LAST_CHECKED_VERSION }) }
  const quiet = entry.quietUninstallString.trim()
  const source = quiet !== '' ? 'QuietUninstallString' : 'UninstallString'
  const line = quiet !== '' ? quiet : entry.uninstallString.trim()
  if (line === '') return { ok: false, reason: t('oldapp.refuse.noCommand') }
  const split = splitCommandLine(line)
  if (!split) return { ok: false, reason: t('oldapp.refuse.badCommand', { command: line }) }
  const args = [...split.args]
  if (args.some((a) => a.toLowerCase().startsWith(DELETE_APP_DATA_FLAG))) return { ok: false, reason: t('oldapp.refuse.deletesData', { command: line }) }
  const unknown = args.filter((a) => !(ALLOWED_UNINSTALL_FLAGS as readonly string[]).includes(a))
  if (unknown.length > 0) return { ok: false, reason: t('oldapp.refuse.unknownFlags', { flags: unknown.join(' ') }) }
  if (!args.includes('/S')) args.push('/S')
  const exe = split.exe
  if (!path.win32.isAbsolute(exe) || path.win32.basename(exe).toLowerCase() !== LEGACY_UNINSTALLER_NAME.toLowerCase()) {
    return { ok: false, reason: t('oldapp.refuse.notOurs', { exe, expected: LEGACY_UNINSTALLER_NAME }) }
  }
  const location = entry.installLocation.trim()
  if (location !== '' && path.win32.relative(path.win32.resolve(location), path.win32.dirname(path.win32.resolve(exe))).toLowerCase() !== '') {
    return { ok: false, reason: t('oldapp.refuse.otherFolder', { exe, folder: location }) }
  }
  if (!exists(exe)) return { ok: false, reason: t('oldapp.refuse.missing', { exe }) }
  return { ok: true, exe, args, source }
}
