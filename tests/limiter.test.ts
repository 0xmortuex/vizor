/**
 * limiter: the loudness spike limiter and the max volume cap, driven with the in-memory backend (its meter reads
 * source × session volume, like Windows) and a hand-driven clock. No timer, no PowerShell, nothing on the PC.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { fromDb, levelAtBaseDb, stepEnvelope, toDb, LIMITER_HOLD_MS, type EnvelopeParams } from '../src/shared/limiter'
import { LimiterService } from '../src/main/limiter/service'
import { MemoryLimiterBackend, parsePollLine, type MemorySession } from '../src/main/limiter/backend'
import { MixerService } from '../src/main/mixer/service'
import { MixerStore } from '../src/main/mixer/store'
import type { MixerBackend } from '../src/main/mixer/backend'

let dir: string
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-limiter-'))
})
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true })
})

const game = (over: Partial<MemorySession> = {}): MemorySession => ({ id: 'g1', pid: 10, exe: 'game.exe', name: 'Game', volume: 0.8, muted: false, source: 0.1, ...over })

function harness(sessions: MemorySession[] = [game()], endpoint: { id: string; volume: number } | null = { id: 'spk', volume: 0.5 }, file = path.join(dir, 'limiter.json')) {
  const backend = new MemoryLimiterBackend(sessions, endpoint)
  const clock = { now: 0 }
  const errors: string[] = []
  const svc = new LimiterService({ filePath: file, backend, ownExe: 'vizor.exe', safeMode: false, manual: true, now: () => clock.now, reportError: (m) => errors.push(m) })
  /** One reading every 50 ms, n times; returns the session volume after each. */
  const run = async (n: number, id = 'g1'): Promise<number[]> => {
    const seen: number[] = []
    for (let i = 0; i < n; i++) {
      clock.now += 50
      await svc.tick()
      const s = backend.sessions.find((x) => x.id === id)
      seen.push(s ? s.volume : NaN)
    }
    return seen
  }
  return { backend, svc, clock, errors, run, file }
}

const P: EnvelopeParams = { thresholdDb: -6, reductionDb: 12, releaseMs: 1500, holdMs: LIMITER_HOLD_MS }

describe('the envelope (pure)', () => {
  it('attacks at once, down to the threshold, never more than the strength', () => {
    expect(stepEnvelope({ gainDb: 0, lastOverAt: null }, -2, 0, 50, P).gainDb).toBeCloseTo(-4)
    expect(stepEnvelope({ gainDb: 0, lastOverAt: null }, 20, 0, 50, P).gainDb).toBe(-12)
    expect(stepEnvelope({ gainDb: 0, lastOverAt: null }, -10, 0, 50, P)).toEqual({ gainDb: 0, lastOverAt: null })
  })

  it('holds, then releases smoothly, back in about releaseMs, never above 0 dB', () => {
    let st = stepEnvelope({ gainDb: 0, lastOverAt: null }, 20, 0, 50, P)
    st = stepEnvelope(st, -40, 100, 50, P)
    expect(st.gainDb).toBe(-12) // still in the hold
    let now = 100
    const gains: number[] = []
    const byTime = new Map<number, number>()
    while (now < 100 + LIMITER_HOLD_MS + 1800) {
      now += 50
      st = stepEnvelope(st, -40, now, 50, P)
      gains.push(st.gainDb)
      byTime.set(now, st.gainDb)
    }
    expect(gains.every((g) => g <= 0)).toBe(true)
    for (let i = 1; i < gains.length; i++) expect(gains[i] as number).toBeGreaterThanOrEqual(gains[i - 1] as number)
    expect(st.gainDb).toBe(0)
    // A fifth of the release time after the hold: about a third of the reduction is left (e^-1), not a jump.
    // The hold ends 150 ms after the last loud reading (t = 0); the first release step covers 100..150.
    const at = (ms: number): number => byTime.get(100 + ms) as number
    expect(at(300)).toBeGreaterThan(-6)
    expect(at(300)).toBeLessThan(-3)
    expect(at(1250)).toBeGreaterThan(-0.5)
    expect(at(1700)).toBe(0)
  })

  it('divides the gain back out of a meter that reads after the session volume', () => {
    expect(levelAtBaseDb(fromDb(-10), -6)).toBeCloseTo(-4)
    expect(levelAtBaseDb(0, -6)).toBeLessThan(-100)
    expect(toDb(1)).toBe(0)
  })
})

describe('turning an app down and back', () => {
  it('turns a loud app down within one reading and brings it back smoothly to exactly the base', async () => {
    const h = harness()
    await h.svc.setSettings({ enabled: true, thresholdDb: -6, reductionDb: 12, releaseMs: 1500 })
    expect(await h.run(3)).toEqual([0.8, 0.8, 0.8]) // quiet: nothing written
    expect(h.backend.log).toEqual([])
    h.backend.session('g1').source = 1 // an explosion: 0.8 at the meter = -1.9 dBFS
    const [first] = await h.run(1)
    // The peak lands on the threshold: 1 × volume = -6 dBFS.
    expect(first).toBeCloseTo(fromDb(-6), 3)
    // Written down before the first change.
    expect(JSON.parse(fs.readFileSync(h.file, 'utf8')).held[0]).toMatchObject({ id: 'g1', exe: 'game.exe', base: 0.8 })
    const loud = await h.run(10)
    expect(loud.every((v) => Math.abs(v - fromDb(-6)) < 0.01)).toBe(true) // no pumping while it stays loud
    h.backend.session('g1').source = 0.05
    const back = await h.run(50)
    expect(back.every((v) => v <= 0.8 + 1e-9)).toBe(true)
    for (let i = 1; i < back.length; i++) expect(back[i] as number).toBeGreaterThanOrEqual((back[i - 1] as number) - 1e-9)
    // Held for the hold time, then a ramp of about 1 to 1.5 s (not a jump).
    expect(back[1]).toBeCloseTo(fromDb(-6), 3)
    expect(back[2] as number).toBeGreaterThan(fromDb(-6))
    expect(back[12] as number).toBeGreaterThan(fromDb(-6) + 0.02)
    expect(back[12] as number).toBeLessThan(0.79)
    expect(back[back.length - 1]).toBe(0.8)
    expect(h.svc.snapshot().apps[0]).toMatchObject({ exe: 'game.exe', reductionDb: 0, basePercent: 80 })
  })

  it('never goes above the base, whatever the sound does', async () => {
    const h = harness()
    await h.svc.setSettings({ enabled: true, thresholdDb: -12, reductionDb: 20, releaseMs: 500 })
    let seed = 7
    const rnd = (): number => {
      seed = (seed * 1103515245 + 12345) % 2147483648
      return seed / 2147483648
    }
    for (let i = 0; i < 300; i++) {
      h.backend.session('g1').source = rnd() < 0.3 ? rnd() * 1.2 : rnd() * 0.2
      const [v] = await h.run(1)
      expect(v as number).toBeLessThanOrEqual(0.8 + 1e-9)
      expect(v as number).toBeGreaterThanOrEqual(0.8 * fromDb(-20) - 1e-9)
    }
  })

  it('leaves apps that are not chosen, and Vizor itself, alone', async () => {
    const h = harness([game({ source: 1 }), game({ id: 'd1', exe: 'discord.exe', name: 'Discord', source: 1 }), game({ id: 'v1', exe: 'vizor.exe', name: 'Vizor', source: 1 })])
    await h.svc.setSettings({ enabled: true, apps: 'chosen', chosen: ['Discord.exe'] })
    await h.run(2)
    expect(h.backend.session('g1').volume).toBe(0.8)
    expect(h.backend.session('v1').volume).toBe(0.8)
    expect(h.backend.session('d1').volume).toBeLessThan(0.8)
    // Taking Discord off the list puts it back now.
    await h.svc.setSettings({ chosen: [] })
    expect(h.backend.session('d1').volume).toBe(0.8)
  })
})

describe('the person wins', () => {
  it('a volume changed outside the limiter while it is turned down becomes the new base', async () => {
    const h = harness([game({ source: 1 })])
    await h.svc.setSettings({ enabled: true })
    await h.run(2)
    expect(h.backend.session('g1').volume).toBeLessThan(0.8)
    h.backend.session('g1').volume = 0.3 // the person drags the Windows mixer
    await h.run(1)
    expect(h.backend.session('g1').volume).toBe(0.3) // not touched while their change is fresh
    expect(JSON.parse(fs.readFileSync(h.file, 'utf8')).held[0].base).toBe(0.3)
    h.backend.session('g1').source = 3 // louder still: at 30% the peak is above the threshold again
    await h.run(30) // after the hold-off: turned down from THEIR level
    expect(h.backend.session('g1').volume).toBeLessThan(0.3)
    await h.svc.setSettings({ enabled: false })
    expect(h.backend.session('g1').volume).toBe(0.3)
  })

  it('an unreduced app just follows the person: nothing is written', async () => {
    const h = harness()
    await h.svc.setSettings({ enabled: true })
    await h.run(2)
    h.backend.session('g1').volume = 0.5
    await h.run(2)
    expect(h.backend.log).toEqual([])
    expect(h.svc.snapshot().apps[0]?.basePercent).toBe(50)
  })
})

describe('putting volumes back', () => {
  it('turning it off puts every app back exactly and forgets the record', async () => {
    const h = harness([game({ source: 1 }), game({ id: 'g2', volume: 0.55, source: 1 })])
    await h.svc.setSettings({ enabled: true })
    await h.run(2)
    await h.svc.setSettings({ enabled: false })
    expect(h.backend.session('g1').volume).toBe(0.8)
    expect(h.backend.session('g2').volume).toBe(0.55)
    expect(JSON.parse(fs.readFileSync(h.file, 'utf8')).held).toEqual([])
  })

  it('quitting puts every app back and ends the reader', async () => {
    const h = harness([game({ source: 1 })])
    await h.svc.setSettings({ enabled: true })
    await h.run(2)
    expect(await h.svc.shutdown()).toEqual([])
    expect(h.backend.session('g1').volume).toBe(0.8)
    expect(h.backend.closed).toBe(1)
  })

  it('after a crash, the next start puts a turned-down app back', async () => {
    const h = harness([game({ source: 1 })])
    await h.svc.setSettings({ enabled: true })
    await h.run(2)
    const reduced = h.backend.session('g1').volume
    expect(reduced).toBeLessThan(0.8)
    // Vizor crashes here: no shutdown. The app keeps running with the reduced volume.
    const next = new MemoryLimiterBackend([game({ volume: reduced })])
    const again = new LimiterService({ filePath: h.file, backend: next, ownExe: 'vizor.exe', safeMode: false, manual: true })
    expect(await again.recoverOnStartup()).toMatch(/put back 1 app volume/)
    expect(next.session('g1').volume).toBe(0.8)
    expect(JSON.parse(fs.readFileSync(h.file, 'utf8')).held).toEqual([])
    expect(again.snapshot().note).toMatch(/put back/)
  })

  it('an app closed while turned down and opened again keeps the level from before', async () => {
    const h = harness([game({ source: 1 })])
    await h.svc.setSettings({ enabled: true })
    await h.run(2)
    const low = h.backend.session('g1').volume
    expect(low).toBeLessThan(0.8)
    h.backend.sessions = []
    await h.run(1)
    h.backend.sessions = [game({ id: 'g2', volume: low, source: 0 })] // Windows hands the last volume on
    await h.run(60, 'g2')
    expect(h.backend.session('g2').volume).toBeCloseTo(0.8, 5)
  })

  it('after a crash, an app that was opened again in between is put back too', async () => {
    const h = harness([game({ source: 1 })])
    await h.svc.setSettings({ enabled: true })
    await h.run(2)
    const next = new MemoryLimiterBackend([game({ id: 'g2', volume: h.backend.session('g1').volume })])
    const again = new LimiterService({ filePath: h.file, backend: next, ownExe: 'vizor.exe', safeMode: false, manual: true })
    expect(await again.recoverOnStartup()).toMatch(/put back 1 app volume/)
    expect(next.session('g2').volume).toBe(0.8)
  })

  it('after a crash, a level the person changed since is left alone', async () => {
    const h = harness([game({ source: 1 })])
    await h.svc.setSettings({ enabled: true })
    await h.run(2)
    const next = new MemoryLimiterBackend([game({ volume: 1 })]) // raised above the base by hand
    const again = new LimiterService({ filePath: h.file, backend: next, ownExe: 'vizor.exe', safeMode: false, manual: true })
    expect(await again.recoverOnStartup()).toBeNull()
    expect(next.session('g1').volume).toBe(1)
    expect(next.log).toEqual([])
  })

  it('a limiter.json that was only in use at the start still puts a turned-down app back after a reset', async () => {
    const h = harness([game({ source: 1 })])
    await h.svc.setSettings({ enabled: true })
    await h.run(2)
    const good = fs.readFileSync(h.file, 'utf8')
    fs.writeFileSync(h.file, 'oops')
    const next = new MemoryLimiterBackend([game({ volume: h.backend.session('g1').volume })])
    const again = new LimiterService({ filePath: h.file, backend: next, ownExe: 'vizor.exe', safeMode: false, manual: true })
    expect(await again.recoverOnStartup()).toBeNull()
    fs.writeFileSync(h.file, good)
    // A failed first try can be pressed again.
    next.failWith = 'Core Audio is not available'
    await expect(again.resetBroken()).rejects.toThrow(/Core Audio is not available/)
    next.failWith = null
    expect((await again.resetBroken()).settings.enabled).toBe(true)
    expect(next.session('g1').volume).toBe(0.8)
  })

  it('a restore that fails is said, and the record stays for the next try', async () => {
    const h = harness([game({ source: 1 })])
    await h.svc.setSettings({ enabled: true })
    await h.run(2)
    const next = new MemoryLimiterBackend([game({ volume: 0.5 })])
    next.failWith = 'Core Audio is not available'
    const again = new LimiterService({ filePath: h.file, backend: next, ownExe: 'vizor.exe', safeMode: false, manual: true })
    await expect(again.recoverOnStartup()).rejects.toThrow(/Core Audio is not available/)
    expect(JSON.parse(fs.readFileSync(h.file, 'utf8')).held).toHaveLength(1)
  })

  it('a reading that fails is reported once and shown, not thrown', async () => {
    const h = harness()
    await h.svc.setSettings({ enabled: true })
    h.backend.failWith = 'reader gone'
    await h.run(3)
    expect(h.errors).toHaveLength(1)
    expect(h.svc.snapshot().problem).toMatch(/reader gone/)
    h.backend.failWith = null
    await h.run(1)
    expect(h.svc.snapshot().problem).toBeNull()
  })
})

/** Vizor's mixer backend over the same in-memory sessions (what the PowerShell mixer would see). */
function mixerOver(mem: MemoryLimiterBackend): MixerBackend {
  return {
    check: async () => undefined,
    list: async () => mem.sessions.map((s) => ({ id: s.id, pid: s.pid, exe: s.exe, name: s.name, volume: s.volume, muted: s.muted, state: 1 as const, system: false })),
    set: async (id, req) => {
      const s = mem.sessions.find((x) => x.id === id)
      if (!s) return false
      if (req.volume !== undefined) s.volume = req.volume
      if (req.muted !== undefined) s.muted = req.muted
      return true
    }
  }
}

describe('cooperation with app volume rules and game profiles', () => {
  it('the mixer sees the base while the app is turned down, and its change becomes the base', async () => {
    const h = harness([game({ source: 1 })])
    await h.svc.setSettings({ enabled: true })
    await h.run(2)
    const wrapped = h.svc.wrapMixer(mixerOver(h.backend))
    expect((await wrapped.list())[0]?.volume).toBe(0.8)
    expect(await wrapped.set('g1', { volume: 0.4 })).toBe(true)
    // Still turned down, from the new level.
    expect(h.backend.session('g1').volume).toBeLessThan(0.4)
    expect(JSON.parse(fs.readFileSync(h.file, 'utf8')).held[0].base).toBe(0.4)
    h.backend.session('g1').source = 0.01
    await h.run(60)
    expect(h.backend.session('g1').volume).toBe(0.4)
  })

  it('a game rule applied and put back during a spike: the mixer records and restores the person\'s level, not the reduced one', async () => {
    const h = harness([game({ source: 1 }), game({ id: 'd1', exe: 'discord.exe', name: 'Discord', volume: 0.9, source: 1 })])
    await h.svc.setSettings({ enabled: true })
    await h.run(2)
    expect(h.backend.session('d1').volume).toBeLessThan(0.9)
    const mixer = new MixerService({
      backend: h.svc.wrapMixer(mixerOver(h.backend)),
      store: MixerStore.open(path.join(dir, 'mixer.json')),
      ownExe: 'vizor.exe',
      safeMode: false,
      timers: { setInterval: () => 1, clearInterval: () => undefined }
    })
    mixer.saveRule('game1', [{ app: 'discord.exe', volume: 50 }])
    await mixer.gameStarted('game1', 'Game One')
    // The mixer's record holds the person's 90%, not the turned-down level.
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'mixer.json'), 'utf8')).held[0]).toMatchObject({ exe: 'discord.exe', volume: 0.9 })
    expect(h.backend.session('d1').volume).toBeLessThan(0.5) // the rule's 50%, still turned down
    await h.run(2)
    expect(h.backend.session('d1').volume).toBeLessThan(0.5) // the limiter does not take the rule's write as "the person"
    expect(await mixer.gameExited('game1')).toEqual([])
    // Quiet again: Discord comes back to the person's 90%, not to the reduced level and not above.
    h.backend.session('d1').source = 0.01
    h.backend.session('g1').source = 0.01
    const back = await h.run(60, 'd1')
    expect(back.every((v) => v <= 0.9 + 1e-9)).toBe(true)
    expect(h.backend.session('d1').volume).toBe(0.9)
  })

  it('a rule applied to an app the limiter is not holding goes straight through', async () => {
    const h = harness([game()])
    await h.svc.setSettings({ enabled: true })
    await h.run(1)
    const wrapped = h.svc.wrapMixer(mixerOver(h.backend))
    expect(await wrapped.set('g1', { volume: 0.3, muted: true })).toBe(true)
    expect(h.backend.session('g1')).toMatchObject({ volume: 0.3, muted: true })
    await h.run(1)
    expect(h.svc.snapshot().apps[0]?.basePercent).toBe(30)
  })
})

describe('the max volume cap', () => {
  it('lowers the master volume to the cap and gives the person\'s level back when turned off', async () => {
    const h = harness([], { id: 'spk', volume: 0.9 })
    await h.svc.setSettings({ capEnabled: true, capPercent: 80 })
    await h.run(1)
    expect(h.backend.endpoint?.volume).toBe(0.8)
    expect(h.svc.snapshot().cap).toEqual({ userPercent: 90, capPercent: 80 })
    await h.svc.setSettings({ capEnabled: false })
    expect(h.backend.endpoint?.volume).toBe(0.9)
    expect(JSON.parse(fs.readFileSync(h.file, 'utf8')).capHeld).toBeNull()
  })

  it('the person turning it down below the cap stands; raising it again is capped with the new level kept', async () => {
    const h = harness([], { id: 'spk', volume: 0.9 })
    await h.svc.setSettings({ capEnabled: true, capPercent: 80 })
    await h.run(1)
    ;(h.backend.endpoint as { volume: number }).volume = 0.4
    await h.run(1)
    expect(h.svc.snapshot().cap).toBeNull()
    expect(h.backend.endpoint?.volume).toBe(0.4)
    ;(h.backend.endpoint as { volume: number }).volume = 1
    await h.run(1)
    expect(h.backend.endpoint?.volume).toBe(0.8)
    expect(await h.svc.shutdown()).toEqual([])
    expect(h.backend.endpoint?.volume).toBe(1)
  })

  it('a higher cap gives back what it can, never above the person\'s level', async () => {
    const h = harness([], { id: 'spk', volume: 0.9 })
    await h.svc.setSettings({ capEnabled: true, capPercent: 50 })
    await h.run(1)
    await h.svc.setSettings({ capPercent: 70 })
    expect(h.backend.endpoint?.volume).toBe(0.7)
    await h.svc.setSettings({ capPercent: 100 })
    expect(h.backend.endpoint?.volume).toBe(0.9)
    expect(h.svc.snapshot().cap).toBeNull()
  })

  it('after a crash the master volume comes back', async () => {
    const h = harness([], { id: 'spk', volume: 0.9 })
    await h.svc.setSettings({ capEnabled: true, capPercent: 60 })
    await h.run(1)
    const next = new MemoryLimiterBackend([], { id: 'spk', volume: 0.6 })
    const again = new LimiterService({ filePath: h.file, backend: next, ownExe: 'vizor.exe', safeMode: false, manual: true })
    expect(await again.recoverOnStartup()).toMatch(/master volume/)
    expect(next.endpoint?.volume).toBe(0.9)
  })
})

describe('the reader protocol', () => {
  it('reads a poll line', () => {
    const r = parsePollLine('{"s":[{"id":"a|b","pid":12,"exe":"Game.EXE","name":"Game","v":0.75,"m":false,"p":0.5}],"e":{"id":"{0.0.0}.{x}","v":0.4}}')
    expect(r).toEqual({ sessions: [{ id: 'a|b', pid: 12, exe: 'game.exe', name: 'Game', volume: 0.75, muted: false, peak: 0.5 }], endpoint: { id: '{0.0.0}.{x}', volume: 0.4 } })
    expect(parsePollLine('{"s":[],"e":null}').endpoint).toBeNull()
    expect(() => parsePollLine('{"error":"Listing the playback devices failed (0x88890008)"}')).toThrow(/0x88890008/)
    expect(() => parsePollLine('nope')).toThrow()
  })
})

describe('the reading loop', () => {
  it('runs only while the limiter or the cap is on, and ends the reader when both are off', async () => {
    const backend = new MemoryLimiterBackend([game()])
    const pending: { fn: () => void; ms: number; id: number }[] = []
    let seq = 0
    const timers = {
      setTimeout: (fn: () => void, ms: number) => {
        const id = ++seq
        pending.push({ fn, ms, id })
        return id
      },
      clearTimeout: (h: unknown) => {
        const i = pending.findIndex((p) => p.id === h)
        if (i >= 0) pending.splice(i, 1)
      }
    }
    const svc = new LimiterService({ filePath: path.join(dir, 'limiter.json'), backend, ownExe: null, safeMode: false, timers })
    svc.start()
    expect(pending).toHaveLength(0)
    await svc.setSettings({ enabled: true })
    expect(pending).toHaveLength(1)
    expect(pending[0]?.ms).toBe(50)
    expect(svc.snapshot().running).toBe(true)
    await svc.setSettings({ enabled: false })
    expect(pending).toHaveLength(0)
    expect(svc.snapshot().running).toBe(false)
    expect(backend.closed).toBeGreaterThanOrEqual(1)
  })
})
