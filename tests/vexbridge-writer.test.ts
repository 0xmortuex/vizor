import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { BRIDGE_FILE, MAX_BRIDGE_BYTES, VEXLINK_FILE, bridgeFileSchema } from '../src/shared/vexlink'
import { MIN_WRITE_GAP_MS, REFRESH_MS, VexBridgeWriter, buildBridge, isActive, pickGame, signature, type BridgeInput } from '../src/main/vexbridge/writer'
import { POLL_MS, VexLinkService, type VexLinkSource } from '../src/main/vexbridge/service'
import { createVexLinkHandlers } from '../src/main/vexbridge/handlers'
import { vexLinkIpcArgSchemas } from '../src/main/vexbridge/ipc-schemas'
import { FILE_RULES } from '../src/main/settings-backup/plan'
import { dataFileSpec, inspectDataFile } from '../src/main/doctor/data-files'

/** A clock and a timer queue the test drives by hand (timers and intervals). */
class Clock {
  t = Date.parse('2026-10-16T18:00:00Z')
  timers: { at: number; fn: () => void; id: number; every: number | null }[] = []
  next = 1
  now = (): number => this.t
  setTimer = (fn: () => void, ms: number): number => {
    const id = this.next++
    this.timers.push({ at: this.t + ms, fn, id, every: null })
    return id
  }
  setInterval = (fn: () => void, ms: number): number => {
    const id = this.next++
    this.timers.push({ at: this.t + ms, fn, id, every: ms })
    return id
  }
  clearTimer = (h: unknown): void => {
    this.timers = this.timers.filter((x) => x.id !== h)
  }
  advance(ms: number): void {
    const end = this.t + ms
    for (;;) {
      const due = this.timers.filter((x) => x.at <= end).sort((a, b) => a.at - b.at)[0]
      if (!due) break
      if (due.every === null) this.timers = this.timers.filter((x) => x !== due)
      else due.at += due.every
      this.t = Math.max(this.t, due.at - (due.every ?? 0))
      due.fn()
    }
    this.t = end
  }
}

let dir: string
let file: string
let clock: Clock
let input: BridgeInput
let errors: string[]
let writes: number
let writer: VexBridgeWriter

const RUNNING: BridgeInput = { game: { name: 'Marvel Rivals', exe: 'Marvel-Win64-Shipping.exe', running: true } }
const read = (): Record<string, unknown> => JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>
const make = (): VexBridgeWriter =>
  new VexBridgeWriter({
    filePath: file,
    now: clock.now,
    read: () => input,
    reportError: (m) => errors.push(m),
    written: () => writes++,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer
  })

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-vexbridge-'))
  file = path.join(dir, BRIDGE_FILE)
  clock = new Clock()
  input = { game: null }
  errors = []
  writes = 0
  writer = make()
})
afterEach(() => {
  writer.finish()
  fs.rmSync(dir, { recursive: true, force: true })
})

describe('the file', () => {
  it('has exactly the contract shape for a running game', () => {
    const f = buildBridge(
      { ...RUNNING, profile: 'Competitive', streamer: false, capture: true, clipsDir: 'C:\\Users\\me\\Videos\\Vizor', recentClips: [{ file: 'clip1.mp4', game: 'Marvel Rivals', session: 'ranked night', at: '2026-10-16T18:20:00Z' }] },
      clock.t
    )
    expect(f).toEqual({
      version: 1,
      updatedAt: '2026-10-16T18:00:00.000Z',
      game: { name: 'Marvel Rivals', exe: 'Marvel-Win64-Shipping.exe', running: true },
      profile: 'Competitive',
      streamer: false,
      capture: true,
      clipsDir: 'C:\\Users\\me\\Videos\\Vizor',
      recentClips: [{ file: 'clip1.mp4', game: 'Marvel Rivals', session: 'ranked night', at: '2026-10-16T18:20:00.000Z' }]
    })
  })

  it('leaves out what Vizor does not know, and says game null when nothing runs', () => {
    expect(buildBridge({ game: null }, clock.t)).toEqual({ version: 1, updatedAt: '2026-10-16T18:00:00.000Z', game: null })
    expect(buildBridge({ game: null, profile: null }, clock.t)).not.toHaveProperty('profile')
  })

  it("refuses what the contract (and Vex's parser) forbids, with a sentence", () => {
    expect(() => buildBridge({ game: { name: '', exe: 'a.exe', running: true } }, 0)).toThrow(/game\.name/)
    expect(() => buildBridge({ game: { name: 'x'.repeat(121), exe: 'a.exe', running: true } }, 0)).toThrow(/game\.name/)
    expect(() => buildBridge({ game: { name: 'a\nb', exe: 'a.exe', running: true } }, 0)).toThrow(/control character/)
    expect(() => buildBridge({ game: null, profile: 'p'.repeat(81) }, 0)).toThrow(/profile/)
    expect(() => buildBridge({ game: null, clipsDir: 'relative\\dir' }, 0)).toThrow(/full path/)
    expect(() => buildBridge({ game: null, recentClips: [{ file: 'C:\\x\\a.mp4', at: '2026-10-16T18:00:00Z' }] }, 0)).toThrow(/not a file name/)
    expect(() => buildBridge({ game: null, recentClips: [{ file: 'a.mp4', at: 'yesterday' }] }, 0)).toThrow(/recentClips\.0\.at/)
  })

  it('keeps the newest 50 clips and stays under 64 KB', () => {
    const clips = Array.from({ length: 80 }, (_, i) => ({ file: `c${i}.mp4`, at: '2026-10-16T18:00:00Z' }))
    const f = buildBridge({ game: null, recentClips: clips }, 0)
    expect(f.recentClips).toHaveLength(50)
    expect(f.recentClips?.[0]?.file).toBe('c30.mp4')
    expect(f.recentClips?.[49]?.file).toBe('c79.mp4')
    const fat = {
      game: { name: 'x'.repeat(120), exe: 'y'.repeat(260), running: true },
      recentClips: Array.from({ length: 50 }, (_, i) => ({ file: 'f'.repeat(250) + i, game: 'g'.repeat(120), session: 's'.repeat(120), at: '2026-10-16T18:00:00Z' }))
    }
    expect(Buffer.byteLength(JSON.stringify(buildBridge(fat, 0)))).toBeLessThan(MAX_BRIDGE_BYTES)
  })

  it('the signature ignores the time only', () => {
    const a = buildBridge(RUNNING, 1000)
    const b = buildBridge(RUNNING, 999999)
    expect(signature(a)).toBe(signature(b))
    expect(signature(a)).not.toBe(signature(buildBridge({ game: null }, 1000)))
    expect(isActive(a)).toBe(true)
    expect(isActive(buildBridge({ game: null, streamer: true }, 1))).toBe(true)
    expect(isActive(buildBridge({ game: null, capture: true }, 1))).toBe(true)
    expect(isActive(buildBridge({ game: null }, 1))).toBe(false)
  })

  it('keeps reporting the same game while it runs, so two games do not flip the file', () => {
    const a = { name: 'A', exe: 'a.exe' }
    const b = { name: 'B', exe: 'b.exe' }
    expect(pickGame([a, b], null)).toBe(a)
    expect(pickGame([a, b], 'B.EXE')).toBe(b)
    expect(pickGame([a], 'b.exe')).toBe(a)
    expect(pickGame([], 'a.exe')).toBe(null)
  })
})

describe('when it is written', () => {
  it('the first look writes the file as it is now (an old file never stands), then nothing while nothing changes', () => {
    fs.writeFileSync(file, JSON.stringify({ version: 1, updatedAt: '2026-10-16T17:59:30Z', game: { name: 'Old', exe: 'old.exe', running: true } }))
    writer.refresh()
    expect(read()['game']).toBe(null)
    const at = read()['updatedAt']
    clock.advance(5 * 60_000)
    writer.refresh()
    expect(read()['updatedAt']).toBe(at)
    expect(writes).toBe(1)
  })

  it('writes when a game starts, atomically (no temp file is left)', () => {
    input = RUNNING
    writer.refresh()
    expect(read()).toMatchObject({ version: 1, game: { name: 'Marvel Rivals', running: true } })
    expect(fs.readdirSync(dir)).toEqual([BRIDGE_FILE])
    expect(bridgeFileSchema.safeParse(read()).success).toBe(true)
  })

  it('does not write again for the same words, but refreshes the time every 30 s while a game runs', () => {
    input = RUNNING
    writer.refresh()
    const first = read()['updatedAt']
    clock.advance(10_000)
    writer.refresh()
    expect(read()['updatedAt']).toBe(first)
    clock.advance(REFRESH_MS)
    expect(read()['updatedAt']).not.toBe(first)
    // Always fresher than Vex's 2 minute limit across several refreshes.
    for (let i = 0; i < 6; i++) {
      clock.advance(REFRESH_MS)
      expect(clock.t - Date.parse(read()['updatedAt'] as string)).toBeLessThan(2 * 60_000)
    }
  })

  it('says so once when the game ends, then stops writing', () => {
    input = RUNNING
    writer.refresh()
    clock.advance(20_000)
    input = { game: null }
    writer.refresh()
    expect(read()['game']).toBe(null)
    const at = read()['updatedAt']
    clock.advance(10 * 60_000)
    expect(read()['updatedAt']).toBe(at)
    expect(clock.timers).toEqual([])
  })

  it('a change inside the same second is written when the second is up, not lost', () => {
    input = RUNNING
    writer.refresh()
    input = { game: { name: 'Other', exe: 'other.exe', running: true } }
    writer.refresh()
    expect((read()['game'] as { name: string }).name).toBe('Marvel Rivals')
    clock.advance(MIN_WRITE_GAP_MS)
    expect((read()['game'] as { name: string }).name).toBe('Other')
  })

  it('a streamer flag on its own keeps the file fresh, and its end is written', () => {
    input = { game: null, streamer: true }
    writer.refresh()
    clock.advance(REFRESH_MS + 1)
    expect(read()['streamer']).toBe(true)
    input = { game: null, streamer: false }
    writer.refresh()
    clock.advance(MIN_WRITE_GAP_MS) // a change right after a write waits out the second
    expect(read()['streamer']).toBe(false)
  })

  it('finish() writes "nothing is running" at once, even inside the second, and nothing after', () => {
    input = { ...RUNNING, streamer: true, capture: true, profile: 'Ranked' }
    writer.refresh()
    writer.finish()
    expect(read()).toEqual({ version: 1, updatedAt: expect.any(String), game: null, streamer: false, capture: false })
    input = RUNNING
    writer.refresh()
    clock.advance(5 * 60_000)
    expect(read()['game']).toBe(null)
  })

  it('finish() writes nothing when this writer never wrote', () => {
    const bad = new VexBridgeWriter({ filePath: file, now: clock.now, read: () => ({ game: { name: '', exe: null, running: true } }), reportError: (m) => errors.push(m), written: () => writes++, setTimer: clock.setTimer, clearTimer: clock.clearTimer })
    bad.refresh()
    bad.finish()
    expect(fs.existsSync(file)).toBe(false)
  })
})

describe('trouble', () => {
  it('a write that fails is reported, not swallowed, and tried again at the next look', () => {
    const bad = new VexBridgeWriter({
      filePath: file,
      now: clock.now,
      read: () => input,
      reportError: (m) => errors.push(m),
      written: () => writes++,
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer,
      write: () => {
        throw new Error('disk full')
      }
    })
    input = RUNNING
    bad.refresh()
    expect(errors.join('\n')).toMatch(/Could not write .*vex-bridge\.json: disk full/)
    errors.length = 0
    bad.refresh() // still not recorded as written: it tries again
    expect(errors).toHaveLength(1)
    expect(writes).toBe(0)
    bad.finish()
  })

  it('an input the contract refuses is reported and writes nothing', () => {
    input = { game: { name: '', exe: 'a.exe', running: true } }
    writer.refresh()
    expect(errors.join('\n')).toMatch(/does not fit the Vex file format \(game\.name/)
    expect(fs.existsSync(file)).toBe(false)
  })

  it('never touches anything but its own file: the folder holds only the bridge file', () => {
    input = RUNNING
    writer.refresh()
    clock.advance(3 * REFRESH_MS)
    input = { game: null }
    writer.refresh()
    writer.finish()
    expect(fs.readdirSync(dir)).toEqual([BRIDGE_FILE])
  })
})

describe('the switch (VexLinkService)', () => {
  let src: VexLinkSource
  let pushed: number
  let logs: string[]
  const service = (over: { safeMode?: boolean; vexPath?: string; write?: (p: string, b: string) => void } = {}): VexLinkService =>
    new VexLinkService({
      settingsPath: path.join(dir, VEXLINK_FILE),
      bridgePath: file,
      vexPath: over.vexPath ?? file,
      safeMode: over.safeMode ?? false,
      now: clock.now,
      source: () => src,
      log: (l) => logs.push(l),
      push: () => pushed++,
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer,
      setInterval: clock.setInterval,
      clearInterval: clock.clearTimer,
      ...(over.write ? { write: over.write } : {})
    })

  beforeEach(() => {
    src = { running: [], profile: null, streaming: false, recording: false }
    pushed = 0
    logs = []
  })

  it('is off by default and writes nothing until it is turned on', () => {
    const svc = service()
    svc.start()
    clock.advance(10 * POLL_MS)
    expect(svc.state().enabled).toBe(false)
    expect(fs.existsSync(file)).toBe(false)
    expect(fs.existsSync(path.join(dir, VEXLINK_FILE))).toBe(false)
  })

  it('on: follows the running game, the scene and OBS once a second; off: a last write says nothing runs', () => {
    const svc = service()
    svc.start()
    svc.setEnabled(true)
    expect(read()['game']).toBe(null)
    src = { running: [{ name: 'Valorant', exe: 'C:\\Riot\\VALORANT-Win64-Shipping.exe' }], profile: 'Ranked', streaming: true, recording: true }
    clock.advance(POLL_MS)
    expect(read()).toMatchObject({ game: { name: 'Valorant', exe: 'VALORANT-Win64-Shipping.exe', running: true }, profile: 'Ranked', streamer: true, capture: true })
    expect(svc.state().written?.game?.name).toBe('Valorant')
    expect(pushed).toBeGreaterThan(0)
    const s = svc.setEnabled(false)
    expect(s.enabled).toBe(false)
    expect(read()).toMatchObject({ game: null, streamer: false, capture: false })
    src = { ...src, running: [{ name: 'Other', exe: 'other.exe' }] }
    clock.advance(10 * POLL_MS)
    expect(read()['game']).toBe(null)
    expect(clock.timers).toEqual([])
    expect(JSON.parse(fs.readFileSync(path.join(dir, VEXLINK_FILE), 'utf8'))).toEqual({ version: 1, enabled: false })
  })

  it('the switch is kept across a restart, and quitting writes "nothing is running"', () => {
    service().setEnabled(true)
    src = { running: [{ name: 'Valorant', exe: 'valorant.exe' }], profile: null, streaming: false, recording: false }
    const again = service()
    again.start()
    expect(again.state().enabled).toBe(true)
    expect(read()['game']).toMatchObject({ name: 'Valorant' })
    again.shutdown()
    expect(read()['game']).toBe(null)
    expect(service().state().enabled).toBe(true)
  })

  it('a failure is shown on the card and logged once, and cleared by the next good write', () => {
    let fail = true
    const svc = service({
      write: (p, b) => {
        if (fail) throw new Error('access denied')
        fs.writeFileSync(p, b)
      }
    })
    svc.setEnabled(true)
    clock.advance(5 * POLL_MS)
    expect(svc.state().lastError).toMatch(/access denied/)
    expect(logs).toHaveLength(1)
    fail = false
    clock.advance(POLL_MS)
    expect(svc.state().lastError).toBe(null)
    expect(read()['game']).toBe(null)
    svc.shutdown()
  })

  it('safe mode never writes the file, but shows what would be written', () => {
    const svc = service({ safeMode: true })
    svc.setEnabled(true)
    src = { running: [{ name: 'Valorant', exe: 'valorant.exe' }], profile: null, streaming: false, recording: false }
    clock.advance(POLL_MS)
    expect(fs.existsSync(file)).toBe(false)
    expect(svc.state()).toMatchObject({ safeMode: true, written: { game: { name: 'Valorant' } } })
    svc.shutdown()
    expect(fs.existsSync(file)).toBe(false)
  })

  it('says when Vex cannot see the file (Vizor keeps its data somewhere else)', () => {
    expect(service().state().vexSees).toBe(true)
    expect(service({ vexPath: path.join(dir, 'elsewhere', BRIDGE_FILE) }).state().vexSees).toBe(false)
  })

  it('a damaged vex-link.json keeps the switch off and is not overwritten until reset', () => {
    fs.writeFileSync(path.join(dir, VEXLINK_FILE), '{ nope')
    const svc = service()
    svc.start()
    expect(svc.state()).toMatchObject({ enabled: false, loadError: expect.any(String) })
    expect(() => svc.setEnabled(true)).toThrow()
    expect(fs.readFileSync(path.join(dir, VEXLINK_FILE), 'utf8')).toBe('{ nope')
    expect(svc.resetBroken().loadError).toBe(null)
  })

  it('a vex-link.json that was only in use at the start is used, and writing starts, after a reset', () => {
    fs.writeFileSync(path.join(dir, VEXLINK_FILE), '{ nope')
    const svc = service()
    svc.start()
    fs.writeFileSync(path.join(dir, VEXLINK_FILE), JSON.stringify({ version: 1, enabled: true }))
    expect(svc.resetBroken().enabled).toBe(true)
    clock.advance(2000)
    expect(svc.state().written).not.toBeNull()
  })

  it('handlers and their argument checks', () => {
    const h = createVexLinkHandlers(service())
    expect(h['vexlink:setEnabled'](true)).toMatchObject({ enabled: true })
    expect(vexLinkIpcArgSchemas['vexlink:setEnabled'].safeParse([true]).success).toBe(true)
    expect(vexLinkIpcArgSchemas['vexlink:setEnabled'].safeParse(['yes']).success).toBe(false)
    expect(vexLinkIpcArgSchemas['vexlink:get'].safeParse([]).success).toBe(true)
  })
})

describe('Doctor and backup', () => {
  it('the bridge file is live state, never backed up; the switch is a setting', () => {
    expect(FILE_RULES[BRIDGE_FILE]).toEqual({ kind: 'excluded', reason: 'live' })
    expect(FILE_RULES[VEXLINK_FILE]).toMatchObject({ kind: 'area', areas: ['settings'] })
  })

  it('the Doctor reads both files', () => {
    const bridge = dataFileSpec(BRIDGE_FILE)
    const link = dataFileSpec(VEXLINK_FILE)
    if (!bridge || !link) throw new Error('not registered')
    expect(inspectDataFile(bridge, JSON.stringify(buildBridge(RUNNING, clock.t)))).toMatchObject({ state: 'ok', summary: ['Game: Marvel Rivals'] })
    expect(inspectDataFile(bridge, JSON.stringify({ version: 1, updatedAt: 'x', game: null }))).toMatchObject({ state: 'invalid' })
    expect(inspectDataFile(link, JSON.stringify({ version: 1, enabled: true }))).toMatchObject({ state: 'ok', summary: ['On'] })
  })
})
