/**
 * The real Magnification API (Magnification.dll) through koffi: MagInitialize, MagSetFullscreenColorEffect and
 * MagUninitialize, as Vizor's ScreenColor uses them. Loaded lazily so tests and safe mode never touch it.
 */
import koffi from 'koffi'
import type { MagnificationBackend } from './color-matrix'
import { t } from '../i18n'

interface Mag {
  init: () => number
  uninit: () => number
  set: (effect: Float32Array) => number
  lastError: () => number
}

let mag: Mag | null = null

function load(): Mag {
  if (mag) return mag
  const lib = koffi.load('Magnification.dll')
  const kernel32 = koffi.load('kernel32.dll')
  mag = {
    init: lib.func('int __stdcall MagInitialize()'),
    uninit: lib.func('int __stdcall MagUninitialize()'),
    set: lib.func('int __stdcall MagSetFullscreenColorEffect(const float *effect)'),
    lastError: kernel32.func('uint32_t __stdcall GetLastError()')
  } as Mag
  return mag
}

export function createRealMagnificationBackend(): MagnificationBackend {
  return {
    init(): void {
      const m = load()
      if (!m.init()) throw new Error(t('screen.color.initFailed', { code: m.lastError() }))
    },
    set(matrix: readonly number[]): void {
      if (matrix.length !== 25) throw new Error('the colour matrix must have 25 numbers')
      const m = load()
      if (!m.set(Float32Array.from(matrix))) throw new Error(t('screen.color.setFailed', { code: m.lastError() }))
    },
    uninit(): void {
      load().uninit()
    }
  }
}
