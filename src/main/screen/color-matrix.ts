/**
 * The one owner of the Windows screen colour matrix (Magnification API, the same path as Windows' accessibility
 * colour filters). It combines the picture filter's 4x3 matrix (performance mode), the colour-vision preset
 * (cbfilter) and eye protection into one 5x5 matrix as Vizor's ScreenColor does, and puts the identity back on quit and on a crash. The effect also
 * ends with the process, but it is reset explicitly anyway.
 */
import { colorMatrix, IDENTITY_MATRIX, NO_TINT, type Affine, type Rgb } from '../../shared/screen-color'
import type { Mat3 } from '../../shared/screen-vision' // cbfilter
import { t } from '../i18n'

export interface MagnificationBackend {
  /** MagInitialize. Raises with a sentence when Windows refuses. */
  init(): void
  /** MagSetFullscreenColorEffect with 25 numbers, row by row. Raises with a sentence when Windows refuses. */
  set(matrix: readonly number[]): void
  /** MagUninitialize. */
  uninit(): void
}

export class ColorMatrixOwner {
  private filter: Affine | null = null
  private eye: Rgb = NO_TINT
  private vision: Mat3 | null = null // cbfilter
  private overlayMode = false
  private last: string | null = null
  private ready = false
  private problem: string | null = null

  constructor(
    private readonly backend: MagnificationBackend,
    private readonly log: (line: string) => void
  ) {}

  /** Why the matrix cannot be used, or null (also null before it was first needed). */
  get unavailable(): string | null {
    return this.problem
  }

  /** The matrix that is (or would be) on the screen now. */
  current(): number[] {
    return colorMatrix(this.filter, this.eye, this.overlayMode, this.vision)
  }

  setFilter(filter: Affine | null): void {
    this.filter = filter
    this.push()
  }

  setEye(rgb: Rgb): void {
    this.eye = rgb
    this.push()
  }

  // cbfilter: begin
  /** The colour-vision preset's 3x3 matrix; null = off. */
  setVision(vision: Mat3 | null): void {
    this.vision = vision
    this.push()
  }
  // cbfilter: end

  /** True while the full-mode overlay runs: eye protection is then done in its shader, not here. */
  setOverlayMode(on: boolean): void {
    this.overlayMode = on
    this.push()
  }

  private open(): void {
    if (this.ready) return
    try {
      this.backend.init()
    } catch (err) {
      this.problem = t('screen.color.unavailable', { error: (err as Error).message })
      throw new Error(this.problem, { cause: err })
    }
    this.problem = null
    this.ready = true
  }

  private push(): void {
    const m = colorMatrix(this.filter, this.eye, this.overlayMode, this.vision)
    const flat = m.map((v) => Math.round(v * 1e6) / 1e6)
    const key = flat.join(',')
    if (key === this.last) return
    if (!this.ready) {
      // Nothing to change on a screen that was never touched.
      if (key === IDENTITY_MATRIX.join(',')) return
      this.open()
    }
    this.backend.set(flat)
    this.last = key
  }

  /** Back to the identity and let go of the Magnification API (quit, crash). Safe to call more than once. */
  close(): void {
    this.filter = null
    this.eye = NO_TINT
    this.vision = null // cbfilter
    this.overlayMode = false
    if (!this.ready) return
    try {
      this.backend.set(IDENTITY_MATRIX)
      this.last = IDENTITY_MATRIX.join(',')
    } finally {
      try {
        this.backend.uninit()
      } catch (err) {
        this.log(`screen colour: MagUninitialize failed: ${(err as Error).message}`)
      }
      this.ready = false
      this.last = null
    }
  }
}

/** Safe mode and tests: the matrix only lives in memory. */
export class MemoryMagnificationBackend implements MagnificationBackend {
  matrix: number[] = [...IDENTITY_MATRIX]
  initialised = false
  readonly calls: string[] = []
  failInit: Error | null = null
  failSet: Error | null = null

  init(): void {
    if (this.failInit) throw this.failInit
    this.initialised = true
    this.calls.push('init')
  }

  set(matrix: readonly number[]): void {
    if (this.failSet) throw this.failSet
    if (!this.initialised) throw new Error('MagSetFullscreenColorEffect before MagInitialize')
    this.matrix = [...matrix]
    this.calls.push('set')
  }

  uninit(): void {
    this.initialised = false
    this.calls.push('uninit')
  }
}
