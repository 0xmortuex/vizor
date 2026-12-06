/**
 * "Optimize my PC": one button on the Dashboard that shows a plan first (what would change and why),
 * applies only the ticked items, and can undo exactly what that run changed.
 *
 * Nothing here is new tuning logic. Every item is a change an existing feature already offers:
 * - `powerPlan`: the game boost's own "Power plan while playing" setting (High performance), the fix
 *   the Doctor's power-plan check points at;
 * - `boostPreset`: the Game boost page's "Recommended setup" (basic boost on, advanced boost Safe preset);
 * - `startup`: turning off a start-up entry that Tools › Start-up rates as heavy at sign-in.
 *
 * Shapes, the file schema and pure helpers only, so the renderer bundle stays free of Node modules.
 */
import { z } from 'zod'
import { UNDO_RESULTS } from './restore'

export const OPTIMIZE_FILE = 'optimize.json'
export const OPTIMIZE_FILE_VERSION = 1

export const OPTIMIZE_KINDS = ['powerPlan', 'boostPreset', 'startup'] as const
export type OptimizeKind = (typeof OPTIMIZE_KINDS)[number]

/** The order items are applied in; undo runs the other way. */
export const APPLY_ORDER: readonly OptimizeKind[] = ['startup', 'powerPlan', 'boostPreset']

// ---- the plan (built fresh each time, kept in memory) ------------------------------------------

export interface OptimizePlanItem {
  /** `powerPlan:<gameId>`, `boostPreset:<gameId>`, `startup:<entryId>`. */
  id: string
  kind: OptimizeKind
  /** The game or the start-up entry the item is about. */
  subject: string
  /** Ticked when the plan opens. */
  recommended: boolean
  /** It only takes effect with the admin helper, and the helper is not connected now. */
  needsHelper: boolean
  /** The Doctor finding this item answers (its own words), when there is one. */
  doctor: string | null
  /** A plain extra sentence: the start-up page's note, or what else turning the boost on does. */
  note: string | null
  /** nevertouch: the start-up entry a `startup` item is about (for "Never suggest this"). */
  startup?: { id: string; name: string; path: string | null }
  /** Technical detail (Advanced): what is changed, and its value before and after. */
  target: string
  before: string
  after: string
}

export interface OptimizeSkip {
  kind: OptimizeKind
  subject: string
  reason: string
  /** nevertouch: how it matched the never-touch list (Debug). */
  match?: string
}

export interface OptimizePlan {
  id: string
  at: string
  items: OptimizePlanItem[]
  /** Things looked at and left alone, with the reason (Advanced). */
  skipped: OptimizeSkip[]
  /** Something could not be read; the plan was made without it. Shown, never hidden. */
  problems: string[]
  helperConnected: boolean
  /** How many games the app knows: with none, only start-up items can be offered. */
  gameCount: number
  /** The Doctor's disk-space finding, when it did not pass (the Cleaner is suggested either way). */
  diskNote: string | null
  safeMode: boolean
}

// ---- a run (kept in optimize.json so "Undo everything" still works after a restart) ------------

export const RUN_ITEM_STATUSES = ['applied', 'failed', 'skipped'] as const
export type RunItemStatus = (typeof RUN_ITEM_STATUSES)[number]

export const runUndoSchema = z
  .object({
    result: z.enum(UNDO_RESULTS),
    reason: z.string().max(600).nullable(),
    at: z.string()
  })
  .strict()
export type RunUndo = z.infer<typeof runUndoSchema>

export const runItemSchema = z
  .object({
    itemId: z.string().min(1).max(400),
    kind: z.enum(OPTIMIZE_KINDS),
    subject: z.string().max(260),
    status: z.enum(RUN_ITEM_STATUSES),
    /** The change journal entry (Doctor › History); null when nothing was changed. */
    journalId: z.string().max(80).nullable(),
    /** What went wrong, or why it was skipped. */
    error: z.string().max(600).nullable(),
    target: z.string().max(400),
    before: z.string().max(400),
    after: z.string().max(400),
    undo: runUndoSchema.nullable()
  })
  .strict()
export type RunItem = z.infer<typeof runItemSchema>

export const runSchema = z
  .object({
    id: z.string().min(1).max(80),
    at: z.string(),
    safeMode: z.boolean(),
    /** In the order they were applied. */
    items: z.array(runItemSchema).max(200),
    undoneAt: z.string().nullable()
  })
  .strict()
export type OptimizeRun = z.infer<typeof runSchema>

export const optimizeFileSchema = z
  .object({
    version: z.literal(OPTIMIZE_FILE_VERSION),
    lastRun: runSchema.nullable()
  })
  .strict()
export type OptimizeFile = z.infer<typeof optimizeFileSchema>

export interface OptimizeState {
  lastRun: OptimizeRun | null
  /** optimize.json could not be read. */
  loadError: string | null
  safeMode: boolean
  busy: boolean
}

export const applyRequestSchema = z
  .object({
    planId: z.string().min(1).max(80),
    itemIds: z.array(z.string().min(1).max(400)).max(200)
  })
  .strict()
export type ApplyRequest = z.infer<typeof applyRequestSchema>

// ---- pure helpers --------------------------------------------------------------------------------

/** Items in apply order; the plan's own order inside a kind. */
export function inApplyOrder<T extends { kind: OptimizeKind }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => APPLY_ORDER.indexOf(a.kind) - APPLY_ORDER.indexOf(b.kind))
}

/** The applied items that can still be undone, newest first. */
export function undoQueue(run: OptimizeRun): RunItem[] {
  return run.items.filter((i) => i.status === 'applied' && i.journalId !== null && i.undo === null).reverse()
}

export interface RunCounts {
  applied: number
  failed: number
  skipped: number
  undone: number
  undoProblems: number
}

export function runCounts(run: OptimizeRun): RunCounts {
  const c: RunCounts = { applied: 0, failed: 0, skipped: 0, undone: 0, undoProblems: 0 }
  for (const i of run.items) {
    c[i.status]++
    if (i.undo) {
      if (i.undo.result === 'restored' || i.undo.result === 'already-back') c.undone++
      else c.undoProblems++
    }
  }
  return c
}
