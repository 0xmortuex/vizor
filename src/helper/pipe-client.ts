/**
 * The helper's client end of the app pipe, opened with CreateFileW through koffi (not net.connect), because
 * the helper must ask Windows which process serves THIS connection (GetNamedPipeServerProcessId on the same
 * handle it then talks over) and refuse anything but its own exe. Node gives no access to a socket's HANDLE,
 * and a koffi handle cannot be handed to a Node socket (separate C runtimes), so the I/O is done here too:
 * overlapped ReadFile/WriteFile, each waited for with GetOverlappedResult on a koffi worker thread.
 */
import path from 'node:path'
import { Duplex } from 'node:stream'
import koffi from 'koffi'

const GENERIC_READ = 0x80000000
const GENERIC_WRITE = 0x40000000
const OPEN_EXISTING = 3
const FILE_FLAG_OVERLAPPED = 0x40000000
// The pipe server may only identify the helper, never act as it (defence in depth against an impostor server).
const SECURITY_SQOS_PRESENT = 0x00100000
const SECURITY_IDENTIFICATION = 0x00010000
const INVALID_HANDLE = -1
const ERROR_IO_PENDING = 997
const ERROR_BROKEN_PIPE = 109
const ERROR_NO_DATA = 232
const ERROR_PIPE_NOT_CONNECTED = 233
const STATUS_PIPE_BROKEN = 0xc000014b
const STATUS_PIPE_DISCONNECTED = 0xc00000b0
const STATUS_PIPE_CLOSING = 0xc00000b1
const STATUS_END_OF_FILE = 0xc0000011
const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
/** OVERLAPPED on x64: Internal, InternalHigh, Offset/OffsetHigh, hEvent. */
const OVERLAPPED_SIZE = 32
const HEVENT_OFFSET = 24

type AsyncFn = (...args: unknown[]) => void
/** Native memory from koffi.alloc: a fixed address Windows may write to after a call has returned. */
type Mem = unknown
interface Api {
  CreateFileW: (name: string, access: number, share: number, sa: null, disposition: number, flags: number, template: number) => number
  ReadFile: (h: number, buf: Mem, n: number, read: null, ov: Mem) => number
  WriteFile: (h: number, buf: Mem, n: number, written: null, ov: Mem) => number
  GetOverlappedResult: { async: AsyncFn }
  CreateEventW: (sa: null, manual: number, initial: number, name: null) => number
  CancelIoEx: (h: number, ov: null) => number
  CloseHandle: (h: number) => number
  GetLastError: () => number
  GetNamedPipeServerProcessId: (h: number, pid: Uint32Array) => number
  OpenProcess: (access: number, inherit: number, pid: number) => number
  QueryFullProcessImageNameW: (h: number, flags: number, buf: Uint16Array, size: Uint32Array) => number
}

let api: Api | null = null
function load(): Api {
  if (api) return api
  const k = koffi.load('kernel32.dll')
  api = {
    CreateFileW: k.func('intptr_t __stdcall CreateFileW(str16 name, uint32_t access, uint32_t share, void *sa, uint32_t disposition, uint32_t flags, intptr_t tmpl)'),
    ReadFile: k.func('int __stdcall ReadFile(intptr_t h, void *buf, uint32_t n, void *read, void *ov)'),
    WriteFile: k.func('int __stdcall WriteFile(intptr_t h, void *buf, uint32_t n, void *written, void *ov)'),
    GetOverlappedResult: k.func('int __stdcall GetOverlappedResult(intptr_t h, void *ov, _Out_ uint32_t *n, int wait)'),
    CreateEventW: k.func('intptr_t __stdcall CreateEventW(void *sa, int manual, int initial, void *name)'),
    CancelIoEx: k.func('int __stdcall CancelIoEx(intptr_t h, void *ov)'),
    CloseHandle: k.func('int __stdcall CloseHandle(intptr_t h)'),
    GetLastError: k.func('uint32_t __stdcall GetLastError()'),
    GetNamedPipeServerProcessId: k.func('int __stdcall GetNamedPipeServerProcessId(intptr_t h, _Out_ uint32_t *pid)'),
    OpenProcess: k.func('intptr_t __stdcall OpenProcess(uint32_t access, int inherit, uint32_t pid)'),
    QueryFullProcessImageNameW: k.func('int __stdcall QueryFullProcessImageNameW(intptr_t h, uint32_t flags, _Out_ uint16_t *buf, _Inout_ uint32_t *size)')
  } as unknown as Api
  return api
}

/** Win32 error codes as the errno names net.connect used (the helper log and tests name ENOENT). */
const ERRNO: Record<number, string> = { 2: 'ENOENT', 3: 'ENOENT', 5: 'EPERM', 231: 'EBUSY' }

function winError(call: string, code: number): NodeJS.ErrnoException {
  const err: NodeJS.ErrnoException = new Error(`${call} failed (Windows error ${code})`)
  err.code = ERRNO[code] ?? `WIN${code}`
  return err
}

/** NTSTATUS of a finished overlapped operation (OVERLAPPED.Internal). */
const statusOf = (ov: Mem): number => koffi.decode(ov, 0, 'uint32_t') as number

/** Did an overlapped operation fail because the other end closed the pipe? */
function endedStatus(status: number): boolean {
  return status === STATUS_PIPE_BROKEN || status === STATUS_PIPE_DISCONNECTED || status === STATUS_PIPE_CLOSING || status === STATUS_END_OF_FILE
}

interface Overlapped {
  ov: Mem
  event: number
}

/** A zeroed OVERLAPPED with its own manual-reset event (ReadFile/WriteFile reset the event themselves). */
function newOverlapped(a: Api): Overlapped {
  const event = a.CreateEventW(null, 1, 0, null)
  if (!event) throw winError('CreateEventW', a.GetLastError())
  const ov: Mem = koffi.alloc('uint8_t', OVERLAPPED_SIZE)
  koffi.encode(ov, 'uint8_t', new Uint8Array(OVERLAPPED_SIZE), OVERLAPPED_SIZE)
  koffi.encode(ov, HEVENT_OFFSET, 'intptr_t', event)
  return { ov, event }
}

const READ_SIZE = 64 * 1024

/**
 * One connected pipe handle as a Node stream. Memory Windows writes to is freed only once no read or write is
 * outstanding; destroy cancels them first.
 */
class OverlappedPipe extends Duplex {
  private readonly r: Overlapped
  private readonly w: Overlapped
  private readonly readBuf: Mem = koffi.alloc('uint8_t', READ_SIZE)
  private writeBuf: Mem = null
  private reading = false
  private pending = 0
  private closing = false
  private onClosed: (() => void) | null = null

  constructor(
    private readonly a: Api,
    private readonly h: number
  ) {
    super({ allowHalfOpen: false })
    this.r = newOverlapped(a)
    this.w = newOverlapped(a)
  }

  override _read(): void {
    if (!this.reading) this.readNext()
  }

  private readNext(): void {
    if (this.closing) return
    this.reading = true
    if (!this.a.ReadFile(this.h, this.readBuf, READ_SIZE, null, this.r.ov)) {
      const code = this.a.GetLastError()
      if (code !== ERROR_IO_PENDING) {
        this.reading = false
        if (code === ERROR_BROKEN_PIPE || code === ERROR_NO_DATA || code === ERROR_PIPE_NOT_CONNECTED) this.push(null)
        else this.destroy(winError('ReadFile', code))
        return
      }
    }
    this.pending++
    const n = new Uint32Array(1)
    this.a.GetOverlappedResult.async(this.h, this.r.ov, n, 1, (err: Error | null, ok: number) => {
      this.pending--
      this.reading = false
      if (this.closing) return this.release()
      if (err) return void this.destroy(err)
      if (!ok) {
        const status = statusOf(this.r.ov)
        if (endedStatus(status)) this.push(null)
        else this.destroy(new Error(`pipe read failed (status 0x${status.toString(16)})`))
        return
      }
      const got = n[0] ?? 0
      if (got === 0 || this.push(Buffer.from(koffi.decode(this.readBuf, 'uint8_t', got) as Uint8Array))) this.readNext()
    })
  }

  override _write(chunk: Buffer, _enc: BufferEncoding, cb: (err?: Error | null) => void): void {
    if (chunk.length === 0) return cb()
    this.writeBuf = koffi.alloc('uint8_t', chunk.length)
    koffi.encode(this.writeBuf, 'uint8_t', chunk, chunk.length)
    if (!this.a.WriteFile(this.h, this.writeBuf, chunk.length, null, this.w.ov)) {
      const code = this.a.GetLastError()
      if (code !== ERROR_IO_PENDING) {
        this.freeWriteBuf()
        return cb(winError('WriteFile', code))
      }
    }
    this.pending++
    const n = new Uint32Array(1)
    this.a.GetOverlappedResult.async(this.h, this.w.ov, n, 1, (err: Error | null, ok: number) => {
      this.pending--
      this.freeWriteBuf()
      if (this.closing) return this.release()
      if (err) return cb(err)
      if (!ok) return cb(new Error(`pipe write failed (status 0x${statusOf(this.w.ov).toString(16)})`))
      if (n[0] !== chunk.length) return cb(new Error(`pipe write was cut short (${String(n[0])} of ${chunk.length} bytes)`))
      cb()
    })
  }

  private freeWriteBuf(): void {
    if (this.writeBuf !== null) koffi.free(this.writeBuf)
    this.writeBuf = null
  }

  override _destroy(error: Error | null, cb: (err: Error | null) => void): void {
    this.closing = true
    this.onClosed = () => cb(error)
    // Outstanding reads/writes end as "cancelled"; handles and memory go once their waits have returned.
    if (this.pending > 0) this.a.CancelIoEx(this.h, null)
    this.release()
  }

  private release(): void {
    if (this.pending > 0 || this.onClosed === null) return
    this.a.CloseHandle(this.h)
    this.a.CloseHandle(this.r.event)
    this.a.CloseHandle(this.w.event)
    koffi.free(this.r.ov)
    koffi.free(this.w.ov)
    koffi.free(this.readBuf)
    this.freeWriteBuf()
    const done = this.onClosed
    this.onClosed = null
    done()
  }
}

export interface PipeConnection {
  stream: Duplex
  /** The process that serves this very connection, from GetNamedPipeServerProcessId on its handle. */
  serverPid: number
}

/** Connect to a named pipe and read who serves it. Throws (with an errno-like code) when it cannot connect. */
export function openPipe(pipePath: string): PipeConnection {
  const a = load()
  const h = a.CreateFileW(pipePath, GENERIC_READ | GENERIC_WRITE, 0, null, OPEN_EXISTING, FILE_FLAG_OVERLAPPED | SECURITY_SQOS_PRESENT | SECURITY_IDENTIFICATION, 0)
  if (h === INVALID_HANDLE) throw winError('CreateFileW', a.GetLastError())
  const pid = new Uint32Array(1)
  if (!a.GetNamedPipeServerProcessId(h, pid)) {
    const code = a.GetLastError()
    a.CloseHandle(h)
    throw winError('GetNamedPipeServerProcessId', code)
  }
  try {
    return { stream: new OverlappedPipe(a, h), serverPid: pid[0] ?? 0 }
  } catch (err) {
    a.CloseHandle(h)
    throw err
  }
}

/** Full path of a running process's exe (QueryFullProcessImageNameW). Throws when Windows does not say. */
export function processImagePath(pid: number): string {
  const a = load()
  const h = a.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid)
  if (!h) throw winError(`OpenProcess(${pid})`, a.GetLastError())
  try {
    const buf = new Uint16Array(32768)
    const size = new Uint32Array([buf.length])
    if (!a.QueryFullProcessImageNameW(h, 0, buf, size)) throw winError(`QueryFullProcessImageNameW(${pid})`, a.GetLastError())
    return String.fromCharCode(...buf.subarray(0, size[0] ?? 0))
  } finally {
    a.CloseHandle(h)
  }
}

/** Same exe file? Case-insensitive, after resolving . and .. and dropping a \\?\ prefix. */
export function sameExePath(a: string, b: string): boolean {
  const norm = (p: string): string => {
    const plain = p.startsWith('\\\\?\\UNC\\') ? `\\\\${p.slice(8)}` : p.startsWith('\\\\?\\') ? p.slice(4) : p
    return path.win32.resolve(plain).toLowerCase()
  }
  return a.trim() !== '' && b.trim() !== '' && norm(a) === norm(b)
}

export class PipeServerRefusedError extends Error {
  override name = 'PipeServerRefusedError'
}

/**
 * The pipe must be served by the helper's own exe (the Vizor app): anything else could be a program that wrote
 * its own session file to get commands run as admin. Any doubt refuses; there is no fallback.
 */
export function checkPipeServer(serverPid: number, ownExe: string, imagePathOf: (pid: number) => string): void {
  let image: string
  try {
    image = imagePathOf(serverPid)
  } catch (err) {
    throw new PipeServerRefusedError(`refusing the pipe: could not read which program serves it (PID ${serverPid}): ${(err as Error).message}`)
  }
  if (!sameExePath(image, ownExe)) {
    throw new PipeServerRefusedError(`refusing the pipe: it is served by ${image} (PID ${serverPid}), not by this app (${ownExe})`)
  }
}
