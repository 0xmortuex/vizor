/**
 * wifiscan: Windows' WLAN API (wlanapi.dll) through koffi, for one setting only: background scanning
 * (wlan_intf_opcode_background_scan_enabled) on the connected Wi-Fi interfaces.
 *
 * Microsoft documents that background scan "is disabled if at least one client disables it" and that it turns
 * itself back on when the interface disconnects. The setting belongs to this app's WLAN client handle, so the
 * handle stays open while scanning is paused; close() ends it. No administrator rights are documented for it.
 * Loaded lazily so tests and non-Windows tooling never touch it.
 */
import koffi from 'koffi'

/** A Windows error code from the WLAN API (the driver or the WLAN service refused). */
export class WlanError extends Error {
  override name = 'WlanError'
  constructor(
    readonly call: string,
    readonly code: number
  ) {
    super(`${call} failed (Windows error ${code})`)
  }
}

export interface WlanBackend {
  /** The Wi-Fi interfaces connected to a network now, as GUID hex. */
  connected(): string[]
  /** Is background scanning on for this interface? */
  scanOn(guid: string): boolean
  /** Raises WlanError when Windows or the driver refuses. */
  setScan(guid: string, on: boolean): void
  /** Ends this app's WLAN client: Windows drops what it asked for. */
  close(): void
}

const CLIENT_VERSION = 2
const OPCODE_BACKGROUND_SCAN = 2
const STATE_CONNECTED = 1
/** WLAN_INTERFACE_INFO: GUID (16) + WCHAR[256] description (512) + WLAN_INTERFACE_STATE (4). */
const INFO_SIZE = 16 + 512 + 4
/** WLAN_INTERFACE_INFO_LIST: dwNumberOfItems, dwIndex, then the array. */
const LIST_HEADER = 8

interface Bindings {
  WlanOpenHandle: (ver: number, reserved: null, negotiated: number[], handle: unknown[]) => number
  WlanCloseHandle: (h: unknown, reserved: null) => number
  WlanEnumInterfaces: (h: unknown, reserved: null, list: unknown[]) => number
  WlanQueryInterface: (h: unknown, guid: Buffer, op: number, reserved: null, size: number[], data: unknown[], type: null) => number
  WlanSetInterface: (h: unknown, guid: Buffer, op: number, size: number, data: Buffer, reserved: null) => number
  WlanFreeMemory: (p: unknown) => void
}

let bindings: Bindings | null = null
function load(): Bindings {
  if (bindings) return bindings
  const lib = koffi.load('wlanapi.dll')
  bindings = {
    WlanOpenHandle: lib.func('uint32_t __stdcall WlanOpenHandle(uint32_t ver, void *reserved, _Out_ uint32_t *negotiated, _Out_ void **handle)'),
    WlanCloseHandle: lib.func('uint32_t __stdcall WlanCloseHandle(void *h, void *reserved)'),
    WlanEnumInterfaces: lib.func('uint32_t __stdcall WlanEnumInterfaces(void *h, void *reserved, _Out_ void **list)'),
    WlanQueryInterface: lib.func('uint32_t __stdcall WlanQueryInterface(void *h, const uint8_t *guid, int op, void *reserved, _Out_ uint32_t *size, _Out_ void **data, void *type)'),
    WlanSetInterface: lib.func('uint32_t __stdcall WlanSetInterface(void *h, const uint8_t *guid, int op, uint32_t size, const uint8_t *data, void *reserved)'),
    WlanFreeMemory: lib.func('void __stdcall WlanFreeMemory(void *p)')
  } as Bindings
  return bindings
}

const guidBytes = (guid: string): Buffer => Buffer.from(guid, 'hex')

export class RealWlan implements WlanBackend {
  private handle: unknown = null

  private open(): unknown {
    if (this.handle !== null) return this.handle
    const b = load()
    const out: unknown[] = [null]
    const r = b.WlanOpenHandle(CLIENT_VERSION, null, [0], out)
    if (r !== 0) throw new WlanError('WlanOpenHandle', r)
    this.handle = out[0]
    return this.handle
  }

  connected(): string[] {
    const b = load()
    const out: unknown[] = [null]
    const r = b.WlanEnumInterfaces(this.open(), null, out)
    if (r !== 0) throw new WlanError('WlanEnumInterfaces', r)
    const list = out[0]
    try {
      const count = koffi.decode(list, 0, 'uint32_t') as number
      const guids: string[] = []
      for (let i = 0; i < count; i++) {
        const at = LIST_HEADER + i * INFO_SIZE
        const state = koffi.decode(list, at + 16 + 512, 'uint32_t') as number
        if (state !== STATE_CONNECTED) continue
        const bytes = koffi.decode(list, at, koffi.array('uint8_t', 16)) as ArrayLike<number>
        guids.push(Buffer.from(Uint8Array.from(bytes)).toString('hex'))
      }
      return guids
    } finally {
      b.WlanFreeMemory(list)
    }
  }

  scanOn(guid: string): boolean {
    const b = load()
    const size = [0]
    const out: unknown[] = [null]
    const r = b.WlanQueryInterface(this.open(), guidBytes(guid), OPCODE_BACKGROUND_SCAN, null, size, out, null)
    if (r !== 0) throw new WlanError('WlanQueryInterface', r)
    try {
      return (koffi.decode(out[0], 0, 'uint32_t') as number) !== 0
    } finally {
      b.WlanFreeMemory(out[0])
    }
  }

  setScan(guid: string, on: boolean): void {
    const data = Buffer.alloc(4)
    data.writeUInt32LE(on ? 1 : 0)
    const r = load().WlanSetInterface(this.open(), guidBytes(guid), OPCODE_BACKGROUND_SCAN, 4, data, null)
    if (r !== 0) throw new WlanError('WlanSetInterface', r)
  }

  close(): void {
    if (this.handle === null) return
    const r = load().WlanCloseHandle(this.handle, null)
    this.handle = null
    if (r !== 0) throw new WlanError('WlanCloseHandle', r)
  }
}

/** Tests and safe mode: one connected interface held in memory; the real setting is never touched. */
export class MemoryWlan implements WlanBackend {
  readonly scan = new Map<string, boolean>()
  /** A Windows error code setScan(false) answers with, as a refusing driver would. */
  refuse: number | null = null
  /** A Windows error code setScan(true) answers with. */
  refuseOn: number | null = null
  /** Accept the call but leave scanning on, as a driver that ignores it would. */
  ignore = false
  closed = 0
  constructor(public guids: string[] = ['0123456789abcdef0123456789abcdef']) {
    for (const g of guids) this.scan.set(g, true)
  }
  connected(): string[] {
    return [...this.guids]
  }
  scanOn(guid: string): boolean {
    const on = this.scan.get(guid)
    if (on === undefined) throw new WlanError('WlanQueryInterface', 87)
    return on
  }
  setScan(guid: string, on: boolean): void {
    if (!on && this.refuse !== null) throw new WlanError('WlanSetInterface', this.refuse)
    if (on && this.refuseOn !== null) throw new WlanError('WlanSetInterface', this.refuseOn)
    if (!this.scan.has(guid)) throw new WlanError('WlanSetInterface', 87)
    if (!on && this.ignore) return
    this.scan.set(guid, on)
  }
  close(): void {
    this.closed++
    // Windows drops this client's request when its handle closes.
    for (const g of this.scan.keys()) this.scan.set(g, true)
  }
}
