/**
 * saves: game save backups (rules and shapes: src/shared/saves.ts).
 *
 *  - The save list (Ludusavi manifest) is downloaded when asked for (the wizard step, turning the feature on),
 *    then refreshed at most weekly with its ETag; the parsed part is cached in the data folder.
 *  - After a session the game's save files are copied into <folder>\<game id>\<time>\ (first as "<time>.partial",
 *    renamed when complete); the newest KEEP_COPIES are kept, older ones are deleted only after a new copy finished.
 *  - The game's settings files (Ludusavi tag `config`) go into the same copies, each file marked save or settings.
 *  - A restore puts back the kinds the person ticked: first the files it will overwrite are copied (the safety
 *    copy), then the chosen files are copied back.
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
  literalPrefix,
  MANIFEST_REFRESH_MS,
  matchSaveEntry,
  MAX_SAVE_FILE_BYTES,
  MAX_SAVE_FILES,
  parseLudusaviManifest,
  SAVE_COPY_FILE,
  saveCopyFileSchema,
  saveGameEntrySchema,
  SAVES_CACHE_FILE,
  SAVES_MANIFEST_URL,
  savesOnFor,
  segmentMatcher,
  storedPathFor,
  type FoundSaveGame,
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

const errCode = (err: unknown): string | undefined => (err as NodeJS.ErrnoException).code

async function lstatOrNull(p: string): Promise<fs.Stats | null> {
  try {
    return await fs.promises.lstat(p)
  } catch (err) {
    if (errCode(err) === 'ENOENT' || errCode(err) === 'ENOTDIR') return null
    throw err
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

  /** The paths an expanded pattern matches (files or folders); links and junctions are never followed. */
  private async matchPattern(pattern: string): Promise<string[]> {
    const segs = pattern.split('/')
    const prefix = literalPrefix(pattern)
    if (!(await lstatOrNull(prefix))) return []
    let current = [prefix]
    for (let i = prefix.split('/').length; i < segs.length; i++) {
      const seg = segs[i] as string
      const next: string[] = []
      if (seg === '**') {
        for (const c of current) next.push(c, ...(await this.subfolders(c)))
      } else {
        const match = segmentMatcher(seg)
        for (const c of current) for (const e of await this.readDir(c)) if (!e.isSymbolicLink() && match(e.name)) next.push(`${c}/${e.name}`)
      }
      current = next
    }
    return current
  }

  private async readDir(dir: string): Promise<fs.Dirent[]> {
    try {
      return await fs.promises.readdir(dir, { withFileTypes: true })
    } catch (err) {
      if (errCode(err) === 'ENOENT' || errCode(err) === 'ENOTDIR') return []
      throw err
    }
  }

  private async subfolders(dir: string): Promise<string[]> {
    const out: string[] = []
    for (const e of await this.readDir(dir)) {
      if (!e.isDirectory() || e.isSymbolicLink()) continue
      const p = `${dir}/${e.name}`
      out.push(p, ...(await this.subfolders(p)))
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
    const add = async (p: string, kind: SaveFileKind, close: number): Promise<void> => {
      const win = path.win32.normalize(p)
      if (inside(win, skipDir)) return
      const st = await lstatOrNull(win)
      if (!st || st.isSymbolicLink()) return
      if (st.isDirectory()) {
        for (const e of await this.readDir(win)) await add(path.win32.join(win, e.name), kind, close)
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
      for (const pattern of await this.patternsFor(game, entry, paths)) for (const p of await this.matchPattern(pattern)) await add(p, kind, literalPrefix(pattern).length)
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

  /** Copies the files into a new copy folder; null when there is nothing to copy. */
  private async makeCopy(game: GameProfile, files: readonly FoundFile[], reason: SaveCopyFile['reason']): Promise<{ id: string; skipped: FoundFile[] } | null> {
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
        await fs.promises.copyFile(f.abs, target)
        kept.push({ original: f.abs, stored, bytes: f.bytes, kind: f.kind })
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

  /** After a session: the game's save files into a new copy (when its saves are backed up). */
  afterSession(game: GameProfile): Promise<void> {
    if (!savesOnFor(this.d.settings(), game.id)) return Promise.resolve()
    return this.serial(async () => {
      if (this.d.isRunning(game)) throw new Error(t('saves.err.stillRunning', { game: game.name }))
      const entry = this.entryFor(game)
      if (!entry) return
      const copy = await this.makeCopy(game, await this.saveFiles(game, entry), 'session')
      if (!copy) return
      this.rotate(game.id)
      this.tellSkipped(game, copy.skipped)
    })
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

  /** The person's games whose save files are found now (the wizard step); the size counts their settings files too. */
  async found(): Promise<FoundSaveGame[]> {
    const out: FoundSaveGame[] = []
    for (const game of this.d.games()) {
      const entry = this.entryFor(game)
      if (!entry) continue
      const files = await this.saveFiles(game, entry)
      if (files.some((f) => f.kind === 'save')) out.push({ gameId: game.id, name: game.name, bytes: files.reduce((s, f) => s + Math.min(f.bytes, MAX_SAVE_FILE_BYTES), 0) })
    }
    return out
  }

  /**
   * Puts back the chosen kinds of a copy: refused while the game runs; first a safety copy of exactly the files
   * it will overwrite, then each chosen file of the copy over its original.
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
      for (const f of files) {
        const from = path.resolve(copyDir, ...f.stored.split('/'))
        if (!inside(from, copyDir) || !path.win32.isAbsolute(f.original) || !/^[A-Za-z]:\\/.test(f.original)) throw new Error(t('saves.err.badCopy', { folder: copyDir, detail: f.stored }))
        if (this.d.safeMode && (!fx || !inside(f.original, fx))) throw new Error(t('saves.err.safeRestore', { file: f.original }))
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
        await fs.promises.copyFile(path.join(copyDir, ...f.stored.split('/')), f.original)
      }
      this.rotate(gameId)
      return this.gameSaves(gameId)
    })
  }
}
