/**
 * cs2clips: the GSI reader (token, own vs spectated kills, round reset, a new map), the kill merger
 * (multi-kills inside the delay), finding CS2 and installing / removing exactly Vizor's cfg file, the
 * 127.0.0.1 listener (wrong token refused), and the service end to end with a fake OBS.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { KillCounter, KillMerger, MERGE_MAX_WAIT_MS, readGsi, type GsiFrame } from '../src/main/cs2clips/gsi'
import { cfgPathIn, cfgState, findCs2CfgDir, installCfg, memoryCfgFs, realCfgFs, removeCfg, sha256 } from '../src/main/cs2clips/cfg'
import { GsiListener } from '../src/main/cs2clips/listener'
import { Cs2ClipsService, type Cs2ClipsDeps } from '../src/main/cs2clips/service'
import { fixtureDetectContext } from '../src/main/library/fixture'
import { CS2CLIPS_FILE, GSI_CFG_NAME, clipsBetween, cs2ClipsFileSchema, gsiCfgText, type Cs2ClipsState } from '../src/shared/cs2clips'
import { FILE_RULES } from '../src/main/settings-backup/plan'
import { DATA_FILE_NAMES } from '../src/main/doctor/data-files'

const TOKEN = '0123456789abcdef0123456789abcdef'
const ME = '76561198000000001'
const MATE = '76561198000000002'

const post = (o: { self?: string; player?: string; map?: string; roundKills?: number; matchKills?: number; token?: string; appid?: number }): unknown => ({
  provider: { name: 'Counter-Strike 2', appid: o.appid ?? 730, steamid: o.self ?? ME },
  map: { name: o.map ?? 'de_mirage', phase: 'live', round: 3 },
  player: { steamid: o.player ?? ME, state: { round_kills: o.roundKills ?? 0 }, match_stats: { kills: o.matchKills ?? 0 } },
  auth: { token: o.token ?? TOKEN }
})

const frame = (o: Partial<GsiFrame>): GsiFrame => ({ self: ME, player: ME, map: 'de_mirage', roundKills: 0, matchKills: 0, ...o })

describe('readGsi', () => {
  it('reads the frame of a post with the right token', () => {
    const r = readGsi(post({ roundKills: 2, matchKills: 7 }), TOKEN)
    expect(r).toEqual({ ok: true, frame: { self: ME, player: ME, map: 'de_mirage', roundKills: 2, matchKills: 7 } })
  })

  it('refuses a wrong or missing token before reading anything', () => {
    expect(readGsi(post({ token: 'ffffffffffffffffffffffffffffffff' }), TOKEN)).toEqual({ ok: false, reason: 'token' })
    expect(readGsi(post({ token: 'short' }), TOKEN)).toEqual({ ok: false, reason: 'token' })
    expect(readGsi({ provider: {}, player: {} }, TOKEN)).toEqual({ ok: false, reason: 'token' })
  })

  it('refuses posts that are not CS2 game state', () => {
    expect(readGsi('text', TOKEN)).toEqual({ ok: false, reason: 'shape' })
    expect(readGsi([1, 2], TOKEN)).toEqual({ ok: false, reason: 'shape' })
    expect(readGsi({ auth: { token: TOKEN } }, TOKEN)).toEqual({ ok: false, reason: 'shape' })
    expect(readGsi(post({ appid: 570 }), TOKEN)).toEqual({ ok: false, reason: 'not-cs2' })
  })

  it('reads a menu post (no player) as a frame without kills', () => {
    const r = readGsi({ provider: { appid: 730, steamid: ME }, auth: { token: TOKEN } }, TOKEN)
    expect(r).toEqual({ ok: true, frame: { self: ME, player: null, map: null, roundKills: null, matchKills: null } })
  })
})

describe('KillCounter', () => {
  it('counts the rise of round_kills for the person themselves; the first frame is only the baseline', () => {
    const c = new KillCounter()
    expect(c.feed(frame({ roundKills: 1, matchKills: 5 }))).toBe(0) // kills before Vizor listened
    expect(c.feed(frame({ roundKills: 2, matchKills: 6 }))).toBe(1)
    expect(c.feed(frame({ roundKills: 4, matchKills: 8 }))).toBe(2)
    expect(c.feed(frame({ roundKills: 4, matchKills: 8 }))).toBe(0)
  })

  it('does not count a spectated player, and the baseline stays the own one', () => {
    const c = new KillCounter()
    c.feed(frame({ roundKills: 1, matchKills: 3 }))
    // dead, watching a teammate who gets kills
    expect(c.feed(frame({ player: MATE, roundKills: 2, matchKills: 10 }))).toBe(0)
    expect(c.feed(frame({ player: MATE, roundKills: 3, matchKills: 11 }))).toBe(0)
    // back on the own player, same round: no kill
    expect(c.feed(frame({ roundKills: 1, matchKills: 3 }))).toBe(0)
    expect(c.feed(frame({ roundKills: 2, matchKills: 4 }))).toBe(1)
  })

  it('a round reset (round_kills back to 0) is not a kill, and the next round counts from 0', () => {
    const c = new KillCounter()
    c.feed(frame({ roundKills: 0, matchKills: 0 }))
    expect(c.feed(frame({ roundKills: 3, matchKills: 3 }))).toBe(3)
    expect(c.feed(frame({ roundKills: 0, matchKills: 3 }))).toBe(0)
    expect(c.feed(frame({ roundKills: 1, matchKills: 4 }))).toBe(1)
  })

  it('uses match kills when round_kills is missing, and a drop (team kill) is not a kill', () => {
    const c = new KillCounter()
    c.feed(frame({ roundKills: null, matchKills: 4 }))
    expect(c.feed(frame({ roundKills: null, matchKills: 3 }))).toBe(0)
    expect(c.feed(frame({ roundKills: null, matchKills: 5 }))).toBe(2)
  })

  it('a new map or a missing player only sets the baseline', () => {
    const c = new KillCounter()
    c.feed(frame({ roundKills: 2 }))
    expect(c.feed(frame({ map: 'de_nuke', roundKills: 4 }))).toBe(0)
    expect(c.feed(frame({ map: 'de_nuke', roundKills: 5 }))).toBe(1)
    expect(c.feed(frame({ player: null, roundKills: 9 }))).toBe(0)
    expect(c.feed(frame({ self: null, roundKills: 9 }))).toBe(0)
  })
})

describe('KillMerger', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  const merger = (delay: number): { m: KillMerger<ReturnType<typeof setTimeout>>; fired: number[] } => {
    const fired: number[] = []
    const m = new KillMerger({ delayMs: () => delay, schedule: (fn, ms) => setTimeout(fn, ms), cancel: (h) => clearTimeout(h), fire: (k) => fired.push(k) })
    return { m, fired }
  }

  it('saves one clip `delay` after the last kill, merging kills inside the wait', () => {
    const { m, fired } = merger(3000)
    m.add(1, Date.now())
    vi.advanceTimersByTime(2000)
    m.add(1, Date.now()) // inside the wait: merged, the wait starts again
    vi.advanceTimersByTime(2999)
    expect(fired).toEqual([])
    expect(m.pending).toBe(2)
    vi.advanceTimersByTime(1)
    expect(fired).toEqual([2])
    expect(m.pending).toBe(0)
  })

  it('kills after the wait make a new clip', () => {
    const { m, fired } = merger(3000)
    m.add(1, Date.now())
    vi.advanceTimersByTime(3000)
    m.add(2, Date.now())
    vi.advanceTimersByTime(3000)
    expect(fired).toEqual([1, 2])
  })

  it('a long chain is saved at most MERGE_MAX_WAIT_MS after its first kill', () => {
    const { m, fired } = merger(3000)
    for (let i = 0; i < 12; i++) {
      m.add(1, Date.now())
      vi.advanceTimersByTime(2000)
    }
    expect(fired.length).toBeGreaterThan(0)
    expect(fired[0]).toBeLessThanOrEqual(MERGE_MAX_WAIT_MS / 2000 + 1)
    vi.advanceTimersByTime(5000)
    expect(fired.reduce((a, b) => a + b, 0)).toBe(12)
  })

  it('clear drops what waits', () => {
    const { m, fired } = merger(1000)
    m.add(1, Date.now())
    m.clear()
    vi.advanceTimersByTime(5000)
    expect(fired).toEqual([])
  })
})

// ---- the cfg file -----------------------------------------------------------------------------------

let dir: string
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-cs2clips-'))
})
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true })
})

/** A Steam folder with a second library holding CS2. Returns CS2's cfg folder. */
function steamWithCs2(root: string, withCfgDir = true): string {
  const steam = path.join(root, 'Steam')
  const lib2 = path.join(root, 'Games', 'SteamLibrary')
  fs.mkdirSync(path.join(steam, 'steamapps'), { recursive: true })
  fs.mkdirSync(path.join(lib2, 'steamapps'), { recursive: true })
  const esc = (p: string): string => p.replace(/\\/g, '\\\\')
  fs.writeFileSync(path.join(steam, 'steamapps', 'libraryfolders.vdf'), `"libraryfolders"\n{\n\t"0"\n\t{\n\t\t"path"\t\t"${esc(steam)}"\n\t}\n\t"1"\n\t{\n\t\t"path"\t\t"${esc(lib2)}"\n\t}\n}\n`)
  fs.writeFileSync(path.join(lib2, 'steamapps', 'appmanifest_730.acf'), '"AppState"\n{\n\t"appid"\t\t"730"\n\t"name"\t\t"Counter-Strike 2"\n\t"installdir"\t\t"Counter-Strike Global Offensive"\n}\n')
  const cfg = path.join(lib2, 'steamapps', 'common', 'Counter-Strike Global Offensive', 'game', 'csgo', 'cfg')
  if (withCfgDir) fs.mkdirSync(cfg, { recursive: true })
  return cfg
}

describe('finding CS2 and its cfg file', () => {
  it('finds CS2 in a second Steam library through libraryfolders.vdf and appmanifest_730.acf', () => {
    const cfg = steamWithCs2(dir)
    expect(findCs2CfgDir(fixtureDetectContext(dir))?.toLowerCase()).toBe(cfg.toLowerCase())
  })

  it('no Steam, or CS2 without its cfg folder, is "not found"', () => {
    expect(findCs2CfgDir(fixtureDetectContext(dir))).toBeNull()
    steamWithCs2(dir, false)
    expect(findCs2CfgDir(fixtureDetectContext(dir))).toBeNull()
  })

  it('the cfg text points at 127.0.0.1 with the token and asks only for what is needed', () => {
    const text = gsiCfgText(31337, TOKEN)
    expect(text).toContain('"uri" "http://127.0.0.1:31337/"')
    expect(text).toContain(`"token" "${TOKEN}"`)
    expect(text).toContain('"player_match_stats" "1"')
    expect(text).not.toContain('allplayers')
  })

  it('install writes the file; remove deletes exactly that file and nothing else', () => {
    const cfgDir = steamWithCs2(dir)
    const other = path.join(cfgDir, 'gamestate_integration_other.cfg')
    fs.writeFileSync(other, 'someone else')
    fs.writeFileSync(path.join(cfgDir, 'autoexec.cfg'), 'bind x y')
    const file = cfgPathIn(cfgDir)
    expect(path.basename(file)).toBe(GSI_CFG_NAME)
    const text = gsiCfgText(30000, TOKEN)
    const installed = installCfg(realCfgFs, file, text)
    expect(fs.readFileSync(file, 'utf8')).toBe(text)
    expect(installed).toEqual({ path: file, sha256: sha256(text) })
    expect(cfgState(realCfgFs, file, installed)).toBe('present')
    removeCfg(realCfgFs, installed)
    expect(fs.existsSync(file)).toBe(false)
    expect(fs.readFileSync(other, 'utf8')).toBe('someone else')
    expect(fs.readdirSync(cfgDir).sort()).toEqual(['autoexec.cfg', 'gamestate_integration_other.cfg'])
    expect(cfgState(realCfgFs, file, installed)).toBe('absent')
    // already gone: removing again is fine
    expect(() => removeCfg(realCfgFs, installed)).not.toThrow()
  })

  it('a file changed after Vizor wrote it is not deleted', () => {
    const file = cfgPathIn(steamWithCs2(dir))
    const installed = installCfg(realCfgFs, file, gsiCfgText(30000, TOKEN))
    fs.appendFileSync(file, '// my edit')
    expect(cfgState(realCfgFs, file, installed)).toBe('changed')
    expect(() => removeCfg(realCfgFs, installed)).toThrow(/changed after Vizor wrote it/)
    expect(fs.existsSync(file)).toBe(true)
  })

  it('a file of that name that Vizor did not write is never overwritten', () => {
    const file = cfgPathIn(steamWithCs2(dir))
    fs.writeFileSync(file, '"Something else"\n{\n}\n')
    expect(() => installCfg(realCfgFs, file, gsiCfgText(30000, TOKEN))).toThrow(/Vizor did not write it/)
    expect(fs.readFileSync(file, 'utf8')).toBe('"Something else"\n{\n}\n')
    expect(cfgState(realCfgFs, file, null)).toBe('changed')
  })
})

describe('the listener', () => {
  it('binds 127.0.0.1, answers 401 to a wrong token and passes on a right one', async () => {
    const frames: GsiFrame[] = []
    const refused: string[] = []
    const l = new GsiListener({ token: TOKEN, frame: (f) => frames.push(f), refused: (r) => refused.push(r) })
    const port = await l.listen(0)
    try {
      const send = (body: unknown, method = 'POST'): Promise<number> => fetch(`http://127.0.0.1:${port}/`, { method, body: method === 'POST' ? JSON.stringify(body) : undefined }).then((r) => r.status)
      expect(await send(post({ token: 'ffffffffffffffffffffffffffffffff', roundKills: 3 }))).toBe(401)
      expect(frames).toEqual([])
      expect(await send(post({ roundKills: 1 }))).toBe(200)
      expect(frames).toHaveLength(1)
      expect(await send(null, 'GET')).toBe(405)
      expect(refused).toEqual(['token'])
      const res = await fetch(`http://127.0.0.1:${port}/`, { method: 'POST', body: 'not json' })
      expect(res.status).toBe(400)
    } finally {
      l.close()
    }
  })
})

// ---- the service ---------------------------------------------------------------------------------

interface Harness {
  svc: Cs2ClipsService
  cfgDir: string
  cfgFs: ReturnType<typeof memoryCfgFs>
  saves: number[]
  notes: string[]
  errors: string[]
  obsClip: (p: string) => void
  listens: number[]
  closed: { n: number }
  frameTo: { fn: ((f: GsiFrame) => void) | null }
  obsFails: { error: string | null }
}

function harness(over: Partial<Cs2ClipsDeps> = {}): Harness {
  const cfgDir = 'C:\\Steam\\steamapps\\common\\Counter-Strike Global Offensive\\game\\csgo\\cfg'
  const cfgFs = memoryCfgFs()
  const saves: number[] = []
  const notes: string[] = []
  const errors: string[] = []
  const listens: number[] = []
  const closed = { n: 0 }
  const frameTo: Harness['frameTo'] = { fn: null }
  const obsFails: Harness['obsFails'] = { error: null }
  let clipFn: (p: string) => void = () => undefined
  const svc = new Cs2ClipsService({
    filePath: path.join(dir, CS2CLIPS_FILE),
    safeMode: false,
    cfgFs,
    findCfgDir: () => Promise.resolve(cfgDir),
    listener: (_token, f) => {
      frameTo.fn = f
      return {
        listen: (port) => {
          listens.push(port)
          return Promise.resolve(port)
        },
        close: () => {
          closed.n++
        }
      }
    },
    obs: {
      saveClip: () => {
        if (obsFails.error) return Promise.reject(new Error(obsFails.error))
        saves.push(Date.now())
        return Promise.resolve()
      },
      status: () => ({ connected: true, replayBuffer: true })
    },
    onObsClip: (fn) => {
      clipFn = fn
    },
    push: () => undefined,
    notify: (title, body) => notes.push(`${title} | ${body}`),
    reportError: (m) => errors.push(m),
    log: () => undefined,
    ...over
  })
  return { svc, cfgDir, cfgFs, saves, notes, errors, obsClip: (p) => clipFn(p), listens, closed, frameTo, obsFails }
}

const flush = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await Promise.resolve()
}

describe('Cs2ClipsService', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] }))
  afterEach(() => vi.useRealTimers())

  it('is off by default and listens only once on and installed', async () => {
    const h = harness()
    await h.svc.start()
    let s: Cs2ClipsState = h.svc.state()
    expect(s.enabled).toBe(false)
    expect(s.cfg).toBe('absent')
    expect(s.listening).toBe(false)
    await h.svc.install()
    expect(h.listens).toEqual([])
    s = await h.svc.update({ enabled: true })
    expect(s.listening).toBe(true)
    expect(s.cfg).toBe('present')
    expect(h.listens).toHaveLength(1)
    expect(s.installed).toEqual({ path: cfgPathIn(h.cfgDir), file: 'present' })
    const written = h.cfgFs.readText(cfgPathIn(h.cfgDir)) ?? ''
    const file = cs2ClipsFileSchema.parse(JSON.parse(fs.readFileSync(path.join(dir, CS2CLIPS_FILE), 'utf8')))
    expect(written).toContain(`"token" "${file.gsi?.token}"`)
    expect(written).toContain(`127.0.0.1:${file.gsi?.port}/`)
  })

  it('install says so when CS2 is not found', async () => {
    const h = harness({ findCfgDir: () => Promise.resolve(null) })
    await expect(h.svc.install()).rejects.toThrow(/CS2 was not found/)
    expect(h.svc.state().cfgDir).toBeNull()
  })

  it('merges a double kill into one clip after the delay, names the kill count, and learns the file', async () => {
    const h = harness()
    await h.svc.install()
    await h.svc.update({ enabled: true })
    const f = h.frameTo.fn as (f: GsiFrame) => void
    f(frame({ roundKills: 0 }))
    f(frame({ roundKills: 1 }))
    vi.advanceTimersByTime(1500)
    f(frame({ player: MATE, roundKills: 4 })) // a spectated player's kills: nothing
    f(frame({ roundKills: 2 }))
    expect(h.svc.state().pendingKills).toBe(2)
    vi.advanceTimersByTime(3000)
    await flush()
    expect(h.saves).toHaveLength(1)
    expect(h.notes).toEqual(['CS2 clip saved: 2 kills | OBS saved the replay buffer on de_mirage.'])
    h.obsClip('C:\\Videos\\Replay 1.mkv')
    const recent = h.svc.state().recent
    expect(recent).toHaveLength(1)
    expect(recent[0]).toMatchObject({ kills: 2, map: 'de_mirage', path: 'C:\\Videos\\Replay 1.mkv' })
    expect(h.svc.pathOf(recent[0]?.id ?? '')).toBe('C:\\Videos\\Replay 1.mkv')
    const now = new Date().toISOString()
    expect(h.svc.between(new Date(Date.now() - 60000).toISOString(), now)).toHaveLength(1)
    expect(h.svc.between(now.replace(/^\d{4}/, '2000'), new Date(Date.now() - 60000).toISOString())).toHaveLength(0)
  })

  it('a file OBS names before the save request returns still belongs to the clip', async () => {
    let clipFn: (p: string) => void = () => undefined
    const h = harness({
      onObsClip: (fn) => {
        clipFn = fn
      },
      obs: {
        saveClip: () => {
          clipFn('C:\\Videos\\Early.mkv')
          return Promise.resolve()
        },
        status: () => ({ connected: true, replayBuffer: true })
      }
    })
    await h.svc.install()
    await h.svc.update({ enabled: true })
    const f = h.frameTo.fn as (f: GsiFrame) => void
    f(frame({ roundKills: 0 }))
    f(frame({ roundKills: 1 }))
    vi.advanceTimersByTime(3000)
    await flush()
    expect(h.svc.state().recent[0]?.path).toBe('C:\\Videos\\Early.mkv')
  })

  it('"only multi-kills" skips a single kill', async () => {
    const h = harness()
    await h.svc.install()
    await h.svc.update({ enabled: true, onlyMulti: true })
    const f = h.frameTo.fn as (f: GsiFrame) => void
    f(frame({ roundKills: 0 }))
    f(frame({ roundKills: 1 }))
    vi.advanceTimersByTime(3000)
    await flush()
    expect(h.saves).toHaveLength(0)
    f(frame({ roundKills: 3 }))
    vi.advanceTimersByTime(3000)
    await flush()
    expect(h.saves).toHaveLength(1)
  })

  it('an OBS failure is reported in words, not swallowed', async () => {
    const h = harness()
    await h.svc.install()
    await h.svc.update({ enabled: true })
    h.obsFails.error = 'OBS is not running.'
    const f = h.frameTo.fn as (f: GsiFrame) => void
    f(frame({ roundKills: 0 }))
    f(frame({ roundKills: 1 }))
    vi.advanceTimersByTime(3000)
    await flush()
    expect(h.errors).toEqual(['The CS2 clip of 1 kill was not saved: OBS is not running.'])
    expect(h.svc.state().recent).toEqual([])
  })

  it('remove deletes the cfg file, forgets port and token and stops listening', async () => {
    const h = harness()
    await h.svc.install()
    await h.svc.update({ enabled: true })
    expect(h.cfgFs.files.size).toBe(1)
    const s = await h.svc.remove()
    expect(h.cfgFs.files.size).toBe(0)
    expect(s.cfg).toBe('absent')
    expect(s.listening).toBe(false)
    expect(s.port).toBeNull()
    expect(h.closed.n).toBe(1)
    await expect(h.svc.remove()).rejects.toThrow(/nothing to remove/)
  })

  it('a port that cannot be used is shown, not raised', async () => {
    const h = harness({ listener: () => ({ listen: () => Promise.reject(new Error('EADDRINUSE')), close: () => undefined }) })
    await h.svc.install()
    const s = await h.svc.update({ enabled: true })
    expect(s.listening).toBe(false)
    expect(s.listenError).toMatch(/could not listen on port \d+: EADDRINUSE/)
  })

  it('safe mode: the fake feed sends test kills (a spectated teammate is not counted); outside safe mode it refuses', async () => {
    const h = harness({ safeMode: true })
    await expect(Promise.resolve().then(() => h.svc.simulate(1))).rejects.toThrow(/install the CS2 file first/)
    await h.svc.install()
    await h.svc.update({ enabled: true })
    h.svc.simulate(2)
    expect(h.svc.state().pendingKills).toBe(2)
    vi.advanceTimersByTime(3000)
    await flush()
    expect(h.notes[0]).toMatch(/2 kills/)
    const real = harness()
    expect(() => real.svc.simulate(1)).toThrow(/only in safe mode/)
  })
})

describe('the data file', () => {
  it('is a listed data file and never in a settings backup (it holds the token)', () => {
    expect(DATA_FILE_NAMES).toContain(CS2CLIPS_FILE)
    expect(FILE_RULES[CS2CLIPS_FILE]).toEqual({ kind: 'excluded', reason: 'token' })
  })

  it('clipsBetween keeps the clips inside a session', () => {
    const c = (at: string): { id: string; at: string; kills: number; map: null; path: null } => ({ id: at, at, kills: 1, map: null, path: null })
    const list = [c('2026-12-06T20:00:00.000Z'), c('2026-12-06T21:00:00.000Z'), c('2026-12-06T22:00:00.000Z')]
    expect(clipsBetween(list, '2026-12-06T20:30:00.000Z', '2026-12-06T21:30:00.000Z').map((x) => x.at)).toEqual(['2026-12-06T21:00:00.000Z'])
  })
})
