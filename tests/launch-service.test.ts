/** Play from Vizor: prepare first, then start; two minutes without the game -> Undo; one launch waits at a time. */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { LaunchService, type Launcher } from '../src/main/launch/service'
import { LAUNCH_FILE, LAUNCH_TIMEOUT_MS, type LaunchCommand } from '../src/shared/launch'
import type { GameProfile } from '../src/shared/schemas'

let dir: string
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-launch-test-'))
})
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

const STEAM: LaunchCommand = { method: 'steam', source: 'steam-app-id', target: 'steam://rungameid/730', args: [], cwd: null }

function harness(opts: { command?: LaunchCommand | null; failPrepare?: string; failStart?: string; undoProblems?: string[] } = {}) {
  const calls: string[] = []
  let now = 1_000_000
  const timers: { fn: () => void; at: number; id: number }[] = []
  let nextTimer = 1
  const games: Record<string, GameProfile> = {
    cs2: { id: 'cs2', name: 'Counter-Strike 2', exe: 'cs2.exe' } as GameProfile,
    val: { id: 'val', name: 'VALORANT', exe: 'VALORANT-Win64-Shipping.exe' } as GameProfile
  }
  const launcher: Launcher = {
    fake: true,
    start: async (c) => {
      calls.push(`start ${c.target}`)
      if (opts.failStart) throw new Error(opts.failStart)
    }
  }
  const svc = new LaunchService({
    filePath: path.join(dir, LAUNCH_FILE),
    game: (id) => games[id] ?? null,
    resolve: async (g) => {
      calls.push(`resolve ${g.id}`)
      return { command: opts.command === undefined ? STEAM : opts.command, notes: [] }
    },
    prepare: async (id) => {
      calls.push(`prepare ${id}`)
      if (opts.failPrepare) throw new Error(opts.failPrepare)
    },
    undo: async (id) => {
      calls.push(`undo ${id}`)
      return opts.undoProblems ?? []
    },
    launcher,
    now: () => now,
    setTimer: (fn, ms) => {
      const id = nextTimer++
      timers.push({ fn, at: now + ms, id })
      return id
    },
    clearTimer: (h) => {
      const i = timers.findIndex((x) => x.id === h)
      if (i >= 0) timers.splice(i, 1)
    },
    changed: () => undefined,
    log: () => undefined,
    safeMode: true
  })
  const advance = (ms: number): void => {
    now += ms
    for (const t of timers.filter((x) => x.at <= now)) {
      timers.splice(timers.indexOf(t), 1)
      t.fn()
    }
  }
  return { svc, calls, advance, timers }
}

describe('Play', () => {
  it('prepares first, then starts, and waits for the game', async () => {
    const h = harness()
    const r = await h.svc.play('cs2')
    expect(r.kind).toBe('started')
    expect(h.calls).toEqual(['resolve cs2', 'prepare cs2', 'start steam://rungameid/730'])
    const run = h.svc.state().runs[0]
    expect(run).toMatchObject({ gameId: 'cs2', phase: 'starting', commandText: 'steam://rungameid/730', prepareMs: 0 })
    expect(run?.log.map((l) => l.text).join('\n')).toMatch(/Command: steam:\/\/rungameid\/730/)
  })

  it('hands over to detection: the game appears, then closes', async () => {
    const h = harness()
    await h.svc.play('cs2')
    h.advance(5000)
    h.svc.gameAppeared('cs2')
    expect(h.svc.state().runs[0]).toMatchObject({ phase: 'playing', appearedAfterMs: 5000 })
    expect(h.timers).toEqual([]) // the two-minute timer is gone
    h.svc.gameClosed('cs2')
    expect(h.svc.state().runs[0]?.phase).toBe('ended')
    expect(h.calls.filter((c) => c.startsWith('undo'))).toEqual([]) // the controller put it back; Play did not undo anything
  })

  it('unknown game: nothing is prepared or started', async () => {
    const h = harness({ command: null })
    const r = await h.svc.play('cs2')
    expect(r.kind).toBe('unknown')
    expect(h.calls).toEqual(['resolve cs2'])
    expect(h.svc.state().runs).toEqual([])
  })

  it('a failed preparation is reported and nothing is started', async () => {
    const h = harness({ failPrepare: 'boom' })
    await expect(h.svc.play('cs2')).rejects.toThrow(/could not be prepared: boom/)
    expect(h.calls).toEqual(['resolve cs2', 'prepare cs2'])
    expect(h.svc.state().runs[0]?.phase).toBe('failed')
  })

  it('a launcher that cannot start puts the preparation back at once', async () => {
    const h = harness({ failStart: 'no handler for steam://' })
    await expect(h.svc.play('cs2')).rejects.toThrow(/could not be started: no handler/)
    expect(h.calls).toEqual(['resolve cs2', 'prepare cs2', 'start steam://rungameid/730', 'undo cs2'])
    expect(h.svc.state().runs[0]?.phase).toBe('failed')
  })
})

describe('the game does not appear', () => {
  it('after two minutes the preparation stays and Undo is offered', async () => {
    const h = harness()
    await h.svc.play('cs2')
    h.advance(LAUNCH_TIMEOUT_MS - 1)
    expect(h.svc.state().runs[0]?.phase).toBe('starting')
    h.advance(1)
    expect(h.svc.state().runs[0]?.phase).toBe('slow')
    expect(h.calls.filter((c) => c.startsWith('undo'))).toEqual([]) // nothing is put back by itself
  })

  it('Undo puts everything back once, and the game appearing later is no longer this launch', async () => {
    const h = harness()
    await h.svc.play('cs2')
    h.advance(LAUNCH_TIMEOUT_MS)
    const s = await h.svc.undo()
    expect(s.runs[0]?.phase).toBe('undone')
    expect(h.calls.filter((c) => c.startsWith('undo'))).toEqual(['undo cs2'])
    h.svc.gameAppeared('cs2')
    expect(h.svc.state().runs[0]?.phase).toBe('undone')
    await expect(h.svc.undo()).rejects.toThrow(/No launch is waiting/)
  })

  it('Undo that could not put everything back says what is left', async () => {
    const h = harness({ undoProblems: ['Screen resolution for Counter-Strike 2 could not be put back: busy'] })
    await h.svc.play('cs2')
    h.advance(LAUNCH_TIMEOUT_MS)
    await expect(h.svc.undo()).rejects.toThrow(/Screen resolution/)
    expect(h.svc.state().runs[0]?.problems).toHaveLength(1)
  })
})

describe('two launches', () => {
  it('the second waits: it is refused with the reason while the first is still starting', async () => {
    const h = harness()
    await h.svc.play('cs2')
    await expect(h.svc.play('val')).rejects.toThrow(/Counter-Strike 2 is still starting/)
    expect(h.calls.filter((c) => c.startsWith('prepare'))).toEqual(['prepare cs2'])
  })

  it('two clicks at the same moment: only one is prepared', async () => {
    const h = harness()
    const [a, b] = await Promise.allSettled([h.svc.play('cs2'), h.svc.play('val')])
    expect(a.status).toBe('fulfilled')
    expect(b.status).toBe('rejected')
    expect(h.calls.filter((c) => c.startsWith('prepare'))).toEqual(['prepare cs2'])
  })

  it('once the first game runs, the second can be launched (profiles: the first game wins, as today)', async () => {
    const h = harness()
    await h.svc.play('cs2')
    h.svc.gameAppeared('cs2')
    await h.svc.play('val')
    expect(h.calls.filter((c) => c.startsWith('prepare'))).toEqual(['prepare cs2', 'prepare val'])
    expect(h.svc.state().runs.map((r) => [r.gameId, r.phase])).toEqual([
      ['val', 'starting'],
      ['cs2', 'playing']
    ])
  })
})

describe('the picked program', () => {
  it('is kept per game and must be a full path to a .exe', () => {
    const h = harness()
    expect(h.svc.setExe('cs2', 'D:\\Games\\cs2\\cs2.exe').exePaths).toEqual({ cs2: 'D:\\Games\\cs2\\cs2.exe' })
    expect(() => h.svc.setExe('cs2', 'cs2.exe')).toThrow()
    expect(() => h.svc.setExe('nope', 'D:\\x.exe')).toThrow(/no game/)
    expect(h.svc.clearExe('cs2').exePaths).toEqual({})
  })
})
