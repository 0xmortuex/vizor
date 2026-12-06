/**
 * The Screen page's eye protection and picture filter (from Vizor), with a memory colour matrix and a fake filter
 * engine: Vizor's eye colours, the 5x5 matrix (filter first, then eye; no eye while the overlay runs), performance
 * mode's fast-then-full fit, full mode's overlay, safe mode, profiles, the hotkey and a clean shutdown.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  affineKey,
  colorMatrix,
  currentLook,
  defaultFilterParams,
  eyeRgb,
  IDENTITY_MATRIX,
  isNeutral,
  lookValues,
  NO_TINT,
  type Affine,
  type FilterEngineLocation,
  type FilterMode,
  type FilterParams
} from '../src/shared/screen-color'
import { ColorMatrixOwner, MemoryMagnificationBackend } from '../src/main/screen/color-matrix'
import { ScreenColorService } from '../src/main/screen/color'
import type { FilterEngineApi, OverlayInfo } from '../src/main/screen/filter-engine'

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true })
})

const A: Affine = [
  [1.2, 0, 0],
  [0, 1.1, 0],
  [0, 0, 0.9],
  [0.01, 0.02, 0.03]
]
const FULL: Affine = [
  [1.3, 0, 0],
  [0, 1.2, 0],
  [0, 0, 1],
  [0, 0, 0]
]

class FakeEngine implements FilterEngineApi {
  calls: string[] = []
  version: string | null = '1.0.0'
  error: string | null = null
  running = false
  found = true
  overlay: OverlayInfo = { running: false, error: null, stage: '', frames: 0 }
  lastOverlayParams: Record<string, number> | null = null
  fullResolvers: ((a: Affine) => void)[] = []
  constructor(public onOverlay: (i: OverlayInfo) => void) {}
  location(): FilterEngineLocation {
    return { path: this.found ? 'C:\\engine.exe' : null, source: this.found ? 'setting' : null, tried: [] }
  }
  private need(): void {
    if (!this.found) throw new Error('vizor-filter-engine.exe was not found')
    this.running = true
  }
  fitFast(_p: FilterParams): Promise<Affine> {
    this.need()
    this.calls.push('fitFast')
    return Promise.resolve(A)
  }
  fit(_p: FilterParams): Promise<Affine> {
    this.need()
    this.calls.push('fit')
    return new Promise((r) => this.fullResolvers.push(r))
  }
  preview(_p: FilterParams, mode: FilterMode, scene: number): Promise<{ png: string; exact: boolean }> {
    this.need()
    this.calls.push(`preview ${mode} ${scene}`)
    return Promise.resolve({ png: 'AAAA', exact: mode === 'full' })
  }
  overlayStart(params: Record<string, number>): Promise<OverlayInfo> {
    this.need()
    this.calls.push('overlayStart')
    this.lastOverlayParams = params
    this.overlay = { running: true, error: null, stage: 'loop', frames: 0 }
    return Promise.resolve(this.overlay)
  }
  overlayParams(params: Record<string, number>): Promise<OverlayInfo> {
    this.calls.push('overlayParams')
    this.lastOverlayParams = params
    return Promise.resolve(this.overlay)
  }
  overlayStop(): Promise<OverlayInfo> {
    this.calls.push('overlayStop')
    this.overlay = { running: false, error: null, stage: '', frames: 0 }
    return Promise.resolve(this.overlay)
  }
  shutdown(): Promise<string[]> {
    this.calls.push('shutdown')
    this.running = false
    return Promise.resolve([])
  }
}

function make(opts: { safeMode?: boolean; dir?: string; others?: { name: string; accelerator: string }[]; hotkeysOff?: string | null } = {}) {
  const d = opts.dir ?? fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-screen-color-'))
  if (!opts.dir) dirs.push(d)
  const backend = new MemoryMagnificationBackend()
  const matrix = new ColorMatrixOwner(backend, () => undefined)
  let engine: FakeEngine | null = null
  const registered: string[] = []
  const reports: string[] = []
  const svc = new ScreenColorService({
    filePath: path.join(d, 'screen-color.json'),
    safeMode: opts.safeMode ?? false,
    matrix,
    engine: (onOverlay) => (engine = new FakeEngine(onOverlay)),
    hotkeysOff: opts.hotkeysOff ?? null,
    registrar: {
      register: (a) => {
        registered.push(a)
        return true
      },
      unregister: (a) => {
        const i = registered.indexOf(a)
        if (i >= 0) registered.splice(i, 1)
      }
    },
    others: () => opts.others ?? [],
    changed: () => undefined,
    report: (m) => reports.push(m),
    log: () => undefined
  })
  return { svc, backend, engine: engine as unknown as FakeEngine, registered, reports, dir: d }
}

const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0))
const close = (a: readonly number[], b: readonly number[]): void => {
  expect(a.length).toBe(b.length)
  a.forEach((v, i) => expect(v).toBeCloseTo(b[i] as number, 5))
}

describe('eye protection colours (Vizor eye_rgb)', () => {
  it('gives the same multipliers as Vizor', () => {
    close(eyeRgb(0), [1, 1, 1])
    close(eyeRgb(25), [0.97, 0.910005, 0.868106])
    close(eyeRgb(50), [0.94, 0.812779, 0.719303])
    close(eyeRgb(80), [0.904, 0.680874, 0.501066])
    close(eyeRgb(100), [0.88, 0.577362, 0.307616])
  })
})

describe('the 5x5 colour matrix (Vizor ScreenColor.matrix)', () => {
  it('is the identity with nothing on', () => {
    expect(colorMatrix(null, NO_TINT, false)).toEqual([...IDENTITY_MATRIX])
  })
  it('puts the constant row last and multiplies every row by the eye colour', () => {
    const eye = [0.5, 0.25, 1] as const
    const m = colorMatrix(A, eye, false)
    // row 0 (input R)
    close(m.slice(0, 5), [1.2 * 0.5, 0, 0, 0, 0])
    // row 3 (alpha) untouched
    close(m.slice(15, 20), [0, 0, 0, 1, 0])
    // row 4 (constant) from the filter's 4th row
    close(m.slice(20, 25), [0.01 * 0.5, 0.02 * 0.25, 0.03, 0, 1])
  })
  it('leaves eye protection to the overlay while it runs', () => {
    expect(colorMatrix(null, [0.5, 0.5, 0.5], true)).toEqual([...IDENTITY_MATRIX])
  })
  it('refuses a matrix of the wrong shape', () => {
    expect(() => colorMatrix([[1, 0, 0]], NO_TINT, false)).toThrow()
  })
})

describe('looks and neutral settings', () => {
  it("knows Vizor's looks and the neutral setting", () => {
    expect(currentLook(lookValues({ boost: 1.1, vibrance: 50, contrast: 12 }))).toBe('vivid')
    expect(currentLook(lookValues({}))).toBe('normal')
    expect(currentLook(defaultFilterParams())).toBeNull() // Vizor's default boost is 1.5
    expect(isNeutral(lookValues({}), true)).toBe(true)
    expect(isNeutral(lookValues({ sharpen: 40 }), true)).toBe(true)
    expect(isNeutral(lookValues({ sharpen: 40 }), false)).toBe(false)
    expect(affineKey(lookValues({ contrast: 12.004 }))).toBe(affineKey(lookValues({ contrast: 12 })))
  })
})

describe('the colour-matrix owner', () => {
  it('does not touch Windows until something is on, and puts the identity back on close', () => {
    const backend = new MemoryMagnificationBackend()
    const owner = new ColorMatrixOwner(backend, () => undefined)
    owner.setFilter(null)
    owner.setEye(NO_TINT)
    expect(backend.calls).toEqual([])
    owner.setEye(eyeRgb(50))
    expect(backend.calls).toEqual(['init', 'set'])
    owner.close()
    expect(backend.matrix).toEqual([...IDENTITY_MATRIX])
    expect(backend.calls.at(-1)).toBe('uninit')
  })
  it('raises a sentence when Windows refuses to start the API', () => {
    const backend = new MemoryMagnificationBackend()
    backend.failInit = new Error('no')
    const owner = new ColorMatrixOwner(backend, () => undefined)
    expect(() => owner.setEye(eyeRgb(50))).toThrow(/no/)
    expect(owner.unavailable).toMatch(/no/)
  })
})

describe('the screen colour service', () => {
  it('turns eye protection on and off through the matrix and saves it', async () => {
    const { svc, backend, dir } = make()
    await svc.setEye({ on: true, level: 80 })
    close(backend.matrix, colorMatrix(null, eyeRgb(80), false))
    await svc.setEye({ on: false })
    expect(backend.matrix).toEqual([...IDENTITY_MATRIX])
    const saved = JSON.parse(fs.readFileSync(path.join(dir, 'screen-color.json'), 'utf8'))
    expect(saved.eye).toEqual({ on: false, level: 80 })
  })

  it('performance mode: the fast fit at once, the full one when it arrives, cached after that', async () => {
    const { svc, backend, engine } = make()
    await svc.setParams({ vibrance: 40 })
    await svc.setFilterOn(true)
    expect(engine.calls).toEqual(['fitFast', 'fit'])
    close(backend.matrix, colorMatrix(A, NO_TINT, false))
    expect(svc.state().fitting).toBe(true)
    engine.fullResolvers.shift()?.(FULL)
    await flush()
    await flush()
    close(backend.matrix, colorMatrix(FULL, NO_TINT, false))
    expect(svc.state().fitGeneration).toBe(1)
    await svc.setFilterOn(false)
    expect(backend.matrix).toEqual([...IDENTITY_MATRIX])
    engine.calls = []
    await svc.setFilterOn(true)
    expect(engine.calls).toEqual([]) // the full fit is cached
    close(backend.matrix, colorMatrix(FULL, NO_TINT, false))
  })

  it('performance mode with eye protection: filter first, then eye', async () => {
    const { svc, backend } = make()
    await svc.setEye({ on: true, level: 50 })
    await svc.setFilterOn(true)
    close(backend.matrix, colorMatrix(A, eyeRgb(50), false))
  })

  it('says sharpen and clarity do not work in performance mode', async () => {
    const { svc } = make()
    await svc.setParams({ sharpen: 30 })
    const s = await svc.setFilterOn(true)
    expect(s.notes.join(' ')).toMatch(/Full NVIDIA/)
  })

  it('full mode: the overlay gets the eye colour and the matrix drops its eye part; a failed overlay gives it back', async () => {
    const { svc, backend, engine } = make()
    await svc.setEye({ on: true, level: 50 })
    await svc.setMode('full')
    await svc.setFilterOn(true)
    expect(engine.calls).toContain('overlayStart')
    expect(engine.lastOverlayParams?.['eye_r']).toBeCloseTo(eyeRgb(50)[0], 6)
    expect(engine.lastOverlayParams?.['vibrance']).toBe(0)
    expect(backend.matrix).toEqual([...IDENTITY_MATRIX])
    engine.onOverlay({ running: false, error: 'DXGI lost', stage: 'loop', frames: 3 })
    close(backend.matrix, colorMatrix(null, eyeRgb(50), false))
    expect(svc.state().notes.join(' ')).toMatch(/DXGI lost/)
    await svc.setFilterOn(false)
    expect(svc.state().notes).toEqual([])
  })

  it('safe mode never starts the overlay', async () => {
    const { svc, engine } = make({ safeMode: true })
    await svc.setMode('full')
    const s = await svc.setFilterOn(true)
    expect(engine.calls).not.toContain('overlayStart')
    expect(s.notes.join(' ')).toMatch(/Safe mode/)
  })

  it('raises when the engine is missing and leaves the filter off', async () => {
    const { svc, engine } = make()
    engine.found = false
    await expect(svc.setFilterOn(true)).rejects.toThrow(/not found/)
    expect(svc.state().filterOn).toBe(false)
  })

  it("applies Vizor's looks: Normal turns the filter off", async () => {
    const { svc } = make()
    let s = await svc.applyLook('vivid')
    expect(s.filterOn).toBe(true)
    expect(s.file.filter.params.vibrance).toBe(50)
    s = await svc.applyLook('normal')
    expect(s.filterOn).toBe(false)
    expect(s.file.filter.params.boost).toBe(1)
  })

  it('saves, loads and deletes profiles, and keeps them in the file', async () => {
    const { svc, dir } = make()
    await svc.setParams({ contrast: 20 })
    await svc.setMode('full')
    svc.saveProfile('Night')
    svc.saveProfile('')
    expect(svc.state().file.profiles.map((p) => p.name)).toEqual(['Night', 'Profile 2'])
    await svc.reset()
    await svc.setMode('performance')
    const s = await svc.loadProfile('Night')
    expect(s.file.filter).toMatchObject({ mode: 'full', params: { contrast: 20 } })
    svc.deleteProfile('Profile 2')
    const again = make({ dir })
    expect(again.svc.state().file.profiles.map((p) => p.name)).toEqual(['Night'])
    expect(() => svc.deleteProfile('Gone')).toThrow()
  })

  it('refuses out-of-range settings', async () => {
    const { svc } = make()
    await expect(svc.setParams({ boost: 9 })).rejects.toThrow()
  })

  it('registers the filter hotkey and refuses one another action holds', () => {
    const { svc, registered } = make({ others: [{ name: 'the overlay hotkey', accelerator: 'CommandOrControl+Shift+O' }] })
    svc.applyKey()
    expect(registered).toEqual(['CommandOrControl+Shift+F'])
    expect(() => svc.setHotkey('Ctrl+Shift+O')).toThrow(/overlay hotkey/)
    svc.setHotkey('Alt+F9')
    expect(registered).toEqual(['Alt+F9'])
    svc.setHotkey(null)
    expect(registered).toEqual([])
  })

  it('does not register the hotkey in safe mode', () => {
    const { svc, registered } = make({ hotkeysOff: 'Safe mode: no hotkeys' })
    svc.applyKey()
    expect(registered).toEqual([])
    expect(svc.state().hotkeyProblem).toBe('Safe mode: no hotkeys')
  })

  it('previews ask for the full fit when only the fast one is there', async () => {
    const { svc, engine } = make()
    await svc.setParams({ vibrance: 30 })
    const p = await svc.preview(1, 64, 36)
    expect(p.exact).toBe(false)
    expect(engine.calls).toEqual(['preview performance 1', 'fit'])
    const thumbs = await svc.lookThumbs(32, 18)
    expect(thumbs.map((x) => x.key)).toEqual(['normal', 'vivid', 'dark', 'sharp', 'cine'])
  })

  it('puts the screen back and ends the engine on shutdown', async () => {
    const { svc, backend, engine, registered } = make()
    svc.applyKey()
    await svc.setEye({ on: true, level: 25 })
    expect(await svc.shutdown()).toEqual([])
    expect(backend.matrix).toEqual([...IDENTITY_MATRIX])
    expect(backend.initialised).toBe(false)
    expect(engine.calls).toContain('shutdown')
    expect(registered).toEqual([])
  })

  it('switches saved eye protection on again at start', async () => {
    const first = make()
    await first.svc.setEye({ on: true, level: 50 })
    const again = make({ dir: first.dir })
    await again.svc.start()
    close(again.backend.matrix, colorMatrix(null, eyeRgb(50), false))
  })
})
