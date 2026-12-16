/**
 * guard: Windows Security (Microsoft Defender) for two Doctor rows, each shown only when it applies.
 *
 * 1. Real-time virus protection is off, and no other antivirus is registered as on with Windows Security Center.
 * 2. Ransomware protection (Controlled folder access) blocked one of the Games page's games from writing a file in
 *    the last 14 days: Defender event 1123 in Microsoft-Windows-Windows Defender/Operational.
 *
 * Reads only, with one PowerShell call per Doctor run; a normal (non-admin) user can read all three
 * (Get-MpComputerStatus, root\SecurityCenter2 AntiVirusProduct and the Defender log). Vizor changes nothing in
 * Defender: the rows' buttons open Windows Security's own pages (see GUARD_URIS).
 */
import path from 'node:path'
import { z } from 'zod'
import type { DoctorCheck } from '../../shared/doctor'
import { runPowerShell } from '../exec'
import { fmt, t } from '../i18n'

/** Defender's own entry in Security Center (pathToSignedProductExe); every other entry is another antivirus. */
export const DEFENDER_PRODUCT_EXE = 'windowsdefender://'
export const CFA_DAYS = 14

export interface AvProduct {
  name: string
  /** Security Center's productState. */
  state: number
  exe: string
}

export interface CfaBlock {
  /** UTC ISO time of the event. */
  at: string
  /** The program that was blocked (full path). */
  process: string
  /** The file it tried to write. */
  path: string
}

export interface GuardFacts {
  av: AvProduct[] | null
  avError: string | null
  /** Defender's RealTimeProtectionEnabled; null when it could not be read (rtpError says why). */
  rtp: boolean | null
  rtpError: string | null
  /** Event 1123 of the last CFA_DAYS days, newest first. */
  blocks: CfaBlock[] | null
  blocksError: string | null
}

// A fixed script; read-only. "No events" is not an error; any other failure is passed on as text.
const SCRIPT = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'Stop'
$inv = [Globalization.CultureInfo]::InvariantCulture
$av = $null; $avError = $null
try { $av = @(Get-CimInstance -Namespace root/SecurityCenter2 -ClassName AntiVirusProduct | ForEach-Object { [ordered]@{ name = [string]$_.displayName; state = [int64]$_.productState; exe = [string]$_.pathToSignedProductExe } }) } catch { $avError = $_.Exception.Message }
$rtp = $null; $rtpError = $null
try { $rtp = [bool](Get-MpComputerStatus).RealTimeProtectionEnabled } catch { $rtpError = $_.Exception.Message }
$blocks = @(); $blocksError = $null
try {
  $evs = Get-WinEvent -FilterHashtable @{ LogName = 'Microsoft-Windows-Windows Defender/Operational'; Id = 1123; StartTime = (Get-Date).AddDays(-${CFA_DAYS}) }
  $seen = @{}
  foreach ($e in $evs) {
    $d = @{}
    foreach ($n in ([xml]$e.ToXml()).Event.EventData.Data) { $d[[string]$n.Name] = [string]$n.'#text' }
    # newest first: only the newest block of each program is kept, so the whole window is read but the output stays small
    if ($seen.ContainsKey($d['Process Name'])) { continue }
    $seen[$d['Process Name']] = $true
    $blocks += [ordered]@{ at = $e.TimeCreated.ToUniversalTime().ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'", $inv); process = $d['Process Name']; path = $d['Path'] }
  }
} catch { if ([string]$_.FullyQualifiedErrorId -notlike 'NoMatchingEventsFound*') { $blocksError = $_.Exception.Message } }
ConvertTo-Json -InputObject ([ordered]@{ av = $av; avError = $avError; rtp = $rtp; rtpError = $rtpError; blocks = @($blocks); blocksError = $blocksError }) -Depth 4 -Compress
`

// PowerShell 5 writes a one-item array as the item itself.
const list = <T extends z.ZodTypeAny>(item: T) => z.preprocess((v) => (v === null || Array.isArray(v) ? v : [v]), z.array(item).nullable())

const outputSchema = z.object({
  av: list(z.object({ name: z.string(), state: z.number().int(), exe: z.string() })),
  avError: z.string().nullable(),
  rtp: z.boolean().nullable(),
  rtpError: z.string().nullable(),
  blocks: list(z.object({ at: z.string().datetime(), process: z.string().min(1), path: z.string().min(1) })),
  blocksError: z.string().nullable()
})

/** The script's JSON. Raises on anything else, so a format change is noticed. */
export function parseGuardOutput(stdout: string): GuardFacts {
  return outputSchema.parse(JSON.parse(stdout.trim()))
}

export async function readGuardFacts(): Promise<GuardFacts> {
  return parseGuardOutput(await runPowerShell(SCRIPT, 30000))
}

/**
 * On, from Security Center's productState: bits 12-15 are 1 while the product protects (Defender on is 0x061100,
 * off 0x060100). shortcut: productState is undocumented; this is the decoding every tool uses, upgrade to
 * IWSCProductList (wscapi) if a product reports something else.
 */
export function avOn(state: number): boolean {
  return ((state >> 12) & 0xf) === 1
}

/** Another antivirus that Security Center lists as on; then Defender being off is normal. */
export function otherAvOn(av: readonly AvProduct[]): AvProduct | null {
  return av.find((p) => p.exe.toLowerCase() !== DEFENDER_PRODUCT_EXE && avOn(p.state)) ?? null
}

export interface GuardGame {
  name: string
  exe: string
}

export interface GameBlock {
  game: GuardGame
  /** The newest block of this game. */
  block: CfaBlock
}

/** The blocks whose program is one of the games (by file name), one per game, newest first. */
export function gameBlocks(blocks: readonly CfaBlock[], games: readonly GuardGame[]): GameBlock[] {
  const out = new Map<string, GameBlock>()
  for (const b of blocks) {
    const exe = path.win32.basename(b.process).toLowerCase()
    // games that share a file name (two launcher.exe) are named together: the event cannot tell them apart
    const same = games.filter((g) => g.exe.toLowerCase() === exe)
    if (same.length === 0) continue
    const game = same.length === 1 ? (same[0] as GuardGame) : { name: same.map((g) => g.name).join(' / '), exe: (same[0] as GuardGame).exe }
    const had = out.get(exe)
    if (!had || b.at > had.block.at) out.set(exe, { game, block: b })
  }
  return [...out.values()].sort((a, b) => (a.block.at < b.block.at ? 1 : -1))
}

const unreadable = (error: string): string => t('doctor.checks.unreadable', { error })

/** The rows: none when all is fine. */
export function guardChecks(f: GuardFacts, games: readonly GuardGame[]): DoctorCheck[] {
  const rows: DoctorCheck[] = []
  const other = f.av ? otherAvOn(f.av) : null
  // Not known: Defender could not be read, or it is off and Security Center could not say whether another antivirus is on.
  const unknown = f.rtp === null ? f.rtpError : f.rtp === false && f.av === null ? f.avError : null
  if (other) {
    // another antivirus is on: Defender is meant to be off (or passive), so its state is not looked at
  } else if (f.rtp === null || (f.rtp === false && f.av === null)) {
    rows.push({ id: 'guard-rtp', group: 'system', title: t('doctor.guard.rtpUnreadTitle'), status: 'warn', detail: unreadable(unknown ?? '?'), todo: t('doctor.guard.rtpTodo') })
  } else if (f.rtp === false) {
    rows.push({ id: 'guard-rtp', group: 'system', title: t('doctor.guard.rtpTitle'), status: 'warn', detail: t('doctor.guard.rtpDetail'), todo: t('doctor.guard.rtpTodo') })
  }
  if (f.blocks === null) {
    rows.push({ id: 'guard-cfa-read', group: 'system', title: t('doctor.guard.cfaUnreadTitle'), status: 'warn', detail: unreadable(f.blocksError ?? '?'), todo: null })
    return rows
  }
  for (const { game, block } of gameBlocks(f.blocks, games)) {
    const at = new Date(block.at)
    const when = `${fmt().date(at, { day: 'numeric', month: 'short' })} ${fmt().time(at)}`
    rows.push({
      id: `guard-cfa:${game.exe.toLowerCase()}`,
      group: 'system',
      title: t('doctor.guard.cfaTitle', { game: game.name }),
      status: 'warn',
      detail: t('doctor.guard.cfaDetail', { when, folder: path.win32.dirname(block.path) }),
      todo: t('doctor.guard.cfaTodo', { exe: game.exe })
    })
  }
  return rows
}

/**
 * VIZOR_GUARD_FIXTURE=1 (safe mode only): real-time protection off, no other antivirus, and yesterday a block of
 * the first game on the Games page, so both rows can be shown without touching Defender.
 */
export function guardFixture(games: readonly GuardGame[], now: number): GuardFacts {
  const first = games[0]
  return {
    av: [{ name: 'Windows Defender', state: 0x060100, exe: DEFENDER_PRODUCT_EXE }],
    avError: null,
    rtp: false,
    rtpError: null,
    blocks: first ? [{ at: new Date(now - 86_400_000).toISOString(), process: `C:\\Games\\${first.name}\\${first.exe}`, path: `C:\\Users\\Player\\Documents\\${first.name}\\settings.sav` }] : [],
    blocksError: null
  }
}
