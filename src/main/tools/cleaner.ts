/**
 * The disk cleaner: a FIXED list of known junk locations, a read-only scan,
 * and a deletion that only ever touches files the scan found, re-checked one
 * by one against the allow-list right before each delete.
 *
 * Never touched, by construction: the registry, system folders outside the
 * list, Program Files, documents, downloads, desktop, cookies, history and
 * logins of any browser (only the cache folders are listed).
 */
import { plainFs as fs } from './plain-fs'
import path from 'node:path'
import { isShaderCategory, type CleanCategory, type CleanCategoryId, type CleanFileList, type CleanFileRow, type CleanMode, type CleanResult, type CleanSkipped } from '../../shared/tools'
import { AllowList, PathRefusedError, foldAscii, type AllowedRoot, type RealPathFn } from './allowlist'
import { isSkippable, mapLimit, realIo, throwIfAborted, type WalkIo } from './walk'
import { t } from '../i18n'

const win = path.win32
const DAY_MS = 24 * 60 * 60 * 1000
/** Files of this size or more are deleted for good instead of going through the Recycle Bin. */
export const TRASH_LIMIT_BYTES = 2 * 1024 * 1024 * 1024
/** How many files a delete-for-good run removes at the same time. */
export const DELETE_CONCURRENCY = 16
/** Recycle Bin moves go through the shell one at a time per worker; more at once only queues in Explorer. */
export const RECYCLE_CONCURRENCY = 4
/** One category lists at most this many files; the rest are counted as "not listed" and never deleted. */
export const MAX_FILES_PER_CATEGORY = 250_000
const SKIPPED_REPORT_LIMIT = 200

export interface CleanerEnv {
  tempDir: string
  localAppData: string
  appData: string
  programData: string
  systemRoot: string
  /** Steam library folders (each holds steamapps\shadercache), and why the list may be incomplete. */
  steam: { libraries: string[]; problems: string[] }
}

/** NVIDIA's system-wide shader cache. Only the admin helper deletes in it, and only files directly inside (see deleteAsHelper). */
export function nvCacheDir(programData: string): string {
  return win.join(programData, 'NVIDIA Corporation', 'NV_Cache')
}
/**
 * The 'helper' root matches files directly inside it only: an elevated delete never goes into a
 * subfolder, which a normal user could swap for a junction between the check and the delete.
 */
const FLAT_ONLY = /^.+$/
/** Paths per helper request: well under the pipe's 64 KB line limit, even with every backslash escaped. */
export const HELPER_DELETE_CHUNK = 50
export const HELPER_PATH_MAX = 300

type RootSpec =
  /** realEnd: the real path must still end like this (a folder named in a file the user can edit, e.g. Steam's libraryfolders.vdf). */
  | { kind: 'dir'; dir: string; namePattern?: RegExp; realEnd?: string }
  | { kind: 'profiles'; base: string; profilePattern: RegExp; subdirs: readonly string[] }

interface CategorySpec {
  id: CleanCategoryId
  label: string
  description: string
  note: string | null
  access: 'user' | 'needs-admin' | 'helper'
  selectedByDefault: boolean
  /**
   * What the confirmation preselects. Regenerable junk (temp files, caches, crash dumps, shader caches) is
   * deleted for good: the Recycle Bin would be slow and fill up with files nobody wants back. Something that
   * is not clearly regenerable junk recommends the Recycle Bin.
   */
  recommendedMode: CleanMode
  roots: RootSpec[]
  /** Splits one folder between two categories by age. */
  age?: 'old' | 'recent'
  /** Known before the scan (e.g. an unreadable Steam library list); shown with the category. */
  problems?: string[]
}

export const TEMP_OLD_DAYS = 7

export function categorySpecs(env: CleanerEnv): CategorySpec[] {
  const L = env.localAppData
  const chromiumProfiles = (base: string): RootSpec => ({
    kind: 'profiles',
    base,
    profilePattern: /^(Default|Profile \d{1,3})$/,
    subdirs: ['Cache', 'Code Cache', 'GPUCache']
  })
  return [
    {
      id: 'user-temp-old',
      label: t('tools.cat.user-temp-old.label'),
      description: t('tools.cat.user-temp-old.desc'),
      note: t('tools.cat.user-temp-old.note'),
      access: 'user',
      selectedByDefault: true,
      recommendedMode: 'delete',
      roots: [{ kind: 'dir', dir: env.tempDir }],
      age: 'old'
    },
    {
      id: 'user-temp-recent',
      label: t('tools.cat.user-temp-recent.label'),
      description: t('tools.cat.user-temp-recent.desc'),
      note: t('tools.cat.user-temp-recent.note'),
      access: 'user',
      selectedByDefault: false,
      recommendedMode: 'delete',
      roots: [{ kind: 'dir', dir: env.tempDir }],
      age: 'recent'
    },
    {
      id: 'windows-temp',
      label: t('tools.cat.windows-temp.label'),
      description: t('tools.cat.windows-temp.desc'),
      note: t('tools.cat.noteAdmin'),
      access: 'needs-admin',
      selectedByDefault: false,
      recommendedMode: 'delete',
      roots: [{ kind: 'dir', dir: win.join(env.systemRoot, 'Temp') }]
    },
    {
      id: 'inet-cache',
      label: t('tools.cat.inet-cache.label'),
      description: t('tools.cat.inet-cache.desc'),
      note: null,
      access: 'user',
      selectedByDefault: false,
      recommendedMode: 'delete',
      roots: [{ kind: 'dir', dir: win.join(L, 'Microsoft', 'Windows', 'INetCache') }]
    },
    {
      id: 'thumbnails',
      label: t('tools.cat.thumbnails.label'),
      description: t('tools.cat.thumbnails.desc'),
      note: t('tools.cat.thumbnails.note'),
      access: 'user',
      selectedByDefault: false,
      recommendedMode: 'delete',
      roots: [{ kind: 'dir', dir: win.join(L, 'Microsoft', 'Windows', 'Explorer'), namePattern: /^(thumbcache|iconcache)_.+\.db$/i }]
    },
    {
      id: 'wer-user',
      label: t('tools.cat.wer-user.label'),
      description: t('tools.cat.wer-user.desc'),
      note: null,
      access: 'user',
      selectedByDefault: false,
      recommendedMode: 'recycle',
      roots: [{ kind: 'dir', dir: win.join(L, 'Microsoft', 'Windows', 'WER') }]
    },
    {
      id: 'wer-system',
      label: t('tools.cat.wer-system.label'),
      description: t('tools.cat.wer-system.desc'),
      note: t('tools.cat.noteAdmin'),
      access: 'needs-admin',
      selectedByDefault: false,
      recommendedMode: 'delete',
      roots: [{ kind: 'dir', dir: win.join(env.programData, 'Microsoft', 'Windows', 'WER') }]
    },
    {
      id: 'crash-dumps',
      label: t('tools.cat.crash-dumps.label'),
      description: t('tools.cat.crash-dumps.desc'),
      note: t('tools.cat.crash-dumps.note'),
      access: 'user',
      selectedByDefault: false,
      recommendedMode: 'delete',
      roots: [{ kind: 'dir', dir: win.join(L, 'CrashDumps') }]
    },
    {
      id: 'shader-d3d',
      label: t('tools.cat.shader-d3d.label'),
      description: t('tools.cat.shader-d3d.desc'),
      note: t('tools.cat.noteShader'),
      access: 'user',
      selectedByDefault: false,
      recommendedMode: 'delete',
      roots: [{ kind: 'dir', dir: win.join(L, 'D3DSCache') }]
    },
    {
      id: 'shader-nvidia',
      label: t('tools.cat.shader-nvidia.label'),
      description: t('tools.cat.shader-nvidia.desc'),
      note: t('tools.cat.noteShader'),
      access: 'user',
      selectedByDefault: false,
      recommendedMode: 'delete',
      roots: [
        { kind: 'dir', dir: win.join(L, 'NVIDIA', 'DXCache') },
        { kind: 'dir', dir: win.join(L, 'NVIDIA', 'GLCache') },
        // %LOCALAPPDATA%Low: the LocalLow folder next to Local
        { kind: 'dir', dir: win.join(`${L}Low`, 'NVIDIA', 'PerDriverVersion', 'DXCache') }
      ]
    },
    {
      id: 'shader-amd',
      label: t('tools.cat.shader-amd.label'),
      description: t('tools.cat.shader-amd.desc'),
      note: t('tools.cat.noteShader'),
      access: 'user',
      selectedByDefault: false,
      recommendedMode: 'delete',
      roots: ['DxCache', 'DxcCache', 'GLCache', 'VkCache'].map((d): RootSpec => ({ kind: 'dir', dir: win.join(L, 'AMD', d) }))
    },
    {
      id: 'shader-steam',
      label: t('tools.cat.shader-steam.label'),
      description: t('tools.cat.shader-steam.desc'),
      note: t('tools.cat.noteShader'),
      access: 'user',
      selectedByDefault: false,
      recommendedMode: 'delete',
      roots: env.steam.libraries.map((lib): RootSpec => ({ kind: 'dir', dir: win.join(lib, 'steamapps', 'shadercache'), realEnd: '\\steamapps\\shadercache' })),
      problems: env.steam.problems
    },
    {
      id: 'shader-nvidia-system',
      label: t('tools.cat.shader-nvidia-system.label'),
      description: t('tools.cat.shader-nvidia-system.desc'),
      note: t('tools.cat.noteHelper'),
      access: 'helper',
      selectedByDefault: false,
      recommendedMode: 'delete',
      roots: [{ kind: 'dir', dir: nvCacheDir(env.programData), namePattern: FLAT_ONLY }]
    },
    {
      id: 'browser-chrome',
      label: t('tools.cat.browser-chrome.label'),
      description: t('tools.cat.browser-chrome.desc'),
      note: t('tools.cat.browser-chrome.note'),
      access: 'user',
      selectedByDefault: false,
      recommendedMode: 'delete',
      roots: [chromiumProfiles(win.join(L, 'Google', 'Chrome', 'User Data'))]
    },
    {
      id: 'browser-edge',
      label: t('tools.cat.browser-edge.label'),
      description: t('tools.cat.browser-edge.desc'),
      note: t('tools.cat.browser-edge.note'),
      access: 'user',
      selectedByDefault: false,
      recommendedMode: 'delete',
      roots: [chromiumProfiles(win.join(L, 'Microsoft', 'Edge', 'User Data'))]
    },
    {
      id: 'browser-firefox',
      label: t('tools.cat.browser-firefox.label'),
      description: t('tools.cat.browser-firefox.desc'),
      note: t('tools.cat.browser-firefox.note'),
      access: 'user',
      selectedByDefault: false,
      recommendedMode: 'delete',
      roots: [{ kind: 'profiles', base: win.join(L, 'Mozilla', 'Firefox', 'Profiles'), profilePattern: /^[A-Za-z0-9._-]{1,80}$/, subdirs: ['cache2'] }]
    },
    {
      id: 'windows-update',
      label: t('tools.cat.windows-update.label'),
      description: t('tools.cat.windows-update.desc'),
      note: t('tools.cat.noteAdmin'),
      access: 'needs-admin',
      selectedByDefault: false,
      recommendedMode: 'delete',
      roots: [{ kind: 'dir', dir: win.join(env.systemRoot, 'SoftwareDistribution', 'Download') }]
    }
  ]
}

export interface ScanFile {
  path: string
  size: number
  mtimeMs: number
}

export interface CleanScan {
  categories: CleanCategory[]
  files: Map<CleanCategoryId, ScanFile[]>
  allow: AllowList
}

export interface ScanOptions {
  env: CleanerEnv
  now: number
  /** Folders (e.g. this app's own data folder) that are never listed, even when they sit inside Temp. */
  excluded: readonly string[]
  io?: WalkIo
  realpath?: (p: string) => Promise<string>
  signal?: AbortSignal
  onProgress?: (done: number, bytes: number, label: string) => void
}

interface ResolvedSpec {
  spec: CategorySpec
  roots: AllowedRoot[]
  problem: string | null
}

const realRealpath = (p: string): Promise<string> => fs.promises.realpath(p)

async function resolveRoots(spec: CategorySpec, io: WalkIo, realpath: (p: string) => Promise<string>): Promise<ResolvedSpec> {
  const roots: AllowedRoot[] = []
  const problems: string[] = [...(spec.problems ?? [])]
  const addDir = async (dir: string, namePattern?: RegExp, realEnd?: string): Promise<void> => {
    let real: string
    try {
      real = await realpath(dir)
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return // not present on this PC
      if (isSkippable(err)) {
        problems.push(t('tools.cat.unreadable', { dir, code: String((err as NodeJS.ErrnoException).code) }))
        return
      }
      throw err
    }
    if (realEnd !== undefined && !real.toLowerCase().endsWith(realEnd.toLowerCase())) {
      problems.push(t('tools.cat.redirected', { dir, real }))
      return
    }
    roots.push(namePattern ? { id: spec.id, path: real, namePattern } : { id: spec.id, path: real })
  }
  for (const r of spec.roots) {
    if (r.kind === 'dir') {
      await addDir(r.dir, r.namePattern, r.realEnd)
      continue
    }
    let entries
    try {
      entries = await io.readdir(r.base)
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') continue
      if (isSkippable(err)) {
        problems.push(t('tools.cat.unreadable', { dir: r.base, code: String((err as NodeJS.ErrnoException).code) }))
        continue
      }
      throw err
    }
    for (const e of entries) {
      if (!e.isDirectory || e.isLink || !r.profilePattern.test(e.name)) continue
      for (const sub of r.subdirs) await addDir(win.join(r.base, e.name, sub))
    }
  }
  // A root that fails the sanity check is dropped and reported; it is never scanned.
  const sane: AllowedRoot[] = []
  for (const root of roots) {
    try {
      new AllowList([root])
      sane.push(root)
    } catch (err) {
      if (!(err instanceof PathRefusedError)) throw err
      problems.push(err.message)
    }
  }
  return { spec, roots: sane, problem: problems.length > 0 ? problems.join('; ') : null }
}

export async function scanCategories(opts: ScanOptions): Promise<CleanScan> {
  const io = opts.io ?? realIo
  const realpath = opts.realpath ?? realRealpath
  const specs = categorySpecs(opts.env)
  const resolved: ResolvedSpec[] = []
  for (const s of specs) resolved.push(await resolveRoots(s, io, realpath))

  const allowRoots = resolved.flatMap((r) => r.roots)
  const allow = new AllowList(allowRoots)
  const excluded = opts.excluded.map((e) => foldAscii(e.replace(/\//g, '\\').replace(/\\+$/, '')))
  const isExcluded = (p: string): boolean => {
    const f = foldAscii(p)
    return excluded.some((e) => f === e || f.startsWith(e + '\\'))
  }
  const cutoff = opts.now - TEMP_OLD_DAYS * DAY_MS

  const files = new Map<CleanCategoryId, ScanFile[]>()
  const unreadable = new Map<CleanCategoryId, number>()
  const notListed = new Map<CleanCategoryId, number>()
  for (const r of resolved) {
    files.set(r.spec.id, [])
    unreadable.set(r.spec.id, 0)
    notListed.set(r.spec.id, 0)
  }

  // Specs that cover the same folders are walked once (the two Temp age bins).
  const groups = new Map<string, ResolvedSpec[]>()
  for (const r of resolved) {
    const key = r.roots.map((x) => `${foldAscii(x.path)}|${x.namePattern?.source ?? ''}`).join('\n')
    if (key === '') continue
    groups.set(key, [...(groups.get(key) ?? []), r])
  }

  let done = 0
  let bytes = 0
  for (const members of groups.values()) {
    const first = members[0]
    if (!first) continue
    for (const root of first.roots) {
      const flat = root.namePattern !== undefined
      const stack: string[] = [root.path]
      while (stack.length > 0) {
        throwIfAborted(opts.signal)
        const dir = stack.pop() as string
        let entries
        try {
          entries = await io.readdir(dir)
        } catch (err) {
          if (!isSkippable(err)) throw err
          for (const m of members) unreadable.set(m.spec.id, (unreadable.get(m.spec.id) ?? 0) + 1)
          continue
        }
        const candidates: string[] = []
        for (const e of entries) {
          const full = win.join(dir, e.name)
          if (isExcluded(full) || e.isLink) continue
          if (e.isDirectory) {
            if (!flat) stack.push(full)
          } else if (e.isFile) {
            candidates.push(full)
          }
        }
        const stats = await mapLimit(candidates, 32, async (p) => {
          try {
            return await io.lstat(p)
          } catch (err) {
            if (isSkippable(err)) return null
            throw err
          }
        })
        candidates.forEach((p, i) => {
          const st = stats[i]
          if (!st || !st.isFile || st.isLink) return
          if (!allow.match(p)) return // defence in depth: only what the allow-list names
          for (const m of members) {
            if (m.spec.age === 'old' && !(st.mtimeMs < cutoff)) continue
            if (m.spec.age === 'recent' && st.mtimeMs < cutoff) continue
            const list = files.get(m.spec.id) as ScanFile[]
            if (list.length >= MAX_FILES_PER_CATEGORY) {
              notListed.set(m.spec.id, (notListed.get(m.spec.id) ?? 0) + 1)
            } else {
              list.push({ path: p, size: st.size, mtimeMs: st.mtimeMs })
            }
          }
          done++
          bytes += st.size
        })
        opts.onProgress?.(done, bytes, dir)
      }
    }
  }

  const categories: CleanCategory[] = resolved.map((r) => {
    const list = files.get(r.spec.id) as ScanFile[]
    return {
      id: r.spec.id,
      label: r.spec.label,
      description: r.spec.description,
      note: r.spec.note,
      access: r.spec.access,
      selectedByDefault: r.spec.selectedByDefault && r.spec.access === 'user',
      recommendedMode: r.spec.recommendedMode,
      fileCount: list.length,
      bytes: list.reduce((s, f) => s + f.size, 0),
      permanentCount: list.filter((f) => f.size >= TRASH_LIMIT_BYTES).length,
      permanentBytes: list.filter((f) => f.size >= TRASH_LIMIT_BYTES).reduce((s, f) => s + f.size, 0),
      unreadable:unreadable.get(r.spec.id) ?? 0,
      notListed: notListed.get(r.spec.id) ?? 0,
      roots: r.roots.map((x) => x.path),
      problem: r.problem
    }
  })
  return { categories, files, allow }
}

export function listFiles(scan: CleanScan, id: CleanCategoryId, limit: number): CleanFileList {
  const all = scan.files.get(id)
  if (!all) throw new Error(`unknown category ${id}`)
  const top: CleanFileRow[] = [...all].sort((a, b) => b.size - a.size).slice(0, limit)
  return { categoryId: id, total: all.length, files: top }
}

/** The exact count and size a confirmation dialog must state for these categories. */
export function selectionTotals(scan: CleanScan, ids: readonly CleanCategoryId[]): { count: number; bytes: number; permanentCount: number; permanentBytes: number } {
  let count = 0
  let bytes = 0
  let permanentCount = 0
  let permanentBytes = 0
  for (const id of ids) {
    const cat = scan.categories.find((c) => c.id === id)
    if (!cat) throw new Error(`unknown category ${id}`)
    if (cat.access === 'needs-admin') throw new Error(t('tools.cat.needsAdminError', { label: cat.label }))
    for (const f of scan.files.get(id) ?? []) {
      count++
      bytes += f.size
      if (f.size >= TRASH_LIMIT_BYTES) {
        permanentCount++
        permanentBytes += f.size
      }
    }
  }
  return { count, bytes, permanentCount, permanentBytes }
}

export interface RunDeps {
  /** How the files are removed: for good (unlink) or through the Recycle Bin (trash). */
  mode: CleanMode
  /** Move to the Recycle Bin. Rejects when Windows will not. Only used in 'recycle' mode. */
  trash: (p: string) => Promise<void>
  /** Permanent delete: every file in 'delete' mode, files of 2 GB or more and refused small files in 'recycle' mode. */
  unlink: (p: string) => Promise<void>
  /** The admin helper's delete of 'helper' category files (at most HELPER_DELETE_CHUNK per call); absent when it is not connected. */
  helperDelete?: (paths: string[]) => Promise<HelperDeleteRow[]>
  lstat: (p: string) => Promise<{ size: number; isFile: boolean; isLink: boolean }>
  realpath: RealPathFn
  /** Aborting stops the run between files; what was removed so far is still reported. */
  signal?: AbortSignal
  /** Files removed at the same time; defaults to DELETE_CONCURRENCY or RECYCLE_CONCURRENCY by mode. */
  concurrency?: number
  /** Called once, before the first file, with how many files (after removing duplicates) and bytes the run covers. */
  onStart?: (total: number, totalBytes: number) => void
  /** done = files removed or skipped so far, bytes = bytes removed so far, label = the file just handled. */
  onProgress?: (done: number, bytes: number, label: string) => void
}

/**
 * Delete the listed files of the chosen categories. Each file is re-verified
 * (allow-list, real path, still a plain file) right before it is touched.
 * Failures never stop the run: they are collected and reported.
 * Cancelling (the abort signal) stops between files: no file is half-removed,
 * the files not reached are counted in leftCount and nothing throws.
 */
export async function runClean(scan: CleanScan, ids: readonly CleanCategoryId[], deps: RunDeps): Promise<CleanResult> {
  selectionTotals(scan, ids) // throws for unknown or admin-only categories
  const helperIds = new Set(scan.categories.filter((c) => c.access === 'helper' && ids.includes(c.id)).map((c) => c.id))
  if (helperIds.size > 0 && !deps.helperDelete) throw new Error(t('tools.svc.needsHelper'))
  if (helperIds.size > 0 && deps.mode !== 'delete') throw new Error(t('tools.svc.helperForGood'))
  const work: ScanFile[] = []
  const viaHelper: ScanFile[] = []
  const seen = new Set<string>()
  for (const id of ids) {
    for (const f of scan.files.get(id) ?? []) {
      const key = foldAscii(f.path)
      if (seen.has(key)) continue
      seen.add(key)
      ;(helperIds.has(id) ? viaHelper : work).push(f)
    }
  }
  const skipped: CleanSkipped[] = []
  let skippedCount = 0
  let removedCount = 0
  let removedBytes = 0
  let trashedCount = 0
  let permanentCount = 0
  let fallbackCount = 0
  const skip = (p: string, reason: string): void => {
    skippedCount++
    if (skipped.length < SKIPPED_REPORT_LIMIT) skipped.push({ path: p, reason })
    deps.onProgress?.(removedCount + skippedCount, removedBytes, p)
  }
  deps.onStart?.(work.length + viaHelper.length, [...work, ...viaHelper].reduce((s, f) => s + f.size, 0))

  const limit = deps.concurrency ?? (deps.mode === 'delete' ? DELETE_CONCURRENCY : RECYCLE_CONCURRENCY)
  await mapLimit(work, limit, async (f) => {
    // Checked before anything is done to the file: a file is either handled completely or not touched.
    if (deps.signal?.aborted) return
    let st
    try {
      st = await deps.lstat(f.path)
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        skip(f.path, t('tools.skip.gone'))
        return
      }
      if (isSkippable(err)) {
        skip(f.path, t('tools.skip.noLook', { code: String((err as NodeJS.ErrnoException).code) }))
        return
      }
      throw err
    }
    try {
      scan.allow.verify(f.path, deps.realpath)
    } catch (err) {
      if (err instanceof PathRefusedError) {
        skip(f.path, err.message)
        return
      }
      throw err
    }
    if (!st.isFile || st.isLink) {
      skip(f.path, t('tools.skip.notPlain'))
      return
    }
    let permanent = deps.mode === 'delete' || st.size >= TRASH_LIMIT_BYTES
    let fellBack = false
    try {
      if (permanent) await deps.unlink(f.path)
      else {
        try {
          await deps.trash(f.path)
        } catch (trashErr) {
          // Windows would not move a small file to the Recycle Bin: the owner chose a permanent delete for that case.
          // A file that is in use fails here too and is reported as skipped below.
          await deps.unlink(f.path)
          permanent = true
          fellBack = true
          void trashErr
        }
      }
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code
      const detail = (err as Error).message
      skip(f.path, code === 'EBUSY' || code === 'EPERM' || code === 'EACCES' ? t('tools.skip.inUse', { detail }) : t('tools.skip.notRemoved', { detail }))
      return
    }
    removedCount++
    removedBytes += st.size
    if (permanent) permanentCount++
    else trashedCount++
    if (fellBack) fallbackCount++
    deps.onProgress?.(removedCount + skippedCount, removedBytes, f.path)
  })
  // The admin helper re-checks every path against its own allow-list (deleteAsHelper) and deletes for good.
  for (let i = 0; i < viaHelper.length && deps.helperDelete && !deps.signal?.aborted; i += HELPER_DELETE_CHUNK) {
    const chunk = viaHelper.slice(i, i + HELPER_DELETE_CHUNK).map((f) => f.path)
    const rows = await deps.helperDelete(chunk)
    if (rows.length !== chunk.length || rows.some((r, k) => r.path !== chunk[k])) throw new Error('the admin helper answered for other files than it was sent')
    for (const r of rows) {
      if (!r.removed) {
        skip(r.path, r.reason ?? t('tools.skip.notRemoved', { detail: '?' }))
        continue
      }
      removedCount++
      removedBytes += r.bytes
      permanentCount++
      deps.onProgress?.(removedCount + skippedCount, removedBytes, r.path)
    }
  }
  const leftCount = work.length + viaHelper.length - removedCount - skippedCount
  return {
    at: Date.now(),
    mode: deps.mode,
    cancelled: leftCount > 0,
    leftCount,
    removedCount,
    removedBytes,
    trashedCount,
    permanentCount,
    fallbackCount,
    skippedCount,
    directInSafeMode: false,
    skipped
  }
}

export interface HelperDeleteRow {
  path: string
  removed: boolean
  bytes: number
  /** Why it was not removed; null when it was. */
  reason: string | null
}

export interface HelperDeleteDeps {
  lstat: (p: string) => Promise<{ size: number; isFile: boolean; isLink: boolean }>
  unlink: (p: string) => Promise<void>
  realpath: RealPathFn
}

/**
 * The admin helper's side of a 'helper' category clean (NV_Cache): it trusts nothing from the app.
 * Every path must be a plain file DIRECTLY inside the helper's own fixed folder, verified with the
 * same allow-list as the app (real path equal, no links, no 8.3 names) right before it is deleted for good.
 */
export async function deleteAsHelper(rootDir: string, paths: readonly string[], deps: HelperDeleteDeps): Promise<HelperDeleteRow[]> {
  // The allow-list root is the fixed path itself, never what it resolves to: a normal user can replace
  // NV_Cache (or a parent) with a junction, and the admin delete would then follow it elsewhere.
  const root = win.resolve(rootDir)
  const allow = new AllowList([{ id: 'shader-nvidia-system', path: root, namePattern: FLAT_ONLY }])
  const out: HelperDeleteRow[] = []
  for (const p of paths) {
    const no = (reason: string): void => {
      out.push({ path: p, removed: false, bytes: 0, reason })
    }
    // checked again before every file, so a junction put in place during the run is caught too
    let realRoot: string
    try {
      realRoot = deps.realpath(root)
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err
      no(t('tools.skip.gone'))
      continue
    }
    if (realRoot.toLowerCase() !== root.toLowerCase()) throw new Error(t('tools.svc.nvCacheMoved', { real: realRoot }))
    let st
    try {
      st = await deps.lstat(p)
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code
      if (code === 'ENOENT') no(t('tools.skip.gone'))
      else if (isSkippable(err)) no(t('tools.skip.noLook', { code: String(code) }))
      else throw err
      continue
    }
    try {
      allow.verify(p, deps.realpath)
    } catch (err) {
      if (!(err instanceof PathRefusedError)) throw err
      no(err.message)
      continue
    }
    if (!st.isFile || st.isLink) {
      no(t('tools.skip.notPlain'))
      continue
    }
    try {
      await deps.unlink(p)
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code
      const detail = (err as Error).message
      no(code === 'EBUSY' || code === 'EPERM' || code === 'EACCES' ? t('tools.skip.inUse', { detail }) : t('tools.skip.notRemoved', { detail }))
      continue
    }
    out.push({ path: p, removed: true, bytes: st.size, reason: null })
  }
  return out
}

/** A run that cleans a shader cache must carry the person's acknowledgement; there is no "don't ask again". */
export function assertShaderAck(ids: readonly CleanCategoryId[], acknowledged: boolean): void {
  if (!acknowledged && ids.some(isShaderCategory)) throw new Error(t('tools.svc.shaderAck'))
}
