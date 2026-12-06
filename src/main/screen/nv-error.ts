/** A failed NVAPI step of adding a custom resolution: the sentence for the user plus the raw facts for Debug. */
export class NvCustomError extends Error {
  constructor(
    message: string,
    /** Which NVAPI call failed (GetTiming, Try or Save), or null for a failure before them. */
    readonly stage: 'timing' | 'try' | 'save' | null,
    /** The NVAPI return code, or null. */
    readonly code: number | null,
    /** The timing that was sent or computed, in words, or null. */
    readonly detail: string | null
  ) {
    super(message)
    this.name = 'NvCustomError'
  }
}
