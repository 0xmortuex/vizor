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

export function requestSessionFocus(focus: SessionFocus): void {
  wanted = focus
}

export function takeSessionFocus(): SessionFocus | null {
  const w = wanted
  wanted = null
  return w
}
