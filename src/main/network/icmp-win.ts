/**
 * light: one ICMP echo to an IPv4 address with Windows' own ICMP API (iphlpapi IcmpSendEcho2), in-process.
 *
 * The same request ping.exe sends (32 bytes of data, the given timeout), without starting ping.exe and its
 * console host for every echo: the live ping asks once a second per target, which was the biggest share of the
 * app's own CPU use. The request is asynchronous (an event that is checked every few milliseconds), so the main
 * thread and the libuv thread pool are never blocked while an echo is out. The round-trip time comes from Windows'
 * reply, not from our timing, so the checks do not change the reading.
 *
 * Read only: nothing is changed on the PC. Loaded lazily so tests and non-Windows tooling never touch it.
 */
import koffi from 'koffi'

type Handle = number | bigint

interface Bindings {
  IcmpCreateFile: () => Handle
  IcmpCloseHandle: (h: Handle) => number
  IcmpSendEcho2: (h: Handle, ev: Handle, apc: null, ctx: null, addr: number, data: Buffer, size: number, opts: null, reply: unknown, replySize: number, timeout: number) => number
  IcmpParseReplies: (reply: unknown, replySize: number) => number
  CreateEventW: (sa: null, manual: number, initial: number, name: null) => Handle
  WaitForSingleObject: (h: Handle, ms: number) => number
  CloseHandle: (h: Handle) => number
  GetLastError: () => number
}

const INVALID_HANDLE = -1
const ERROR_IO_PENDING = 997
const WAIT_OBJECT_0 = 0
const IP_SUCCESS = 0
/** 32 bytes of data, as ping.exe sends. */
const REQUEST = Buffer.from('abcdefghijklmnopqrstuvwabcdefghi', 'ascii')
/** Room for the ICMP_ECHO_REPLY (40 bytes on 64-bit Windows), the echoed data, an ICMP error and the IO status. */
const REPLY_SIZE = 256
const CHECK_EVERY_MS = 10

let bindings: Bindings | null = null
function load(): Bindings {
  if (bindings) return bindings
  const iphlpapi = koffi.load('iphlpapi.dll')
  const kernel32 = koffi.load('kernel32.dll')
  bindings = {
    IcmpCreateFile: iphlpapi.func('intptr_t __stdcall IcmpCreateFile()'),
    IcmpCloseHandle: iphlpapi.func('int __stdcall IcmpCloseHandle(intptr_t h)'),
    IcmpSendEcho2: iphlpapi.func(
      'uint32_t __stdcall IcmpSendEcho2(intptr_t h, intptr_t ev, void *apc, void *ctx, uint32_t addr, void *data, uint16_t size, void *opts, void *reply, uint32_t replySize, uint32_t timeout)'
    ),
    IcmpParseReplies: iphlpapi.func('uint32_t __stdcall IcmpParseReplies(void *reply, uint32_t replySize)'),
    CreateEventW: kernel32.func('intptr_t __stdcall CreateEventW(void *sa, int manual, int initial, void *name)'),
    WaitForSingleObject: kernel32.func('uint32_t __stdcall WaitForSingleObject(intptr_t h, uint32_t ms)'),
    CloseHandle: kernel32.func('int __stdcall CloseHandle(intptr_t h)'),
    GetLastError: kernel32.func('uint32_t __stdcall GetLastError()')
  } as Bindings
  return bindings
}

/** "1.2.3.4" -> the IPAddr Windows wants (network byte order in a little-endian 32-bit value). */
export function ipv4ToIpAddr(ip: string): number {
  const parts = ip.split('.').map(Number)
  if (parts.length !== 4 || parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255)) throw new Error(`not an IPv4 address: ${ip}`)
  const [a, b, c, d] = parts as [number, number, number, number]
  return (a | (b << 8) | (c << 16) | (d << 24)) >>> 0
}

/** Reply buffers whose request was abandoned at the deadline: kept, never freed, so a late reply cannot write to freed memory. */
const abandoned: unknown[] = []

/**
 * One echo. Resolves to the round-trip time in ms, or null when no echo came back (lost, timed out, unreachable),
 * which is what ping.exe reports as a lost reply. Rejects only when Windows refuses the request itself.
 */
export function icmpEchoV4(ip: string, timeoutMs: number): Promise<number | null> {
  const b = load()
  const addr = ipv4ToIpAddr(ip)
  const icmp = b.IcmpCreateFile()
  if (Number(icmp) === INVALID_HANDLE || Number(icmp) === 0) return Promise.reject(new Error(`IcmpCreateFile failed (error ${b.GetLastError()})`))
  const ev = b.CreateEventW(null, 1, 0, null)
  if (Number(ev) === 0) {
    const err = b.GetLastError()
    b.IcmpCloseHandle(icmp)
    return Promise.reject(new Error(`CreateEventW failed (error ${err})`))
  }
  const reply: unknown = koffi.alloc('uint8_t', REPLY_SIZE)
  const release = (free: boolean): void => {
    b.IcmpCloseHandle(icmp)
    b.CloseHandle(ev)
    if (free) koffi.free(reply)
    else abandoned.push(reply)
  }
  const sent = b.IcmpSendEcho2(icmp, ev, null, null, addr, REQUEST, REQUEST.length, null, reply, REPLY_SIZE, timeoutMs)
  if (sent === 0) {
    const err = b.GetLastError()
    if (err !== ERROR_IO_PENDING) {
      release(true)
      // ping.exe prints "General failure" or "Transmit failed" and exits with 1 for these: a lost sample.
      return Promise.resolve(null)
    }
  }
  const deadline = Date.now() + timeoutMs + 4000
  return new Promise((resolve) => {
    const check = (): void => {
      if (b.WaitForSingleObject(ev, 0) === WAIT_OBJECT_0) {
        const n = b.IcmpParseReplies(reply, REPLY_SIZE)
        let ms: number | null = null
        if (n > 0) {
          const status = koffi.decode(reply, 4, 'uint32_t') as number
          const rtt = koffi.decode(reply, 8, 'uint32_t') as number
          // ping.exe prints "time<1ms" for 0 ms, which the old parser read as 1 ms: kept, so the readings do not shift.
          if (status === IP_SUCCESS) ms = rtt === 0 ? 1 : rtt
        }
        release(true)
        resolve(ms)
        return
      }
      if (Date.now() > deadline) {
        release(false)
        resolve(null)
        return
      }
      setTimeout(check, CHECK_EVERY_MS)
    }
    setTimeout(check, CHECK_EVERY_MS)
  })
}
