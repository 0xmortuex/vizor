import { EventEmitter } from 'node:events'
import { describe, expect, it } from 'vitest'
import { NvidiaSmiStream, type StreamChild } from '../src/main/overlay/nvidia-stream'

class FakeChild extends EventEmitter implements StreamChild {
  stdout = new EventEmitter()
  stderr = new EventEmitter()
  killed = false
  kill(): boolean {
    this.killed = true
    return true
  }
  line(text: string): void {
    this.stdout.emit('data', `${text}\r\n`)
  }
}

function setup() {
  let now = 0
  const started: { args: string[]; child: FakeChild }[] = []
  const stream = new NvidiaSmiStream({
    exe: 'nvidia-smi.exe',
    now: () => now,
    firstLineMs: 50,
    spawn: (_exe, args) => {
      const child = new FakeChild()
      started.push({ args, child })
      return child
    }
  })
  return { stream, started, tick: (ms: number) => (now += ms) }
}

describe('nvidia-smi in its loop mode (light)', () => {
  it('starts ONE program and answers every read from its newest line', async () => {
    const { stream, started, tick } = setup()
    const first = stream.read(['utilization.gpu', 'temperature.gpu'])
    expect(started).toHaveLength(1)
    expect(started[0]?.args).toEqual(['--query-gpu=utilization.gpu,temperature.gpu', '--format=csv,noheader,nounits', '-lms', '1000'])
    started[0]?.child.line('40, 60')
    expect(await first).toBe('40, 60')
    tick(1000)
    started[0]?.child.line('41, 61')
    expect(await stream.read(['utilization.gpu', 'temperature.gpu'])).toBe('41, 61')
    expect(started).toHaveLength(1)
  })

  it('says so when the program stops printing, and starts a new one at the next read', async () => {
    const { stream, started, tick } = setup()
    const first = stream.read(['a'])
    started[0]?.child.line('1')
    await first
    tick(5000)
    await expect(stream.read(['a'])).rejects.toThrow(/printed nothing for 5 s/)
    expect(started[0]?.child.killed).toBe(true)
    const again = stream.read(['a'])
    expect(started).toHaveLength(2)
    started[1]?.child.line('2')
    expect(await again).toBe('2')
  })

  it('passes on an exit with what the program said', async () => {
    const { stream, started } = setup()
    const first = stream.read(['bad.field'])
    started[0]?.child.stdout.emit('data', 'Field "bad.field" is not a valid field to query.')
    started[0]?.child.emit('exit', 2)
    await expect(first).rejects.toThrow(/exit code 2.*not a valid field/)
  })

  it('times out when the first line never comes', async () => {
    const { stream } = setup()
    await expect(stream.read(['a'])).rejects.toThrow(/printed nothing in/)
  })

  it('starts again for other fields, and stop() ends the program', async () => {
    const { stream, started } = setup()
    const a = stream.read(['a'])
    started[0]?.child.line('1')
    await a
    const b = stream.read(['a', 'b'])
    expect(started[0]?.child.killed).toBe(true)
    started[1]?.child.line('1, 2')
    expect(await b).toBe('1, 2')
    stream.stop()
    expect(started[1]?.child.killed).toBe(true)
  })
})
