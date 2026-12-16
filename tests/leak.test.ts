/** leak: the leak rule, the stutter hour, the restart interval, the "in a row" count, the watcher and the session record. */
import type { ChildProcess } from 'node:child_process'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import { PassThrough } from 'node:stream'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { findLeak, leakNote, leakStreak, LeakTally, restartHours, stutterAfterHours, type LeakSample, type MemPoint } from '../src/shared/leak'
import { RealVramSource, VramWatcher, type VramSource } from '../src/main/vram/watcher'
import { SessionsService } from '../src/main/sessions/service'
import { emptyApplied, type SessionRecord } from '../src/shared/sessions'
import { i18nFor } from '../src/shared/i18n'
import { legacyDefaultData } from './legacy-data'

const GB = 2 ** 30
const MIN = 60_000
const HOUR = 60 * MIN

/** One point every 30 s for `minutes`, bytes from `gb(minute)`. */
function series(minutes: number, gb: (min: number) => number): MemPoint[] {
  const out: MemPoint[] = []
  for (let at = 0; at <= minutes * MIN; at += 30_000) out.push({ at, bytes: gb(at / MIN) * GB })
  return out
}
/** Small deterministic noise, ±30 MB. */
const noise = (m: number): number => 0.03 * Math.sin(m * 7.3)

describe('the leak rule', () => {
  it('finds a steady climb and its rate', () => {
    const fit = findLeak(series(190, (m) => 3 + (1.8 * m) / 60 + noise(m)), 0)
    expect(fit).not.toBeNull()
    expect((fit?.rate ?? 0) / GB).toBeCloseTo(1.8, 1)
    expect((fit?.fromBytes ?? 0) / GB).toBeGreaterThan(3.2) // the first 10 min are left out
    expect((fit?.toBytes ?? 0) / GB).toBeGreaterThan(8.5)
  })

  it('says no to ups and downs (a sawtooth that keeps coming back)', () => {
    // Climbs 2 GB over 20 min, drops back, again and again.
    expect(findLeak(series(180, (m) => 3 + 2 * ((m % 20) / 20) + noise(m)), 0)).toBeNull()
  })

  it('says no to one big jump', () => {
    expect(findLeak(series(180, (m) => (m < 90 ? 3 : 7) + noise(m)), 0)).toBeNull()
  })

  it('says no to a session shorter than an hour, however steep', () => {
    expect(findLeak(series(55, (m) => 3 + (5 * m) / 60), 0)).toBeNull()
  })

  it('says no to a climb slower than 0.5 GB per hour', () => {
    expect(findLeak(series(180, (m) => 3 + (0.3 * m) / 60), 0)).toBeNull()
  })

  it('keeps the faster of RAM and VRAM', () => {
    const samples: LeakSample[] = series(120, (m) => 3 + m / 60).map((p) => ({ at: p.at, ram: p.bytes, vram: (2 + (0.8 * p.at) / HOUR) * GB, frames: null }))
    expect(leakNote(samples, 0)).toMatchObject({ kind: 'ram', stutterAfterH: null })
    const vramOnly = samples.map((s) => ({ ...s, ram: null }))
    expect(leakNote(vramOnly, 0)?.kind).toBe('vram')
  })
})

describe('the stutter hour', () => {
  it('names the first hour after which spikes were clearly more frequent', () => {
    // 60 fps; 1 spike per 5 min before 2 h, 1 per 30 s after.
    const samples: LeakSample[] = series(190, () => 3).map((p, i) => ({ at: p.at, ram: p.bytes, vram: null, frames: { frames: 1800, spikes: p.at > 2 * HOUR || i % 10 === 0 ? 1 : 0 } }))
    expect(stutterAfterHours(samples, 0)).toBe(2)
    const even = samples.map((s, i) => ({ ...s, frames: { frames: 1800, spikes: i % 2 } }))
    expect(stutterAfterHours(even, 0)).toBeNull()
  })
})

describe('the restart tip', () => {
  const t = i18nFor('en').t
  it('takes N from the rate, 1 to 12 hours', () => {
    expect(restartHours(1.8 * GB)).toBe(3)
    expect(restartHours(0.5 * GB)).toBe(12)
    expect(restartHours(10 * GB)).toBe(1)
    expect(t('sessions.leak.restart', { count: restartHours(1.8 * GB) })).toBe('Restart the game every 3 hours.')
    expect(t('sessions.leak.restart', { count: 1 })).toBe('Restart the game every hour.')
  })
})

describe('"in a row"', () => {
  const leak = { kind: 'ram' as const, ratePerHour: 2 * GB, fromBytes: 3 * GB, toBytes: 9 * GB, stutterAfterH: null }
  let n = 0
  function rec(gameId: string, leaked: boolean, durationMs = 2 * HOUR): SessionRecord {
    n++
    const at = new Date(Date.UTC(2026, 11, 1, n)).toISOString()
    return {
      id: `s${n}`, gameId, gameName: gameId, exe: `${gameId}.exe`, startedAt: at, endedAt: at, durationMs, applied: emptyApplied(),
      restore: 'clean', endReason: 'game-exited', problems: [], notes: [], clockWarning: false, summary: null, ...(leaked ? { leak } : {})
    }
  }

  it('counts consecutive leaking sessions of the same game, said once on the newest', () => {
    const list = [rec('cs2', false), rec('cs2', true), rec('dota', false), rec('cs2', false, 20 * MIN), rec('cs2', true), rec('cs2', true)]
    // s2, s5, s6 leaked; dota and the 20-min session (not judged) do not break the streak.
    expect(leakStreak(list, 's6')).toBe(3)
    expect(leakStreak(list, 's5')).toBeNull() // not the newest
    expect(leakStreak(list, 's1')).toBeNull() // did not leak
    expect(leakStreak([rec('x', false), rec('x', true)], `s${n}`)).toBeNull() // only one
  })
})

describe('the watcher and the session record', () => {
  it('samples the game every 30 s and hands the leak note to the session record', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-leak-'))
    try {
      let now = Date.parse('2026-12-16T18:00:00.000Z')
      const start = now
      let running: { gameId: string; exe: string; pids: number[] }[] = []
      let ramReads = 0
      const source: VramSource = { start: () => undefined, stop: () => undefined, read: () => null, processUsed: (pids) => (pids[0] === 42 ? 2 * GB : null) }
      const watcher = new VramWatcher({
        now: () => now,
        running: () => running,
        source,
        frames: () => null,
        onLive: () => undefined,
        privateBytes: (pids) => {
          ramReads++
          expect(pids).toEqual([42])
          return (3 + ((now - start) / HOUR) * 1.8) * GB
        },
        report: (m) => {
          throw new Error(m)
        }
      })
      const base = legacyDefaultData().games[0]
      if (!base) throw new Error('no default game')
      const game = { ...base, id: 'cs2', name: 'Counter-Strike 2', exe: 'cs2.exe' }
      const file = path.join(dir, 'sessions.json')
      const sessions = new SessionsService({ filePath: file, safeMode: false, now: () => now, newId: () => 's-1', emit: () => undefined, chooseExportPath: async () => null, leakFor: (id) => watcher.leakFor(id) })
      sessions.gameStarted(game, emptyApplied())
      running = [{ gameId: 'cs2', exe: 'cs2.exe', pids: [42] }]
      for (; now < start + 190 * MIN; now += 5000) watcher.tick()
      expect(ramReads).toBe(380) // every 30 s, not every 5 s tick
      sessions.gameExited(game, emptyApplied(), [])

      const again = new SessionsService({ filePath: file, safeMode: false, now: () => now, newId: () => 's-2', emit: () => undefined, chooseExportPath: async () => null })
      expect(again.loadError).toBeNull()
      const note = again.snapshot().sessions[0]?.leak
      expect(note).toMatchObject({ kind: 'ram', stutterAfterH: null })
      expect((note?.ratePerHour ?? 0) / GB).toBeCloseTo(1.8, 1)
      expect(watcher.leakFor('cs2')).toBeNull() // forgotten
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  it('keeps no note for a flat session', () => {
    const tally = new LeakTally()
    for (let at = 0; at <= 3 * HOUR; at += 5000) if (tally.due(at)) tally.push(at, 3 * GB, 2 * GB, null)
    expect(tally.note()).toBeNull()
  })
})

describe('the reader', () => {
  class FakeChild extends EventEmitter {
    stdout = new PassThrough()
    stderr = new PassThrough()
    killed = false
    kill(): boolean {
      this.killed = true
      this.emit('exit', null)
      return true
    }
    line(text: string): void {
      this.stdout.write(`${text}\r\n`)
    }
  }
  const wait = (): Promise<void> => new Promise((r) => setTimeout(r, 5))

  it('reads the adapter and each process from one typeperf, and restarts it for a game that had no column', async () => {
    const children: FakeChild[] = []
    const calls: string[][] = []
    let now = 0
    const src = new RealVramSource({
      localPath: (e) => e,
      now: () => now,
      report: (m) => {
        throw new Error(m)
      },
      readTotal: async () => 8 * GB,
      spawnFn: (_file, args) => {
        calls.push(args)
        const c = new FakeChild()
        children.push(c)
        return c as unknown as ChildProcess
      }
    })
    src.start()
    expect(calls[0]?.slice(0, 2)).toEqual(['\\GPU Adapter Memory(*)\\Dedicated Usage', '\\GPU Process Memory(*)\\Dedicated Usage'])
    const adapter = '"\\\\PC\\GPU Adapter Memory(luid_0x1_0x2_phys_0)\\Dedicated Usage"'
    const proc = (pid: number, luid: string): string => `"\\\\PC\\GPU Process Memory(pid_${pid}_luid_${luid}_phys_0)\\Dedicated Usage"`
    children[0]?.line(['"(PDH-CSV 4.0)"', adapter, proc(42, '0x1_0x2'), proc(42, '0x3_0x4'), proc(7, '0x1_0x2')].join(','))
    children[0]?.line(`"t","${5 * GB}","${2 * GB}","${GB}","${GB}"`)
    await wait()
    expect(src.read()).toEqual({ usedBytes: 5 * GB, totalBytes: 8 * GB })
    expect(src.processUsed([42])).toBe(3 * GB) // both adapters
    expect(src.processUsed([42, 7])).toBe(4 * GB)
    expect(src.processUsed([99])).toBeNull() // no column yet, too soon to restart
    expect(children).toHaveLength(1)
    now = 61_000
    children[0]?.line(`"t","${5 * GB}","${2 * GB}","${GB}","${GB}"`)
    await wait()
    expect(src.processUsed([99])).toBeNull()
    expect(children).toHaveLength(2) // restarted to pick the game up
    expect(children[0]?.killed).toBe(true)
    src.stop()
  })
})
