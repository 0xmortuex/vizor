/**
 * The live bar (docs/vizor-plan-c.md section 3): one row above every page with the game, FPS, microphone,
 * bypass and the last Doctor result. settings.liveBar picks how much of it shows.
 */

/** 'full': every chip with its meter and FPS line. 'compact': icons with a state dot, no meter, no FPS line. 'hidden': no bar. */
export const LIVE_BAR_MODES = ['full', 'compact', 'hidden'] as const
export type LiveBarMode = (typeof LIVE_BAR_MODES)[number]

/** settings.liveBar, absent: 'full'. */
export function effectiveLiveBar(s: { liveBar?: LiveBarMode | undefined }): LiveBarMode {
  return s.liveBar ?? 'full'
}

/** A chip's colour: 'off' is the quiet idle look; the rest match the Badge tones. Read from typed fields only. */
export type LiveTone = 'off' | 'ok' | 'warn' | 'danger'

/** The last Doctor result's tone; null when the Doctor never ran ("Doctor not run yet"). */
export function doctorTone(last: { counts: { warn: number; fail: number } } | null): LiveTone | null {
  if (!last) return null
  if (last.counts.fail > 0) return 'danger'
  if (last.counts.warn > 0) return 'warn'
  return 'ok'
}

/** The microphone chip: failed engine warns; audio flowing is on; anything else is off. */
export function micTone(status: { running: boolean; phase: string }): LiveTone {
  if (status.phase === 'failed') return 'warn'
  return status.running ? 'ok' : 'off'
}

/** The bypass chip, from BypassStatus.state. */
export function bypassTone(state: 'stopped' | 'starting' | 'running' | 'external' | 'stopping' | 'error'): LiveTone {
  if (state === 'error') return 'danger'
  if (state === 'running' || state === 'external') return 'ok'
  if (state === 'starting' || state === 'stopping') return 'warn'
  return 'off'
}

/** The FPS chip shows only in the full bar, while a game runs and the overlay is on. */
export function showFps(mode: LiveBarMode, gameRunning: boolean, overlayVisible: boolean): boolean {
  return mode === 'full' && gameRunning && overlayVisible
}

/**
 * The mic meter runs only in the full bar, while the mic is running, no game runs (so its in-game cost is zero),
 * the page is visible and main says the window is shown (visibility alone lies for a window never shown).
 */
export function meterOn(p: { mode: LiveBarMode; micRunning: boolean; gameRunning: boolean; pageVisible: boolean; windowShown: boolean }): boolean {
  return p.mode === 'full' && p.micRunning && !p.gameRunning && p.pageVisible && p.windowShown
}
