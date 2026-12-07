/**
 * latbadge: the present-mode badge. Classification of PresentMon 2.6.0's PresentMode values, the dominant
 * mode over the last ~2 s of frame time, the run-length modes the helper sends, the tracker the controller
 * feeds, and the overlay row.
 */
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { describe, expect, it } from 'vitest'
import {
  classifyPresentMode,
  dominantPresentMode,
  expandModeRuns,
  latencyBadgesOn,
  PRESENT_MODE_WINDOW_MS,
  presentModeTone,
  pushModeRun,
  type ModeFrame,
  type ModeRun
} from '../src/shared/present-mode'
import { PresentModeTracker } from '../src/main/overlay/present-mode-tracker'
import { PresentMonParser } from '../src/main/overlay/presentmon'
import { PresentMonCapture, type CaptureChild } from '../src/helper/fps-capture'
import { helperMessageSchema, type FpsFrameStream } from '../src/main/helper/protocol'
import { overlayPalette } from '../src/shared/overlay-look'
import { THEME_CONTRASTS, THEME_IDS, vizorPalette } from '../src/shared/themes'
import { i18nFor } from '../src/shared/i18n'
import { presentModeRow } from '../src/renderer/src/overlay-latbadge'

const IF = 'Hardware: Independent Flip'
const CF = 'Composed: Flip'

const frames = (mode: string, n: number, ms = 10): ModeFrame[] => Array.from({ length: n }, () => ({ ms, mode }))

describe('present mode classification', () => {
  it("maps every value PresentMon 2.6.0's PresentModeToString writes", () => {
    expect(classifyPresentMode('Hardware: Independent Flip')).toBe('independent-flip')
    expect(classifyPresentMode('Hardware Composed: Independent Flip')).toBe('independent-flip')
    expect(classifyPresentMode('Hardware: Legacy Flip')).toBe('legacy-flip')
    expect(classifyPresentMode('Hardware: Legacy Copy to front buffer')).toBe('legacy-copy')
    expect(classifyPresentMode('Composed: Flip')).toBe('composed-flip')
    expect(classifyPresentMode('Composed: Copy with GPU GDI')).toBe('composed-copy')
    expect(classifyPresentMode('Composed: Copy with CPU GDI')).toBe('composed-copy')
    expect(classifyPresentMode('Other')).toBe('unknown')
  })

  it('ignores case and surrounding spaces; a composed mode it does not know is still composed', () => {
    expect(classifyPresentMode('  hardware: INDEPENDENT flip ')).toBe('independent-flip')
    expect(classifyPresentMode('Composed: Something New')).toBe('composed-other')
    expect(classifyPresentMode('')).toBe('unknown')
    expect(classifyPresentMode('Hardware: Something New')).toBe('unknown')
  })

  it('composed modes warn, flips straight to the screen are good, the rest says nothing', () => {
    expect(presentModeTone('independent-flip')).toBe('good')
    expect(presentModeTone('legacy-flip')).toBe('good')
    expect(presentModeTone('composed-flip')).toBe('warn')
    expect(presentModeTone('composed-copy')).toBe('warn')
    expect(presentModeTone('composed-other')).toBe('warn')
    expect(presentModeTone('legacy-copy')).toBe('neutral')
    expect(presentModeTone('unknown')).toBe('neutral')
  })
})

describe('dominant mode over the last ~2 s', () => {
  it('no frames: null', () => {
    expect(dominantPresentMode([])).toBeNull()
  })

  it('the mode used for most of the frame time wins, with its share', () => {
    const v = dominantPresentMode([...frames(CF, 30), ...frames(IF, 70)])
    expect(v).toEqual({ raw: IF, kind: 'independent-flip', tone: 'good', share: 0.7, frames: 100 })
  })

  it('only the newest 2 s of frame time count (the frame crossing the edge included)', () => {
    // 3 s of composed frames, then 1 s of independent flip: the window holds 1 s of each.
    const v = dominantPresentMode([...frames(CF, 300), ...frames(IF, 100)])
    expect(v?.frames).toBe(201)
    expect(v?.raw).toBe(CF) // 101 composed frames (one crosses the edge), 1010 ms, against 1000 ms
    // half a second more of independent flip: it leads.
    expect(dominantPresentMode([...frames(CF, 300), ...frames(IF, 150)])?.raw).toBe(IF)
  })

  it('frame time decides, not frame count: a few slow frames outweigh many fast ones', () => {
    const v = dominantPresentMode([...frames(IF, 100, 10), ...frames(CF, 30, 50)])
    expect(v?.frames).toBe(81) // 30 x 50 ms = 1.5 s, then 51 x 10 ms crosses 2 s
    expect(v?.raw).toBe(CF) // 1500 ms against 510 ms, although 51 frames against 30
    expect(v?.share).toBeCloseTo(1500 / 2010)
  })

  it('a tie goes to the newer mode', () => {
    expect(dominantPresentMode([...frames(CF, 10), ...frames(IF, 10)])?.raw).toBe(IF)
    expect(dominantPresentMode([...frames(IF, 10), ...frames(CF, 10)])?.raw).toBe(CF)
  })

  it('one odd frame does not change the badge', () => {
    expect(dominantPresentMode([...frames(IF, 100), ...frames(CF, 1)])?.raw).toBe(IF)
  })

  it('a custom window', () => {
    expect(dominantPresentMode([...frames(CF, 100), ...frames(IF, 10)], 50)?.raw).toBe(IF)
    expect(PRESENT_MODE_WINDOW_MS).toBe(2000)
  })
})

describe('modes as runs (what the helper sends)', () => {
  it('runs round-trip', () => {
    const runs: ModeRun[] = []
    for (const m of [IF, IF, CF, IF]) pushModeRun(runs, m)
    expect(runs).toEqual([{ mode: IF, n: 2 }, { mode: CF, n: 1 }, { mode: IF, n: 1 }])
    expect(expandModeRuns(runs, 4)).toEqual([IF, IF, CF, IF])
  })

  it('runs that do not cover the frames raise', () => {
    expect(() => expandModeRuns([{ mode: IF, n: 2 }], 3)).toThrow(/cover 2 frames, the frame times 3/)
  })

  it('the protocol refuses modes that do not cover the frames', () => {
    const msg = (modes: ModeRun[] | undefined) => ({ kind: 'event', event: { type: 'fps.frames', streams: [{ pid: 4, swapChain: '0x1', frametimesMs: [10, 10], ...(modes ? { modes } : {}) }] } })
    expect(helperMessageSchema.safeParse(msg([{ mode: IF, n: 2 }])).success).toBe(true)
    expect(helperMessageSchema.safeParse(msg(undefined)).success).toBe(true)
    expect(helperMessageSchema.safeParse(msg([{ mode: IF, n: 3 }])).success).toBe(false)
    expect(helperMessageSchema.safeParse(msg([{ mode: 'x'.repeat(61), n: 2 }])).success).toBe(false)
  })
})

describe('the PresentMode column', () => {
  const HEADER = 'Application,ProcessID,SwapChainAddress,PresentRuntime,SyncInterval,PresentFlags,AllowsTearing,PresentMode,FrameType,CPUStartTime,FrameTime'
  it('the parser reads it, and says when the CSV has none', () => {
    const p = new PresentMonParser()
    p.feedRow(HEADER)
    expect(p.hasPresentMode()).toBe(true)
    expect(p.feedRow('g.exe,5,0x1,DXGI,0,0,0,Composed: Flip,Application,1,16')?.presentMode).toBe(CF)
    expect(p.feedRow('g.exe,5,0x1,DXGI,0,0,0,,Application,1,16')?.presentMode).toBeNull()
    const q = new PresentMonParser()
    q.feedRow('Application,ProcessID,SwapChainAddress,FrameTime')
    expect(q.hasPresentMode()).toBe(false)
    expect(q.feedRow('g.exe,5,0x1,16')?.presentMode).toBeNull()
  })

  it("the helper's capture sends the game's modes as runs, and none without the column", async () => {
    const run = async (lines: string[]): Promise<FpsFrameStream[]> => {
      const child = Object.assign(new EventEmitter(), { stdout: new PassThrough(), stderr: new PassThrough(), pid: 1, kill: () => true }) as CaptureChild & { stdout: PassThrough }
      const out: FpsFrameStream[] = []
      const cap = new PresentMonCapture(child, { target: 'g.exe', targetPid: 5, sink: { frames: (f) => out.push(...f), stats: () => undefined, log: () => undefined, exit: () => undefined }, flushMs: 5, statsMs: 1000 })
      child.stdout.write(lines.join('\n') + '\n')
      await new Promise((r) => setTimeout(r, 30))
      cap.stop()
      return out
    }
    const withCol = await run([HEADER, 'g.exe,5,0x1,DXGI,0,0,0,Composed: Flip,Application,1,16', 'g.exe,5,0x1,DXGI,0,0,0,Composed: Flip,Application,1,16', 'g.exe,5,0x1,DXGI,0,0,0,Hardware: Independent Flip,Application,1,16'])
    expect(withCol).toEqual([{ pid: 5, swapChain: '0x1', frametimesMs: [16, 16, 16], modes: [{ mode: CF, n: 2 }, { mode: IF, n: 1 }] }])
    const without = await run(['Application,ProcessID,SwapChainAddress,FrameTime', 'g.exe,5,0x1,16'])
    expect(without).toEqual([{ pid: 5, swapChain: '0x1', frametimesMs: [16] }])
  })
})

describe('the tracker the controller feeds', () => {
  const batch = (pid: number, chain: string, mode: string, n: number): FpsFrameStream => ({ pid, swapChain: chain, frametimesMs: Array<number>(n).fill(10), modes: [{ mode, n }] })

  it("gives the dominant mode of the FPS process's busiest swap chain", () => {
    const tr = new PresentModeTracker()
    tr.add([batch(7, 'a', CF, 20), batch(7, 'b', IF, 60), batch(9, 'c', CF, 200)], 1000)
    expect(tr.view(7, 1000)?.raw).toBe(IF)
    expect(tr.view(9, 1000)?.raw).toBe(CF)
    expect(tr.view(8, 1000)).toBeNull()
    expect(tr.view(null, 1000)).toBeNull()
  })

  it('keeps only the newest window of frames, and forgets a stream gone quiet', () => {
    const tr = new PresentModeTracker()
    tr.add([batch(7, 'a', CF, 300)], 0)
    tr.add([batch(7, 'a', IF, 150)], 1000)
    expect(tr.view(7, 1000)?.raw).toBe(IF)
    expect(tr.view(7, 1000)?.frames).toBe(201)
    expect(tr.view(7, 1000 + 2600)).toBeNull() // nothing new for longer than STALE_AFTER_MS
    tr.add([], 1000 + 2600)
    tr.reset()
    expect(tr.view(7, 1000)).toBeNull()
  })

  it('streams without modes are skipped; modes that do not match raise', () => {
    const tr = new PresentModeTracker()
    tr.add([{ pid: 7, swapChain: 'a', frametimesMs: [10, 10] }], 0)
    expect(tr.view(7, 0)).toBeNull()
    expect(() => tr.add([{ pid: 7, swapChain: 'a', frametimesMs: [10, 10], modes: [{ mode: IF, n: 1 }] }], 0)).toThrow(/cover 1 frames/)
  })
})

describe('the badge in the overlay', () => {
  const en = i18nFor('en')

  it('on by default in Advanced, off in Basic; the switch wins', () => {
    expect(latencyBadgesOn(undefined, true)).toBe(true)
    expect(latencyBadgesOn(undefined, false)).toBe(false)
    expect(latencyBadgesOn(false, true)).toBe(false)
    expect(latencyBadgesOn(true, false)).toBe(true)
  })

  it('the row says the mode in plain words, with the explanation as tooltip and its tone', () => {
    const good = presentModeRow({ raw: IF, kind: 'independent-flip', tone: 'good', share: 1, frames: 100 }, en.t)
    expect(good).toMatchObject({ k: 'Present', v: 'Independent flip', why: false, tone: 'good' })
    expect(good.title).toMatch(/straight to the screen/)
    expect(presentModeRow({ raw: 'Composed: Copy with GPU GDI', kind: 'composed-copy', tone: 'warn', share: 1, frames: 5 }, en.t)).toMatchObject({ v: 'Copy (GDI)', tone: 'warn' })
    expect(presentModeRow({ raw: 'Hardware: Legacy Flip', kind: 'legacy-flip', tone: 'good', share: 1, frames: 5 }, en.t).v).toBe('Hardware legacy flip')
    expect(presentModeRow({ raw: 'Other', kind: 'unknown', tone: 'neutral', share: 1, frames: 5 }, en.t).tone).toBeUndefined()
    expect(presentModeRow(null, en.t)).toMatchObject({ v: 'no frames yet', why: true })
  })

  it("the good and warning colours are the theme's own and readable over any game", () => {
    for (const mode of THEME_CONTRASTS) {
      for (const id of THEME_IDS) {
        const p = overlayPalette(id, mode)
        if (id === 'dark' || id === 'light') continue
        const v = vizorPalette(id, mode)
        expect(p.good).toBe(v.STATUS.ok.color)
        expect(p.warn).toBe(v.STATUS.warn.color)
      }
    }
  })
})
