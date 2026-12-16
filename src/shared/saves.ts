/**
 * saves: "Back up your game saves after each session". Pure: no I/O (the disk side is src/main/saves).
 *
 * Where a game keeps its saves comes from the Ludusavi manifest (PCGamingWiki data), downloaded on demand and
 * cached in the data folder; only what is needed is kept: per game the Windows `files` entries tagged `save`
 * and those tagged `config` (its settings files, kept in the same copies), its `installDir` names and its Steam
 * app id. A path's placeholders (<winAppData>, <base>, ...) are expanded here; an entry with a placeholder that
 * cannot be resolved is skipped.
 *
 * Settings `saves` (data.json): the global switch, the copies folder, and a per-game choice that overrides the
 * switch. After a session, the game's save files are copied into <folder>\<game id>\<time>\ (the last
 * KEEP_COPIES are kept). Tested in tests/saves.test.ts.
 */
import { z } from 'zod'

export const SAVES_MANIFEST_URL = 'https://raw.githubusercontent.com/mtkennerly/ludusavi-manifest/master/data/manifest.yaml'
/** The parsed list, kept in the data folder (a cache of a download: never backed up). */
export const SAVES_CACHE_FILE = 'saves-manifest.json'
/** Written into every finished copy: what each file's original path was. */
export const SAVE_COPY_FILE = 'vizor-save-copy.json'
export const DEFAULT_SAVES_FOLDER_NAME = 'Vizor Saves'
export const KEEP_COPIES = 5
/** A save file bigger than this is not copied (and the person is told). */
export const MAX_SAVE_FILE_BYTES = 256 * 1024 * 1024
/** A save folder with more files than this is refused as a whole: the entry is almost surely too broad. */
export const MAX_SAVE_FILES = 20_000
/** A search for a game's files that reads more folder entries than this, or goes deeper, is stopped (refused). */
export const MAX_WALK_ENTRIES = 100_000
export const MAX_WALK_DEPTH = 32
/** The list is checked again at most this often (with the ETag, so an unchanged list is not downloaded again). */
export const MANIFEST_REFRESH_MS = 7 * 24 * 60 * 60 * 1000

const winAbsPath = z
  .string()
  .min(3)
  .max(260)
  .regex(/^[A-Za-z]:\\/, 'a full folder path such as D:\\Saves')
  .refine((p) => !p.split(/[\\/]/).includes('..'), 'a folder path without ".."')

export const GAME_SAVE_CHOICES = ['on', 'off', 'follow'] as const
export type GameSaveChoice = (typeof GAME_SAVE_CHOICES)[number]

export const savesSettingsSchema = z.object({
  /** The global switch (the wizard's answer). */
  on: z.boolean(),
  /** Where copies go. Absent: Documents\Vizor Saves. */
  dir: winAbsPath.optional(),
  /** Per-game choice that overrides the switch (absent: follow it). */
  games: z.record(z.string().min(1).max(80), z.enum(['on', 'off'])).optional()
})
export type SavesSettings = z.infer<typeof savesSettingsSchema>

export const SAVES_OFF: SavesSettings = { on: false }

export function savesOf(settings: { saves?: SavesSettings | undefined }): SavesSettings {
  return settings.saves ?? SAVES_OFF
}

export function gameSaveChoice(s: SavesSettings, gameId: string): GameSaveChoice {
  return s.games?.[gameId] ?? 'follow'
}

/** True when this game's saves are backed up after a session (its own choice, else the global switch). */
export function savesOnFor(s: SavesSettings, gameId: string): boolean {
  const own = gameSaveChoice(s, gameId)
  return own === 'follow' ? s.on : own === 'on'
}

export function withGameSaveChoice(s: SavesSettings, gameId: string, choice: GameSaveChoice): SavesSettings {
  const games = Object.fromEntries(Object.entries(s.games ?? {}).filter(([id]) => id !== gameId))
  return { ...s, games: choice === 'follow' ? games : { ...games, [gameId]: choice } }
}

// ---------------------------------------------------------------------------------------------- the manifest

/** One game of the manifest, as kept: only games with at least one Windows save or settings path. */
export interface SaveGameEntry {
  name: string
  steamId: number | null
  installDirs: string[]
  /** Raw manifest paths (with placeholders), tagged `save`, for Windows. */
  paths: string[]
  /** Raw manifest paths tagged `config` (and not `save`), for Windows: the game's settings files. */
  configPaths: string[]
}

export const saveGameEntrySchema = z
  .object({
    name: z.string().min(1),
    steamId: z.number().int().positive().nullable(),
    installDirs: z.array(z.string().min(1)),
    paths: z.array(z.string().min(1)),
    // a version-1 cache has none; such a cache is downloaded again at once (src/main/saves)
    configPaths: z.array(z.string().min(1)).default([])
  })
  .refine((e) => e.paths.length + e.configPaths.length > 0, 'a game with at least one path')

function unquote(raw: string, line: number): string {
  if (raw.startsWith('"')) {
    try {
      return JSON.parse(raw) as string
    } catch {
      throw new Error(`save list line ${line}: cannot read ${raw.slice(0, 80)}`)
    }
  }
  if (raw.startsWith("'")) {
    if (!raw.endsWith("'") || raw.length < 2) throw new Error(`save list line ${line}: cannot read ${raw.slice(0, 80)}`)
    return raw.slice(1, -1).replace(/''/g, "'")
  }
  return raw
}

/** Splits `key: value` / `key:` of a block mapping line (the key may be quoted). */
function keyValue(text: string, line: number): { key: string; value: string } {
  let end: number
  if (text.startsWith('"')) {
    end = 1
    while (end < text.length && text[end] !== '"') end += text[end] === '\\' ? 2 : 1
    end += 1
  } else if (text.startsWith("'")) {
    end = 1
    while (end < text.length && !(text[end] === "'" && text[end + 1] !== "'")) end += text[end] === "'" ? 2 : 1
    end += 1
  } else {
    const at = text.search(/:( |$)/)
    if (at < 0) throw new Error(`save list line ${line}: expected "key:" in ${text.slice(0, 80)}`)
    end = at
  }
  if (text[end] !== ':') throw new Error(`save list line ${line}: expected ":" after the key in ${text.slice(0, 80)}`)
  return { key: unquote(text.slice(0, end), line), value: text.slice(end + 1).trim() }
}

interface FileDraft {
  path: string
  tags: string[]
  /** One entry per `when` item: its os (null = any os). Empty: no `when` (every os). */
  oses: (string | null)[]
}

/**
 * Reads the Ludusavi manifest (the YAML its generator writes: block mappings, two-space indent, one key per
 * line). Only the parts needed are read; anything that does not have the expected shape raises.
 */
export function parseLudusaviManifest(text: string): SaveGameEntry[] {
  const out: SaveGameEntry[] = []
  let game: { name: string; steamId: number | null; installDirs: string[]; files: FileDraft[] } | null = null
  let section = ''
  let file: FileDraft | null = null
  let fileKey = ''
  const flush = (): void => {
    if (!game) return
    const win = game.files.filter((f) => f.oses.length === 0 || f.oses.some((o) => o === null || o === 'windows'))
    const paths = win.filter((f) => f.tags.includes('save')).map((f) => f.path)
    const configPaths = win.filter((f) => f.tags.includes('config') && !f.tags.includes('save')).map((f) => f.path)
    if (paths.length + configPaths.length > 0) out.push({ name: game.name, steamId: game.steamId, installDirs: game.installDirs, paths, configPaths })
  }
  const lines = text.split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i] as string
    const n = i + 1
    if (raw.trim() === '' || raw === '---' || raw.trimStart().startsWith('#')) continue
    const indent = raw.length - raw.trimStart().length
    const body = raw.slice(indent)
    if (indent === 0) {
      flush()
      game = { name: keyValue(body, n).key, steamId: null, installDirs: [], files: [] }
      section = ''
      continue
    }
    if (!game) throw new Error(`save list line ${n}: indented line before the first game`)
    if (indent === 2) {
      section = keyValue(body, n).key
      file = null
      continue
    }
    if (section === 'files') {
      if (indent === 4) {
        file = { path: keyValue(body, n).key, tags: [], oses: [] }
        game.files.push(file)
      } else if (indent === 6 && file) {
        fileKey = keyValue(body, n).key
      } else if (indent === 8 && file && body.startsWith('- ')) {
        const item = body.slice(2)
        if (fileKey === 'tags') file.tags.push(unquote(item, n))
        else if (fileKey === 'when') {
          const kv = keyValue(item, n)
          file.oses.push(kv.key === 'os' ? unquote(kv.value, n) : null)
        }
      } else if (indent === 10 && file && fileKey === 'when') {
        const kv = keyValue(body, n)
        // a later key of the same `when` item (bit, os, store are written sorted)
        if (kv.key === 'os') file.oses[file.oses.length - 1] = unquote(kv.value, n)
      }
    } else if (section === 'installDir' && indent === 4) {
      game.installDirs.push(keyValue(body, n).key)
    } else if (section === 'steam' && indent === 4) {
      const kv = keyValue(body, n)
      if (kv.key === 'id') {
        const id = Number(kv.value)
        if (!Number.isInteger(id) || id <= 0) throw new Error(`save list line ${n}: bad Steam id ${kv.value}`)
        game.steamId = id
      }
    }
  }
  flush()
  return out
}

// ---------------------------------------------------------------------------------------------- matching

/** A game name reduced for matching: lower case, accents, marks and punctuation dropped. */
export function normaliseGameName(name: string): string {
  return name
    .replace(/[™®©]/g, '') // NFKD would turn ™ into "TM"
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
}

export interface SaveIndex {
  bySteam: Map<number, SaveGameEntry>
  byName: Map<string, SaveGameEntry>
}

export function buildSaveIndex(entries: readonly SaveGameEntry[]): SaveIndex {
  const bySteam = new Map<number, SaveGameEntry>()
  const byName = new Map<string, SaveGameEntry>()
  for (const e of entries) {
    if (e.steamId !== null && !bySteam.has(e.steamId)) bySteam.set(e.steamId, e)
    const key = normaliseGameName(e.name)
    if (key !== '' && !byName.has(key)) byName.set(key, e)
  }
  return { bySteam, byName }
}

/** The manifest entry of one of the person's games: by Steam app id when known, else by name. */
export function matchSaveEntry(index: SaveIndex, game: { name: string; steamAppId: number | null }): SaveGameEntry | null {
  if (game.steamAppId !== null) {
    const hit = index.bySteam.get(game.steamAppId)
    if (hit) return hit
  }
  return index.byName.get(normaliseGameName(game.name)) ?? null
}

// ---------------------------------------------------------------------------------------------- placeholders

/** What each placeholder stands for on this PC (folders written with / or \). */
export interface SaveRoots {
  home: string
  osUserName: string
  winAppData: string
  winLocalAppData: string
  winDocuments: string
  winPublic: string
  winProgramData: string
  winDir: string
  /** The game's install folders (<base>); none known = an entry with <base> is skipped. */
  base: readonly string[]
  /** The store library folders (<root>). */
  root: readonly string[]
}

const isGlobSegment = (s: string): boolean => /[*?[]/.test(s)

/**
 * A manifest path with its placeholders expanded: one result per combination of <base> / <root> / <game>,
 * written with /. [] when a placeholder cannot be resolved, the result is not a full path, it climbs with
 * "..", or it would take a whole folder such as Documents or the home folder (nothing but globs after it).
 */
export function expandSavePath(pattern: string, roots: SaveRoots, gameNames: readonly string[]): string[] {
  const single: Record<string, string> = {
    home: roots.home,
    osUserName: roots.osUserName,
    winAppData: roots.winAppData,
    winLocalAppData: roots.winLocalAppData,
    winDocuments: roots.winDocuments,
    winPublic: roots.winPublic,
    winProgramData: roots.winProgramData,
    winDir: roots.winDir,
    storeUserId: '*'
  }
  const multi: Record<string, readonly string[]> = { base: roots.base, root: roots.root, game: gameNames }
  // the part after the first placeholder that is a folder must name something, not just "everything"
  const first = /^<([A-Za-z]+)>(.*)$/.exec(pattern)
  if (first && first[1] !== 'osUserName' && first[1] !== 'game' && first[1] !== 'storeUserId') {
    const rest = (first[2] ?? '').split(/[\\/]/).filter((s) => s !== '')
    if (!rest.some((s) => s !== '*' && s !== '**')) return []
  }
  let results = ['']
  const re = /<([A-Za-z]+)>|[^<]+|</g
  for (const m of pattern.matchAll(re)) {
    const name = m[1]
    let options: readonly string[]
    if (name === undefined) options = [m[0]]
    else if (name in single) options = [single[name] as string]
    else if (name in multi) options = multi[name] as readonly string[]
    else return []
    if (options.length === 0 || options.some((o) => o === '')) return []
    results = results.flatMap((r) => options.map((o) => r + o))
  }
  return [
    ...new Set(
      results
        .map((r) => r.replace(/\\/g, '/').replace(/\/{2,}/g, '/').replace(/\/$/, ''))
        .filter((r) => /^[A-Za-z]:\/./.test(r) && !r.split('/').includes('..'))
    )
  ]
}

/** The folder part of an expanded path before its first glob segment (where a walk starts). */
export function literalPrefix(expanded: string): string {
  const segs = expanded.split('/')
  const at = segs.findIndex(isGlobSegment)
  return (at < 0 ? segs : segs.slice(0, at)).join('/')
}

/** One glob segment (* ? [abc] [!abc]) as a case-insensitive whole-name test. */
export function segmentMatcher(segment: string): (name: string) => boolean {
  if (!isGlobSegment(segment)) {
    const lower = segment.toLowerCase()
    return (n) => n.toLowerCase() === lower
  }
  let src = ''
  for (let i = 0; i < segment.length; i++) {
    const c = segment[i] as string
    if (c === '*') src += '.*'
    else if (c === '?') src += '.'
    else if (c === '[') {
      const close = segment.indexOf(']', i + 2)
      if (close < 0) src += '\\['
      else {
        let cls = segment.slice(i + 1, close)
        if (cls.startsWith('!')) cls = `^${cls.slice(1)}`
        src += `[${cls.replace(/\\/g, '\\\\')}]`
        i = close
      }
    } else src += c.replace(/[.+^${}()|\\\]]/g, '\\$&')
  }
  const rx = new RegExp(`^${src}$`, 'i')
  return (n) => rx.test(n)
}

/**
 * Is `file` (a full Windows path without "." or "..") one an expanded path matches, or inside a folder it
 * matches? Case-insensitive; ** stands for any number of folders.
 */
export function insideSavePattern(file: string, expanded: string): boolean {
  const f = file.replace(/\\/g, '/').split('/')
  const p = expanded.split('/')
  const from = (i: number, j: number): boolean => {
    if (j === p.length) return true
    if (p[j] === '**') return from(i, j + 1) || (i < f.length && from(i + 1, j))
    return i < f.length && segmentMatcher(p[j] as string)(f[i] as string) && from(i + 1, j + 1)
  }
  return from(0, 0)
}

// ---------------------------------------------------------------------------------------------- copies

/** What a copied file is: a save, or one of the game's settings files (Ludusavi tag `config`). */
export const SAVE_FILE_KINDS = ['save', 'config'] as const
export type SaveFileKind = (typeof SAVE_FILE_KINDS)[number]

export const saveCopyFileSchema = z.object({
  version: z.literal(1),
  gameId: z.string().min(1),
  gameName: z.string(),
  at: z.iso.datetime(),
  /** 'session': after a game; 'before-restore': the safety copy taken before a restore. */
  reason: z.enum(['session', 'before-restore']),
  bytes: z.number().int().min(0),
  /** `kind` absent: a copy made before settings files were kept, so a save. */
  files: z.array(z.object({ original: z.string().min(3), stored: z.string().min(1), bytes: z.number().int().min(0), kind: z.enum(SAVE_FILE_KINDS).optional() })),
  skipped: z.array(z.object({ original: z.string().min(3), bytes: z.number().int().min(0) }))
})
export type SaveCopyFile = z.infer<typeof saveCopyFileSchema>

export function copiedFileKind(f: SaveCopyFile['files'][number]): SaveFileKind {
  return f.kind ?? 'save'
}

/** A finished copy as listed on a game's page. */
export interface SaveCopy {
  id: string
  at: string
  reason: SaveCopyFile['reason']
  files: number
  /** Of `files`: the saves and the settings files. */
  saves: number
  settings: number
  bytes: number
}

/** The folder name of a copy made at this local time: 2026-12-16_14-05-33. */
export function copyFolderName(d: Date): string {
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`
}

/** The copies to delete so that only the newest `keep` remain (by the time each copy was made). */
export function copiesToDelete(copies: readonly Pick<SaveCopy, 'id' | 'at'>[], keep = KEEP_COPIES): string[] {
  return [...copies]
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .slice(keep)
    .map((c) => c.id)
}

/** Where a file is kept inside a copy: its full path with the drive as the first folder (C:\a\b -> files/C/a/b). */
export function storedPathFor(original: string): string {
  const m = /^([A-Za-z]):[\\/](.+)$/.exec(original)
  if (!m) throw new Error(`not a full path: ${original}`)
  return `files/${(m[1] as string).toUpperCase()}/${(m[2] as string).replace(/\\/g, '/')}`
}

/** A folder for display: inside the home folder as "AppData › Roaming › EldenRing", else the full path. */
export function friendlyFolder(folder: string, home: string): string {
  const f = folder.replace(/\//g, '\\')
  const h = home.replace(/\//g, '\\').replace(/\\$/, '')
  if (f.toLowerCase().startsWith(`${h.toLowerCase()}\\`)) return f.slice(h.length + 1).split('\\').join(' › ')
  return f
}

// ---------------------------------------------------------------------------------------------- IPC shapes

export interface SavesListState {
  state: 'none' | 'ready' | 'failed'
  /** When the list was last downloaded or confirmed unchanged. */
  fetchedAt: string | null
  /** Games with a save path in the list. */
  games: number
  error: string | null
}

export interface SavesSnapshot {
  list: SavesListState
  /** The copies folder in use (the setting, else Documents\Vizor Saves; in safe mode a folder in the data folder). */
  dir: string
  /** The same folder as shown ("Documents › Vizor Saves"). */
  dirLabel: string
  safeMode: boolean
}

export interface GameSaves {
  gameId: string
  /** The manifest entry's name, or null: no save location is known for this game. */
  entry: string | null
  /** The save folders that exist now, as shown ("AppData › Roaming › EldenRing"). */
  folders: string[]
  copies: SaveCopy[]
  /** Disk used by all kept copies. */
  bytes: number
}
