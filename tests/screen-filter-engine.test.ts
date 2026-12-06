/**
 * The vizor-filter-engine.exe client: where the exe is looked for, the line parser (errors as data), and the
 * request/answer flow with a fake child over real streams (handshake, ids, an overlay event nobody asked for, the
 * engine ending, a clean quit).
 */
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { describe, expect, it } from 'vitest'
import { FilterEngineClient, locateFilterEngine, parseFilterEngineLine, type FilterEngineChild, type OverlayInfo } from '../src/main/screen/filter-engine'
import { lookValues } from '../src/shared/screen-color'

describe('finding the engine', () => {
  it('takes the setting, then the app resources, then the engine project', () => {
    const exists = (set: string[]) => (p: string) => set.includes(p)
    const base = { setting: 'D:\\x\\engine.exe', resourcesDir: 'R:\\res', distPath: 'C:\\dist\\vizor-filter-engine.exe' }
    expect(locateFilterEngine({ ...base, exists: exists(['D:\\x\\engine.exe', 'C:\\dist\\vizor-filter-engine.exe']) }).source).toBe('setting')
    expect(locateFilterEngine({ ...base, exists: exists(['R:\\res\\engine\\vizor-filter-engine.exe']) }).source).toBe('resources')
    expect(locateFilterEngine({ ...base, setting: null, exists: exists(['C:\\dist\\vizor-filter-engine.exe']) }).source).toBe('dist')
    const none = locateFilterEngine({ ...base, exists: () => false })
    expect(none.path).toBeNull()
    expect(none.tried.map((c) => c.source)).toEqual(['setting', 'resources', 'dist'])
  })
})

describe('the line parser', () => {
  it('reads the events and turns bad lines into problems', () => {
    expect(parseFilterEngineLine('{"event":"hello","id":1,"version":"1.0.0","protocol":1}')).toEqual({ ok: true, event: { event: 'hello', id: 1, version: '1.0.0', protocol: 1 } })
    const fit = parseFilterEngineLine('{"event":"fit","id":2,"small":true,"matrix":[[1,0,0],[0,1,0],[0,0,1],[0,0,0]]}')
    expect(fit.ok && fit.event.event === 'fit' && fit.event.small).toBe(true)
    expect(parseFilterEngineLine('{"event":"fit","matrix":[[1,0]]}').ok).toBe(false)
    expect(parseFilterEngineLine('not json').ok).toBe(false)
    expect(parseFilterEngineLine('{"event":"what"}').ok).toBe(false)
    expect(parseFilterEngineLine('{"event":"error","id":3,"message":"bad"}')).toEqual({ ok: true, event: { event: 'error', id: 3, message: 'bad' } })
  })
})

class FakeChild extends EventEmitter implements FilterEngineChild {
  pid = 4242
  stdin = new PassThrough()
  stdout = new PassThrough()
  stderr = new PassThrough()
  received: Record<string, unknown>[] = []
  constructor(answer: (msg: Record<string, unknown>, child: FakeChild) => void) {
    super()
    let buf = ''
    this.stdin.on('data', (c: Buffer) => {
      buf += c.toString('utf8')
      let nl = buf.indexOf('\n')
      while (nl >= 0) {
        const msg = JSON.parse(buf.slice(0, nl)) as Record<string, unknown>
        buf = buf.slice(nl + 1)
        this.received.push(msg)
        answer(msg, this)
        nl = buf.indexOf('\n')
      }
    })
  }
  say(obj: object): void {
    this.stdout.write(`${JSON.stringify(obj)}\n`)
  }
  kill(): boolean {
    this.emit('exit', null, 'SIGTERM')
    return true
  }
}

function standardAnswers(msg: Record<string, unknown>, c: FakeChild): void {
  const id = msg['id']
  switch (msg['cmd']) {
    case 'hello':
      c.say({ event: 'hello', id, version: '1.0.0', protocol: 1 })
      break
    case 'fitFast':
      c.say({ event: 'fit', id, small: true, matrix: [[1, 0, 0], [0, 1, 0], [0, 0, 1], [0, 0, 0]] })
      break
    case 'overlayStart':
      c.say({ event: 'overlay', id, running: true, error: null, stage: 'loop', frames: 0 })
      break
    case 'preview':
      c.say({ event: 'error', id, message: 'width and height must be between 8 and 1024' })
      break
    case 'quit':
      setTimeout(() => c.emit('exit', 0, null), 5)
      break
  }
}

function client(answer = standardAnswers, found = true) {
  const overlays: OverlayInfo[] = []
  const killed: number[] = []
  let child: FakeChild | null = null
  const c = new FilterEngineClient({
    locate: () => ({ path: found ? 'C:\\e.exe' : null, source: found ? 'setting' : null, tried: [{ source: 'setting', path: 'C:\\e.exe', exists: found }] }),
    log: () => undefined,
    onOverlay: (i) => overlays.push(i),
    requestTimeoutMs: 500,
    startupTimeoutMs: 500,
    spawn: () => (child = new FakeChild(answer)),
    killTree: (pid) => {
      killed.push(pid)
      child?.emit('exit', null, 'SIGKILL')
    }
  })
  return { c, overlays, killed, child: () => child as FakeChild }
}

describe('the engine client', () => {
  it('shakes hands, answers by id and passes engine errors on as errors', async () => {
    const { c, child } = client()
    const m = await c.fitFast(lookValues({ vibrance: 10 }))
    expect(m).toHaveLength(4)
    expect(c.version).toBe('1.0.0')
    expect(child().received.map((r) => r['cmd'])).toEqual(['hello', 'fitFast'])
    await expect(c.preview(lookValues({}), 'performance', 0, 4, 4, false)).rejects.toThrow(/between 8 and 1024/)
  })

  it('explains a missing exe and starts nothing', async () => {
    const { c } = client(standardAnswers, false)
    await expect(c.fitFast(lookValues({}))).rejects.toThrow(/C:\\e\.exe/)
    expect(c.running).toBe(false)
  })

  it('refuses an engine that speaks another protocol', async () => {
    const { c, killed } = client((msg, ch) => {
      if (msg['cmd'] === 'hello') ch.say({ event: 'hello', id: msg['id'], version: '9', protocol: 2 })
    })
    await expect(c.fitFast(lookValues({}))).rejects.toThrow(/protocol 2/)
    expect(killed).toEqual([4242])
  })

  it('passes on an overlay that stopped by itself, and one that died with the engine', async () => {
    const { c, overlays, child } = client()
    await c.overlayStart({ ...lookValues({ vibrance: 20 }), eye_r: 1, eye_g: 1, eye_b: 1 })
    child().say({ event: 'overlay', running: false, error: 'Desktop duplication lost', stage: 'loop', frames: 10 })
    await new Promise((r) => setTimeout(r, 10))
    expect(overlays.at(-1)).toMatchObject({ running: false, error: 'Desktop duplication lost' })
    await c.overlayStart({ ...lookValues({ vibrance: 20 }), eye_r: 1, eye_g: 1, eye_b: 1 })
    child().emit('exit', 3, null)
    expect(overlays.at(-1)).toMatchObject({ running: false })
    expect(c.error).toMatch(/exit code 3/)
  })

  it('quits cleanly, and ends only its own child when it does not quit', async () => {
    const a = client()
    await a.c.fitFast(lookValues({}))
    expect(await a.c.shutdown()).toEqual([])
    expect(a.killed).toEqual([])
    const b = client((msg, ch) => {
      if (msg['cmd'] === 'hello') ch.say({ event: 'hello', id: msg['id'], version: '1', protocol: 1 })
      if (msg['cmd'] === 'fitFast') ch.say({ event: 'fit', id: msg['id'], small: true, matrix: [[1, 0, 0], [0, 1, 0], [0, 0, 1], [0, 0, 0]] })
    })
    await b.c.fitFast(lookValues({}))
    expect(await b.c.shutdown()).toEqual([])
    expect(b.killed).toEqual([4242])
  }, 10000)
})
