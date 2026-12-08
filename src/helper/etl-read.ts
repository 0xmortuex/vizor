/**
 * dpcdoc: reads a trace file (.etl) with Windows' own ETW consumer API (advapi32 OpenTraceW / ProcessTrace /
 * CloseTrace, through koffi; nothing is installed and no driver is loaded) and feeds its DPC, ISR and image
 * events to the pure DpcAggregator (src/main/dpcdoc/aggregate.ts).
 *
 * PROCESS_TRACE_MODE_EVENT_RECORD gives EVENT_RECORDs; PROCESS_TRACE_MODE_RAW_TIMESTAMP keeps each event's
 * timestamp in the trace's own clock, the clock the DPC/ISR payload's InitialTime is in. The clock and its
 * frequency come from the TRACE_LOGFILE_HEADER that OpenTraceW fills in.
 *
 * ProcessTrace calls the callback on this thread while it runs, once per event. Per event only two numbers are
 * read first (the provider GUID's first 4 bytes and the opcode); the rest only for the events needed.
 */
import koffi, { type TypeObject } from 'koffi'
import type { DpcRaw } from '../shared/dpcdoc'
import { DpcAggregator } from '../main/dpcdoc/aggregate'
import { EVENT_RECORD_HEAD_BYTES, IMAGE_DATA1, PERFINFO_DATA1, clockFromReservedFlags, decodeEventHead } from '../main/dpcdoc/etw'

const PROCESS_TRACE_MODE_RAW_TIMESTAMP = 0x00001000
const PROCESS_TRACE_MODE_EVENT_RECORD = 0x10000000
const INVALID_PROCESSTRACE_HANDLE_64 = 0xffffffffffffffffn
const INVALID_PROCESSTRACE_HANDLE_32 = 0xffffffffn
/** EVENT_RECORD.UserData's offset, 64-bit and 32-bit layouts. */
const USERDATA_OFFSET = process.arch === 'ia32' ? 0x5c : 96

interface Api {
  OpenTraceW: (logfile: bigint) => bigint
  ProcessTrace: (handles: BigUint64Array, count: number, start: null, end: null) => number
  CloseTrace: (handle: bigint) => number
  GetLastError: () => number
  Logfile: TypeObject
  RecordCallback: TypeObject
}

let api: Api | null = null

function load(): Api {
  if (api) return api
  const advapi32 = koffi.load('advapi32.dll')
  const kernel32 = koffi.load('kernel32.dll')
  const GUID = koffi.struct('VzDpcGuid', { Data1: 'uint32', Data2: 'uint16', Data3: 'uint16', Data4: koffi.array('uint8', 8) })
  const EventTraceHeader = koffi.struct('VzDpcEventTraceHeader', {
    Size: 'uint16',
    FieldTypeFlags: 'uint16',
    Version: 'uint32',
    ThreadId: 'uint32',
    ProcessId: 'uint32',
    TimeStamp: 'int64',
    Guid: GUID,
    ProcessorTime: 'uint64'
  })
  const EventTrace = koffi.struct('VzDpcEventTrace', {
    Header: EventTraceHeader,
    InstanceId: 'uint32',
    ParentInstanceId: 'uint32',
    ParentGuid: GUID,
    MofData: 'void *',
    MofLength: 'uint32',
    ClientContext: 'uint32'
  })
  const SystemTime = koffi.struct('VzDpcSystemTime', { a: 'uint16', b: 'uint16', c: 'uint16', d: 'uint16', e: 'uint16', f: 'uint16', g: 'uint16', h: 'uint16' })
  const TimeZone = koffi.struct('VzDpcTimeZone', {
    Bias: 'int32',
    StandardName: koffi.array('uint16', 32),
    StandardDate: SystemTime,
    StandardBias: 'int32',
    DaylightName: koffi.array('uint16', 32),
    DaylightDate: SystemTime,
    DaylightBias: 'int32'
  })
  const LogfileHeader = koffi.struct('VzDpcTraceLogfileHeader', {
    BufferSize: 'uint32',
    Version: 'uint32',
    ProviderVersion: 'uint32',
    NumberOfProcessors: 'uint32',
    EndTime: 'int64',
    TimerResolution: 'uint32',
    MaximumFileSize: 'uint32',
    LogFileMode: 'uint32',
    BuffersWritten: 'uint32',
    // union { GUID LogInstanceGuid; struct { StartBuffers, PointerSize, EventsLost, CpuSpeedInMHz } }
    StartBuffers: 'uint32',
    PointerSize: 'uint32',
    EventsLost: 'uint32',
    CpuSpeedInMHz: 'uint32',
    LoggerName: 'void *',
    LogFileName: 'void *',
    TimeZone,
    BootTime: 'int64',
    PerfFreq: 'int64',
    StartTime: 'int64',
    ReservedFlags: 'uint32',
    BuffersLost: 'uint32'
  })
  const RecordCallback = koffi.proto('void __stdcall VzDpcEventRecordCallback(void *record)')
  const Logfile = koffi.struct('VzDpcEventTraceLogfileW', {
    LogFileName: 'void *',
    LoggerName: 'void *',
    CurrentTime: 'int64',
    BuffersRead: 'uint32',
    ProcessTraceMode: 'uint32',
    CurrentEvent: EventTrace,
    LogfileHeader,
    BufferCallback: 'void *',
    BufferSize: 'uint32',
    Filled: 'uint32',
    EventsLost: 'uint32',
    EventRecordCallback: 'void *',
    IsKernelTrace: 'uint32',
    Context: 'void *'
  })
  api = {
    OpenTraceW: advapi32.func('uint64 __stdcall OpenTraceW(void *logfile)') as Api['OpenTraceW'],
    ProcessTrace: advapi32.func('uint32 __stdcall ProcessTrace(uint64 *handles, uint32 count, void *start, void *end)') as Api['ProcessTrace'],
    CloseTrace: advapi32.func('uint32 __stdcall CloseTrace(uint64 handle)') as Api['CloseTrace'],
    GetLastError: kernel32.func('uint32 __stdcall GetLastError()') as Api['GetLastError'],
    Logfile,
    RecordCallback
  }
  return api
}

const num = (v: number | bigint): number => (typeof v === 'bigint' ? Number(v) : v)

interface LogfileHeaderValues {
  NumberOfProcessors: number
  PointerSize: number
  EventsLost: number
  CpuSpeedInMHz: number
  PerfFreq: number | bigint
  ReservedFlags: number
  BuffersLost: number
}

/** Read the DPC/ISR summary of one .etl file. Raises in plain words when Windows can not open or read it. */
export function readDpcTrace(file: string): DpcRaw {
  const a = load()
  const name = Buffer.from(`${file}\0`, 'utf16le')
  const namePtr = koffi.alloc('uint8', name.length)
  const logfile = koffi.alloc(a.Logfile, 1)
  let callback: bigint | null = null
  let handle: bigint | null = null
  try {
    koffi.encode(namePtr, koffi.array('uint8', name.length), name)
    let agg: DpcAggregator | null = null
    let failure: Error | null = null
    callback = koffi.register((rec: bigint): void => {
      if (agg === null || failure !== null) return
      try {
        const data1 = koffi.decode(rec, 24, 'uint32') as number
        if (data1 !== PERFINFO_DATA1 && data1 !== IMAGE_DATA1) {
          agg.tick(BigInt(koffi.decode(rec, 16, 'int64') as number | bigint))
          return
        }
        const head = decodeEventHead(koffi.decode(rec, 'uint8', EVENT_RECORD_HEAD_BYTES) as Uint8Array)
        agg.feed(head, () => {
          const user = koffi.decode(rec, USERDATA_OFFSET, 'void *') as bigint | null
          if (user === null || head.userDataLength === 0) return new Uint8Array(0)
          return koffi.decode(user, 'uint8', head.userDataLength) as Uint8Array
        })
      } catch (err) {
        failure = err as Error
      }
    }, koffi.pointer(a.RecordCallback))
    koffi.encode(logfile, a.Logfile, {
      LogFileName: namePtr,
      ProcessTraceMode: PROCESS_TRACE_MODE_EVENT_RECORD | PROCESS_TRACE_MODE_RAW_TIMESTAMP,
      EventRecordCallback: callback
    })
    const h = a.OpenTraceW(logfile)
    const opened = BigInt(h)
    if (opened === INVALID_PROCESSTRACE_HANDLE_64 || (process.arch === 'ia32' && opened === INVALID_PROCESSTRACE_HANDLE_32)) {
      throw new Error(`Windows could not open the trace file (OpenTrace error ${a.GetLastError()})`)
    }
    handle = opened
    const decoded = koffi.decode(logfile, a.Logfile) as { LogfileHeader: LogfileHeaderValues }
    const hdr = decoded.LogfileHeader
    const pointerSize = hdr.PointerSize === 4 ? 4 : 8
    agg = new DpcAggregator(
      { clock: clockFromReservedFlags(hdr.ReservedFlags), perfFreq: num(hdr.PerfFreq), cpuMHz: hdr.CpuSpeedInMHz },
      { cpus: Math.max(1, hdr.NumberOfProcessors), pointerSize, eventsLost: hdr.EventsLost, buffersLost: hdr.BuffersLost }
    )
    const status = a.ProcessTrace(new BigUint64Array([opened]), 1, null, null)
    if (failure !== null) throw new Error(`reading the trace failed: ${(failure as Error).message}`)
    if (status !== 0) throw new Error(`Windows could not read the trace file (ProcessTrace error ${status})`)
    return agg.finish()
  } finally {
    if (handle !== null) a.CloseTrace(handle)
    if (callback !== null) koffi.unregister(callback)
    koffi.free(logfile)
    koffi.free(namePtr)
  }
}
