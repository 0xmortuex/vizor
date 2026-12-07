/**
 * The "Never touch" list: programs the owner wants Vizor to leave alone. One list, two effects:
 * - "Optimize my PC" never offers to turn off a start-up entry on it (src/main/optimize/plan.ts);
 * - the game boost never closes or pauses a program on it, whatever the game's lists or preset say
 *   (src/main/boost/plan.ts).
 *
 * Kept in data.json settings as `neverTouch` (absent in older files: an empty list).
 *
 * Matching (also explained in Debug on the card):
 * - a running program matches an entry when the program names are equal, ignoring case and a
 *   trailing ".exe";
 * - a start-up entry matches an entry with the same start-up id (`<source>:<name>`), or one with the
 *   same program name as the program the start-up entry starts. Some start-up entries start a shared
 *   helper (Update.exe, rundll32.exe, ...) that many apps use; those helper names are never matched by
 *   name, only by start-up id, so one app on the list does not hide the others.
 *
 * Also: the programs the boost always leaves alone (Windows, Vizor and its engines, anti-cheat), shown
 * read-only on the card.
 *
 * Pure data and functions: no Electron, no Node.
 */
import { z } from 'zod'
import type { Translate } from './i18n'

export const NEVER_TOUCH_MAX = 200

export const neverTouchEntrySchema = z
  .object({
    /** What the card shows: the start-up entry's name or the program name. */
    name: z.string().trim().min(1).max(260),
    /** Program name (e.g. "Discord.exe"); null when it is only matched by start-up id. */
    exe: z.string().trim().min(1).max(128).regex(/^[^\\/:*?"<>|\r\n]+$/, 'a program name without a folder').nullable(),
    /** Start-up entry id (`<source>:<name>`) when it was added from a start-up row. */
    startupId: z.string().min(1).max(400).nullable(),
    /** ISO time it was added. */
    added: z.string().max(40)
  })
  .strict()
  .refine((e) => e.exe !== null || e.startupId !== null, 'needs a program name or a start-up id')
export type NeverTouchEntry = z.infer<typeof neverTouchEntrySchema>

export const neverTouchListSchema = z.array(neverTouchEntrySchema).max(NEVER_TOUCH_MAX)

/** The list from settings; an older data.json without the field means nobody added anything yet. */
export function neverTouchOf(settings: { neverTouch?: readonly NeverTouchEntry[] | undefined }): readonly NeverTouchEntry[] {
  return settings.neverTouch ?? []
}

/** "Discord.exe", "discord", " DISCORD.EXE " -> "discord". */
export function exeKey(name: string): string {
  const n = name.trim().toLowerCase()
  return n.endsWith('.exe') ? n.slice(0, -4) : n
}

/** The program file name of a path or command ("C:\x\Discord.exe" -> "Discord.exe"); null for none. */
export function exeOfPath(path: string | null | undefined): string | null {
  if (!path) return null
  const base = path.trim().replace(/^"+|"+$/g, '').split(/[\\/]/).pop() ?? ''
  return base === '' ? null : base
}

/**
 * Helper programs many apps start themselves through. A start-up entry that starts one of these is
 * matched by its start-up id only.
 */
export const SHARED_LAUNCHER_EXES: ReadonlySet<string> = new Set(
  ['update', 'rundll32', 'cmd', 'powershell', 'pwsh', 'wscript', 'cscript', 'mshta', 'msiexec', 'javaw', 'java', 'explorer', 'conhost', 'squirrel', 'node', 'python', 'pythonw']
)

export function isSharedLauncher(exe: string): boolean {
  return SHARED_LAUNCHER_EXES.has(exeKey(exe))
}

export type NeverTouchMatch = { entry: NeverTouchEntry; by: 'startupId' | 'exe' }

/** The entry a running program (by name) matches, or null. */
export function matchProgram(list: readonly NeverTouchEntry[], exe: string): NeverTouchEntry | null {
  const key = exeKey(exe)
  if (key === '') return null
  return list.find((e) => e.exe !== null && exeKey(e.exe) === key) ?? null
}

/** The entry a start-up entry matches (by its id first, then by its program name), or null. */
export function matchStartup(list: readonly NeverTouchEntry[], startup: { id: string; path: string | null }): NeverTouchMatch | null {
  const byId = list.find((e) => e.startupId !== null && e.startupId.toLowerCase() === startup.id.toLowerCase())
  if (byId) return { entry: byId, by: 'startupId' }
  const exe = exeOfPath(startup.path)
  if (exe === null || isSharedLauncher(exe)) return null
  const byExe = matchProgram(list, exe)
  return byExe ? { entry: byExe, by: 'exe' } : null
}

/** The entry to store for a start-up row: its id, and its program name unless that is a shared helper. */
export function entryForStartup(s: { id: string; name: string; path: string | null }, added: string): NeverTouchEntry {
  const exe = exeOfPath(s.path)
  return { name: s.name, exe: exe !== null && !isSharedLauncher(exe) ? exe : null, startupId: s.id, added }
}

/** The entry to store for a program in the boost grid. */
export function entryForProgram(exe: string, added: string): NeverTouchEntry {
  return { name: exe.trim(), exe: exe.trim(), startupId: null, added }
}

function sameEntry(a: NeverTouchEntry, b: NeverTouchEntry): boolean {
  if (a.startupId !== null && b.startupId !== null) return a.startupId.toLowerCase() === b.startupId.toLowerCase()
  if (a.startupId === null && b.startupId === null) return a.exe !== null && b.exe !== null && exeKey(a.exe) === exeKey(b.exe)
  return false
}

/** The list with `entry` added (unchanged when it is already there). Throws when the list is full. */
export function addNeverTouch(list: readonly NeverTouchEntry[], entry: NeverTouchEntry, t: Translate): NeverTouchEntry[] {
  if (list.some((e) => sameEntry(e, entry))) return [...list]
  if (list.length >= NEVER_TOUCH_MAX) throw new Error(t('nevertouch.full', { max: NEVER_TOUCH_MAX }))
  return [...list, neverTouchEntrySchema.parse(entry)]
}

/** The list without the entry at `index`. */
export function removeNeverTouch(list: readonly NeverTouchEntry[], index: number, t: Translate): NeverTouchEntry[] {
  if (index < 0 || index >= list.length) throw new Error(t('nevertouch.noEntry', { n: index + 1 }))
  return list.filter((_, i) => i !== index)
}

// ---- always left alone ---------------------------------------------------------------------------

/**
 * Never closed or suspended by the boost, whatever the profile says: Windows' own processes, Vizor and
 * its engines (voice, mic, picture filter), the bypass (winws).
 */
export const ALWAYS_LEFT_ALONE_EXES: readonly string[] = [
  'system',
  'registry',
  'smss.exe',
  'csrss.exe',
  'wininit.exe',
  'winlogon.exe',
  'services.exe',
  'lsass.exe',
  'lsaiso.exe',
  'svchost.exe',
  'dwm.exe',
  'explorer.exe',
  'fontdrvhost.exe',
  'sihost.exe',
  'ctfmon.exe',
  'audiodg.exe',
  'conhost.exe',
  'msmpeng.exe',
  'securityhealthservice.exe',
  'winws.exe',
  'vizor.exe',
  'game control center.exe',
  'electron.exe',
  'micboost-engine.exe',
  'vizor-voice-engine.exe',
  'vizor-filter-engine.exe'
]

/** Name prefixes of anti-cheat and game-protection programs (EasyAntiCheat, BattlEye, Vanguard, FACEIT, ...). */
export const ANTI_CHEAT_PREFIXES: readonly string[] = [
  'easyanticheat',
  'eaanticheat',
  'eac_launcher',
  'beservice',
  'beclient',
  'battleye',
  'vgc',
  'vgk',
  'vgtray',
  'faceit',
  'esea',
  'gameguard',
  'npggnt',
  'nprotect',
  'xigncode',
  'pnkbstr',
  'punkbuster',
  'equ8',
  'ricochet',
  'mhyprot',
  'sguard',
  'ace-'
]

const ALWAYS_SET = new Set(ALWAYS_LEFT_ALONE_EXES)

export function isAntiCheat(exe: string): boolean {
  const key = exe.trim().toLowerCase()
  return ANTI_CHEAT_PREFIXES.some((p) => key.startsWith(p))
}

/** True for a program the boost never closes or pauses, whatever any list says. */
export function isAlwaysLeftAlone(exe: string): boolean {
  const key = exe.trim().toLowerCase()
  return ALWAYS_SET.has(key) || isAntiCheat(key)
}
