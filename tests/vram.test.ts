/** vram: the full rule, the live bar's 30 s rule, the stutter comparison, the watcher and the session record. */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { isVramFull, stutterRatio, VRAM_CHIP_AFTER_MS, VramTally, type FramePart, type VramReading } from '../src/shared/vram'
import { VramWatcher, type VramSource } from '../src/main/vram/watcher'
import { SessionsService } from '../src/main/sessions/service'
import { emptyApplied } from '../src/shared/sessions'
import { legacyDefaultData } from './legacy-data'

const GB = 2 ** 30
const FULL: VramReading = { usedBytes: 7.9 * GB, totalBytes: 8 * GB }
const ROOM: VramReading = { usedBytes: 5 * GB, totalBytes: 8 * GB }

describe('full detection', () => {
  it('is full at 95 % of dedicated memory or more', () => {
    expect(isVramFull({ usedBytes: 7.6 * GB, totalBytes: 8 * GB })).toBe(true)
    expect(isVramFull({ usedBytes: 7.5 * GB, totalBytes: 8 * GB })).toBe(false)
    expect(isVramFull({ usedBytes: 1, totalBytes: 0 })).toBe(false)
  })
})

describe('the live bar 30 s rule', () => {
  it('shows after 30 s of full memory and goes when it drops', () => {
    const tally = new VramTally()
    tally.push(0, FULL, null)
    tally.push(25_000, FULL, null)
    expect(tally.live(25_000)).toBeNull()
    tally.push(VRAM_CHIP_AFTER_MS, FULL, null)
    expect(tally.live(VRAM_CHIP_AFTER_MS)).toEqual(FULL)
    tally.push(35_000, ROOM, null)
    expect(tally.live(35_000)).toBeNull()
  })

  it('starts counting again after a break or a missing reading', () => {
    const tally = new VramTally()
    tally.push(0, FULL, null)
    tally.push(20_000, null, null)
    tally.push(25_000, FULL, null)
    expect(tally.live(50_000)).toBeNull()
    expect(tally.live(55_000)).toEqual(FULL)
  })
})

describe('the stutter comparison', () => {
  it('matches only when clearly higher with enough frames in both parts', () => {
    expect(stutterRatio({ frames: 6000, spikes: 30 }, { frames: 60000, spikes: 100 })).toBe(3)
    expect(stutterRatio({ frames: 6000, spikes: 12 }, { frames: 60000, spikes: 100 })).toBeNull() // 1.2×: not clearly higher
    expect(stutterRatio({ frames: 2000, spikes: 30 }, { frames: 60000, spikes: 100 })).toBeNull() // too few frames while full
    expect(stutterRatio({ frames: 6000, spikes: 30 }, { frames: 1000, spikes: 0 })).toBeNull() // too few frames while not full
    expect(stutterRatio({ frames: 6000, spikes: 4 }, { frames: 60000, spikes: 0 })).toBeNull() // too few spikes
  })

  it('counts one spike when there was none while not full (a floor, never infinite)', () => {
    expect(stutterRatio({ frames: 6000, spikes: 6 }, { frames: 60000, spikes: 0 })).toBe(60)
  })
})

describe('a session tally', () => {
  it('records minutes full, the peak and the stutter split by state', () => {
    const tally = new VramTally()
    let frames: FramePart = { frames: 0, spikes: 0 }
    let at = 0
    // 10 min with room (100 fps, 1 spike a minute), then 10 min full (5 spikes a minute).
    for (let i = 0; i <= 120; i++, at += 5000) {
      tally.push(at, ROOM, frames)
      frames = { frames: frames.frames + 500, spikes: frames.spikes + (i % 12 === 0 ? 1 : 0) }
    }
    for (let i = 0; i < 120; i++, at += 5000) {
      tally.push(at, FULL, frames)
      frames = { frames: frames.frames + 500, spikes: frames.spikes + (i % 12 < 5 ? 1 : 0) }
    }
    const note = tally.note()
    expect(note).toMatchObject({ fullMs: 120 * 5000, peakBytes: Math.round(7.9 * GB), totalBytes: 8 * GB })
    expect(note?.stutterRatio).toBeGreaterThanOrEqual(4)
  })

  it('keeps no note when memory was never full for 30 s, and no stutter sentence without frames', () => {
    const short = new VramTally()
    short.push(0, ROOM, null)
    short.push(5000, FULL, null)
    expect(short.note()).toBeNull()
    const noFrames = new VramTally()
    for (let at = 0; at <= 60_000; at += 5000) noFrames.push(at, FULL, null)
    expect(noFrames.note()).toMatchObject({ fullMs: 60_000, stutterRatio: null })
  })

  it('does not count a long gap between readings', () => {
    const tally = new VramTally()
    tally.push(0, FULL, null)
    tally.push(60 * 60_000, FULL, null)
    expect(tally.note()).toBeNull()
  })
})

describe('the watcher and the session record', () => {
  function fakeSource(readings: (VramReading | null)[]): VramSource & { starts: number; stops: number } {
    let i = 0
    return {
      starts: 0,
      stops: 0,
      start() {
        this.starts++
      },
      stop() {
        this.stops++
      },
      read: () => readings[Math.min(i++, readings.length - 1)] ?? null,
      processUsed: () => null
    }
  }

  it('reads only while a game runs, sends the live chip and hands the note to the session record', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-vram-'))
    try {
      let now = Date.parse('2026-12-16T18:00:00.000Z')
      let running: { gameId: string; exe: string; pids: number[] }[] = []
      const live: (VramReading | null)[] = []
      const source = fakeSource([FULL])
      const watcher = new VramWatcher({ now: () => now, running: () => running, source, frames: () => null, onLive: (l) => live.push(l), privateBytes: () => GB, report: (m) => { throw new Error(m) } })
      watcher.tick()
      expect(source.starts).toBe(0)

      const base = legacyDefaultData().games[0]
      if (!base) throw new Error('no default game')
      const game = { ...base, id: 'cp', name: 'Cyberpunk 2077', exe: 'cp.exe' }
      const file = path.join(dir, 'sessions.json')
      const sessions = new SessionsService({ filePath: file, safeMode: false, now: () => now, newId: () => 's-1', emit: () => undefined, chooseExportPath: async () => null, vramFor: (id) => watcher.noteFor(id) })
      sessions.gameStarted(game, emptyApplied())
      running = [{ gameId: 'cp', exe: 'cp.exe', pids: [42] }]
      for (let i = 0; i <= 12 * 12; i++, now += 5000) watcher.tick() // 12 min full
      expect(source.starts).toBe(1)
      expect(live).toEqual([FULL]) // once, after 30 s
      sessions.gameExited(game, emptyApplied(), [])
      running = []
      watcher.tick()
      expect(source.stops).toBe(1)
      expect(live.at(-1)).toBeNull()

      const again = new SessionsService({ filePath: file, safeMode: false, now: () => now, newId: () => 's-2', emit: () => undefined, chooseExportPath: async () => null })
      expect(again.loadError).toBeNull()
      expect(again.snapshot().sessions[0]?.vram).toMatchObject({ fullMs: 12 * 60_000, totalBytes: 8 * GB, stutterRatio: null })
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})
