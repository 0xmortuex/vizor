/**
 * Updates and "What's new": what the app remembers (updates.json, its own version), what the Settings card
 * and the Dashboard card receive, and the pure rules behind them.
 *
 * - Updates come from the GitHub releases of the repository (latest.yml + Vizor-Setup-<v>.exe), through
 *   electron-updater in src/main/updates/. A found update is downloaded in the background and only
 *   installed when the person clicks "Restart to install". Safe mode never contacts the network.
 * - "What's new" shows the CHANGELOG.md entry of the running version once, after the app starts on a
 *   newer version than the one that ran last. In Turkish the notes come from CHANGELOG.tr.md; a version
 *   missing there is shown in English with a visible note (`localizeChangelog`).
 */
import { z } from 'zod'
import type { UpdateSigningInfo } from './update-signing' // signing

export const UPDATES_FILE = 'updates.json'
export const UPDATES_FILE_VERSION = 1

/** Where the updater looks (electron-builder.yml `publish` must say the same). */
export const UPDATE_FEED = { provider: 'github', owner: '0xmortuex', repo: 'vizor' } as const
/** Where the newest installer can be downloaded by hand. */
export const releasesUrl = `https://github.com/${UPDATE_FEED.owner}/${UPDATE_FEED.repo}/releases/latest`
/** The notes of a version that is not installed yet are only on its release page. */
export const releaseNotesUrl = (version: string): string => `https://github.com/${UPDATE_FEED.owner}/${UPDATE_FEED.repo}/releases/tag/v${version}`
/** While Vizor stays open it looks again this long after the last look (or at the next tick after a failed one). */
export const RECHECK_AFTER_MS = 6 * 3_600_000
export const RECHECK_TICK_MS = 30 * 60_000

export const UPDATE_CHANNELS = ['stable', 'beta'] as const
export type UpdateChannel = (typeof UPDATE_CHANNELS)[number]

export const UPDATE_ERROR_KINDS = ['offline', 'rate-limit', 'checksum', 'signature', 'no-release', 'install', 'other'] as const
export type UpdateErrorKind = (typeof UPDATE_ERROR_KINDS)[number]

const isoSchema = z.iso.datetime()
/** "2.4.36" or "2.5.0-beta.1". */
const versionSchema = z.string().regex(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/).max(40)

export const updateErrorSchema = z
  .object({
    at: isoSchema,
    kind: z.enum(UPDATE_ERROR_KINDS),
    /** The updater's own message, shown in Debug. */
    message: z.string().max(2000),
    /** The updater's error code (ERR_UPDATER_..., HTTP_ERROR_403), when it had one. */
    code: z.string().max(80).nullable()
  })
  .strict()
export type UpdateError = z.infer<typeof updateErrorSchema>

export const updatesFileSchema = z
  .object({
    version: z.literal(UPDATES_FILE_VERSION),
    /** Look for an update when the app starts. */
    autoCheck: z.boolean(),
    channel: z.enum(UPDATE_CHANNELS),
    /** The end of the last check (successful or not). */
    lastCheckAt: isoSchema.nullable(),
    lastError: updateErrorSchema.nullable(),
    /** The app version that ran last; null before the first start with this file. */
    lastRunVersion: versionSchema.nullable(),
    /** The version whose notes the Dashboard shows, until the person dismisses them. */
    whatsNew: z.object({ version: versionSchema, dismissed: z.boolean() }).strict().nullable(),
    /** Set when Vizor closes to install this version, removed at the next start. */
    pendingInstall: versionSchema.optional()
  })
  .strict()
export type UpdatesFile = z.infer<typeof updatesFileSchema>

export function createDefaultUpdatesFile(): UpdatesFile {
  return { version: UPDATES_FILE_VERSION, autoCheck: true, channel: 'stable', lastCheckAt: null, lastError: null, lastRunVersion: null, whatsNew: null }
}

export const updatesSettingsPatchSchema = z
  .object({
    autoCheck: z.boolean().optional(),
    channel: z.enum(UPDATE_CHANNELS).optional()
  })
  .strict()
export type UpdatesSettingsPatch = z.infer<typeof updatesSettingsPatchSchema>

/**
 * What the updater is doing now:
 * - `off`: it cannot run here (`offReason` says why); nothing is contacted.
 * - `idle`: no check yet in this run.
 * - `checking`, `downloading` (with `progress`), `ready` (downloaded and verified, waiting for the click),
 * - `current`: the last check found nothing newer.
 * - `error`: the last check or download failed (`lastError`).
 */
export const UPDATE_PHASES = ['off', 'idle', 'checking', 'downloading', 'ready', 'current', 'error'] as const
export type UpdatePhase = (typeof UPDATE_PHASES)[number]
export type UpdateOffReason = 'safe-mode' | 'not-packaged'

export interface UpdatesSnapshot {
  phase: UpdatePhase
  offReason: UpdateOffReason | null
  currentVersion: string
  /** The newer version found (checking it, downloading it or ready to install). */
  availableVersion: string | null
  /** 0-100 while downloading. */
  progress: number | null
  autoCheck: boolean
  channel: UpdateChannel
  lastCheckAt: string | null
  lastError: UpdateError | null
  /** Vizor closed to install this version, but this start still runs the old one (the admin prompt was refused, for example). */
  notInstalled: string | null
  /** The version whose notes the Dashboard should show now (not dismissed), or null. */
  whatsNew: string | null
  /** Why changes are refused (updates.json could not be read), or null. */
  loadError: string | null
  /** Where the updater looks, for Debug: "github.com/<owner>/<repo>". */
  feed: string
  // signing: begin
  /** Debug: is this build signed, and is the publisher of an update verified? Null until read (or when reading failed). */
  signing: UpdateSigningInfo | null
  /** Why the signing state could not be read, or null. */
  signingError: string | null
  // signing: end
}

// ---- versions

interface ParsedVersion {
  nums: [number, number, number]
  pre: string[]
}

export function parseVersion(v: string): ParsedVersion {
  const m = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(v.trim())
  if (!m) throw new Error(`"${v}" is not a version like 2.4.36`)
  return { nums: [Number(m[1]), Number(m[2]), Number(m[3])], pre: m[4] ? m[4].split('.') : [] }
}

/** Semver order: negative when a < b, 0 when equal, positive when a > b. A pre-release is older than its release. */
export function compareVersions(a: string, b: string): number {
  const x = parseVersion(a)
  const y = parseVersion(b)
  for (let i = 0; i < 3; i++) {
    const d = (x.nums[i] as number) - (y.nums[i] as number)
    if (d !== 0) return d
  }
  if (x.pre.length === 0 || y.pre.length === 0) return y.pre.length - x.pre.length
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    const p = x.pre[i]
    const q = y.pre[i]
    if (p === undefined) return -1
    if (q === undefined) return 1
    const pn = /^\d+$/.test(p)
    const qn = /^\d+$/.test(q)
    if (pn && qn) {
      const d = Number(p) - Number(q)
      if (d !== 0) return d
    } else if (pn !== qn) {
      return pn ? -1 : 1
    } else if (p !== q) {
      return p < q ? -1 : 1
    }
  }
  return 0
}

// ---- what's new

/**
 * The file after a start on `current`. The notes are offered when this version is newer than the one that
 * ran last. With no version on record (the file is new) they are offered only to an existing install: a
 * first install gets the setup wizard, not release notes.
 */
export function recordStart(file: UpdatesFile, current: string, existingInstall: boolean): UpdatesFile {
  if (file.lastRunVersion === current) return file
  const newer = file.lastRunVersion === null ? existingInstall : compareVersions(current, file.lastRunVersion) > 0
  return {
    ...file,
    lastRunVersion: current,
    whatsNew: newer ? { version: current, dismissed: false } : file.whatsNew?.version === current ? file.whatsNew : null
  }
}

export function pendingWhatsNew(file: UpdatesFile): string | null {
  return file.whatsNew && !file.whatsNew.dismissed ? file.whatsNew.version : null
}

// ---- errors

/** The updater's error, sorted into what the Settings card can say in plain words. */
export function classifyUpdateError(err: { message?: unknown; code?: unknown; statusCode?: unknown }): UpdateErrorKind {
  const code = typeof err.code === 'string' ? err.code : ''
  const message = typeof err.message === 'string' ? err.message : ''
  const status = typeof err.statusCode === 'number' ? err.statusCode : null
  const text = `${code} ${message}`
  if (code === 'ERR_UPDATER_INVALID_SIGNATURE' || /not signed by the application owner/i.test(message)) return 'signature'
  if (code === 'ERR_CHECKSUM_MISMATCH' || code === 'ERR_UPDATER_NO_CHECKSUM' || /sha512 checksum mismatch/i.test(message)) return 'checksum'
  if (status === 429 || /rate limit/i.test(message) || /HTTP_ERROR_429|HttpError: 429|HTTP_ERROR_403|HttpError: 403|\b403 Forbidden/i.test(text)) return 'rate-limit'
  if (/net::ERR_(INTERNET_DISCONNECTED|NAME_NOT_RESOLVED|NETWORK_CHANGED|CONNECTION_(REFUSED|RESET|TIMED_OUT|CLOSED|ABORTED)|ADDRESS_UNREACHABLE|TIMED_OUT|PROXY_CONNECTION_FAILED|NETWORK_ACCESS_DENIED)|ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENETUNREACH/.test(text)) {
    return 'offline'
  }
  if (code === 'ERR_UPDATER_CHANNEL_FILE_NOT_FOUND' || code === 'ERR_UPDATER_LATEST_VERSION_NOT_FOUND' || code === 'ERR_UPDATER_NO_PUBLISHED_VERSIONS' || code === 'ERR_UPDATER_ASSET_NOT_FOUND' || code === 'ERR_UPDATER_RELEASE_NOT_FOUND') {
    return 'no-release'
  }
  return 'other'
}

// ---- the changelog

export interface ChangelogEntry {
  version: string
  /** The date after the version in the heading ("## 2.4.36 - 2026-12-06"), or null. */
  date: string | null
  /** The entry's Markdown lines without the heading, trimmed of blank lines at both ends. */
  lines: string[]
}

/**
 * CHANGELOG.md (or CHANGELOG.tr.md): one `## <version>` heading per release (newest first), optionally
 * followed by " - <date>". Text before the first entry is ignored. A heading that is not a version is an
 * error, so a typo cannot hide an entry. `file` names the file in those errors.
 */
export function parseChangelog(text: string, file = 'CHANGELOG.md'): ChangelogEntry[] {
  const entries: ChangelogEntry[] = []
  let current: ChangelogEntry | null = null
  for (const raw of text.split(/\r?\n/)) {
    const h = /^##\s+(.+?)\s*$/.exec(raw)
    if (h && !raw.startsWith('###')) {
      const m = /^v?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)(?:\s+[-–—]\s+(\d{4}-\d{2}-\d{2}))?$/.exec(h[1] as string)
      if (!m) throw new Error(`${file}: "${raw}" is not a "## <version> - <date>" heading`)
      if (entries.some((e) => e.version === m[1])) throw new Error(`${file}: version ${m[1]} is listed twice`)
      current = { version: m[1] as string, date: m[2] ?? null, lines: [] }
      entries.push(current)
      continue
    }
    if (current) current.lines.push(raw)
  }
  for (const e of entries) {
    while (e.lines.length > 0 && (e.lines[0] as string).trim() === '') e.lines.shift()
    while (e.lines.length > 0 && (e.lines[e.lines.length - 1] as string).trim() === '') e.lines.pop()
  }
  return entries
}

export interface LocalizedChangelogEntry extends ChangelogEntry {
  /** True when this is the English entry because the language's file has none for this version. */
  englishOnly: boolean
}

/**
 * The notes in one language: every version of the English file (it decides which versions exist), each
 * taken from `translated` when that file has the version and from English otherwise, marked `englishOnly`
 * so the page can say so. `translated` is null for English itself.
 */
export function localizeChangelog(english: readonly ChangelogEntry[], translated: readonly ChangelogEntry[] | null): LocalizedChangelogEntry[] {
  return english.map((e) => {
    const t = translated?.find((x) => x.version === e.version)
    if (t) return { ...t, englishOnly: false }
    return { ...e, englishOnly: translated !== null }
  })
}

/** A changelog entry as blocks the renderer draws: sub-headings, bullet lists and paragraphs. */
export type ChangelogBlock = { kind: 'heading'; text: string } | { kind: 'list'; items: string[] } | { kind: 'paragraph'; text: string }

export function changelogBlocks(lines: readonly string[]): ChangelogBlock[] {
  const blocks: ChangelogBlock[] = []
  let para: string[] = []
  const flush = (): void => {
    if (para.length > 0) blocks.push({ kind: 'paragraph', text: para.join(' ') })
    para = []
  }
  for (const raw of lines) {
    const line = raw.trim()
    if (line === '') {
      flush()
      continue
    }
    const heading = /^#{3,6}\s+(.+)$/.exec(line)
    if (heading) {
      flush()
      blocks.push({ kind: 'heading', text: heading[1] as string })
      continue
    }
    const item = /^[-*]\s+(.+)$/.exec(line)
    if (item) {
      flush()
      const last = blocks[blocks.length - 1]
      if (last?.kind === 'list') last.items.push(item[1] as string)
      else blocks.push({ kind: 'list', items: [item[1] as string] })
      continue
    }
    // A continuation line of a bullet (indented) joins the bullet.
    const last = blocks[blocks.length - 1]
    if (/^\s+/.test(raw) && para.length === 0 && last?.kind === 'list') {
      last.items[last.items.length - 1] += ` ${line}`
      continue
    }
    para.push(line)
  }
  flush()
  return blocks
}

/** Markdown emphasis is not drawn: "**Vizor**" and "`x`" are shown as "Vizor" and "x". */
export function plainInline(text: string): string {
  return text.replace(/\*\*(.+?)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
}
