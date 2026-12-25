import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanEngineTemp, engineEnv } from '../src/main/engine-temp'

describe('engine temp folder', () => {
  let dir: string
  beforeEach(() => {
    dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'vz-engtemp-')), 'engines')
  })
  afterEach(() => fs.rmSync(path.dirname(dir), { recursive: true, force: true }))

  it('creates the folder, points both variables at it and keeps OpenBLAS to one thread', () => {
    expect(engineEnv(dir)).toEqual({ TEMP: dir, TMP: dir, OPENBLAS_NUM_THREADS: '1' })
    expect(fs.existsSync(dir)).toBe(true)
  })

  it('removes what ended engines left, also a half finished removal (no python dll), and does nothing without the folder', async () => {
    await cleanEngineTemp(() => undefined, dir)
    for (const d of ['_MEI1', '_MEI2']) {
      fs.mkdirSync(path.join(dir, d, 'numpy'), { recursive: true })
      fs.writeFileSync(path.join(dir, d, 'numpy', 'a.pyd'), 'x')
      if (d === '_MEI1') fs.writeFileSync(path.join(dir, d, 'python314.dll'), 'x')
    }
    fs.writeFileSync(path.join(dir, 'stray.txt'), 'x') // a plain file must not stop the rest
    const log: string[] = []
    await cleanEngineTemp((l) => log.push(l), dir)
    expect(fs.readdirSync(dir)).toEqual([])
    expect(log).toEqual([])
  })

  it.runIf(process.platform === 'win32')('leaves the folder of a running engine whole', async () => {
    const live = path.join(dir, '_MEI3')
    fs.mkdirSync(live, { recursive: true })
    fs.writeFileSync(path.join(live, 'a.py'), 'x')
    const exe = path.join(live, 'python314.dll') // a running program stands in for the loaded dll
    fs.copyFileSync(path.join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'PING.EXE'), exe)
    const child = spawn(exe, ['-n', '30', '127.0.0.1'], { stdio: 'ignore', windowsHide: true })
    await new Promise((res, rej) => child.once('spawn', () => res(null)).once('error', rej))
    const log: string[] = []
    await cleanEngineTemp((l) => log.push(l), dir)
    const left = fs.readdirSync(live).sort()
    const ended = new Promise((res) => child.once('exit', res))
    child.kill()
    await ended
    expect(left).toEqual(['a.py', 'python314.dll'])
    expect(log).toHaveLength(1)
  })
})
