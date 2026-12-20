/**
 * obs: the obs-websocket v5 client and the OBS service against a fake OBS behind a real WebSocket server:
 * authentication (SHA-256 challenge), clear errors (not running, WebSocket off, wrong/missing password,
 * too old), reconnecting, starting and stopping only what Vizor started, restoring the scene, clip paths
 * reaching the recap, the frame-drop lines, the password's storage and its exclusion from backups.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import net from 'node:net'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { CLOSE, OP, STATUS, authString } from '../src/main/obs/protocol'
import { ObsClient, ObsError, ObsRequestError, webSocketFactory, type SocketFactory } from '../src/main/obs/client'
import { FakeObs, fakeSocketFactory } from '../src/main/obs/fake'
import { ObsService, dpapiSecretStore, memorySecretStore, obsErrorWords, type ObsServiceDeps } from '../src/main/obs/service'
import { ObsSessionTracker } from '../src/main/obs/session-tracker'
import { FrameCounter, obsLagLines, recentDrops, type ObsOverlay, type ObsState, type ProfileObs } from '../src/shared/obs'
import { buildRecap } from '../src/shared/recap'
import { emptyApplied, type SessionRecord } from '../src/shared/sessions'
import { chosenKinds, emptyProfile, profileSettingsSchema, wantedCode } from '../src/shared/profiles'
import { FILE_RULES, NEVER_INCLUDED, looksLikeSecret } from '../src/main/settings-backup/plan'
import { createProfileBackend } from '../src/main/profiles/backend'
import { startObsServer, type ObsTestServer } from './fixtures/obs-ws-server'

const until = async (cond: () => boolean, ms = 3000): Promise<void> => {
  const end = Date.now() + ms
  while (!cond()) {
    if (Date.now() > end) throw new Error('timed out waiting')
    await new Promise((r) => setTimeout(r, 10))
  }
}

let dir: string
let server: ObsTestServer | null = null
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-obs-'))
})
afterEach(async () => {
  await server?.close()
  server = null
  fs.rmSync(dir, { recursive: true, force: true })
})

interface Harness {
  svc: ObsService
  fake: FakeObs
  tracker: ObsSessionTracker
  pushed: ObsState[]
  overlay: (ObsOverlay | null)[]
  errors: string[]
  logs: string[]
  registered: Map<string, () => void>
}

async function harness(fakeOpts: ConstructorParameters<typeof FakeObs>[0] = {}, over: Partial<ObsServiceDeps> & { password?: string | null; overNetwork?: boolean; obsRunning?: boolean | null } = {}): Promise<Harness> {
  const fake = new FakeObs(fakeOpts)
  const tracker = new ObsSessionTracker()
  const pushed: ObsState[] = []
  const overlay: (ObsOverlay | null)[] = []
  const errors: string[] = []
  const logs: string[] = []
  const registered = new Map<string, () => void>()
  let port = 4455
  if (over.overNetwork !== false) {
    server = await startObsServer(fake)
    port = server.port
  }
  const svc = new ObsService({
    filePath: path.join(dir, 'obs.json'),
    safeMode: false,
    fake: false,
    secrets: memorySecretStore(over.password === undefined ? (fakeOpts.password ?? null) : over.password),
    factory: over.overNetwork === false ? fakeSocketFactory(fake) : webSocketFactory,
    isObsRunning: async () => (over.obsRunning === undefined ? fake.running : over.obsRunning),
    registrar: {
      register: (k, cb) => {
        registered.set(k, cb)
        return true
      },
      unregister: (k) => {
        registered.delete(k)
      }
    },
    hotkeysOff: null,
    others: () => [{ name: 'the overlay hotkey', accelerator: 'Ctrl+Shift+O' }],
    tracker,
    push: (s) => pushed.push(s),
    overlay: (o) => overlay.push(o),
    reportError: (m) => errors.push(m),
    log: (l) => logs.push(l),
    reconnectDelaysMs: [30, 60],
    pollMs: 20,
    connectTimeoutMs: 800,
    ...over
  })
  if (over.overNetwork !== false) svc.update({ port })
  return { svc, fake, tracker, pushed, overlay, errors, logs, registered }
}

// ---- the protocol ------------------------------------------------------------------------------

describe('obs-websocket v5 authentication', () => {
  it('computes the documented example', () => {
    // The example in obs-websocket's protocol.md.
    expect(authString('supersecretpassword', 'lM1GncleQOaCu9lT1yeUZhFYnqhsLLP1G5lAGo3ixaI=', '+IxH4CnCiqpX1rM9scsNynZzbOe4KhDeYcTNS3PDaeY=')).toBe('1Ct943GAT+6YQUUX47Ia/ncufilbe6+oD6lY+5kaCu4=')
  })

  it('connects with the right password over a real WebSocket', async () => {
    const fake = new FakeObs({ password: 'hunter2' })
    server = await startObsServer(fake)
    const c = await ObsClient.connect({ url: `ws://127.0.0.1:${server.port}`, password: 'hunter2', factory: webSocketFactory, onEvent: () => undefined, onClose: () => undefined })
    expect(c.hello.authenticated).toBe(true)
    expect(await c.request('GetVersion')).toMatchObject({ rpcVersion: 1 })
    c.close()
  })

  it('a wrong password is "auth-failed", no password is "auth-needed"', async () => {
    const fake = new FakeObs({ password: 'hunter2' })
    server = await startObsServer(fake)
    const url = `ws://127.0.0.1:${server.port}`
    const opts = { url, factory: webSocketFactory, onEvent: () => undefined, onClose: () => undefined }
    await expect(ObsClient.connect({ ...opts, password: 'nope' })).rejects.toMatchObject({ code: 'auth-failed' })
    await expect(ObsClient.connect({ ...opts, password: null })).rejects.toMatchObject({ code: 'auth-needed' })
  })

  it('an obs-websocket 4.x server (no Hello) is "too-old"', async () => {
    const fake = new FakeObs({ websocketVersion: '4.9.1' })
    server = await startObsServer(fake)
    await expect(ObsClient.connect({ url: `ws://127.0.0.1:${server.port}`, password: null, factory: webSocketFactory, timeoutMs: 300, onEvent: () => undefined, onClose: () => undefined })).rejects.toMatchObject({ code: 'too-old' })
  })

  it('the documented close codes: 4010 UnsupportedRpcVersion is "too-old"', async () => {
    // A server that answers Identify by closing with 4010, as obs-websocket does for an rpcVersion it cannot use.
    const factory: SocketFactory = (_url, h) => {
      setTimeout(() => {
        h.open()
        h.message(JSON.stringify({ op: OP.Hello, d: { obsWebSocketVersion: '5.5.4', rpcVersion: 1 } }))
      }, 0)
      return { send: () => setTimeout(() => h.close(CLOSE.UnsupportedRpcVersion, 'Requested RPC version is unsupported.'), 0), close: () => undefined }
    }
    await expect(ObsClient.connect({ url: 'ws://fake', password: null, factory, onEvent: () => undefined, onClose: () => undefined })).rejects.toMatchObject({ code: 'too-old' })
  })

  it('the fake closes like obs-websocket: 4010 for another rpcVersion, 4007 for a request before Identify', async () => {
    const fake = new FakeObs()
    const closes: number[] = []
    const conn = fake.attach(
      () => undefined,
      (code) => closes.push(code)
    )
    conn.receive(JSON.stringify({ op: OP.Identify, d: { rpcVersion: 2 } }))
    const conn2 = fake.attach(
      () => undefined,
      (code) => closes.push(code)
    )
    conn2.receive(JSON.stringify({ op: OP.Request, d: { requestType: 'GetVersion', requestId: '1' } }))
    expect(closes).toEqual([4010, 4007])
  })

  it('nothing listening is "refused"', async () => {
    const free = await new Promise<number>((resolve) => {
      const s = net.createServer().listen(0, '127.0.0.1', () => {
        const p = (s.address() as net.AddressInfo).port
        s.close(() => resolve(p))
      })
    })
    const err = await ObsClient.connect({ url: `ws://127.0.0.1:${free}`, password: null, factory: webSocketFactory, onEvent: () => undefined, onClose: () => undefined }).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(ObsError)
    expect((err as ObsError).code).toBe('refused')
  })
})

// ---- the service: connection and errors ---------------------------------------------------------

describe('connecting', () => {
  it('connects, reads OBS, and never logs the password', async () => {
    const h = await harness({ password: 'pa55-word', scenes: ['Desktop', 'Game'] })
    const s = await h.svc.connect()
    expect(s.conn).toBe('connected')
    expect(s.obsVersion).toBe('31.0.0')
    expect(s.scenes).toEqual(['Desktop', 'Game'])
    // OBS writes the replay buffer's length into its settings only once it has started it.
    expect(s.replaySeconds).toBeNull()
    expect(s.file.autoConnect).toBe(true)
    expect(h.logs.join('\n')).not.toContain('pa55-word')
    expect(fs.readFileSync(path.join(dir, 'obs.json'), 'utf8')).not.toContain('pa55-word')
    h.svc.shutdown()
  })

  it('says in words why: OBS not running, WebSocket off, wrong password', async () => {
    const off = await harness({}, { overNetwork: false })
    off.fake.running = false
    await expect(off.svc.connect()).rejects.toThrow('OBS is not running')
    off.svc.shutdown()

    const wsOff = await harness({}, { overNetwork: false, obsRunning: true })
    wsOff.fake.running = false
    await expect(wsOff.svc.connect()).rejects.toThrow('Enable WebSocket server')
    expect(wsOff.svc.state().problem?.code).toBe('ws-off')
    wsOff.svc.shutdown()

    const wrong = await harness({ password: 'right' }, { password: 'wrong' })
    await expect(wrong.svc.connect()).rejects.toThrow('OBS refused the password')
    wrong.svc.shutdown()
  })

  it('a wrong password is not retried in a loop; saving the right one connects', async () => {
    const h = await harness({ password: 'right' }, { password: 'wrong' })
    await expect(h.svc.connect()).rejects.toThrow()
    const accepted = server?.accepted ?? 0
    await new Promise((r) => setTimeout(r, 150))
    expect(server?.accepted).toBe(accepted)
    await h.svc.setPassword('right')
    await until(() => h.svc.state().conn === 'connected')
    h.svc.shutdown()
  })

  it('reconnects by itself when OBS quits and comes back', async () => {
    const h = await harness({}, { overNetwork: false })
    await h.svc.connect()
    h.fake.quit()
    await until(() => h.svc.state().conn !== 'connected')
    expect(h.svc.state().problem?.code).toMatch(/closed|not-running/)
    h.fake.running = true
    await until(() => h.svc.state().conn === 'connected')
    h.svc.shutdown()
  })

  it('reconnects over the network too', async () => {
    const h = await harness()
    await h.svc.connect()
    const port = server?.port as number
    await server?.close()
    await until(() => h.svc.state().conn !== 'connected')
    server = await startObsServer(h.fake, port)
    await until(() => h.svc.state().conn === 'connected', 4000)
    h.svc.shutdown()
  })

  it('a "Kick" in OBS (4011 SessionInvalidated) is not reconnected automatically', async () => {
    const h = await harness({}, { overNetwork: false })
    await h.svc.connect()
    h.fake.kickAll()
    await until(() => h.svc.state().conn !== 'connected')
    expect(h.svc.state().problem?.code).toBe('kicked')
    await new Promise((r) => setTimeout(r, 150))
    expect(h.svc.state().conn).toBe('error')
    expect(h.fake.connections).toBe(0)
    await h.svc.connect()
    expect(h.svc.state().conn).toBe('connected')
    h.svc.shutdown()
  })

  it('Disconnect stops reconnecting', async () => {
    const h = await harness({}, { overNetwork: false })
    await h.svc.connect()
    const s = h.svc.disconnect()
    expect(s.conn).toBe('off')
    expect(s.file.autoConnect).toBe(false)
    await new Promise((r) => setTimeout(r, 100))
    expect(h.svc.state().conn).toBe('off')
  })
})

describe('what OBS reports', () => {
  it("scenes in the order of OBS's Scenes dock (GetSceneList lists them bottom-up, sceneIndex 0 = bottom)", async () => {
    const h = await harness({ scenes: ['Top', 'Middle', 'Bottom'] }, { overNetwork: false })
    const s = await h.svc.connect()
    expect(s.scenes).toEqual(['Top', 'Middle', 'Bottom'])
    h.svc.shutdown()
  })

  it('the replay buffer length is read from the replay_buffer output, whatever OBS calls it, once it has started', async () => {
    const h = await harness({ replayOutputName: 'Tekrar Oynatma Arabelleği', replaySeconds: 45 }, { overNetwork: false })
    expect((await h.svc.connect()).replaySeconds).toBeNull()
    h.fake.setReplay(true)
    await until(() => h.svc.state().replaySeconds === 45)
    expect(h.fake.requests).toContain('GetOutputList')
    h.svc.shutdown()

    const off = await harness({ replayAvailable: false }, { overNetwork: false })
    const s = await off.svc.connect()
    expect(s.replayBuffer).toBeNull()
    expect(s.replaySeconds).toBeNull()
    off.svc.shutdown()
  })

  it('a paused recording still counts as recording (its event says outputActive: false)', async () => {
    const h = await harness({}, { overNetwork: false })
    await h.svc.connect()
    h.fake.startRecording()
    await until(() => h.svc.state().recording)
    h.fake.pauseRecording()
    await new Promise((r) => setTimeout(r, 30))
    expect(h.svc.state().recording).toBe(true)
    h.fake.stopRecording()
    await until(() => !h.svc.state().recording)
    h.svc.shutdown()
  })

  // bridge: begin
  it('streaming and recording for the Vex link: read at connect, followed by events, false while not connected', async () => {
    const h = await harness({}, { overNetwork: false })
    expect(h.svc.outputsNow()).toEqual({ recording: false, streaming: false })
    h.fake.streaming = true
    await h.svc.connect()
    expect(h.svc.outputsNow()).toEqual({ recording: false, streaming: true })
    h.fake.setStreaming(false)
    await until(() => !h.svc.outputsNow().streaming)
    h.fake.setStreaming(true)
    h.fake.startRecording()
    await until(() => h.svc.outputsNow().streaming && h.svc.outputsNow().recording)
    h.svc.disconnect()
    expect(h.svc.outputsNow()).toEqual({ recording: false, streaming: false })
    h.svc.shutdown()
  })
  // bridge: end

  it("the replay buffer requests' documented failures are put in words (604 not available, 501 not running)", () => {
    const where = { host: 'localhost', port: 4455 }
    expect(obsErrorWords(new ObsRequestError('SaveReplayBuffer', STATUS.InvalidResourceState, 'Replay buffer is not available.'), where)).toContain('switched off')
    expect(obsErrorWords(new ObsRequestError('SaveReplayBuffer', STATUS.OutputNotRunning, ''), where)).toContain('not running')
    expect(obsErrorWords(new ObsRequestError('StartRecord', STATUS.OutputRunning, ''), where)).toContain('StartRecord')
  })
})

// ---- per-game actions -----------------------------------------------------------------------------

describe('a game profile step', () => {
  const rec: ProfileObs = { start: 'record', scene: 'Game' }

  it('starts recording and switches the scene, then stops and switches back', async () => {
    const h = await harness({ scenes: ['Desktop', 'Game'], currentScene: 'Desktop' }, { overNetwork: false })
    await h.svc.connect()
    const plan = await h.svc.profilePlan(rec)
    expect(plan.already).toBe(false)
    const token = await h.svc.profileApply(rec)
    expect(token).toEqual({ startedRecord: true, startedReplay: false, prevScene: 'Desktop', setScene: 'Game' })
    expect(h.fake.recording).toBe(true)
    expect(h.fake.currentScene).toBe('Game')
    expect(await h.svc.profileUndo(token)).toBeNull()
    expect(h.fake.recording).toBe(false)
    expect(h.fake.currentScene).toBe('Desktop')
    h.svc.shutdown()
  })

  it('leaves a recording the person started alone', async () => {
    const h = await harness({}, { overNetwork: false })
    h.fake.recording = true
    await h.svc.connect()
    const token = await h.svc.profileApply({ start: 'record', scene: null })
    expect(token.startedRecord).toBe(false)
    await h.svc.profileUndo(token)
    expect(h.fake.recording).toBe(true)
    expect(h.fake.requests).not.toContain('StartRecord')
    expect(h.fake.requests).not.toContain('StopRecord')
    h.svc.shutdown()
  })

  it('starts the replay buffer only when it is off, and stops only that', async () => {
    const h = await harness({}, { overNetwork: false })
    await h.svc.connect()
    const token = await h.svc.profileApply({ start: 'replay', scene: null })
    expect(token.startedReplay).toBe(true)
    expect(h.fake.replayActive).toBe(true)
    await h.svc.profileUndo(token)
    expect(h.fake.replayActive).toBe(false)
    expect(h.fake.requests.filter((r) => r === 'StopRecord')).toEqual([])
    h.svc.shutdown()
  })

  it('a scene the person changed during the game is left as it is (with a note)', async () => {
    const h = await harness({ scenes: ['Desktop', 'Game', 'BRB'], currentScene: 'Desktop' }, { overNetwork: false })
    await h.svc.connect()
    const token = await h.svc.profileApply(rec)
    h.fake.setScene('BRB')
    await until(() => h.svc.state().currentScene === 'BRB')
    const note = await h.svc.profileUndo(token)
    expect(note).toContain('changed in OBS')
    expect(h.fake.currentScene).toBe('BRB')
    h.svc.shutdown()
  })

  it('a recording the person already stopped is not an error', async () => {
    const h = await harness({}, { overNetwork: false })
    await h.svc.connect()
    const token = await h.svc.profileApply({ start: 'record', scene: null })
    h.fake.stopRecording()
    expect(await h.svc.profileUndo(token)).toContain('already been stopped')
    h.svc.shutdown()
  })

  it('OBS closed before the game ended: nothing left to stop, said in a note', async () => {
    const h = await harness({}, { overNetwork: false })
    await h.svc.connect()
    const token = await h.svc.profileApply({ start: 'record', scene: null })
    h.fake.quit()
    await until(() => h.svc.state().conn !== 'connected')
    expect(await h.svc.profileUndo(token)).toContain('OBS was closed')
    h.svc.shutdown()
  })

  it('a scene that no longer exists, or a replay buffer switched off in OBS, is a failure with the reason', async () => {
    const h = await harness({ replayAvailable: false }, { overNetwork: false })
    await h.svc.connect()
    await expect(h.svc.profilePlan({ start: 'none', scene: 'Gone' })).rejects.toThrow('no scene called “Gone”')
    await expect(h.svc.profilePlan({ start: 'replay', scene: null })).rejects.toThrow('replay buffer is switched off')
    h.svc.shutdown()
  })

  it('is part of the existing game profile (last step, put back first)', async () => {
    const p = profileSettingsSchema.parse({ ...emptyProfile(), obs: rec })
    expect(chosenKinds(p)).toEqual(['obs'])
    expect(wantedCode('obs', p)).toBe('obs record on, scene Game')
    // A file from before the OBS step has no "obs" key and is still read.
    expect(chosenKinds(profileSettingsSchema.parse(emptyProfile()))).toEqual([])
    const h = await harness({ scenes: ['Desktop', 'Game'] }, { overNetwork: false })
    await h.svc.connect()
    const backend = createProfileBackend({ resolution: {} as never, color: {} as never, mic: {} as never, boost: {} as never, output: {} as never, voice: {} as never, mixer: {} as never, obs: h.svc })
    const game = { id: 'cs2', name: 'CS2' }
    const plan = await backend.plan('obs', p, game)
    expect(plan).toMatchObject({ already: false, before: 'obs record off, scene Desktop', after: 'obs record on, scene Game' })
    const token = await backend.apply('obs', p, game, () => undefined)
    expect(h.fake.recording).toBe(true)
    await backend.undo('obs', token, true)
    expect(h.fake.recording).toBe(false)
    expect(h.fake.currentScene).toBe('Desktop')
    h.svc.shutdown()
  })
})

// ---- clips and the recap ----------------------------------------------------------------------

function session(gameId: string): SessionRecord {
  return {
    id: 's-1',
    gameId,
    gameName: 'CS2',
    exe: 'cs2.exe',
    startedAt: '2026-12-01T18:00:00.000Z',
    endedAt: '2026-12-01T18:30:00.000Z',
    durationMs: 1_800_000,
    applied: emptyApplied(),
    restore: 'clean',
    endReason: 'game-exited',
    problems: [],
    notes: [],
    clockWarning: false,
    summary: null
  }
}

describe('clips', () => {
  it('a clip saved by the hotkey goes to the running game and into its recap', async () => {
    const h = await harness({ folder: 'D:\\Clips' })
    await h.svc.connect()
    h.svc.setHotkey('Ctrl+Alt+C')
    expect(h.registered.has('Ctrl+Alt+C')).toBe(true)
    h.svc.gameStarted('cs2')
    h.fake.setReplay(true)
    await until(() => h.svc.state().replayBuffer === true)
    h.registered.get('Ctrl+Alt+C')?.()
    await until(() => h.svc.state().lastClip !== null)
    await h.svc.saveClip()
    await until(() => h.svc.state().lastClip === 'D:\\Clips\\Replay 2.mkv')
    const obs = h.svc.take('cs2')
    expect(obs?.clips).toEqual(['D:\\Clips\\Replay 1.mkv', 'D:\\Clips\\Replay 2.mkv'])
    const recap = buildRecap(session('cs2'), [], null, undefined, obs)
    expect(recap.obs?.clipCount).toBe(2)
    expect(h.errors).toEqual([])
    h.svc.shutdown()
  })

  it('the hotkey with the replay buffer stopped says so (a toast)', async () => {
    const h = await harness({}, { overNetwork: false })
    await h.svc.connect()
    h.svc.setHotkey('Ctrl+Alt+C')
    h.svc.pressed()
    await until(() => h.errors.length > 0)
    expect(h.errors[0]).toContain('replay buffer is not running')
    await expect(h.svc.saveClip()).rejects.toThrow('replay buffer is not running')
    h.svc.shutdown()
  })

  it('a key another Vizor action holds is refused', async () => {
    const h = await harness({}, { overNetwork: false })
    expect(() => h.svc.setHotkey('Ctrl+Shift+O')).toThrow('overlay hotkey')
  })

  it('no recap part when OBS was never connected and no clip was saved', () => {
    const t = new ObsSessionTracker()
    t.start('cs2', false)
    expect(t.take('cs2')).toBeNull()
  })
})

// ---- frames ---------------------------------------------------------------------------------------

describe('skipped frames', () => {
  it('rising skipped counters make the recap line; none rising, no line', () => {
    const c = new FrameCounter()
    const s = (ot: number, os: number, rt: number, rs: number) => ({ activeFps: 60, outputTotalFrames: ot, outputSkippedFrames: os, renderTotalFrames: rt, renderSkippedFrames: rs })
    c.add(s(1000, 10, 1000, 0))
    c.add(s(2000, 60, 2000, 0))
    expect(obsLagLines({ clips: [], clipCount: 0, outputTotal: c.outputTotal, outputSkipped: c.outputSkipped, renderTotal: c.renderTotal, renderSkipped: c.renderSkipped })).toEqual([{ kind: 'encode', percent: 5 }])
    expect(obsLagLines({ clips: [], clipCount: 0, outputTotal: 1000, outputSkipped: 0, renderTotal: 1000, renderSkipped: 0 })).toEqual([])
    // OBS restarted: the counters went down; that is not a negative rise.
    c.add(s(100, 0, 100, 0))
    expect(c.outputSkipped).toBe(50)
    expect(recentDrops([s(0, 0, 0, 0)])).toEqual({ encode: null, render: null })
  })

  it('the service polls GetStats while a game runs, feeds the recap and the overlay', async () => {
    const h = await harness({ encodeLag: 0.1 }, { overNetwork: false })
    h.svc.update({ overlay: true })
    await h.svc.connect()
    h.svc.gameStarted('cs2')
    h.fake.startRecording()
    await until(() => h.overlay.some((o) => o !== null && o.recording && (o.encodeDropPercent ?? 0) > 0))
    const obs = h.svc.take('cs2')
    const lines = obsLagLines(obs ?? { clips: [], clipCount: 0, outputTotal: 0, outputSkipped: 0, renderTotal: 0, renderSkipped: 0 })
    expect(lines[0]?.kind).toBe('encode')
    expect(Math.round(lines[0]?.percent ?? 0)).toBe(10)
    h.svc.update({ overlay: false })
    expect(h.svc.overlayPayload()).toBeNull()
    h.svc.shutdown()
  })
})

// ---- the password ----------------------------------------------------------------------------------

describe('the password', () => {
  const fakeDpapi = {
    isEncryptionAvailable: () => true,
    encryptString: (s: string) => Buffer.from(`enc:${Buffer.from(s).toString('base64')}`),
    decryptString: (b: Buffer) => {
      const text = b.toString()
      if (!text.startsWith('enc:')) throw new Error('not ours')
      return Buffer.from(text.slice(4), 'base64').toString()
    }
  }

  it('is stored encrypted, read back, removed', () => {
    const file = path.join(dir, 'obs-password.bin')
    const store = dpapiSecretStore(file, fakeDpapi)
    store.write('hunter2')
    expect(fs.readFileSync(file, 'utf8')).not.toContain('hunter2')
    expect(store.read()).toBe('hunter2')
    store.write(null)
    expect(store.has()).toBe(false)
  })

  it('one that cannot be decrypted is a clear error', async () => {
    const file = path.join(dir, 'obs-password.bin')
    fs.writeFileSync(file, 'garbage')
    const h = await harness({ password: 'x' }, { overNetwork: false, secrets: dpapiSecretStore(file, fakeDpapi) })
    await expect(h.svc.connect()).rejects.toThrow('cannot be read on this Windows account')
    h.svc.shutdown()
  })

  it('no encryption on this account: nothing is saved', async () => {
    const file = path.join(dir, 'obs-password.bin')
    const h = await harness({}, { overNetwork: false, secrets: dpapiSecretStore(file, { ...fakeDpapi, isEncryptionAvailable: () => false }) })
    await expect(h.svc.setPassword('x')).rejects.toThrow('cannot encrypt')
    expect(fs.existsSync(file)).toBe(false)
  })

  it('is never part of a settings backup; obs.json is, and holds nothing secret', async () => {
    expect(NEVER_INCLUDED).toContainEqual({ what: 'obs-password.bin', reason: 'token' })
    expect(FILE_RULES['obs.json']).toMatchObject({ kind: 'area', areas: ['settings'] })
    const h = await harness({}, { overNetwork: false })
    h.svc.setHotkey('Ctrl+Alt+C')
    expect(looksLikeSecret(JSON.parse(fs.readFileSync(path.join(dir, 'obs.json'), 'utf8')))).toBeNull()
  })
})
