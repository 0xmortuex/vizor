/**
 * A one-shot "open the Sessions page on this session" request (lagwhy), so the game recap's Details link
 * can open a session row, one of its lag incidents or its throttle section without adding app state.
 * The Sessions page reads it once when its history has loaded.
 */
export interface SessionFocus {
  sessionId: string
  /** A lag incident of that session to open, or null. */
  incidentId: string | null
  /** Scroll to the session's throttle section instead of the row. */
  section: 'throttle' | null
}

let wanted: SessionFocus | null = null
let listener: (() => void) | null = null // crash: the open Sessions page, which takes a request at once

export function requestSessionFocus(focus: SessionFocus): void {
  wanted = focus
  listener?.()
}

/** crash: the Sessions page, while open, is told of a new request. Returns the unsubscribe. */
export function onSessionFocus(l: () => void): () => void {
  listener = l
  return () => {
    if (listener === l) listener = null
  }
}

export function takeSessionFocus(): SessionFocus | null {
  const w = wanted
  wanted = null
  return w
}
