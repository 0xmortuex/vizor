/**
 * dpcdoc: decoding the few kernel trace events the stutter driver finder needs, from the bytes Windows' ETW
 * consumer API (OpenTrace / ProcessTrace, PROCESS_TRACE_MODE_EVENT_RECORD | RAW_TIMESTAMP) hands over.
 * Pure: the helper copies an EVENT_RECORD and its user data into byte arrays and calls these.
 *
 * Layouts (Microsoft Learn, "EVENT_RECORD", "EVENT_HEADER" and the kernel MOF classes "DPC", "ISR",
 * "Image_Load"):
 *   EVENT_HEADER (80 bytes): Size u16 @0, HeaderType u16 @2, Flags u16 @4, EventProperty u16 @6,
 *     ThreadId u32 @8, ProcessId u32 @12, TimeStamp i64 @16, ProviderId GUID @24,
 *     EventDescriptor @40 { Id u16 @40, Version u8 @42, Channel u8 @43, Level u8 @44, Opcode u8 @45,
 *     Task u16 @46, Keyword u64 @48 }, ProcessorTime u64 @56, ActivityId GUID @64.
 *   EVENT_RECORD: EventHeader @0, BufferContext @80 { ProcessorNumber u8 @80, Alignment u8 @81,
 *     LoggerId u16 @82 }, ExtendedDataCount u16 @84, UserDataLength u16 @86, then (64-bit)
 *     ExtendedData ptr @88, UserData ptr @96, UserContext ptr @104.
 *   PerfInfo class {ce1dbfb4-137e-4da6-87b0-3f59aa102cbc}:
 *     DPC (opcodes 66 ThreadDPC, 68 DPC, 69 TimerDPC): InitialTime (WmiTime, 8 bytes), Routine (pointer).
 *     ISR (67) and ISR-MSI (50): InitialTime (8 bytes), Routine (pointer), then fields not needed here.
 *     The event is written when the DPC/ISR ENDS, so its duration is TimeStamp - InitialTime (same clock).
 *   Image class {2cb15d1d-5fc1-11d2-abe1-00a0c911f518}, Image_Load (opcodes 10 Load, 2 UnLoad,
 *     3 DCStart, 4 DCEnd), version 2 and 3: ImageBase ptr, ImageSize ptr, ProcessId u32, ImageCheckSum u32,
 *     TimeDateStamp u32, 4 bytes (v3: SignatureLevel u8, SignatureType u8, Reserved u16; v2: Reserved0 u32),
 *     DefaultBase ptr, Reserved1-4 u32 x4, FileName (UTF-16, NUL-terminated). Version 1: ImageBase ptr,
 *     ImageSize ptr, ProcessId u32, FileName.
 */
import type { DpcClock } from '../../shared/dpcdoc'

export const PERFINFO_GUID = 'ce1dbfb4-137e-4da6-87b0-3f59aa102cbc'
export const IMAGE_GUID = '2cb15d1d-5fc1-11d2-abe1-00a0c911f518'
/** The first 4 bytes of each GUID as a little-endian number: a cheap first test per event. */
export const PERFINFO_DATA1 = 0xce1dbfb4
export const IMAGE_DATA1 = 0x2cb15d1d

export const DPC_OPCODES: ReadonlySet<number> = new Set([66, 68, 69])
export const ISR_OPCODES: ReadonlySet<number> = new Set([67, 50])
export const IMAGE_OPCODES: ReadonlySet<number> = new Set([10, 3, 4])

export const EVENT_HEADER_FLAG_32_BIT_HEADER = 0x0020
export const EVENT_HEADER_FLAG_64_BIT_HEADER = 0x0040

/** Bytes of an EVENT_RECORD up to and including UserDataLength. */
export const EVENT_RECORD_HEAD_BYTES = 88

// DataView raises a RangeError on a read past the end: a short event is never read as zeros.
const view = (b: Uint8Array): DataView => new DataView(b.buffer, b.byteOffset, b.byteLength)
function u16(b: Uint8Array, o: number): number {
  return view(b).getUint16(o, true)
}
function u32(b: Uint8Array, o: number): number {
  return view(b).getUint32(o, true)
}
function u64(b: Uint8Array, o: number): bigint {
  return view(b).getBigUint64(o, true)
}
function ptr(b: Uint8Array, o: number, size: 4 | 8): bigint {
  return size === 8 ? u64(b, o) : BigInt(u32(b, o))
}
const hex = (n: number, w: number): string => n.toString(16).padStart(w, '0')

/** A GUID's text form from its 16 bytes (Data1-3 little-endian, Data4 as is). */
export function guidAt(b: Uint8Array, o: number): string {
  const d4 = Array.from(b.subarray(o + 8, o + 16), (x) => hex(x, 2)).join('')
  return `${hex(u32(b, o), 8)}-${hex(u16(b, o + 4), 4)}-${hex(u16(b, o + 6), 4)}-${d4.slice(0, 4)}-${d4.slice(4)}`
}

export interface EventHead {
  flags: number
  processId: number
  /** The raw timestamp (PROCESS_TRACE_MODE_RAW_TIMESTAMP: in the trace's clock). */
  timestamp: bigint
  provider: string
  version: number
  opcode: number
  userDataLength: number
}

export function decodeEventHead(b: Uint8Array): EventHead {
  if (b.length < EVENT_RECORD_HEAD_BYTES) throw new Error(`an event record needs ${EVENT_RECORD_HEAD_BYTES} bytes, got ${b.length}`)
  const ts = view(b).getBigInt64(16, true)
  return {
    flags: u16(b, 4),
    processId: u32(b, 12),
    timestamp: ts,
    provider: guidAt(b, 24),
    version: view(b).getUint8(42),
    opcode: view(b).getUint8(45),
    userDataLength: u16(b, 86)
  }
}

/** Pointer size of an event: from its header flags, else the trace's pointer size. */
export function pointerSizeOf(flags: number, tracePointerSize: number): 4 | 8 {
  if (flags & EVENT_HEADER_FLAG_64_BIT_HEADER) return 8
  if (flags & EVENT_HEADER_FLAG_32_BIT_HEADER) return 4
  return tracePointerSize === 4 ? 4 : 8
}

export interface DpcIsrPayload {
  initialTime: bigint
  routine: bigint
}

export function decodeDpcIsr(user: Uint8Array, pointerSize: 4 | 8): DpcIsrPayload {
  if (user.length < 8 + pointerSize) throw new Error(`a DPC/ISR event needs ${8 + pointerSize} bytes of data, got ${user.length}`)
  return { initialTime: view(user).getBigInt64(0, true), routine: ptr(user, 8, pointerSize) }
}

export interface ImagePayload {
  base: bigint
  size: bigint
  processId: number
  fileName: string
}

function utf16z(b: Uint8Array, o: number): string {
  let end = o
  while (end + 1 < b.length && u16(b, end) !== 0) end += 2
  return Buffer.from(b.buffer, b.byteOffset + o, end - o).toString('utf16le')
}

export function decodeImage(user: Uint8Array, pointerSize: 4 | 8, version: number): ImagePayload {
  const p = pointerSize
  const nameAt = version >= 2 ? 2 * p + 16 + p + 16 : 2 * p + 4
  if (user.length < nameAt) throw new Error(`an image event (version ${version}) needs at least ${nameAt} bytes of data, got ${user.length}`)
  return { base: ptr(user, 0, p), size: ptr(user, p, p), processId: u32(user, 2 * p), fileName: utf16z(user, nameAt) }
}

/** The clock of a trace from TRACE_LOGFILE_HEADER.ReservedFlags (1 QPC, 2 system time, 3 CPU cycles). */
export function clockFromReservedFlags(flags: number): DpcClock {
  if (flags === 1) return 'qpc'
  if (flags === 2) return 'system'
  if (flags === 3) return 'cycle'
  throw new Error(`the trace uses a clock this app can not read (ReservedFlags ${flags})`)
}

export interface ClockScale {
  clock: DpcClock
  /** TRACE_LOGFILE_HEADER.PerfFreq (QPC ticks per second). */
  perfFreq: number
  /** TRACE_LOGFILE_HEADER.CpuSpeedInMHz. */
  cpuMHz: number
}

/** µs per raw tick of the trace's clock. */
export function microsPerTick(s: ClockScale): number {
  if (s.clock === 'system') return 0.1
  if (s.clock === 'qpc') {
    if (!(s.perfFreq > 0)) throw new Error('the trace header has no timer frequency')
    return 1e6 / s.perfFreq
  }
  if (!(s.cpuMHz > 0)) throw new Error('the trace header has no processor speed')
  return 1 / s.cpuMHz
}
