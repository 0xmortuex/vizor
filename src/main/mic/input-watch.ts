/**
 * Notices a running microphone stream that delivers nothing. The engine reports the raw input
 * level (`mic_db`, rounded to 0.1 dB) 20 times a second; a working microphone, even in a quiet
 * room, never repeats exactly the same value for seconds on end. Two cases do:
 *
 * - Windows removed and re-added the device under an open stream (the Arctis dongle re-enumerates
 *   on the USB bus). PortAudio keeps the stream "active" but no audio arrives, so the engine's
 *   meters repeat the last level forever and it never reports the stream as lost.
 * - The device sends digital silence (-120): switched off or muted in hardware.
 *
 * Pure: the caller passes the time, so the tests drive it with a fake clock.
 */
export interface InputWatchResult {
  /** The input has not changed for `flatMs` (said once per stretch). */
  flat: boolean
  /** The input has changed at least `liveChanges` times since the last reset: it carries real sound. */
  live: boolean
}

export class InputWatch {
  private last: number | null = null
  private flatSince = 0
  private changes = 0
  private flatReported = false

  constructor(
    private readonly flatMs: number,
    private readonly liveChanges = 20
  ) {}

  /** A new stream (started or restarted): forget everything seen before. */
  reset(now: number): void {
    this.last = null
    this.flatSince = now
    this.changes = 0
    this.flatReported = false
  }

  /** The value it is stuck at (for the log), or null before the first reading. */
  get level(): number | null {
    return this.last
  }

  /** How long the input has not changed (0 before the first reading after a reset). */
  stillFor(now: number): number {
    return this.last === null ? 0 : now - this.flatSince
  }

  feed(micDb: number, now: number): InputWatchResult {
    if (this.last === null) {
      this.last = micDb // the first reading after a reset: the window runs from the reset
      return { flat: false, live: false }
    }
    if (micDb !== this.last) {
      this.changes += 1
      this.last = micDb
      this.flatSince = now
      this.flatReported = false
      return { flat: false, live: this.changes >= this.liveChanges }
    }
    if (!this.flatReported && now - this.flatSince >= this.flatMs) {
      this.flatReported = true
      return { flat: true, live: false }
    }
    return { flat: false, live: false }
  }
}
