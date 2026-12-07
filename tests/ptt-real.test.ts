/**
 * ptt: the real Windows mute helper, read only (it lists the recording devices; it never sets a mute).
 * Runs only when VIZOR_PTT_REAL=1 on Windows: `VIZOR_PTT_REAL=1 pnpm test -- tests/ptt-real.test.ts`.
 */
import { describe, expect, it } from 'vitest'
import { PowerShellCaptureBackend } from '../src/main/ptt/endpoints'

const run = process.platform === 'win32' && process.env['VIZOR_PTT_REAL'] === '1'

describe.skipIf(!run)('ptt real mute helper (read only)', () => {
  it('starts once and lists the recording devices with their mute, quickly the second time', async () => {
    const logs: string[] = []
    const b = new PowerShellCaptureBackend((l) => logs.push(l))
    try {
      const first = await b.list()
      const t0 = Date.now()
      const second = await b.list()
      const ms = Date.now() - t0
      console.log(JSON.stringify({ first, ms, logs }, null, 2))
      expect(second.devices.map((d) => d.id)).toEqual(first.devices.map((d) => d.id))
      for (const d of first.devices) expect(typeof d.muted).toBe('boolean')
      expect(ms).toBeLessThan(1000)
    } finally {
      b.close()
    }
  }, 60000)
})
