/**
 * saves: game save backups (rules and shapes: src/shared/saves.ts).
 *
 *  - The save list (Ludusavi manifest) is downloaded when asked for (the wizard's Yes, turning the feature on),
 *    then refreshed at most weekly with its ETag; the parsed part is cached in the data folder.
 *  - After a session the game's save files are copied into <folder>\<game id>\<time>\ (first as "<time>.partial",
 *    renamed when complete); the newest KEEP_COPIES are kept, older ones are deleted only after a new copy finished.
 *  - The game's settings files (Ludusavi tag `config`) go into the same copies, each file marked save or settings.
 *  - A restore puts back the kinds the person ticked, only into the game's save and settings folders as the save
 *    list gives them now: first the files it will overwrite are copied (the safety copy), then the chosen files
 *    are copied back.
 *  - Links and junctions are never followed or copied, except a save folder that is itself one (saves moved to
 *    another drive): its target folder is read, links inside it never are. A search that reads too much is stopped.
 *  - Never while the game runs. A copy whose record cannot be read is listed as a problem and never deleted.
 *
 * Safe mode never downloads: VIZOR_SAVES_MANIFEST_FIXTURE=<file.yaml> is read instead, every placeholder stands
 * for a folder next to it (<dir>\winAppData, <dir>\home, ..., <dir>\base, <dir>\root), and copies go to a folder
 * in the data folder. Nothing outside those folders is touched.
 */
import fs from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import type { GameProfile } from '../../shared/schemas'
import {
  buildSaveIndex,
  copiedFileKind,
  copiesToDelete,
  copyFolderName,
  DEFAULT_SAVES_FOLDER_NAME,
  expandSavePath,
  friendlyFolder,
  insideSavePattern,
  literalPrefix,
  MANIFEST_REFRESH_MS,
  matchSaveEntry,
  MAX_SAVE_FILE_BYTES,
  MAX_SAVE_FILES,
  MAX_WALK_DEPTH,
  MAX_WALK_ENTRIES,
  parseLudusaviManifest,
  SAVE_COPY_FILE,
  saveCopyFileSchema,
  saveGameEntrySchema,
  SAVES_CACHE_FILE,
  SAVES_MANIFEST_URL,
  savesOnFor,
  segmentMatcher,
  storedPathFor,
  type GameSaves,
  type SaveCopy,
  type SaveCopyFile,
  type SaveFileKind,
  type SaveGameEntry,
  type SaveIndex,
  type SaveRoots,
  type SavesListState,
  type SavesSettings,
  type SavesSnapshot
} from '../../shared/saves'
import { writeTextFileAtomic } from '../json-file'
import { t } from '../i18n'

const cacheSchema = z.object({
  /** 1: saves only (no settings paths); downloaded again at once. */
  version: z.union([z.literal(1), z.literal(2)]),
  source: z.string(),
  etag: z.string().nullable(),
  fetchedAt: z.iso.datetime(),
  games: z.array(saveGameEntrySchema)
})
type CacheFile = z.infer<typeof cacheSchema>

/** This PC's folders behind the placeholders (the real ones; safe mode uses the fixture's instead). */
export interface SaveFolders {
  home: string
  osUserName: string
  appData: string
  localAppData: string
  documents: string
  public: string
  programData: string
  winDir: string
}

export interface SavesDeps {
  dataDir: string
  safeMode: boolean
  /** Safe mode only: the fixture save list (YAML). Its folder holds the stand-in save folders. */
  fixtureManifest: string | null
  fetch: (url: string, init: { headers: Record<string, string> }) => Promise<Response>
  now: () => number
  folders: SaveFolders
  settings: () => SavesSettings
  games: () => readonly GameProfile[]
  steamAppIdFor: (game: GameProfile) => number | null
  /** The game's install folders (<base>). */
  installDirsFor: (game: GameProfile) => Promise<string[]>
  /** The store library folders (<root>). */
  storeRoots: () => Promise<string[]>
  isRunning: (game: GameProfile) => boolean
  /** A failure, on the existing error path. */
  report: (message: string) => void
  /** A note for the notification centre (files left out of a copy). */
  notice: (title: string, body: string) => void
}

interface FoundFile {
  /** Windows path. */
  abs: string
  bytes: number
  kind: SaveFileKind
}

/** One search for a game's files: the folder entries read so far (bounded by MAX_WALK_ENTRIES). */
interface Walk {
  game: string
  entries: number
}

const errCode = (err: unknown): string | undefined => (err as NodeJS.ErrnoException).code

async function lstatOrNull(p: string): Promise<fs.Stats | null> {
  try {
    return await fs.promises.lstat(p)
  } catch (err) {
    if (errCode(err) === 'ENOENT' || errCode(err) === 'ENOTDIR') return null
    throw err
  }
}

/** The real path of `p` (links and junctions resolved); for a path that does not exist, its nearest existing folder's plus the rest. */
async function realPathOf(p: string): Promise<string> {
  try {
    return await fs.promises.realpath(p)
  } catch (err) {
    const parent = path.win32.dirname(p)
    if ((errCode(err) !== 'ENOENT' && errCode(err) !== 'ENOTDIR') || parent === p) throw err
    return path.win32.join(await realPathOf(parent), path.win32.basename(p))
  }
}

/** Is `child` inside (or equal to) `parent`? Case-insensitive, as on Windows. */
function inside(child: string, parent: string): boolean {
  const rel = path.win32.relative(parent.toLowerCase(), child.toLowerCase())
  return rel === '' || (!rel.startsWith('..') && !path.win32.isAbsolute(rel))
}

export class SavesService {
  private cache: CacheFile | null | undefined = undefined
  private cacheError: string | null = null
  private index: { entries: number; index: SaveIndex } | null = null
  private loading: Promise<SavesListState> | null = null
  private queue: Promise<unknown> = Promise.resolve()

  constructor(private readonly d: SavesDeps) {}

  private get fixtureDir(): string | null {
    return this.d.safeMode && this.d.fixtureManifest ? path.dirname(this.d.fixtureManifest) : null
  }

  /** The copies folder in use. */
  dir(): string {
    if (this.d.safeMode) return path.join(this.d.dataDir, 'saves-safe')
    return this.d.settings().dir ?? path.join(this.d.folders.documents, DEFAULT_SAVES_FOLDER_NAME)
  }

  /** A folder as shown: inside the home folder as "Documents › Vizor Saves". */
  private friendly(folder: string): string {
    const fx = this.fixtureDir
    return friendlyFolder(folder, this.d.safeMode ? (fx ? path.join(fx, 'home') : this.d.dataDir) : this.d.folders.home)
  }

  snapshot(): SavesSnapshot {
    return { list: this.listState(), dir: this.dir(), dirLabel: this.friendly(this.dir()), safeMode: this.d.safeMode }
  }

  // ------------------------------------------------------------------------------------------ the list

  private cacheFile(): string {
    return path.join(this.d.dataDir, SAVES_CACHE_FILE)
  }

  private readCache(): CacheFile | null {
    if (this.cache !== undefined) return this.cache
    let raw: string
    try {
      raw = fs.readFileSync(this.cacheFile(), 'utf8')
    } catch (err) {
      if (errCode(err) !== 'ENOENT') throw err
      this.cache = null
      return null
    }
    const parsed = cacheSchema.safeParse(JSON.parse(raw))
    if (!parsed.success) throw new Error(t('saves.err.cache', { file: this.cacheFile(), detail: parsed.error.issues[0]?.message ?? '' }))
    this.cache = parsed.data
    return this.cache
  }

  private listState(): SavesListState {
    if (this.d.safeMode) {
      if (!this.fixtureDir) return { state: 'none', fetchedAt: null, games: 0, error: null }
      try {
        return { state: 'ready', fetchedAt: null, games: this.loadIndex().entries, error: null }
      } catch (err) {
        return { state: 'failed', fetchedAt: null, games: 0, error: (err as Error).message }
      }
    }
    try {
      const c = this.readCache()
      if (!c) return { state: this.cacheError ? 'failed' : 'none', fetchedAt: null, games: 0, error: this.cacheError }
      return { state: 'ready', fetchedAt: c.fetchedAt, games: c.games.length, error: this.cacheError }
    } catch (err) {
      return { state: 'failed', fetchedAt: null, games: 0, error: (err as Error).message }
    }
  }

  private loadIndex(): { entries: number; index: SaveIndex } {
    if (this.index) return this.index
    let entries: SaveGameEntry[]
    if (this.d.safeMode) {
      if (!this.d.fixtureManifest) throw new Error(t('saves.err.safeMode'))
      entries = parseLudusaviManifest(fs.readFileSync(this.d.fixtureManifest, 'utf8'))
    } else {
      const c = this.readCache()
      if (!c) throw new Error(t('saves.err.noList'))
      entries = c.games
    }
    this.index = { entries: entries.length, index: buildSaveIndex(entries) }
    return this.index
  }

  /** Makes sure the list is here: downloads it when missing, checks it again when a week old. */
  loadList(): Promise<SavesListState> {
    this.loading ??= this.fetchList().finally(() => {
      this.loading = null
    })
    return this.loading
  }

  private async fetchList(): Promise<SavesListState> {
    if (this.d.safeMode) {
      if (!this.d.fixtureManifest) throw new Error(t('saves.err.safeMode'))
      this.index = null
      this.loadIndex()
      return this.listState()
    }
    let cache: CacheFile | null
    try {
      cache = this.readCache()
    } catch {
      cache = null // a broken cache is a cache: it is downloaded again
    }
    const now = this.d.now()
    if (cache?.version === 1) cache = null // no settings paths in it: downloaded again in full (it stays in use until then)
    if (cache && now - Date.parse(cache.fetchedAt) < MANIFEST_REFRESH_MS) return this.listState()
    try {
      // shortcut: the Ludusavi list's data is PCGamingWiki's (CC BY-NC-SA, non-commercial); replace it with a list Vizor may use before Vizor is ever sold.
      const res = await this.d.fetch(SAVES_MANIFEST_URL, { headers: cache?.etag ? { 'If-None-Match': cache.etag } : {} })
      let next: CacheFile
      if (res.status === 304 && cache) next = { ...cache, fetchedAt: new Date(now).toISOString() }
      else {
        if (!res.ok) throw new Error(t('saves.err.download', { status: res.status }))
        const games = parseLudusaviManifest(await res.text())
        if (games.length === 0) throw new Error(t('saves.err.emptyList'))
        next = { version: 2, source: SAVES_MANIFEST_URL, etag: res.headers.get('etag'), fetchedAt: new Date(now).toISOString(), games }
      }
      writeTextFileAtomic(this.cacheFile(), JSON.stringify(next))
      this.cache = next
      this.index = null
      this.cacheError = null
      return this.listState()
    } catch (err) {
      this.cacheError = (err as Error).message
      throw err
    }
  }

  // ------------------------------------------------------------------------------------------ finding files

  private async roots(game: GameProfile): Promise<SaveRoots> {
    const fx = this.fixtureDir
    if (this.d.safeMode) {
      if (!fx) throw new Error(t('saves.err.safeMode'))
      const j = (name: string): string => path.join(fx, name)
      return {
        home: j('home'),
        osUserName: 'player',
        winAppData: j('winAppData'),
        winLocalAppData: j('winLocalAppData'),
        winDocuments: j('winDocuments'),
        winPublic: j('winPublic'),
        winProgramData: j('winProgramData'),
        winDir: j('winDir'),
        base: [j('base')],
        root: [j('root')]
      }
    }
    const f = this.d.folders
    return {
      home: f.home,
      osUserName: f.osUserName,
      winAppData: f.appData,
      winLocalAppData: f.localAppData,
      winDocuments: f.documents,
      winPublic: f.public,
      winProgramData: f.programData,
      winDir: f.winDir,
      base: await this.d.installDirsFor(game),
      root: await this.d.storeRoots()
    }
  }

  private entryFor(game: GameProfile): SaveGameEntry | null {
    return matchSaveEntry(this.loadIndex().index, { name: game.name, steamAppId: this.d.steamAppIdFor(game) })
  }

  private async patternsFor(game: GameProfile, entry: SaveGameEntry, paths: readonly string[]): Promise<string[]> {
    const roots = await this.roots(game)
    const names = entry.installDirs.length > 0 ? entry.installDirs : [entry.name]
    return [...new Set(paths.flatMap((p) => expandSavePath(p, roots, names)))]
  }

  /** Is `p`, a link or junction, one to a folder outside the copies folder? */
  private async linkedSaveFolder(p: string): Promise<boolean> {
    const real = await realPathOf(path.win32.normalize(p))
    return !inside(real, this.dir()) && Boolean((await lstatOrNull(real))?.isDirectory())
  }

  /** The paths an expanded pattern matches (files or folders); links and junctions are never followed. */
  private async matchPattern(pattern: string, walk: Walk): Promise<string[]> {
    const segs = pattern.split('/')
    const prefix = literalPrefix(pattern)
    const st = await lstatOrNull(prefix)
    // a junction reads as a link too (Node on Windows); the save folder itself may be one
    if (!st || (st.isSymbolicLink() && !(await this.linkedSaveFolder(prefix)))) return []
    let current = [prefix]
    for (let i = prefix.split('/').length; i < segs.length; i++) {
      const seg = segs[i] as string
      const next: string[] = []
      if (seg === '**') {
        for (const c of current) next.push(c, ...(await this.subfolders(c, walk, 1)))
      } else {
        const match = segmentMatcher(seg)
        for (const c of current) for (const e of await this.readDir(c, walk)) if (!e.isSymbolicLink() && match(e.name)) next.push(`${c}/${e.name}`)
      }
      current = next
    }
    return current
  }

  private walkTooBig(walk: Walk): Error {
    return new Error(t('saves.err.walkTooBig', { game: walk.game, max: MAX_WALK_ENTRIES, depth: MAX_WALK_DEPTH }))
  }

  private async readDir(dir: string, walk: Walk): Promise<fs.Dirent[]> {
    let entries: fs.Dirent[]
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true })
    } catch (err) {
      if (errCode(err) === 'ENOENT' || errCode(err) === 'ENOTDIR') return []
      throw err
    }
    walk.entries += entries.length
    if (walk.entries > MAX_WALK_ENTRIES) throw this.walkTooBig(walk)
    return entries
  }

  private async subfolders(dir: string, walk: Walk, depth: number): Promise<string[]> {
    if (depth > MAX_WALK_DEPTH) throw this.walkTooBig(walk)
    const out: string[] = []
    for (const e of await this.readDir(dir, walk)) {
      if (!e.isDirectory() || e.isSymbolicLink()) continue
      const p = `${dir}/${e.name}`
      out.push(p, ...(await this.subfolders(p, walk, depth + 1)))
    }
    return out
  }

  /**
   * Every save and settings file of the game now (files of a matched folder included), outside the copies
   * folder. A file found by both a save and a settings path takes the kind of the path with the longer part
   * before its first wildcard (GraphicsConfig.xml named beside a save folder matched as <storeUserId> = *);
   * equally long: a save.
   */
  private async saveFiles(game: GameProfile, entry: SaveGameEntry): Promise<FoundFile[]> {
    const found = new Map<string, FoundFile>()
    const closeness = new Map<string, number>()
    const skipDir = this.dir()
    const walk: Walk = { game: game.name, entries: 0 }
    const add = async (p: string, kind: SaveFileKind, close: number, depth: number): Promise<void> => {
      const win = path.win32.normalize(p)
      if (inside(win, skipDir)) return
      const st = await lstatOrNull(win)
      if (!st) return
      // only a matched save folder (depth 0) may be a link or junction, and only to a folder
      if (st.isSymbolicLink() && (depth > 0 || !(await this.linkedSaveFolder(win)))) return
      if (st.isDirectory() || st.isSymbolicLink()) {
        if (depth > MAX_WALK_DEPTH) throw this.walkTooBig(walk)
        for (const e of await this.readDir(win, walk)) await add(path.win32.join(win, e.name), kind, close, depth + 1)
      } else if (st.isFile()) {
        const key = win.toLowerCase()
        if (close > (closeness.get(key) ?? -1)) {
          found.set(key, { abs: win, bytes: st.size, kind })
          closeness.set(key, close)
        }
        if (found.size > MAX_SAVE_FILES) throw new Error(t('saves.err.tooManyFiles', { game: game.name, max: MAX_SAVE_FILES }))
      }
    }
    for (const [kind, paths] of [['save', entry.paths], ['config', entry.configPaths]] as const) {
      for (const pattern of await this.patternsFor(game, entry, paths)) for (const p of await this.matchPattern(pattern, walk)) await add(p, kind, literalPrefix(pattern).length, 0)
    }
    return [...found.values()]
  }

  /** The save folders that exist now (settings folders are not shown: the line names the save folder). */
  private async existingFolders(game: GameProfile, entry: SaveGameEntry): Promise<string[]> {
    const out = new Set<string>()
    for (const pattern of await this.patternsFor(game, entry, entry.paths)) {
      const prefix = path.win32.normalize(literalPrefix(pattern))
      const st = await lstatOrNull(prefix)
      if (st?.isDirectory()) out.add(prefix)
      else if (st?.isFile()) out.add(path.win32.dirname(prefix))
    }
    return [...out]
  }

  // ------------------------------------------------------------------------------------------ copies

  private gameDir(gameId: string): string {
    return path.join(this.dir(), gameId)
  }

  /** The game's finished copies, newest first. A copy whose record cannot be read is reported and left alone. */
  private listCopies(gameId: string): (SaveCopy & { file: SaveCopyFile })[] {
    const dir = this.gameDir(gameId)
    let names: fs.Dirent[]
    try {
      names = fs.readdirSync(dir, { withFileTypes: true })
    } catch (err) {
      if (errCode(err) === 'ENOENT') return []
      throw err
    }
    const out: (SaveCopy & { file: SaveCopyFile })[] = []
    for (const e of names) {
      if (!e.isDirectory() || e.name.endsWith('.partial')) continue
      const record = path.join(dir, e.name, SAVE_COPY_FILE)
      let file: SaveCopyFile
      try {
        file = saveCopyFileSchema.parse(JSON.parse(fs.readFileSync(record, 'utf8')))
      } catch (err) {
        this.d.report(t('saves.err.badCopy', { folder: path.join(dir, e.name), detail: (err as Error).message.slice(0, 200) }))
        continue
      }
      const settings = file.files.filter((f) => copiedFileKind(f) === 'config').length
      out.push({ id: e.name, at: file.at, reason: file.reason, files: file.files.length, saves: file.files.length - settings, settings, bytes: file.bytes, file })
    }
    return out.sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
  }

  /**
   * Copies one file; its size, or null when the file changed during the copy (its size or time before and after
   * differ, or the copy's size differs). A link is refused.
   */
  private async copyChecked(from: string, to: string): Promise<number | null> {
    const before = await fs.promises.lstat(from)
    if (before.isSymbolicLink()) throw new Error(t('saves.err.isLink', { file: from }))
    await fs.promises.copyFile(from, to)
    const after = await fs.promises.lstat(from)
    const copied = await fs.promises.stat(to)
    const same = after.isFile() && after.size === before.size && after.mtimeMs === before.mtimeMs && copied.size === before.size
    return same ? before.size : null
  }

  /**
   * Copies the files into a new copy folder; null when there is nothing to copy, id null when no file could be
   * copied (all too big: no copy is made). A file that changes during its copy is tried once more, then the
   * whole copy fails.
   */
  private async makeCopy(game: GameProfile, files: readonly FoundFile[], reason: SaveCopyFile['reason']): Promise<{ id: string | null; skipped: FoundFile[] } | null> {
    if (files.length === 0) return null
    const at = new Date(this.d.now())
    const gameDir = this.gameDir(game.id)
    fs.mkdirSync(gameDir, { recursive: true })
    let id = copyFolderName(at)
    for (let n = 2; fs.existsSync(path.join(gameDir, id)) || fs.existsSync(path.join(gameDir, `${id}.partial`)); n++) id = `${copyFolderName(at)}-${n}`
    const partial = path.join(gameDir, `${id}.partial`)
    fs.mkdirSync(partial)
    const kept: SaveCopyFile['files'] = []
    const skipped: FoundFile[] = []
    try {
      for (const f of files) {
        if (f.bytes > MAX_SAVE_FILE_BYTES) {
          skipped.push(f)
          continue
        }
        const stored = storedPathFor(f.abs)
        const target = path.join(partial, ...stored.split('/'))
        await fs.promises.mkdir(path.dirname(target), { recursive: true })
        const bytes = (await this.copyChecked(f.abs, target)) ?? (await this.copyChecked(f.abs, target))
        if (bytes === null) throw new Error(t('saves.err.changedDuringCopy', { file: f.abs }))
        kept.push({ original: f.abs, stored, bytes, kind: f.kind })
      }
      if (kept.length === 0) {
        fs.rmSync(partial, { recursive: true, force: true })
        return { id: null, skipped }
      }
      const record: SaveCopyFile = {
        version: 1,
        gameId: game.id,
        gameName: game.name,
        at: at.toISOString(),
        reason,
        bytes: kept.reduce((s, f) => s + f.bytes, 0),
        files: kept,
        skipped: skipped.map((f) => ({ original: f.abs, bytes: f.bytes }))
      }
      writeTextFileAtomic(path.join(partial, SAVE_COPY_FILE), JSON.stringify(record, null, 2))
      fs.renameSync(partial, path.join(gameDir, id))
    } catch (err) {
      // only the unfinished folder this call made is removed; the saves themselves were only read
      fs.rmSync(partial, { recursive: true, force: true })
      throw err
    }
    return { id, skipped }
  }

  /** Deletes the copies beyond the newest KEEP_COPIES (only copies whose record was read). */
  private rotate(gameId: string): void {
    const copies = this.listCopies(gameId)
    for (const id of copiesToDelete(copies)) fs.rmSync(path.join(this.gameDir(gameId), id), { recursive: true })
  }

  private tellSkipped(game: GameProfile, skipped: readonly FoundFile[]): void {
    if (skipped.length === 0) return
    this.d.notice(t('saves.notice.skippedTitle', { game: game.name }), t('saves.notice.skippedBody', { count: skipped.length, mb: Math.round(MAX_SAVE_FILE_BYTES / 1048576), files: skipped.map((f) => f.abs).join(', ') }))
  }

  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn)
    this.queue = run.catch(() => undefined)
    return run
  }

  private game(gameId: string): GameProfile {
    const g = this.d.games().find((x) => x.id === gameId)
    if (!g) throw new Error(t('saves.err.noGame', { id: gameId }))
    return g
  }

  /**
   * Is `file` in one of the game's save or settings places (expanded paths), and not in the copies folder?
   * Compared as written and then as real paths, so a link or junction inside a save folder cannot lead elsewhere.
   */
  private async inPlaceOf(file: string, places: readonly string[]): Promise<boolean> {
    if (file.split(/[\\/]/).some((s) => s === '.' || s === '..')) return false
    // a ":" past the drive is an alternate data stream; a trailing dot or space is dropped by Windows (another name for the same file)
    if (file.slice(2).includes(':') || file.split(/[\\/]/).slice(1).some((s) => /[. ]$/.test(s))) return false
    const win = path.win32.normalize(file)
    if (inside(win, this.dir())) return false
    const real = await realPathOf(win)
    for (const place of places) {
      if (insideSavePattern(win, place) && inside(real, await realPathOf(path.win32.normalize(literalPrefix(place))))) return true
    }
    return false
  }

  /** After a session: the game's save files into a new copy (when its saves are backed up). */
  afterSession(game: GameProfile): Promise<void> {
    if (!savesOnFor(this.d.settings(), game.id)) return Promise.resolve()
    return this.serial(async () => {
      if (this.d.isRunning(game)) throw new Error(t('saves.err.stillRunning', { game: game.name }))
      const entry = this.entryFor(game)
      if (!entry) return
      const copy = await this.makeCopy(game, await this.saveFiles(game, entry), 'session')
      if (!copy) return
      this.tellSkipped(game, copy.skipped)
      // nothing copied: the earlier copies are all there is, so none is deleted
      if (copy.id === null) throw new Error(t('saves.err.nothingCopied', { game: game.name, mb: Math.round(MAX_SAVE_FILE_BYTES / 1048576) }))
      this.rotate(game.id)
    })
  }

  /** The game's save folders that exist now, as full paths (the Doctor's OneDrive row reads these). */
  async saveFolderPaths(gameId: string): Promise<string[]> {
    const game = this.game(gameId)
    const entry = this.listState().state === 'ready' ? this.entryFor(game) : null
    return entry ? this.existingFolders(game, entry) : []
  }

  /** What the game's page shows. */
  async gameSaves(gameId: string): Promise<GameSaves> {
    const game = this.game(gameId)
    const ready = this.listState().state === 'ready'
    const entry = ready ? this.entryFor(game) : null
    const copies = this.listCopies(gameId).map(({ file: _file, ...c }) => c)
    return {
      gameId,
      entry: entry?.name ?? null,
      folders: entry ? (await this.existingFolders(game, entry)).map((f) => this.friendly(f)) : [],
      copies,
      bytes: copies.reduce((s, c) => s + c.bytes, 0)
    }
  }

  /**
   * Puts back the chosen kinds of a copy: refused while the game runs, and as a whole when a file would go
   * anywhere but the game's save and settings folders as the save list gives them now (the copy's record may
   * be damaged or edited); first a safety copy of exactly the files it will overwrite, then each chosen file of
   * the copy over its original.
   */
  restore(gameId: string, copyId: string, kinds: readonly SaveFileKind[]): Promise<GameSaves> {
    return this.serial(async () => {
      const game = this.game(gameId)
      if (this.d.isRunning(game)) throw new Error(t('saves.err.restoreRunning', { game: game.name }))
      const chosen = this.listCopies(gameId).find((c) => c.id === copyId)
      if (!chosen) throw new Error(t('saves.err.noCopy', { id: copyId }))
      const copyDir = path.join(this.gameDir(gameId), copyId)
      const fx = this.fixtureDir
      const files = chosen.file.files.filter((f) => kinds.includes(copiedFileKind(f)))
      if (files.length === 0) throw new Error(t('saves.err.nothingChosen'))
      const entry = this.entryFor(game)
      if (!entry) throw new Error(t('saves.err.restoreNoPlace', { game: game.name }))
      const places = await this.patternsFor(game, entry, [...entry.paths, ...entry.configPaths])
      for (const f of files) {
        const from = path.resolve(copyDir, ...f.stored.split('/'))
        if (!inside(from, copyDir) || !path.win32.isAbsolute(f.original) || !/^[A-Za-z]:\\/.test(f.original)) throw new Error(t('saves.err.badCopy', { folder: copyDir, detail: f.stored }))
        const st = await lstatOrNull(from)
        if (st?.isSymbolicLink()) throw new Error(t('saves.err.isLink', { file: from }))
        if (!st?.isFile()) throw new Error(t('saves.err.badCopy', { folder: copyDir, detail: f.stored }))
        if (this.d.safeMode && (!fx || !inside(f.original, fx))) throw new Error(t('saves.err.safeRestore', { file: f.original }))
        if (!(await this.inPlaceOf(f.original, places))) throw new Error(t('saves.err.restoreOutside', { file: f.original, game: game.name }))
      }
      // the safety copy: exactly the files that will be overwritten
      const now: FoundFile[] = []
      for (const f of files) {
        const st = await lstatOrNull(f.original)
        if (st?.isFile()) now.push({ abs: f.original, bytes: st.size, kind: copiedFileKind(f) })
      }
      const safety = await this.makeCopy(game, now, 'before-restore')
      // a file the safety copy could not hold is never overwritten
      const unsafe = safety?.skipped ?? []
      if (unsafe.length > 0) throw new Error(t('saves.err.restoreTooBig', { files: unsafe.map((f) => f.abs).join(', ') }))
      for (const f of files) {
        await fs.promises.mkdir(path.win32.dirname(f.original), { recursive: true })
        // checked again right before the write: a junction made since the first check must not lead elsewhere
        // shortcut: a link swapped in between this check and copyFile still wins; closing that needs handle-based writes
        if (!(await this.inPlaceOf(f.original, places)) || (await lstatOrNull(f.original))?.isSymbolicLink()) throw new Error(t('saves.err.restoreOutside', { file: f.original, game: game.name }))
        await fs.promises.copyFile(path.join(copyDir, ...f.stored.split('/')), f.original)
      }
      this.rotate(gameId)
      return this.gameSaves(gameId)
    })
  }
}
