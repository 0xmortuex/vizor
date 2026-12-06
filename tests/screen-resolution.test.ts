/**
 * The Screen page's resolution list (from Vizor) with a display that lives in memory: defaults, adding (width
 * rounded to 8), stretched sizes, NVIDIA custom resolutions, going back, and the list kept in screen.json.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { MemoryResolutionBackend, ResolutionService, roundWidth } from '../src/main/screen/resolution'
import { aspectName, buildRows, defaultResolutions, nativeSize } from '../src/shared/screen'

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true })
})

function make(backend = new MemoryResolutionBackend(), dir?: string) {
  const d = dir ?? fs.mkdtempSync(path.join(os.tmpdir(), 'gcc-screen-'))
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
    expect(s.previous).toEqual({ width: 1920, height: 1080 })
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
