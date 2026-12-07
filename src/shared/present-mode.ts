/**
 * latbadge: the present-mode badge of the in-game overlay.
 *
 * PresentMon's PresentMode column says how each frame reached the screen. The values are the exact
 * strings PresentMon 2.6.0 writes (PresentModeToString in its CsvOutput.cpp):
 *
 *   "Hardware: Independent Flip"            the game owns the screen; no extra frame of delay
 *   "Hardware Composed: Independent Flip"   the same, through a hardware overlay plane (MPO)
 *   "Hardware: Legacy Flip"                 exclusive fullscreen
 *   "Hardware: Legacy Copy to front buffer" exclusive fullscreen, older copy model
 *   "Composed: Flip"                        Windows' compositor (DWM) draws the frame: usually adds a frame of delay
 *   "Composed: Copy with GPU GDI"           the compositor copies the frame: adds delay
 *   "Composed: Copy with CPU GDI"           the same, copied by the CPU
 *   "Other"                                 PresentMon could not tell
 *
 * The badge shows the mode the game used for most of the last ~2 s (by frame time), so one odd frame
 * does not make it flicker. Pure: nothing here reads the PC.
 */

export const PRESENT_MODE_KINDS = ['independent-flip', 'legacy-flip', 'legacy-copy', 'composed-flip', 'composed-copy', 'composed-other', 'unknown'] as const
export type PresentModeKind = (typeof PRESENT_MODE_KINDS)[number]

/** good: no compositor delay; warn: the compositor adds delay; neutral: nothing to say. */
export type PresentModeTone = 'good' | 'warn' | 'neutral'

/** The window the dominant mode is taken over, in ms of frame time. */
export const PRESENT_MODE_WINDOW_MS = 2000

/** The longest PresentMode value the helper passes on (the real ones are under 40 characters). */
export const PRESENT_MODE_MAX_LENGTH = 60

const EXACT: Readonly<Record<string, PresentModeKind>> = {
  'hardware: independent flip': 'independent-flip',
  'hardware composed: independent flip': 'independent-flip',
  'hardware: legacy flip': 'legacy-flip',
  'hardware: legacy copy to front buffer': 'legacy-copy',
  'composed: flip': 'composed-flip',
  'composed: copy with gpu gdi': 'composed-copy',
  'composed: copy with cpu gdi': 'composed-copy'
}

/** What kind of present a PresentMode value is. A composed mode PresentMon may add later still counts as composed. */
export function classifyPresentMode(raw: string): PresentModeKind {
  const v = raw.trim().toLowerCase()
  const exact = EXACT[v]
  if (exact) return exact
  if (v.startsWith('composed:')) return 'composed-other'
  return 'unknown'
}

export function presentModeTone(kind: PresentModeKind): PresentModeTone {
  switch (kind) {
    case 'independent-flip':
    case 'legacy-flip':
      return 'good'
    case 'composed-flip':
    case 'composed-copy':
    case 'composed-other':
      return 'warn'
    case 'legacy-copy':
    case 'unknown':
      return 'neutral'
  }
}

/** One frame: its frame time and its PresentMode value. */
export interface ModeFrame {
  ms: number
  mode: string
}

/** The mode used for most of the recent frame time, as the overlay shows it. */
export interface PresentModeView {
  /** PresentMon's own value (shown in Debug). */
  raw: string
  kind: PresentModeKind
  tone: PresentModeTone
  /** Share of the window's frame time spent in this mode, 0..1. */
  share: number
  /** Frames in the window. */
  frames: number
}

/**
 * The dominant PresentMode of the newest `windowMs` of frame time (frames in order, newest last): the mode
 * with the most frame time, so a few slow frames weigh as much as many fast ones. The frame that crosses
 * the window's edge counts, as in the FPS window. A tie goes to the mode of the newer frame. Null with no
 * frames.
 */
export function dominantPresentMode(frames: readonly ModeFrame[], windowMs: number = PRESENT_MODE_WINDOW_MS): PresentModeView | null {
  const time = new Map<string, { ms: number; newest: number }>()
  let sum = 0
  let total = 0
  for (let i = frames.length - 1; i >= 0; i--) {
    const f = frames[i] as ModeFrame
    const c = time.get(f.mode)
    if (c) c.ms += f.ms
    else time.set(f.mode, { ms: f.ms, newest: i })
    total++
    sum += f.ms
    if (sum > windowMs) break
  }
  let best: string | null = null
  let bestMs = 0
  let bestNewest = -1
  for (const [mode, c] of time) {
    if (c.ms > bestMs || (c.ms === bestMs && c.newest > bestNewest)) {
      best = mode
      bestMs = c.ms
      bestNewest = c.newest
    }
  }
  if (best === null || sum <= 0) return null
  const kind = classifyPresentMode(best)
  return { raw: best, kind, tone: presentModeTone(kind), share: bestMs / sum, frames: total }
}

/** A run of frames with the same PresentMode, as the helper sends them (modes rarely change). */
export interface ModeRun {
  mode: string
  n: number
}

/** Append one frame's mode to run-length encoded runs. */
export function pushModeRun(runs: ModeRun[], mode: string): void {
  const last = runs[runs.length - 1]
  if (last && last.mode === mode) last.n++
  else runs.push({ mode, n: 1 })
}

/** The per-frame modes of runs. Raises when the runs do not cover exactly `frames` frames. */
export function expandModeRuns(runs: readonly ModeRun[], frames: number): string[] {
  const out: string[] = []
  for (const r of runs) for (let i = 0; i < r.n; i++) out.push(r.mode)
  if (out.length !== frames) throw new Error(`the present modes cover ${out.length} frames, the frame times ${frames}`)
  return out
}

/**
 * Whether the overlay shows the latency badges: the person's own choice, else on in Advanced and Debug
 * and off in Basic.
 */
export function latencyBadgesOn(choice: boolean | undefined, advanced: boolean): boolean {
  return choice ?? advanced
}
