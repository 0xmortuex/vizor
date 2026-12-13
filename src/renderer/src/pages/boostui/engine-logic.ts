/**
 * boostui: the logic behind the engine-start button of the Game boost page. Pure (the calls are passed in),
 * so it is tested without a window (tests/boostui-engine.test.ts).
 *
 * The button turns on what is set up for the picked game through the page's existing calls: the classic
 * boost (boost:preview / boost:apply) and the advanced tweaks (boost2:preview / boost2:apply); and turns
 * off with boost:restore / boost2:restore. It never invents a third way to change the system.
 */
import type { Translate } from '../../../../shared/i18n'

/**
 * What the button shows:
 * - off: dark ring;
 * - starting: pressed, the ring sweeps while the boost is applied (the sweep is the progress);
 * - igniting: applied; the ring finishes and the glow does a short "engine idle" pulse;
 * - on: steady lit ring;
 * - stopping: the glow fades out counter-clockwise while the boost is undone;
 * - error: the ring flashes the theme's error colour; the reason is shown under the button.
 */
export type EnginePhase = 'off' | 'starting' | 'igniting' | 'on' | 'stopping' | 'error'

/** The shortest time the sweep is shown, so a boost that applies at once still reads as an ignition. */
export const SWEEP_MS = 800
/** How long the "engine idle" pulse lasts after the sweep. */
export const IDLE_PULSE_MS = 900
/** How long the off-fade takes. */
export const FADE_MS = 600

/** What the page knows about the boost right now, for the picked game. */
export interface EngineFacts {
  gameName: string
  /** The classic boost is set up for this game ("Boost this game"). */
  classicEnabled: boolean
  /** Number of advanced tweaks ticked for this game. */
  tweaks: number
  /** The game runs now (the advanced tweaks need it). */
  gameRunning: boolean
  /** The classic boost is applied for this game now. */
  classicActive: boolean
  /** The advanced tweaks are applied for this game now. */
  advancedActive: boolean
}

/** True when any part of the boost is on for the picked game. */
export function engineIsOn(f: Pick<EngineFacts, 'classicActive' | 'advancedActive'>): boolean {
  return f.classicActive || f.advancedActive
}

/** The phase to show when nothing is in progress: on or off from the facts, or the error that is showing. */
export function restingPhase(on: boolean, error: string | null): EnginePhase {
  if (error !== null) return 'error'
  return on ? 'on' : 'off'
}

/** The page's existing calls the button uses. */
export interface EngineCalls {
  classicPreviewEmpty: () => Promise<boolean>
  classicApply: () => Promise<void>
  /** Number of steps the advanced boost would change now. */
  advancedPreviewSteps: () => Promise<number>
  advancedApply: () => Promise<void>
  classicRestore: () => Promise<{ errors: string[] }>
  advancedRestore: () => Promise<{ errors: string[] }>
}

const msg = (err: unknown): string => (err instanceof Error ? err.message : String(err))

/**
 * Turn the boost on. Resolves with the parts that were applied; rejects with a plain-words reason when
 * nothing could be applied or a part failed (what did get applied stays on and is put back as usual).
 */
export async function startEngine(f: EngineFacts, calls: EngineCalls, t: Translate): Promise<Array<'classic' | 'advanced'>> {
  const applied: Array<'classic' | 'advanced'> = []
  if (f.classicEnabled && !f.classicActive && !(await calls.classicPreviewEmpty())) {
    await calls.classicApply()
    applied.push('classic')
  }
  if (f.tweaks > 0 && f.gameRunning && !f.advancedActive) {
    try {
      if ((await calls.advancedPreviewSteps()) > 0) {
        await calls.advancedApply()
        applied.push('advanced')
      }
    } catch (err) {
      if (applied.length > 0) throw new Error(t('boostui.err.partly', { error: msg(err) }), { cause: err })
      throw err
    }
  }
  if (applied.length > 0) return applied
  if (!f.classicEnabled && f.tweaks === 0) throw new Error(t('boostui.err.nothingSetUp', { game: f.gameName }))
  if (f.tweaks > 0 && !f.gameRunning) throw new Error(t('boostui.err.startGameFirst', { game: f.gameName }))
  throw new Error(t('boostui.err.nothingToChange', { game: f.gameName }))
}

/** Turn the boost off: both parts that are on are put back; every problem is reported together. */
export async function stopEngine(f: Pick<EngineFacts, 'classicActive' | 'advancedActive'>, calls: EngineCalls, t: Translate): Promise<void> {
  const errors: string[] = []
  if (f.classicActive) {
    try {
      errors.push(...(await calls.classicRestore()).errors)
    } catch (err) {
      errors.push(msg(err))
    }
  }
  if (f.advancedActive) {
    try {
      errors.push(...(await calls.advancedRestore()).errors)
    } catch (err) {
      errors.push(msg(err))
    }
  }
  if (errors.length > 0) throw new Error(t('boostui.err.restore', { errors: errors.join('; ') }))
}

/** The one-line status next to the button. */
export function engineStatusLine(
  f: EngineFacts & { on: boolean; otherActive: string | null; pending: boolean },
  t: Translate
): { tone: 'on' | 'off' | 'warn' | 'info'; text: string } {
  if (f.on) return { tone: 'on', text: t('boostui.status.on', { game: f.gameName }) }
  if (f.otherActive !== null) return { tone: 'warn', text: t('boostui.status.other', { game: f.otherActive }) }
  if (f.pending) return { tone: 'warn', text: t('boostui.status.waiting', { game: f.gameName }) }
  if (!f.classicEnabled && f.tweaks === 0) return { tone: 'info', text: t('boostui.status.notSetUp', { game: f.gameName }) }
  if (f.gameRunning) return { tone: 'off', text: t('boostui.status.ready', { game: f.gameName }) }
  return { tone: 'off', text: t('boostui.status.notRunning', { game: f.gameName }) }
}
