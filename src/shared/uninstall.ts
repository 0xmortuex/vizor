/**
 * "Before you uninstall Vizor" (Settings › Data & backup): what Vizor changed on this PC and is still on, and
 * what happened when it was undone. The change journal (restore.ts) plus four things it does not cover and that
 * outlive Vizor: its lines in Equalizer APO, the bypass sign-in task, its file in CS2's folder and NVIDIA custom resolutions.
 *
 * Nothing here undoes anything: every undo is the feature's own function, given in `UndoOps`.
 */
import type { Cs2ClipsState } from './cs2clips'
import type { FootEqState } from './footeq'
import type { HpEqState } from './hpeq'
import type { Translate } from './i18n'
import type { JournalSource, PutBackPreview, UndoBatchResult } from './restore'
import type { Size } from './screen'
import type { AutostartStatus } from './zapret'

/** Undone only after Windows starts again. */
const RESTART_SOURCES: ReadonlySet<JournalSource> = new Set(['msimode'])
/** Their undo always goes through the admin helper. For the others the reason of a failed undo says it. */
const HELPER_SOURCES: ReadonlySet<JournalSource> = new Set(['dns', 'msimode', 'schedab', 'usbpower', 'nvprofile', 'dlpause'])

export interface Leftover {
  /** The journal entry's id, or `extra:<name>`. */
  key: string
  /** Which undo takes it back; null: it stays, `reason` says why. */
  undo: 'journal' | 'footeq' | 'hpeq' | 'bypass' | 'cs2clips' | null
  what: string
  /** What it goes back to, in words, when the feature says it. */
  backTo: string | null
  reason: string | null
  restart: boolean
  helper: boolean
}

export interface LeftoverInput {
  preview: PutBackPreview
  footeq: Pick<FootEqState, 'file' | 'eapo' | 'includePresent' | 'configProblem'>
  hpeq: Pick<HpEqState, 'file' | 'eapo' | 'includePresent' | 'configProblem'>
  bypass: Pick<AutostartStatus, 'registered' | 'detail' | 'profileId'>
  cs2clips: Pick<Cs2ClipsState, 'installed' | 'cfg' | 'cfgPath' | 'loadError' | 'findError'>
  nvidiaAdded: readonly Size[]
}

const plain = { backTo: null, reason: null, restart: false, helper: false }

export function leftovers(i: LeftoverInput, t: Translate): Leftover[] {
  const out: Leftover[] = []
  for (const p of i.preview.items) {
    if (p.verdict === 'already-back') continue
    const on = p.verdict === 'will-restore'
    out.push({
      key: p.entryId,
      undo: on ? 'journal' : null,
      what: p.what,
      backTo: on ? (p.state?.before ?? null) : null,
      reason: on ? null : p.reason,
      restart: on && RESTART_SOURCES.has(p.source),
      helper: on && HELPER_SOURCES.has(p.source)
    })
  }
  // Equalizer APO: config.txt decides, not Vizor's own file. Unread while Vizor is connected: said, not guessed.
  const eq = (undo: 'footeq' | 'hpeq', what: string, s: LeftoverInput['footeq'] | LeftoverInput['hpeq'], connected: boolean): void => {
    if (s.includePresent) out.push({ ...plain, key: `extra:${undo}`, undo, what })
    else if (s.includePresent === null && connected && s.eapo.status !== 'missing') {
      out.push({ ...plain, key: `extra:${undo}`, undo: null, what, reason: s.configProblem ?? s.eapo.problem ?? t('uninstall.unread') })
    }
  }
  eq('footeq', t('uninstall.footeq'), i.footeq, i.footeq.file.connected)
  eq('hpeq', t('uninstall.hpeq'), i.hpeq, i.hpeq.file.enabled)
  if (i.bypass.registered) out.push({ ...plain, key: 'extra:bypass', undo: 'bypass', what: t('uninstall.bypass'), helper: true })
  else if (i.bypass.registered === null && i.bypass.profileId !== null) {
    out.push({ ...plain, key: 'extra:bypass', undo: null, what: t('uninstall.bypass'), reason: i.bypass.detail ?? t('uninstall.unread') })
  }
  // The file Vizor wrote, wherever CS2 was then. A file in CS2's folder that Vizor has no record of is only named.
  const cs2 = i.cs2clips
  const cs2Row = { ...plain, key: 'extra:cs2clips', undo: null, what: t('uninstall.cs2clips') }
  if (cs2.loadError !== null) {
    if (cs2.cfg !== 'absent' || cs2.findError !== null) out.push({ ...cs2Row, reason: cs2.loadError })
  } else if (cs2.installed?.file === 'present') out.push({ ...cs2Row, undo: 'cs2clips' })
  else if (cs2.installed?.file === 'changed') out.push({ ...cs2Row, reason: t('cs2clips.err.changed', { path: cs2.installed.path }) })
  else if (cs2.installed?.file === null) out.push({ ...cs2Row, reason: t('uninstall.unread') })
  else if (cs2.cfg !== 'absent') out.push({ ...cs2Row, reason: t('uninstall.cs2clipsNoRecord', { path: cs2.cfgPath ?? '' }) })
  for (const s of i.nvidiaAdded) {
    const size = `${s.width} x ${s.height}`
    out.push({ ...plain, key: `extra:nvidia:${size}`, undo: null, what: t('uninstall.nvidia', { size }), reason: t('uninstall.nvidiaHow') })
  }
  return out
}

export interface UndoOps {
  journal(): Promise<UndoBatchResult>
  footeq(): Promise<unknown>
  hpeq(): Promise<unknown>
  bypass(): Promise<unknown>
  cs2clips(): Promise<unknown>
}

/** Why a row did not go back, by key; a row that is not in it went back. */
export type UndoFailures = Record<string, string>

/** The rows to call "went back": undone without an error, and gone when everything was read again (`rows` null: not read). */
export function wentBack(undone: readonly Leftover[], rows: readonly Leftover[] | null): Leftover[] {
  if (rows === null) return []
  return undone.filter((r, i) => !rows.some((x) => x.key === r.key) && undone.findIndex((x) => x.key === r.key) === i)
}

/** Undo every row that has an undo, each on its own: one failure does not stop the rest. */
export async function undoLeftovers(rows: readonly Leftover[], ops: UndoOps, t: Translate): Promise<UndoFailures> {
  const failures: UndoFailures = {}
  const msg = (err: unknown): string => (err instanceof Error ? err.message : String(err))
  const journal = rows.filter((r) => r.undo === 'journal')
  if (journal.length > 0) {
    try {
      const batch = await ops.journal()
      for (const r of journal) {
        const o = batch.outcomes.find((x) => x.entryId === r.key)
        // Undoing one line of a boost puts its whole session back; its other lines are then "not active" but restored.
        const back = o?.result === 'restored' || o?.result === 'already-back' || batch.snapshot.entries.some((e) => e.id === r.key && e.status === 'restored')
        if (!back) failures[r.key] = o?.reason ?? t('uninstall.noAnswer')
      }
    } catch (err) {
      for (const r of journal) failures[r.key] = msg(err)
    }
  }
  for (const r of rows) {
    if (r.undo === null || r.undo === 'journal') continue
    try {
      await ops[r.undo]()
    } catch (err) {
      failures[r.key] = msg(err)
    }
  }
  return failures
}
