/**
 * Reading Xbox-compatible controllers: XInputGetState from xinput1_4.dll through koffi, read only.
 * Nothing is sent to the controller and nothing is hidden from the game (XInput cannot do that).
 * xinput1_4.dll is part of Windows 8 and later. It is loaded on the first read, so a PC where the
 * controller option stays off never loads it.
 */
import koffi from 'koffi'
import type { PadRaw } from '../../shared/qp-pad'
import type { PadSource } from './pad-service'

const ERROR_SUCCESS = 0
const ERROR_DEVICE_NOT_CONNECTED = 1167

interface XState {
  dwPacketNumber: number
  Gamepad: { wButtons: number; bLeftTrigger: number; bRightTrigger: number; sThumbLX: number; sThumbLY: number; sThumbRX: number; sThumbRY: number }
}
type GetState = (user: number, out: Partial<XState>) => number

let fn: GetState | null = null

function load(): GetState {
  if (fn) return fn
  if (process.platform !== 'win32') throw new Error('Controllers can only be read on Windows')
  const gamepad = koffi.struct('VIZOR_XINPUT_GAMEPAD', {
    wButtons: 'uint16_t',
    bLeftTrigger: 'uint8_t',
    bRightTrigger: 'uint8_t',
    sThumbLX: 'int16_t',
    sThumbLY: 'int16_t',
    sThumbRX: 'int16_t',
    sThumbRY: 'int16_t'
  })
  koffi.struct('VIZOR_XINPUT_STATE', { dwPacketNumber: 'uint32_t', Gamepad: gamepad })
  fn = koffi.load('xinput1_4.dll').func('uint32_t __stdcall XInputGetState(uint32_t dwUserIndex, _Out_ VIZOR_XINPUT_STATE *pState)') as GetState
  return fn
}

export class XInputPadSource implements PadSource {
  readonly kind = 'xinput' as const

  /** The controller in this slot, or null when none is connected. Raises on any other XInput answer. */
  read(user: number): PadRaw | null {
    const out: Partial<XState> = {}
    const r = load()(user, out)
    if (r === ERROR_DEVICE_NOT_CONNECTED) return null
    if (r !== ERROR_SUCCESS || !out.Gamepad) throw new Error(`XInputGetState(${user}) answered ${r}`)
    const g = out.Gamepad
    return { packet: out.dwPacketNumber ?? 0, buttons: g.wButtons, lt: g.bLeftTrigger, rt: g.bRightTrigger, lx: g.sThumbLX, ly: g.sThumbLY, rx: g.sThumbRX, ry: g.sThumbRY }
  }
}
