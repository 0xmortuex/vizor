/**
 * "Try again" does the whole thing again: the press itself, not only the call that failed. What a button does with
 * the result (showing it on the page) would be lost otherwise. The controls in ui.tsx run a press through this, and
 * run() (state.tsx) takes it from here while the press is still being handled.
 */
type Press = () => Promise<unknown>

let now: Press | null = null

export function pressed<T>(press: () => Promise<T>): Promise<T> {
  const before = now
  now = () => pressed(press)
  try {
    return press()
  } finally {
    now = before
  }
}

/** The press being handled right now; null in an effect, or after the handler's first await. */
export function currentPress(): Press | null {
  return now
}
