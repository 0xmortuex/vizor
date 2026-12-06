/**
 * "Open the Fix my connection question": the Dashboard tile and the search ask for it, then go to the
 * Network page; the card there answers. No React here, so the search entries can import it in tests.
 */
let pending = false
const listeners = new Set<() => void>()

export function requestNetfixOpen(): void {
  pending = true
  for (const l of listeners) l()
}

/** True once after a request (the card calls it when it mounts or is told). */
export function takeNetfixOpen(): boolean {
  const p = pending
  pending = false
  return p
}

export function onNetfixOpen(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
