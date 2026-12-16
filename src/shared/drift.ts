/**
 * drift: Windows (an update, another app) quietly undoing a tweak Vizor made and meant to keep.
 *
 * The change journal (./restore.ts) is the baseline: every persistent change Vizor made is one line with
 * the value Vizor set (`after`). The newest line per changed thing is the one that counts, so a change the
 * person makes inside Vizor (another preset, Undo) moves the baseline with it and is never drift. The value
 * now is read through the feature's own restore owner (the History tab's "now"); a line whose feature has
 * no reader that reads the real value on this PC is listed as "can't check", never guessed.
 *
 * Its own file drift.json holds the choice "Ask me / Re-apply automatically", the lines the person stopped
 * tracking, what was last seen (the Windows build, the last start of Windows) and the last check. Shapes,
 * schemas and pure helpers only, so the renderer bundle stays free of Node modules.
 */
import { z } from 'zod'
import { isUndoable, type JournalEntry, type JournalSource } from './restore'
import type { Translate } from './i18n'

export const DRIFT_FILE = 'drift.json'
export const DRIFT_FILE_VERSION = 1

export const DRIFT_MODES = ['ask', 'auto'] as const
export type DriftMode = (typeof DRIFT_MODES)[number]

/** A full check this often while Vizor runs. */
export const DRIFT_CHECK_EVERY_MS = 3 * 60 * 60 * 1000
/** The Windows build is read this often (cheap); a new build starts a full check at once. */
export const DRIFT_BUILD_POLL_MS = 30 * 60 * 1000
/** The first check after Vizor starts waits this long, so the start stays fast. */
export const DRIFT_START_DELAY_MS = 45 * 1000
export const DRIFT_IGNORED_MAX = 500
/** weekly: re-apply times kept for the weekly recap (the newest). */
export const DRIFT_FIXED_MAX = 500

/**
 * Features whose restore owner reads the real value on this PC (registry, driver profile, device setting),
 * so Windows or another program can change it behind Vizor's back. Every other persistent line is listed
 * as "can't check" with the reason.
 */
export const DRIFT_CHECKED_SOURCES = ['startup', 'dns', 'usbpower', 'msimode', 'schedab', 'nvprofile', 'boost2'] as const satisfies readonly JournalSource[]
export type DriftCheckedSource = (typeof DRIFT_CHECKED_SOURCES)[number]

export function isCheckedSource(s: JournalSource): s is DriftCheckedSource {
  return (DRIFT_CHECKED_SOURCES as readonly string[]).includes(s)
}

/** Why a line cannot be checked; each has a plain text `drift.cant.<reason>`. */
export const DRIFT_CANT_REASONS = ['noReader', 'unreadable', 'language', 'busy'] as const
export type DriftCantReason = (typeof DRIFT_CANT_REASONS)[number]

/** What started a check; Debug shows it. */
export const DRIFT_TRIGGERS = ['start', 'timer', 'update', 'manual', 'reapply'] as const
export type DriftTrigger = (typeof DRIFT_TRIGGERS)[number]

const isoDate = z.iso.datetime()
const entryIdSchema = z.string().min(1).max(80)

export const driftFileSchema = z
  .object({
    version: z.literal(DRIFT_FILE_VERSION),
    mode: z.enum(DRIFT_MODES),
    /** Lines the person said they changed on purpose ("Stop tracking this one"). */
    ignored: z.array(z.object({ entryId: entryIdSchema, what: z.string().max(400), at: isoDate }).strict()).max(DRIFT_IGNORED_MAX),
    /** The Windows build ("26100.2605") and the start of Windows seen at the last check. */
    seen: z.object({ build: z.string().max(40).nullable(), bootAt: isoDate.nullable() }).strict(),
    /** The newest Windows update Vizor noticed (the build changed between two checks). */
    update: z.object({ build: z.string().max(40), previous: z.string().max(40), at: isoDate }).strict().nullable(),
    /** The language the value was last seen equal to Vizor's in (values are worded in the app's language). */
    okLang: z.record(entryIdSchema, z.enum(['en', 'tr'])),
    /** The lines already told about, so one undo gives one notification. */
    notified: z.array(entryIdSchema).max(2000),
    lastCheck: z.object({ at: isoDate, trigger: z.enum(DRIFT_TRIGGERS), error: z.string().max(600).nullable() }).strict().nullable(),
    /** weekly: when a tweak was re-applied (one time per tweak); absent in older files. */
    fixed: z.array(isoDate).max(DRIFT_FIXED_MAX).optional()
  })
  .strict()
export type DriftFile = z.infer<typeof driftFileSchema>

export function defaultDriftFile(): DriftFile {
  return { version: DRIFT_FILE_VERSION, mode: 'ask', ignored: [], seen: { build: null, bootAt: null }, update: null, okLang: {}, notified: [], lastCheck: null }
}

// ---- what the page gets -------------------------------------------------------------------------------------

export interface DriftItem {
  entryId: string
  source: JournalSource
  what: string
  target: string
  /** What Vizor set (the journal's `after`). */
  expected: string
  /** The value now; null when it could not be read. */
  now: string | null
  appliedAt: string
  state: 'drifted' | 'ok' | 'cant'
  cant: DriftCantReason | null
  /** The reader's own words when it failed (Debug). */
  detail: string | null
}

export interface DriftOutcome {
  entryId: string
  what: string
  result: 'reapplied' | 'already' | 'failed'
  /** Plain reason when it failed. */
  error: string | null
}

export interface DriftReapplyResult {
  at: string
  outcomes: DriftOutcome[]
  reapplied: number
  failed: number
  automatic: boolean
}

export interface DriftSnapshot {
  mode: DriftMode
  checking: boolean
  lastCheck: DriftFile['lastCheck']
  drifted: DriftItem[]
  ok: DriftItem[]
  cant: DriftItem[]
  ignored: DriftFile['ignored']
  /** The newest Windows update Vizor noticed. */
  update: DriftFile['update']
  /** That update, when it came after the undone changes were made (the likely cause). */
  cause: DriftFile['update']
  build: string | null
  bootAt: string | null
  lastReapply: DriftReapplyResult | null
  loadError: string | null
  safeMode: boolean
}

// ---- pure helpers ----------------------------------------------------------------------------------------------

/**
 * The lines still meant to be in effect: the newest line per changed thing (source + target) when that line
 * is persistent and still on. A newer line from inside Vizor (another value, an Undo) replaces the older one,
 * so a change the person made in Vizor is the new baseline. One-way lines (a closed program) are left out:
 * there is nothing to put back.
 */
export function trackedEntries(entries: readonly JournalEntry[]): JournalEntry[] {
  const newest = new Map<string, JournalEntry>()
  for (const e of entries) {
    // A change that never happened does not move the baseline.
    if (e.status === 'pending' || (e.status === 'failed' && e.failedAt === 'apply')) continue
    newest.set(`${e.source}\u0000${e.target}`, e)
  }
  return [...newest.values()].filter((e) => e.persistent && isUndoable(e) && e.reversible !== 'no').sort((a, b) => a.at.localeCompare(b.at))
}

/** Compare the value now with Vizor's. `lastOkLang`: the language the value was last seen equal in. */
export function judge(
  e: Pick<JournalEntry, 'after'>,
  read: { now: string | null; problem: string | null },
  lang: 'en' | 'tr',
  lastOkLang: 'en' | 'tr' | undefined
): { state: DriftItem['state']; cant: DriftCantReason | null } {
  if (read.now === null) return { state: 'cant', cant: 'unreadable' }
  if (read.now === e.after) return { state: 'ok', cant: null }
  // Values are worded in the app's language: after a language switch the words differ although the value may not.
  if (lastOkLang !== undefined && lastOkLang !== lang) return { state: 'cant', cant: 'language' }
  return { state: 'drifted', cant: null }
}

/** A new Windows build since the last check means an update was installed (seen at the first start of Windows after it). */
export function detectUpdate(seen: DriftFile['seen'], build: string | null, bootAt: string | null, now: Date): DriftFile['update'] | null {
  if (build === null || seen.build === null || build === seen.build) return null
  return { build, previous: seen.build, at: bootAt ?? now.toISOString() }
}

/** The update is a likely cause when it came after the oldest of the undone changes was made. */
export function likelyUpdate(update: DriftFile['update'], drifted: readonly Pick<DriftItem, 'appliedAt'>[]): DriftFile['update'] {
  if (!update || drifted.length === 0) return null
  const newestApplied = drifted.reduce((m, d) => (d.appliedAt > m ? d.appliedAt : m), '')
  return update.at >= newestApplied ? update : null
}

/** "Windows undid 3 Vizor tweaks (probably Windows Update on 8 Dec)". */
export function driftHeadline(count: number, update: DriftFile['update'], t: Translate, dayText: (iso: string) => string): string {
  return update ? t('drift.head.withUpdate', { count, day: dayText(update.at) }) : t('drift.head.plain', { count })
}

/** "Windows undid ...": the notification after an automatic re-apply. */
export function reapplyHeadline(r: Pick<DriftReapplyResult, 'reapplied' | 'failed'>, t: Translate): string {
  if (r.failed === 0) return t('drift.auto.allDone', { count: r.reapplied })
  return t('drift.auto.someFailed', { done: r.reapplied, failed: r.failed })
}
