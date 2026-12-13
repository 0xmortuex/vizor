/**
 * pivotlook: snow in Vizor's own window (inspired by Pivot by aligorgu10). Only the logic lives here, so it
 * can be tested without a DOM: which density applies, when the snow may run, and the frame scheduler that
 * starts and stops the animation. The drawing is in src/renderer/src/snow/.
 *
 * The snow is drawn on a canvas inside the main window only, never over a game. It stops completely
 * (no animation frame, no timer) while the window is minimized or hidden in the tray, while a game is
 * running, and when Windows asks for reduced motion.
 */
import { isWinterTheme, type ThemeId } from './themes'

/** What the person picked in Settings. 'auto' (also when absent): light snow with a winter theme, none otherwise. */
export const SNOW_SETTINGS = ['auto', 'off', 'light', 'medium', 'heavy'] as const
export type SnowSetting = (typeof SNOW_SETTINGS)[number]
export type SnowDensity = Exclude<SnowSetting, 'auto'>

export function effectiveSnowDensity(setting: SnowSetting | undefined, theme: ThemeId): SnowDensity {
  if (setting === undefined || setting === 'auto') return isWinterTheme(theme) ? 'light' : 'off'
  return setting
}

/** Flakes on a 1180 × 800 window; a larger or smaller window gets proportionally more or fewer. */
export const FLAKES_PER_SCREEN: Record<Exclude<SnowDensity, 'off'>, number> = { light: 60, medium: 120, heavy: 200 }
const REFERENCE_AREA = 1180 * 800

export function flakeCount(density: SnowDensity, width: number, height: number): number {
  if (density === 'off') return 0
  const scale = Math.min(2.5, Math.max(0.4, (width * height) / REFERENCE_AREA))
  return Math.round(FLAKES_PER_SCREEN[density] * scale)
}

export interface SnowConditions {
  density: SnowDensity
  /** The window can be seen: false while minimized or hidden in the tray (main process event and page visibility). */
  pageVisible: boolean
  gameRunning: boolean
  /** prefers-reduced-motion: reduce (Windows' "Animation effects" off). */
  reducedMotion: boolean
}

/** Why the snow is not falling, or null when it falls. */
export type SnowPause = 'off' | 'reduced-motion' | 'game' | 'hidden'

export function snowPause(c: SnowConditions): SnowPause | null {
  if (c.density === 'off') return 'off'
  if (c.reducedMotion) return 'reduced-motion'
  if (c.gameRunning) return 'game'
  if (!c.pageVisible) return 'hidden'
  return null
}

export function snowShouldRun(c: SnowConditions): boolean {
  return snowPause(c) === null
}

/** At most this many frames a second: snow does not need 60 and the CPU use halves. */
export const SNOW_FPS = 30
/** A step never advances more than this (s), so a slow frame does not make flakes jump. */
export const SNOW_MAX_STEP = 0.05

export interface FrameDeps {
  requestFrame: (cb: (time: number) => void) => number
  cancelFrame: (id: number) => void
  /** Advance the snow by `dt` seconds and draw it. */
  step: (dt: number) => void
  /** Wipe the canvas and forget the flakes (called on stop). */
  clear: () => void
}

/**
 * Runs `step` on animation frames while running, at most SNOW_FPS a second. `setRunning(false)` cancels the
 * pending frame, so nothing is scheduled at all while the snow is stopped.
 */
export class SnowScheduler {
  private frame: number | null = null
  private last: number | null = null
  private readonly minGap = 1000 / SNOW_FPS - 1

  constructor(private readonly deps: FrameDeps) {}

  get running(): boolean {
    return this.frame !== null
  }

  setRunning(on: boolean): void {
    if (on && this.frame === null) {
      this.last = null
      this.frame = this.deps.requestFrame(this.tick)
    } else if (!on && this.frame !== null) {
      this.deps.cancelFrame(this.frame)
      this.frame = null
      this.last = null
      this.deps.clear()
    }
  }

  private readonly tick = (time: number): void => {
    if (this.frame === null) return
    if (this.last === null) {
      this.last = time
      this.deps.step(1 / SNOW_FPS)
    } else if (time - this.last >= this.minGap) {
      this.deps.step(Math.min(SNOW_MAX_STEP, (time - this.last) / 1000))
      this.last = time
    }
    // step() may have stopped the scheduler
    if (this.frame !== null) this.frame = this.deps.requestFrame(this.tick)
  }
}
