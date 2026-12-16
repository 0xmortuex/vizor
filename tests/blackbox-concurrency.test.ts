/**
 * Append atomicity: two real Node processes append 2,000 lines each to the same day file through the
 * EXPORTED library (so this also proves scripts/export-pcbb.mjs produces a working pcbb.cjs).
 */
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

let work: string
let bundle: string
const root = path.resolve(__dirname, '..')

beforeAll(() => {
  work = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-pcbb-conc-'))
  const out = path.join(work, 'export')
  execFileSync(process.execPath, [path.join(root, 'scripts', 'export-pcbb.mjs'), out], { stdio: 'pipe' })
  bundle = path.join(out, 'pcbb.cjs')
}, 60_000)

afterAll(() => {
  fs.rmSync(work, { recursive: true, force: true })
})

function runWorker(dir: string, count: number, tag: string): Promise<{ code: number | null; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(root, 'tests', 'fixtures', 'pcbb-worker.mjs'), bundle, dir, String(count), tag], { stdio: ['ignore', 'ignore', 'pipe'] })
    let stderr = ''
    child.stderr.on('data', (d: Buffer) => (stderr += d.toString()))
    child.on('error', reject)
    child.on('exit', (code) => resolve({ code, stderr }))
  })
}

// 2,000 each still interleaves the two writers thousands of times; 5,000 (five syscalls a line) ran past
// two minutes under full-suite load.
const PER = 2000

describe('PC Black Box: concurrent appenders', () => {
  it('two processes appending 2,000 lines each leave no torn or merged line and an exact count', async () => {
    const dir = path.join(work, 'events')
    const [a, b] = await Promise.all([runWorker(dir, PER, 'A'), runWorker(dir, PER, 'B')])
    expect(a).toEqual({ code: 0, stderr: '' })
    expect(b).toEqual({ code: 0, stderr: '' })

    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.ndjson'))
    // One file, or two when the run straddles UTC midnight.
    const lines: string[] = []
    for (const f of files) {
      const text = fs.readFileSync(path.join(dir, f), 'utf8')
      expect(text.endsWith('\n')).toBe(true)
      lines.push(...text.split('\n').slice(0, -1))
    }
    expect(lines.length).toBe(2 * PER)
    const seen = { A: new Set<number>(), B: new Set<number>() }
    const ids = new Set<string>()
    for (const line of lines) {
      expect(Buffer.byteLength(line)).toBeLessThan(4096)
      const e = JSON.parse(line) as { id: string; data: { text: string } }
      ids.add(e.id)
      const [tag, n] = e.data.text.split(':') as ['A' | 'B', string]
      expect(seen[tag].has(Number(n))).toBe(false)
      seen[tag].add(Number(n))
    }
    expect(seen.A.size).toBe(PER)
    expect(seen.B.size).toBe(PER)
    expect(ids.size).toBe(2 * PER)
  }, 120_000)
})
