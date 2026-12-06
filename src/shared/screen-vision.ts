/**
 * cbfilter: colour-vision presets for the Screen page (Deuteranopia, Protanopia, Tritanopia correction and
 * "Enemy visibility"). Pure: 3x3 matrices that the screen colour matrix (Magnification API,
 * MagSetFullscreenColorEffect) folds in between the picture filter and eye protection. Nothing here needs the
 * filter engine.
 *
 * Matrices are in column form: out = C x [R G B]^T, so each ROW of C is one output channel. Every row of every
 * preset sums to 1, so black, white and greys stay exactly as they are.
 *
 * Sources:
 * - Simulation of dichromacy (severity 1.0): G. M. Machado, M. M. Oliveira, L. A. F. Fernandes,
 *   "A Physiologically-based Model for Simulation of Color Vision Deficiency", IEEE TVCG 15(6), 2009, Table 1.
 *   https://www.inf.ufrgs.br/~oliveira/pubs_files/CVD_Simulation/CVD_Simulation.html
 * - Daltonisation (moving the colour difference a person cannot see into channels they can):
 *   O. Fidaner, P. Lin, N. Ozguven, "Analysis of Color Blindness", Stanford Psych 221 project, 2005; the error
 *   shift matrix [[0,0,0],[0.7,1,0],[0.7,0,1]] as used in the widely used "daltonize" implementations.
 *   corrected = rgb + shift x (rgb - simulate(rgb))  =>  C = I + shift x (I - S).
 * - Tritanopia: the published shift matrix moves red's error into green and blue, which does nothing useful for a
 *   blue-yellow deficiency (its error is mostly in blue). Vizor uses the same rule mirrored: blue's error goes into
 *   red and green ([[1,0,0.7],[0,1,0.7],[0,0,0]]). This is Vizor's adaptation, not from the papers.
 *
 * Limits: Machado's matrices are defined on linear RGB; the Windows matrix works on the encoded (sRGB) values, as
 * Windows' own colour filters do, so the result is an approximation. A matrix is linear, so "Enemy visibility"
 * cannot pick out reds alone (see enemyMatrix).
 */
import type { Rgb } from './screen-color'

export const VISION_PRESETS = ['deuteranopia', 'protanopia', 'tritanopia', 'enemy'] as const
export type VisionPreset = (typeof VISION_PRESETS)[number]

/** 3 rows (output R, G, B) x 3 columns (input R, G, B). */
export type Mat3 = readonly [Rgb, Rgb, Rgb]

export const IDENTITY3: Mat3 = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1]
]

/** Machado et al. 2009, Table 1, severity 1.0 (row-major, column form). */
export const MACHADO_2009: Record<'protanopia' | 'deuteranopia' | 'tritanopia', Mat3> = {
  protanopia: [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998]
  ],
  deuteranopia: [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.01182, 0.04294, 0.968881]
  ],
  tritanopia: [
    [1.255528, -0.076749, -0.178779],
    [-0.078411, 0.930809, 0.147602],
    [0.004733, 0.691367, 0.3039]
  ]
}

/** Fidaner, Lin, Ozguven 2005: the red-green error goes into green and blue. */
export const ERROR_SHIFT_RED_GREEN: Mat3 = [
  [0, 0, 0],
  [0.7, 1, 0],
  [0.7, 0, 1]
]

/** Vizor's mirror of the rule above for tritanopia: the blue error goes into red and green. */
export const ERROR_SHIFT_TRITAN: Mat3 = [
  [1, 0, 0.7],
  [0, 1, 0.7],
  [0, 0, 0]
]

const build = (f: (i: number, j: number) => number): Mat3 => [0, 1, 2].map((i) => [0, 1, 2].map((j) => f(i, j))) as unknown as Mat3
const at = (m: Mat3, i: number, j: number): number => (m[i] as Rgb)[j] as number

export function mul3(a: Mat3, b: Mat3): Mat3 {
  return build((i, j) => at(a, i, 0) * at(b, 0, j) + at(a, i, 1) * at(b, 1, j) + at(a, i, 2) * at(b, 2, j))
}

/** C = I + shift x (I - simulate). */
export function daltonise(simulate: Mat3, shift: Mat3): Mat3 {
  const moved = mul3(shift, build((i, j) => at(IDENTITY3, i, j) - at(simulate, i, j)))
  return build((i, j) => at(IDENTITY3, i, j) + at(moved, i, j))
}

/** How much Enemy visibility adds: "slightly". */
export const ENEMY_STRENGTH = 0.3
/** Rec. 709 luma weights of red and green: the push below keeps brightness the same. */
const LUMA_R = 0.2126
const LUMA_G = 0.7152

/**
 * Enemy visibility: strengthens the red-minus-green difference. Reds, pinks and purples (more red than green) get
 * more saturated; greys stay put (R = G). Being linear, it also makes greens a little stronger. Brightness
 * (Rec. 709 luma) is unchanged: red goes up by k(R-G), green down by k(R-G) x 0.2126/0.7152; blue is left alone.
 */
export function enemyMatrix(k = ENEMY_STRENGTH): Mat3 {
  const g = (k * LUMA_R) / LUMA_G
  return [
    [1 + k, -k, 0],
    [-g, 1 + g, 0],
    [0, 0, 1]
  ]
}

/** The 3x3 matrix of a preset; null (off) gives the identity. */
export function visionMatrix(preset: VisionPreset | null): Mat3 {
  switch (preset) {
    case null:
      return IDENTITY3
    case 'deuteranopia':
      return daltonise(MACHADO_2009.deuteranopia, ERROR_SHIFT_RED_GREEN)
    case 'protanopia':
      return daltonise(MACHADO_2009.protanopia, ERROR_SHIFT_RED_GREEN)
    case 'tritanopia':
      return daltonise(MACHADO_2009.tritanopia, ERROR_SHIFT_TRITAN)
    case 'enemy':
      return enemyMatrix()
  }
}
