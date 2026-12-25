/**
 * The wait after sign-in. When Vizor starts with Windows and "Wait before starting" is on, startApp
 * awaits this gate BEFORE it opens its data files or starts anything (detection, engines, network
 * probes, the microphone): until then the process only shows a tray icon with the time left.
 *
 * The gate opens when the time is up, or at once from the tray ("Start now", "Open Vizor"), or when
 * Vizor is opened again (a second instance). "Quit" ends the wait without starting anything.
 * Timers are injected so tests run on fake time.
 */

export type WaitOutcome = 'elapsed' | 'start-now' | 'open' | 'quit'

export interface WaitActions {
  /** Start the work now; the window stays as the start options say. */
  startNow: () => void
  /** Start the work now and show the window. */
  open: () => void
  /** Quit without starting anything. */
  quit: () => void
}

export interface WaitView {
  /** Show the seconds left (called at once, then once a second). */
  show: (secondsLeft: number) => void
  /** The wait is over: remove the icon. */
  close: () => void
}

export interface GateDeps {
  /** Seconds to wait; must be a whole number above 0. */
  seconds: number
  makeView: (actions: WaitActions) => WaitView
  /** Calls `onAgain` when Vizor is opened again during the wait, `onQuit` when that start asks it to quit; returns the unsubscribe function. */
  listenSecondInstance: (onAgain: () => void, onQuit: () => void) => () => void
  setTimer: (fn: () => void, ms: number) => unknown
  clearTimer: (handle: unknown) => void
}

export interface StartGate extends WaitActions {
  done: Promise<WaitOutcome>
}

export function openStartGate(d: GateDeps): StartGate {
  if (!Number.isInteger(d.seconds) || d.seconds <= 0) throw new Error(`The wait before starting must be a whole number of seconds above 0 (got ${String(d.seconds)}).`)
  let left = d.seconds
  let handle: unknown = null
  let settled = false
  let resolveDone: (o: WaitOutcome) => void = () => undefined
  const done = new Promise<WaitOutcome>((resolve) => {
    resolveDone = resolve
  })
  const finish = (outcome: WaitOutcome): void => {
    if (settled) return
    settled = true
    if (handle !== null) d.clearTimer(handle)
    handle = null
    unlisten()
    view.close()
    resolveDone(outcome)
  }
  const actions: WaitActions = { startNow: () => finish('start-now'), open: () => finish('open'), quit: () => finish('quit') }
  const view = d.makeView(actions)
  const unlisten = d.listenSecondInstance(actions.open, actions.quit)
  const tick = (): void => {
    handle = null
    left -= 1
    if (left <= 0) {
      finish('elapsed')
      return
    }
    view.show(left)
    handle = d.setTimer(tick, 1000)
  }
  view.show(left)
  handle = d.setTimer(tick, 1000)
  return { done, ...actions }
}

/**
 * Wait when there is something to wait for. Returns 'no-wait' at once for a start without a delay
 * (every manual start, and a start with Windows with "Wait before starting" off).
 */
export async function waitBeforeStart(delayMs: number, d: Omit<GateDeps, 'seconds'>): Promise<WaitOutcome | 'no-wait'> {
  if (delayMs <= 0) return 'no-wait'
  return openStartGate({ ...d, seconds: Math.round(delayMs / 1000) }).done
}
