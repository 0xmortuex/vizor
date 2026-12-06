/**
 * cbfilter: the colour-vision presets. The matrices (rows sum to 1 so greys stay grey, identity when off, the
 * correction really separates colours a dichromat confuses), where they sit in the 5x5 screen matrix (filter, then
 * vision, then eye), and that the screen goes back to normal on quit and on a crash.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { colorMatrix, eyeRgb, IDENTITY_MATRIX, NO_TINT, type Affine, type FilterEngineLocation, type Rgb } from '../src/shared/screen-color'
import { daltonise, enemyMatrix, ERROR_SHIFT_RED_GREEN, IDENTITY3, MACHADO_2009, mul3, VISION_PRESETS, visionMatrix, type Mat3 } from '../src/shared/screen-vision'
import { ColorMatrixOwner, MemoryMagnificationBackend } from '../src/main/screen/color-matrix'
import { ScreenColorService } from '../src/main/screen/color'
import type { FilterEngineApi, OverlayInfo } from '../src/main/screen/filter-engine'

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true })
})

const apply3 = (m: Mat3, c: Rgb): Rgb => m.map((r) => r[0] * c[0] + r[1] * c[1] + r[2] * c[2]) as unknown as Rgb
/** [R G B A 1] x M (the 25 numbers row by row), the RGB part. */
const apply5 = (m: readonly number[], c: Rgb): Rgb => {
  const v = [c[0], c[1], c[2], 1, 1]
  return [0, 1, 2].map((j) => v.reduce((s, x, i) => s + x * (m[i * 5 + j] as number), 0)) as unknown as Rgb
}
const dist = (a: Rgb, b: Rgb): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
const luma = (c: Rgb): number => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
const near = (a: readonly number[], b: readonly number[], digits = 6): void => {
  expect(a.length).toBe(b.length)
  a.forEach((v, i) => expect(v).toBeCloseTo(b[i] as number, digits))
}

describe('the colour-vision matrices', () => {
  it('Machado 2009 simulation rows each sum to 1', () => {
    for (const m of Object.values(MACHADO_2009)) for (const r of m) expect(r[0] + r[1] + r[2]).toBeCloseTo(1, 5)
  })

  it.each(VISION_PRESETS)('%s: finite, every row sums to 1, so black, white and greys are unchanged', (p) => {
    const m = visionMatrix(p)
    for (const r of m) {
      expect(r.every(Number.isFinite)).toBe(true)
      expect(r[0] + r[1] + r[2]).toBeCloseTo(1, 5)
    }
    // The published values have 6 decimals, so a grey can move by ~1e-6: far below one 8-bit step (1/255).
    for (const g of [0, 0.25, 0.5, 1]) near(apply3(m, [g, g, g]), [g, g, g], 5)
  })

  it('off is exactly the identity, and so is the whole screen matrix', () => {
    expect(visionMatrix(null)).toEqual(IDENTITY3)
    expect(colorMatrix(null, NO_TINT, false, visionMatrix(null))).toEqual([...IDENTITY_MATRIX])
    expect(colorMatrix(null, NO_TINT, false, null)).toEqual([...IDENTITY_MATRIX])
  })

  it('daltonising with a perfect simulation (normal vision) changes nothing', () => {
    near(daltonise(IDENTITY3, ERROR_SHIFT_RED_GREEN).flat(), IDENTITY3.flat())
  })

  it.each([
    ['deuteranopia', MACHADO_2009.deuteranopia],
    ['protanopia', MACHADO_2009.protanopia]
  ] as const)('%s: a red and a green that look alike to the viewer are further apart after the correction', (p, sim) => {
    const red: Rgb = [0.8, 0.35, 0.2]
    const green: Rgb = [0.45, 0.6, 0.2]
    const before = dist(apply3(sim, red), apply3(sim, green))
    const after = dist(apply3(mul3(sim, visionMatrix(p)), red), apply3(mul3(sim, visionMatrix(p)), green))
    expect(after).toBeGreaterThan(before * 1.2)
  })

  it('tritanopia: a blue and a green that look alike to the viewer are further apart after the correction', () => {
    const sim = MACHADO_2009.tritanopia
    const blue: Rgb = [0.2, 0.45, 0.8]
    const teal: Rgb = [0.2, 0.6, 0.55]
    const before = dist(apply3(sim, blue), apply3(sim, teal))
    const after = dist(apply3(mul3(sim, visionMatrix('tritanopia')), blue), apply3(mul3(sim, visionMatrix('tritanopia')), teal))
    expect(after).toBeGreaterThan(before * 1.2)
  })

  it('enemy visibility: dull reds and purples get more saturated, brightness stays, greys and blue alone are untouched', () => {
    const m = enemyMatrix()
    const sat = (c: Rgb): number => Math.max(...c) - Math.min(...c)
    for (const c of [[0.6, 0.3, 0.3], [0.5, 0.2, 0.6]] as Rgb[]) {
      const out = apply3(m, c)
      expect(sat(out)).toBeGreaterThan(sat(c))
      expect(luma(out)).toBeCloseTo(luma(c), 6)
    }
    near(apply3(m, [0.4, 0.4, 0.4]), [0.4, 0.4, 0.4])
    near(apply3(m, [0, 0, 0.7]), [0, 0, 0.7])
    expect(visionMatrix('enemy')).toEqual(m)
  })
})

describe('the colour-vision preset in the 5x5 screen matrix', () => {
  const F: Affine = [
    [1.1, 0.05, 0],
    [0, 0.9, 0.1],
    [0.02, 0, 1],
    [0.01, 0.02, 0]
  ]
  const applyAffine = (a: Affine, c: Rgb): Rgb =>
    [0, 1, 2].map((j) => c[0] * ((a[0] as number[])[j] as number) + c[1] * ((a[1] as number[])[j] as number) + c[2] * ((a[2] as number[])[j] as number) + ((a[3] as number[])[j] as number)) as unknown as Rgb

  it('runs filter first, then the preset, then eye protection', () => {
    const V = visionMatrix('deuteranopia')
    const eye = eyeRgb(60)
    const c: Rgb = [0.7, 0.4, 0.2]
    const filtered = applyAffine(F, c)
    const corrected = apply3(V, filtered)
    near(apply5(colorMatrix(F, eye, false, V), c), [corrected[0] * eye[0], corrected[1] * eye[1], corrected[2] * eye[2]])
  })

  it('keeps the preset while the full-mode overlay runs (only eye protection moves into the overlay)', () => {
    const V = visionMatrix('protanopia')
    const c: Rgb = [0.3, 0.6, 0.9]
    near(apply5(colorMatrix(null, eyeRgb(60), true, V), c), apply3(V, c))
  })

  it('refuses a malformed matrix', () => {
    expect(() => colorMatrix(null, NO_TINT, false, [[1, 0, 0]] as unknown as Mat3)).toThrow()
  })
})

// ---- the service, with a memory colour matrix ---------------------------------------------------------------------

class IdleEngine implements FilterEngineApi {
  version: string | null = null
  error: string | null = null
  running = false
  location(): FilterEngineLocation {
    return { path: null, source: null, tried: [] }
  }
  private no(): Promise<never> {
    return Promise.reject(new Error('the filter engine is not used by the colour-vision presets'))
  }
  fitFast(): Promise<Affine> {
    return this.no()
  }
  fit(): Promise<Affine> {
    return this.no()
  }
  preview(): Promise<{ png: string; exact: boolean }> {
    return this.no()
  }
  overlayStart(): Promise<OverlayInfo> {
    return this.no()
  }
  overlayParams(): Promise<OverlayInfo> {
    return this.no()
  }
  overlayStop(): Promise<OverlayInfo> {
    return Promise.resolve({ running: false, error: null, stage: '', frames: 0 })
  }
  shutdown(): Promise<string[]> {
    return Promise.resolve([])
  }
}

function make(opts: { dir?: string; backend?: MemoryMagnificationBackend; others?: { name: string; accelerator: string }[] } = {}) {
  const d = opts.dir ?? fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-screen-vision-'))
  if (!opts.dir) dirs.push(d)
  const backend = opts.backend ?? new MemoryMagnificationBackend()
  const registered = new Map<string, () => void>()
  const reports: string[] = []
  const svc = new ScreenColorService({
    filePath: path.join(d, 'screen-color.json'),
    safeMode: false,
    matrix: new ColorMatrixOwner(backend, () => undefined),
    engine: () => new IdleEngine(),
    hotkeysOff: null,
    registrar: {
      register: (a, cb) => {
        registered.set(a, cb)
        return true
      },
      unregister: (a) => {
        registered.delete(a)
      }
    },
    others: () => opts.others ?? [],
    changed: () => undefined,
    report: (m) => reports.push(m),
    log: () => undefined
  })
  return { svc, backend, registered, reports, dir: d }
}
const saved = (dir: string): { vision: { on: boolean; preset: string; hotkey: string | null } } => JSON.parse(fs.readFileSync(path.join(dir, 'screen-color.json'), 'utf8'))
const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0))

describe('the colour-vision preset in the screen colour service', () => {
  it('is off by default and leaves the screen alone', () => {
    const { svc, backend } = make()
    expect(svc.state().file.vision).toEqual({ on: false, preset: 'deuteranopia', hotkey: null })
    expect(backend.calls).toEqual([])
  })

  it('choosing a preset turns it on through the matrix and saves it; one call turns it off', async () => {
    const { svc, backend, dir } = make()
    await svc.setVision({ preset: 'protanopia', on: true })
    near(backend.matrix, colorMatrix(null, NO_TINT, false, visionMatrix('protanopia')))
    expect(saved(dir).vision).toEqual({ on: true, preset: 'protanopia', hotkey: null })
    await svc.setVision({ on: false })
    expect(backend.matrix).toEqual([...IDENTITY_MATRIX])
    expect(saved(dir).vision.on).toBe(false)
  })

  it('combines with eye protection: preset first, then the warmth', async () => {
    const { svc, backend } = make()
    await svc.setEye({ on: true, level: 50 })
    await svc.setVision({ preset: 'enemy', on: true })
    near(backend.matrix, colorMatrix(null, eyeRgb(50), false, visionMatrix('enemy')))
    await svc.setVision({ on: false })
    near(backend.matrix, colorMatrix(null, eyeRgb(50), false))
  })

  it('puts the screen back to normal on quit', async () => {
    const { svc, backend } = make()
    await svc.setVision({ preset: 'tritanopia', on: true })
    expect(await svc.shutdown()).toEqual([])
    expect(backend.matrix).toEqual([...IDENTITY_MATRIX])
    expect(backend.calls.at(-1)).toBe('uninit')
  })

  it('puts the screen back to normal on a crash', async () => {
    const { svc, backend } = make()
    await svc.setVision({ preset: 'deuteranopia', on: true })
    svc.crashReset()
    expect(backend.matrix).toEqual([...IDENTITY_MATRIX])
    expect(backend.initialised).toBe(false)
  })

  it('switches a saved preset on again at the next start', async () => {
    const first = make()
    await first.svc.setVision({ preset: 'enemy', on: true })
    await first.svc.shutdown()
    const again = make({ dir: first.dir })
    await again.svc.start()
    near(again.backend.matrix, colorMatrix(null, NO_TINT, false, visionMatrix('enemy')))
  })

  it('a preset Windows refuses is saved as off again, with a plain sentence', async () => {
    const backend = new MemoryMagnificationBackend()
    backend.failInit = new Error('access denied')
    const { svc, dir } = make({ backend })
    await expect(svc.setVision({ preset: 'protanopia', on: true })).rejects.toThrow(/Couldn't turn on colour vision.*access denied/)
    expect(saved(dir).vision.on).toBe(false)
    expect(svc.state().matrixProblem).toMatch(/access denied/)
  })

  it('a file from before this feature loads with the preset off', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-screen-vision-'))
    dirs.push(dir)
    const { svc } = make({ dir })
    const file = svc.state().file as Record<string, unknown>
    delete file['vision']
    fs.writeFileSync(path.join(dir, 'screen-color.json'), JSON.stringify(file))
    const again = make({ dir })
    expect(again.svc.state().loadError).toBeNull()
    expect(again.svc.state().file.vision.on).toBe(false)
  })

  it('the optional hotkey toggles the last preset, and cannot be the filter key', async () => {
    const { svc, backend, registered } = make()
    expect(() => svc.setVisionHotkey(svc.state().file.hotkey)).toThrow(/picture filter hotkey/)
    await svc.setVision({ preset: 'enemy' })
    svc.setVisionHotkey('CommandOrControl+Shift+V')
    expect(registered.has('CommandOrControl+Shift+V')).toBe(true)
    expect(svc.ownHotkeysNamed().map((h) => h.accelerator)).toContain('CommandOrControl+Shift+V')
    registered.get('CommandOrControl+Shift+V')?.()
    await flush()
    near(backend.matrix, colorMatrix(null, NO_TINT, false, visionMatrix('enemy')))
    registered.get('CommandOrControl+Shift+V')?.()
    await flush()
    expect(backend.matrix).toEqual([...IDENTITY_MATRIX])
    svc.setVisionHotkey(null)
    expect(registered.has('CommandOrControl+Shift+V')).toBe(false)
  })
})
