/**
 * Is a key held down right now? GetAsyncKeyState through koffi, read only. Used while the
 * soundboard overlay is shown, to hide it the moment the hotkey is let go (Electron's global
 * shortcuts only report presses, never releases).
 */
import koffi from 'koffi'

type GetAsyncKeyState = (vk: number) => number
let fn: GetAsyncKeyState | null = null

function load(): GetAsyncKeyState {
  if (process.platform !== 'win32') throw new Error('Key states can only be read on Windows')
  if (!fn) fn = koffi.load('user32.dll').func('int16_t __stdcall GetAsyncKeyState(int vKey)') as GetAsyncKeyState
  return fn
}

/** True while the key with this virtual-key code is down (the high bit of GetAsyncKeyState). */
export function isKeyDown(vk: number): boolean {
  return (load()(vk) & 0x8000) !== 0
}
