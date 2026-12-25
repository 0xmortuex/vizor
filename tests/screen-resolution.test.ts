/**
 * The Screen page's resolution list (from Vizor) with a display that lives in memory: defaults, adding (width
 * rounded to 8), stretched sizes, NVIDIA custom resolutions, going back, and the list kept in screen.json.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { CustomResolutionFailed, MemoryResolutionBackend, ResolutionService, roundWidth } from '../src/main/screen/resolution'
import { aspectName, buildRows, defaultResolutions, nativeSize } from '../src/shared/screen'

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true })
})

function make(backend = new MemoryResolutionBackend(), dir?: string) {
  const d = dir ?? fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-screen-'))
  if (!dir) dirs.push(d)
  const svc = new ResolutionService({ filePath: path.join(d, 'screen.json'), safeMode: true, backend, log: () => undefined })
  return { svc, backend, dir: d }
}

describe('resolution helpers', () => {
  it('names common shapes and leaves others unnamed', () => {
    expect(aspectName(1920, 1080)).toBe('16:9')
    expect(aspectName(1440, 1080)).toBe('4:3')
    expect(aspectName(1680, 1050)).toBe('16:10')
    expect(aspectName(1720, 1080)).toBeNull()
  })
  it("takes the largest mode as native and offers Vizor's defaults at its height", () => {
    const native = nativeSize([
      { width: 1280, height: 720, refreshHz: 60 },
      { width: 1920, height: 1080, refreshHz: 144 }
    ])
    expect(native).toEqual({ width: 1920, height: 1080 })
    expect(defaultResolutions({ width: 1920, height: 1080 }).map((r) => `${r.width}x${r.height}`)).toEqual(['1920x1080', '1720x1080', '1440x1080'])
    expect(defaultResolutions({ width: 2560, height: 1440 }).map((r) => `${r.width}x${r.height}`)).toEqual(['2560x1440', '2296x1440', '1920x1440'])
  })
  it('puts favourites first and marks stretched, current and missing sizes', () => {
    const rows = buildRows(
      [
        { width: 1920, height: 1080, favourite: false, custom: false },
        { width: 1440, height: 1080, favourite: true, custom: false },
        { width: 1720, height: 1080, favourite: false, custom: true }
      ],
      [
        { width: 1920, height: 1080, refreshHz: 144 },
        { width: 1440, height: 1080, refreshHz: 120 }
      ],
      { width: 1920, height: 1080, refreshHz: 144 },
      { width: 1920, height: 1080 }
    )
    expect(rows.map((r) => [r.width, r.favourite, r.current, r.stretched, r.maxHz])).toEqual([
      [1440, true, false, true, 120],
      [1920, false, true, false, 144],
      [1720, false, false, true, null]
    ])
  })
  it('rounds a width to a multiple of 8', () => {
    expect(roundWidth(1723)).toBe(1720)
    expect(roundWidth(1725)).toBe(1728)
  })
})

describe('the resolution list', () => {
  it('shows the defaults until the list is changed, then keeps it in screen.json', () => {
    const { svc, dir, backend } = make()
    expect(svc.state().rows.map((r) => r.width)).toEqual([1920, 1720, 1440])
    expect(fs.existsSync(path.join(dir, 'screen.json'))).toBe(false)
    svc.add({ width: 1283, height: 960 })
    const again = make(backend, dir).svc
    expect(again.state().rows.map((r) => `${r.width}x${r.height}:${r.custom}`)).toEqual(['1920x1080:false', '1720x1080:false', '1440x1080:false', '1280x960:true'])
  })
  it('refuses a size out of range or already there', () => {
    const { svc } = make()
    expect(() => svc.add({ width: 320, height: 240 })).toThrow(/between 640 x 480/)
    expect(() => svc.add({ width: 1919, height: 1080 })).toThrow(/already on the list/)
  })
  it('stars and removes', () => {
    const { svc } = make()
    expect(svc.setFavourite({ width: 1440, height: 1080 }, true).rows[0]).toMatchObject({ width: 1440, favourite: true })
    expect(svc.remove({ width: 1720, height: 1080 }).rows.map((r) => r.width)).toEqual([1440, 1920])
  })
})

describe('applying a resolution', () => {
  it('uses the highest rate at that size, stretches a narrower one, and remembers where it came from', () => {
    const { svc, backend } = make()
    const s = svc.apply({ width: 1440, height: 1080 })
    expect(backend.calls).toEqual(['set 1440x1080@144 stretch'])
    expect(s.current).toEqual({ width: 1440, height: 1080, refreshHz: 144 })
    expect(s.previous).toEqual({ width: 1920, height: 1080, refreshHz: 144, stretch: false })
    svc.goBack()
    expect(backend.calls.at(-1)).toBe('set 1920x1080@144')
  })
  it('does nothing for the size already in use', () => {
    const { svc, backend } = make()
    svc.apply({ width: 1920, height: 1080 })
    expect(backend.calls).toEqual([])
  })
  it('adds a size Windows does not list through NVIDIA at the native rate, then switches to it', () => {
    const { svc, backend } = make()
    svc.apply({ width: 1720, height: 1080 })
    expect(backend.calls).toEqual(['custom 1720x1080@144', 'set 1720x1080@144 stretch'])
  })
  it('remembers what it added to the NVIDIA driver, also after a restart, and not what Windows had', () => {
    const { svc, backend, dir } = make()
    svc.apply({ width: 1440, height: 1080 })
    expect(svc.state().nvidiaAdded).toEqual([])
    svc.apply({ width: 1720, height: 1080 })
    expect(svc.state().nvidiaAdded).toEqual([{ width: 1720, height: 1080 }])
    expect(make(backend, dir).svc.state().nvidiaAdded).toEqual([{ width: 1720, height: 1080 }])
    // Removed in NVIDIA Control Panel: Windows no longer lists it.
    expect(make(new MemoryResolutionBackend(), dir).svc.state().nvidiaAdded).toEqual([])
  })
  it('without NVIDIA, a size Windows does not list is refused before anything changes', () => {
    const backend = new MemoryResolutionBackend()
    backend.nvidia = false
    const { svc } = make(backend)
    expect(() => svc.apply({ width: 1720, height: 1080 })).toThrow(/without an NVIDIA driver/)
    expect(backend.calls).toEqual([])
  })
  it('passes on a failure and does not record a previous size', () => {
    const backend = new MemoryResolutionBackend()
    backend.failSet = new Error('Windows did not switch')
    const { svc } = make(backend)
    expect(() => svc.apply({ width: 1440, height: 1080 })).toThrow('Windows did not switch')
    expect(svc.state().previous).toBeNull()
  })
})

// refresh: exact restore and the choice after NVIDIA refuses a custom resolution
describe('putting a mode back exactly', () => {
  it('Go back returns to the exact earlier rate, not the highest one', () => {
    const { svc, backend } = make()
    backend.mode = { width: 1920, height: 1080, refreshHz: 60 }
    svc.apply({ width: 1440, height: 1080 })
    expect(backend.calls).toEqual(['set 1440x1080@144 stretch'])
    expect(svc.state().previous).toEqual({ width: 1920, height: 1080, refreshHz: 60, stretch: false })
    const back = svc.goBack()
    expect(backend.calls.at(-1)).toBe('set 1920x1080@60')
    expect(back.current).toEqual({ width: 1920, height: 1080, refreshHz: 60 })
    // Go back again toggles to the mode it came from, exactly.
    expect(back.previous).toEqual({ width: 1440, height: 1080, refreshHz: 144, stretch: true })
    svc.goBack()
    expect(backend.calls.at(-1)).toBe('set 1440x1080@144 stretch')
  })
  it('keeps the earlier stretch state', () => {
    const { svc, backend } = make()
    backend.mode = { width: 1440, height: 1080, refreshHz: 60 }
    backend.stretch = false
    svc.apply({ width: 1920, height: 1080 })
    svc.goBack()
    expect(backend.calls.at(-1)).toBe('set 1440x1080@60')
  })
  it('restore refuses a mode Windows no longer lists instead of picking another rate', () => {
    const { svc, backend } = make()
    expect(() => svc.restore({ width: 1920, height: 1080, refreshHz: 75, stretch: false })).toThrow(/no longer lists 1920 x 1080 at 75 Hz/)
    expect(backend.calls).toEqual([])
  })
  it('restore leaves the Go back target alone', () => {
    const { svc, backend } = make()
    svc.apply({ width: 1440, height: 1080 })
    svc.restore({ width: 1280, height: 720, refreshHz: 60, stretch: false })
    expect(backend.calls.at(-1)).toBe('set 1280x720@60')
    expect(svc.state().previous).toEqual({ width: 1920, height: 1080, refreshHz: 144, stretch: false })
  })
  it('apply with remember: false leaves the Go back target alone', () => {
    const { svc } = make()
    svc.apply({ width: 1440, height: 1080 })
    svc.apply({ width: 1280, height: 720 }, { remember: false })
    expect(svc.state().previous).toEqual({ width: 1920, height: 1080, refreshHz: 144, stretch: false })
  })
  it('an older screen.json with only a size still goes back (at the highest rate, as before)', () => {
    const { backend, dir } = make()
    backend.mode = { width: 1440, height: 1080, refreshHz: 60 }
    fs.writeFileSync(path.join(dir, 'screen.json'), JSON.stringify({ version: 1, resolutions: null, previous: { width: 1920, height: 1080 } }))
    const again = make(backend, dir).svc
    expect(again.state().previous).toEqual({ width: 1920, height: 1080 })
    again.goBack()
    expect(backend.calls.at(-1)).toBe('set 1920x1080@144')
  })
})

describe('when NVIDIA refuses a custom resolution', () => {
  function refused() {
    const backend = new MemoryResolutionBackend()
    backend.refuseCustom.add('auto@144')
    return make(backend)
  }
  it('the page keeps the exact error with the rates the monitor lists, and nothing changes', () => {
    const { svc, backend } = refused()
    const s = svc.applyFromPage({ width: 1720, height: 1080 })
    expect(backend.calls).toEqual([])
    expect(s.current).toEqual({ width: 1920, height: 1080, refreshHz: 144 })
    expect(s.previous).toBeNull()
    expect(s.customProblem).toMatchObject({
      size: { width: 1720, height: 1080 },
      refreshHz: 144,
      timing: 'auto',
      stage: 'timing',
      code: -1,
      nativeRates: [144, 60],
      cvtRb: { ok: true }
    })
    expect(s.customProblem?.message).toMatch(/NVIDIA refused 1720 x 1080 at 144 Hz: .*code -1/)
  })
  it('a profile (apply) gets the refusal raised, not kept on the page', () => {
    const { svc } = refused()
    expect(() => svc.apply({ width: 1720, height: 1080 }, { remember: false })).toThrow(CustomResolutionFailed)
    expect(svc.state().customProblem).toBeNull()
  })
  it('"Try at 60 Hz" adds it at 60 Hz and switches at exactly 60 Hz', () => {
    const { svc, backend } = refused()
    svc.applyFromPage({ width: 1720, height: 1080 })
    const s = svc.applyCustom({ width: 1720, height: 1080 }, 60, 'auto')
    expect(backend.calls).toEqual(['custom 1720x1080@60', 'set 1720x1080@60 stretch'])
    expect(s.customProblem).toBeNull()
    expect(s.previous).toEqual({ width: 1920, height: 1080, refreshHz: 144, stretch: false })
  })
  it('reduced blanking is offered and used when chosen', () => {
    const { svc, backend } = refused()
    svc.applyFromPage({ width: 1720, height: 1080 })
    svc.applyCustom({ width: 1720, height: 1080 }, 144, 'cvtRb')
    expect(backend.calls).toEqual(['custom 1720x1080@144 cvtRb', 'set 1720x1080@144 stretch'])
  })
  it('a second refusal replaces the first; reduced blanking that cannot be worked out is said so', () => {
    const { svc, backend } = refused()
    backend.refuseCustom.add('cvtRb@144')
    const first = svc.applyFromPage({ width: 1720, height: 1080 })
    expect(first.customProblem?.cvtRb).toMatchObject({ ok: false })
    backend.refuseCustom.add('auto@60')
    const s = svc.applyCustom({ width: 1720, height: 1080 }, 60, 'auto')
    expect(s.customProblem).toMatchObject({ refreshHz: 60, timing: 'auto' })
    expect(backend.calls).toEqual([])
    expect(svc.dismissCustomProblem().customProblem).toBeNull()
  })
})
