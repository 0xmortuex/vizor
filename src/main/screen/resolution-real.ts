/**
 * The real resolution backend: EnumDisplaySettingsW / ChangeDisplaySettingsExW (user32) and NVAPI custom
 * resolutions (nvapi64.dll), through koffi, on the primary display only. Ported from Vizor (gama.py). Loaded lazily
 * so tests never touch it.
 */
import koffi, { type TypeObject } from 'koffi'
import type { CustomTiming, ScreenMode, Size } from '../../shared/screen'
import type { ResolutionBackend } from './resolution'
import { NvCustomError } from './nv-error'
import { t } from '../i18n'

const ENUM_CURRENT_SETTINGS = 0xffffffff
const DM_PELSWIDTH = 0x00080000
const DM_PELSHEIGHT = 0x00100000
const DM_DISPLAYFREQUENCY = 0x00400000
const DM_DISPLAYFIXEDOUTPUT = 0x20000000
const DMDFO_STRETCH = 1
const CDS_UPDATEREGISTRY = 0x00000001
const DISP_CHANGE_SUCCESSFUL = 0
const DISPLAY_DEVICE_PRIMARY_DEVICE = 0x4

// DEVMODEW is 220 bytes; only these fields are used (byte offsets).
const DEVMODE_SIZE = 220
const OFF_SIZE = 68
const OFF_FIELDS = 72
const OFF_FIXED_OUTPUT = 88
const OFF_WIDTH = 172
const OFF_HEIGHT = 176
const OFF_FREQ = 184

// NVAPI function ids (nvapi_QueryInterface), as Vizor uses them.
const NV_INITIALIZE = 0x0150e828
const NV_GET_DISPLAY_ID_BY_NAME = 0xae457190
const NV_GET_TIMING = 0x175167e9
const NV_TRY_CUSTOM_DISPLAY = 0x1f7db630
const NV_SAVE_CUSTOM_DISPLAY = 0x49882876
// NV_TIMING_OVERRIDE (nvapi.h): CURRENT 0, AUTO 1, EDID 2, DMT 3, DMT_RB 4, CVT 5, CVT_RB 6, GTF 7.
const NV_TIMING_OVERRIDE_AUTO = 1
const NV_TIMING_OVERRIDE_CVT_RB = 6

interface User32 {
  enumSettings: (device: null, mode: number, devmode: Uint8Array) => number
  changeSettings: (device: null, devmode: Uint8Array, hwnd: null, flags: number, param: null) => number
  enumDevices: (device: null, index: number, dd: Record<string, unknown>, flags: number) => number
}

let user32: User32 | null = null
let DISPLAY_DEVICEW: TypeObject | null = null

function loadUser32(): User32 {
  if (user32) return user32
  DISPLAY_DEVICEW = koffi.struct('VIZ_DISPLAY_DEVICEW', {
    cb: 'uint32_t',
    DeviceName: koffi.array('char16_t', 32, 'String'),
    DeviceString: koffi.array('char16_t', 128, 'String'),
    StateFlags: 'uint32_t',
    DeviceID: koffi.array('char16_t', 128, 'String'),
    DeviceKey: koffi.array('char16_t', 128, 'String')
  })
  const lib = koffi.load('user32.dll')
  user32 = {
    enumSettings: lib.func('int __stdcall EnumDisplaySettingsW(const uint16_t *device, uint32_t mode, _Inout_ uint8_t *devmode)'),
    changeSettings: lib.func('int32_t __stdcall ChangeDisplaySettingsExW(const uint16_t *device, uint8_t *devmode, void *hwnd, uint32_t flags, void *param)'),
    enumDevices: lib.func('int __stdcall EnumDisplayDevicesW(const uint16_t *device, uint32_t index, _Inout_ VIZ_DISPLAY_DEVICEW *dd, uint32_t flags)')
  } as User32
  return user32
}

function emptyDevMode(): Uint8Array {
  const b = new Uint8Array(DEVMODE_SIZE)
  new DataView(b.buffer).setUint16(OFF_SIZE, DEVMODE_SIZE, true)
  return b
}

function toMode(b: Uint8Array): ScreenMode {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  return { width: v.getUint32(OFF_WIDTH, true), height: v.getUint32(OFF_HEIGHT, true), refreshHz: v.getUint32(OFF_FREQ, true) }
}

/** "\\.\DISPLAY1" of the primary display. */
function primaryDeviceName(u: User32): string | null {
  const ctype = DISPLAY_DEVICEW as TypeObject
  for (let i = 0; i < 32; i++) {
    const dd: Record<string, unknown> = { cb: koffi.sizeof(ctype), DeviceName: '', DeviceString: '', StateFlags: 0, DeviceID: '', DeviceKey: '' }
    if (!u.enumDevices(null, i, dd, 0)) break
    if (((dd['StateFlags'] as number) & DISPLAY_DEVICE_PRIMARY_DEVICE) !== 0) return dd['DeviceName'] as string
  }
  return null
}

// ---- NVAPI ------------------------------------------------------------------------------------------------------

interface Nv {
  fn: (id: number, proto: TypeObject, ...args: unknown[]) => number
  TIMING_INPUT: TypeObject
  TIMING: TypeObject
  CUSTOM_DISPLAY: TypeObject
  protos: { getId: TypeObject; getTiming: TypeObject; tryCustom: TypeObject; save: TypeObject }
}

let nv: Nv | null | undefined

function loadNv(): Nv | null {
  if (nv !== undefined) return nv
  try {
    const lib = koffi.load('nvapi64.dll')
    const qi = lib.func('void *nvapi_QueryInterface(uint32_t id)') as (id: number) => unknown
    const TIMINGEXT = koffi.struct('VIZ_NV_TIMINGEXT', { flag: 'uint32_t', rr: 'uint16_t', rrx1k: 'uint32_t', aspect: 'uint32_t', rep: 'uint16_t', status: 'uint32_t', name: koffi.array('char', 40) })
    const TIMING = koffi.struct('VIZ_NV_TIMING', {
      HVisible: 'uint16_t', HBorder: 'uint16_t', HFrontPorch: 'uint16_t', HSyncWidth: 'uint16_t', HTotal: 'uint16_t', HSyncPol: 'uint8_t',
      VVisible: 'uint16_t', VBorder: 'uint16_t', VFrontPorch: 'uint16_t', VSyncWidth: 'uint16_t', VTotal: 'uint16_t', VSyncPol: 'uint8_t',
      interlaced: 'uint16_t', pclk: 'uint32_t', etc: TIMINGEXT
    })
    const TIMING_INPUT = koffi.struct('VIZ_NV_TIMING_INPUT', { version: 'uint32_t', width: 'uint32_t', height: 'uint32_t', rr: 'float', flag0: 'uint32_t', flag1: 'uint32_t', flag2: 'uint32_t', type: 'uint32_t' })
    const CUSTOM_DISPLAY = koffi.struct('VIZ_NV_CUSTOM_DISPLAY', {
      version: 'uint32_t', width: 'uint32_t', height: 'uint32_t', depth: 'uint32_t', colorFormat: 'uint32_t',
      x: 'float', y: 'float', w: 'float', h: 'float', xRatio: 'float', yRatio: 'float', timing: TIMING, hwModeSetOnly: 'uint32_t'
    })
    const fn = (id: number, proto: TypeObject, ...args: unknown[]): number => {
      const ptr = qi(id)
      if (!ptr) throw new Error(t('screen.nv.missingFunction', { id: id.toString(16) }))
      return koffi.call(ptr, proto, ...args) as number
    }
    const init = koffi.proto('int VizNvInit()')
    const protos = {
      getId: koffi.proto('int VizNvGetDisplayId(const char *name, _Out_ uint32_t *id)'),
      getTiming: koffi.proto('int VizNvGetTiming(uint32_t displayId, VIZ_NV_TIMING_INPUT *input, _Out_ VIZ_NV_TIMING *timing)'),
      tryCustom: koffi.proto('int VizNvTryCustom(uint32_t *ids, uint32_t count, VIZ_NV_CUSTOM_DISPLAY *custom)'),
      save: koffi.proto('int VizNvSaveCustom(uint32_t *ids, uint32_t count, uint32_t outputOnly, uint32_t monitorOnly)')
    }
    if (fn(NV_INITIALIZE, init) !== 0) {
      nv = null
      return nv
    }
    nv = { fn, TIMING_INPUT, TIMING, CUSTOM_DISPLAY, protos }
  } catch {
    // No NVIDIA driver on this PC: custom resolutions are simply not offered.
    nv = null
  }
  return nv
}

const version = (type: TypeObject, v: number): number => koffi.sizeof(type) | (v << 16)

/** An NV_TIMING in words for Debug: visible/total, front porch, sync width, pixel clock, rate and NVIDIA's name for it. */
function timingText(tm: Record<string, unknown>): string {
  const n = (k: string): number => Number(tm[k] ?? 0)
  const etc = (tm['etc'] ?? {}) as Record<string, unknown>
  const name = String(etc['name'] ?? '').replace(/\0.*$/s, '')
  const hz = Number(etc['rrx1k'] ?? 0) / 1000
  return `H ${n('HVisible')}/${n('HTotal')} fp ${n('HFrontPorch')} sync ${n('HSyncWidth')}, V ${n('VVisible')}/${n('VTotal')} fp ${n('VFrontPorch')} sync ${n('VSyncWidth')}, pixel clock ${(n('pclk') / 100).toFixed(2)} MHz, ${hz.toFixed(3)} Hz${name ? `, ${name}` : ''}`
}

/** The display id and the timing NVAPI works out (GetTiming only: nothing on the display changes). */
function nvTiming(n: Nv, size: Size, refreshHz: number, timing: CustomTiming, native: Size): { displayId: number; timing: Record<string, unknown> } {
  const name = primaryDeviceName(loadUser32())
  if (!name) throw new NvCustomError(t('screen.nv.noDisplay'), null, null, null)
  const id = [0]
  const r0 = n.fn(NV_GET_DISPLAY_ID_BY_NAME, n.protos.getId, name, id)
  if (r0 !== 0) throw new NvCustomError(t('screen.nv.noDisplay'), null, r0, `GetDisplayIdByDisplayName(${name})`)
  const displayId = id[0] as number
  // auto: the size asked for, the driver's own choice (Vizor's way). cvtRb: a CVT reduced-blanking signal at the
  // native size, so the monitor still gets its own size and the GPU scales the picture, like `auto` does at the
  // rates the monitor lists.
  const at = timing === 'cvtRb' ? native : size
  const type = timing === 'cvtRb' ? NV_TIMING_OVERRIDE_CVT_RB : NV_TIMING_OVERRIDE_AUTO
  const timingInput = { version: version(n.TIMING_INPUT, 1), width: at.width, height: at.height, rr: refreshHz, flag0: 0, flag1: 0, flag2: 0, type }
  const out: Record<string, unknown> = {}
  const r = n.fn(NV_GET_TIMING, n.protos.getTiming, displayId, timingInput, out)
  if (r !== 0) throw new NvCustomError(t('screen.nv.timing', { code: r }), 'timing', r, `GetTiming ${at.width}x${at.height} @ ${refreshHz} Hz, type ${type}`)
  return { displayId, timing: out }
}

export function createRealResolutionBackend(): ResolutionBackend {
  return {
    modes(): ScreenMode[] {
      const u = loadUser32()
      const out: ScreenMode[] = []
      const raw = emptyDevMode()
      for (let i = 0; i < 4000; i++) {
        raw.fill(0)
        new DataView(raw.buffer).setUint16(OFF_SIZE, DEVMODE_SIZE, true)
        if (!u.enumSettings(null, i, raw)) break
        const m = toMode(raw)
        // Win32 reports 0 and 1 for "default" rates: those are not a number of Hz.
        if (m.refreshHz >= 24 && !out.some((o) => o.width === m.width && o.height === m.height && o.refreshHz === m.refreshHz)) out.push(m)
      }
      return out
    },

    current(): ScreenMode {
      const raw = emptyDevMode()
      if (!loadUser32().enumSettings(null, ENUM_CURRENT_SETTINGS, raw)) throw new Error('EnumDisplaySettings could not read the current display mode')
      return toMode(raw)
    },

    setResolution(size: Size, refreshHz: number, stretch: boolean): void {
      const u = loadUser32()
      const raw = emptyDevMode()
      const v = new DataView(raw.buffer)
      v.setUint32(OFF_WIDTH, size.width, true)
      v.setUint32(OFF_HEIGHT, size.height, true)
      v.setUint32(OFF_FREQ, refreshHz, true)
      v.setUint32(OFF_FIXED_OUTPUT, stretch ? DMDFO_STRETCH : 0, true)
      v.setUint32(OFF_FIELDS, DM_PELSWIDTH | DM_PELSHEIGHT | DM_DISPLAYFREQUENCY | DM_DISPLAYFIXEDOUTPUT, true)
      let r = u.changeSettings(null, raw, null, CDS_UPDATEREGISTRY, null)
      if (r !== DISP_CHANGE_SUCCESSFUL && stretch) {
        // A display that cannot stretch: try again without asking for it (Vizor does the same).
        v.setUint32(OFF_FIELDS, DM_PELSWIDTH | DM_PELSHEIGHT | DM_DISPLAYFREQUENCY, true)
        r = u.changeSettings(null, raw, null, CDS_UPDATEREGISTRY, null)
      }
      if (r !== DISP_CHANGE_SUCCESSFUL) throw new Error(t('screen.res.failed', { size: `${size.width} x ${size.height}`, code: r }))
    },

    currentStretch(): boolean | null {
      const raw = emptyDevMode()
      if (!loadUser32().enumSettings(null, ENUM_CURRENT_SETTINGS, raw)) throw new Error('EnumDisplaySettings could not read the current display mode')
      const v = new DataView(raw.buffer)
      if ((v.getUint32(OFF_FIELDS, true) & DM_DISPLAYFIXEDOUTPUT) === 0) return null
      return v.getUint32(OFF_FIXED_OUTPUT, true) === DMDFO_STRETCH
    },

    nvidiaAvailable(): boolean {
      return loadNv() !== null
    },

    computeTiming(size: Size, refreshHz: number, timing: CustomTiming, native: Size): string {
      const n = loadNv()
      if (!n) throw new NvCustomError(t('screen.nv.unavailable'), null, null, null)
      return timingText(nvTiming(n, size, refreshHz, timing, native).timing)
    },

    addCustomResolution(size: Size, refreshHz: number, timing: CustomTiming, native: Size): void {
      const n = loadNv()
      if (!n) throw new NvCustomError(t('screen.nv.unavailable'), null, null, null)
      const { displayId, timing: tm } = nvTiming(n, size, refreshHz, timing, native)
      const detail = timingText(tm)
      const custom = { version: version(n.CUSTOM_DISPLAY, 1), width: size.width, height: size.height, depth: 32, colorFormat: 0, x: 0, y: 0, w: 1, h: 1, xRatio: 1, yRatio: 1, timing: tm, hwModeSetOnly: 0 }
      const ids = [displayId]
      let r = n.fn(NV_TRY_CUSTOM_DISPLAY, n.protos.tryCustom, ids, 1, custom)
      if (r !== 0) throw new NvCustomError(t('screen.nv.tryFailed', { code: r }), 'try', r, detail)
      r = n.fn(NV_SAVE_CUSTOM_DISPLAY, n.protos.save, ids, 1, 1, 1)
      if (r !== 0) throw new NvCustomError(t('screen.nv.saveFailed', { code: r }), 'save', r, detail)
    }
  }
}
