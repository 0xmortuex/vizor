/**
 * stayingame: the real Windows calls, no manual steps. Runs only when VIZOR_STAY_REAL=1 on Windows:
 * `VIZOR_STAY_REAL=1 pnpm test:real -- tests/stayingame-real.test.ts`.
 *  - the hook thread swallows a key (F24, injected; never the real Windows key) while the window in front
 *    belongs to the given process, and lets it through again once it is stopped;
 *  - the Sticky / Filter / Toggle Keys flags are read and the same value written back (nothing changes);
 *  - the mouse is confined to the monitor in front and freed again.
 */
import koffi from 'koffi'
import { describe, expect, it } from 'vitest'
import { WinKeyHook } from '../src/main/stayingame/winkey'
import { clipCursor, postQuitToThread, readAccessFlags, readClipCursor, readForegroundMonitor, writeAccessFlags } from '../src/main/native/win32'

const run = process.platform === 'win32' && process.env['VIZOR_STAY_REAL'] === '1'
const VK_F24 = 0x87

describe.skipIf(!run)('stayingame real Windows calls', () => {
  const user32 = run ? koffi.load('user32.dll') : null
  const keybd = user32?.func('void __stdcall keybd_event(uint8_t vk, uint8_t scan, uint32_t flags, uintptr_t extra)') as (vk: number, scan: number, flags: number, extra: number) => void
  const keyState = user32?.func('int16_t __stdcall GetAsyncKeyState(int vk)') as (vk: number) => number
  const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
  const pressed = async (): Promise<boolean> => {
    keybd(VK_F24, 0, 0, 0)
    await sleep(80)
    const down = (keyState(VK_F24) & 0x8000) !== 0
    keybd(VK_F24, 0, 2, 0) // KEYEVENTF_KEYUP
    await sleep(80)
    return down
  }

  it('the hook thread swallows the key only while it runs', async () => {
    const front = readForegroundMonitor()
    expect(front).not.toBeNull()
    const problems: string[] = []
    const log: string[] = []
    const hook = new WinKeyHook({ koffiPath: require.resolve('koffi'), postQuit: postQuitToThread, problem: (m) => problems.push(m), log: (l) => log.push(l), keys: [VK_F24] })
    expect(await pressed()).toBe(true)
    hook.set([front?.pid ?? 0])
    for (let i = 0; i < 50 && !log.some((l) => l.includes('hook on')); i++) await sleep(20)
    expect(await pressed()).toBe(false)
    hook.set(null)
    for (let i = 0; i < 50 && !log.some((l) => l.includes('hook off')); i++) await sleep(20)
    expect(await pressed()).toBe(true)
    expect(problems).toEqual([])
    console.log(log.join('\n'))
  }, 20000)

  it('reads the accessibility flags and writes the same value back', () => {
    const before = readAccessFlags()
    writeAccessFlags(before)
    expect(readAccessFlags()).toEqual(before)
    console.log(JSON.stringify(before))
  })

  it('confines the mouse to the monitor in front and frees it', () => {
    const front = readForegroundMonitor()
    if (!front) throw new Error('no window in front')
    const free = readClipCursor()
    try {
      clipCursor(front.monitor)
      expect(readClipCursor()).toEqual(front.monitor)
    } finally {
      clipCursor(null)
    }
    expect(readClipCursor()).toEqual(free)
    console.log(JSON.stringify({ monitor: front.monitor, free }))
  })
})
