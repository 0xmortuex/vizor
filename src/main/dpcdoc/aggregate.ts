/**
 * dpcdoc: summing a kernel trace's DPC and ISR events per driver. Pure: fed decoded events (src/main/dpcdoc/etw.ts)
 * by the helper's trace reader, it returns the small summary sent to the app (DpcRaw, a few KB).
 *
 * Events are summed per routine address first (a few hundred at most), because the drivers' addresses come
 * from the image rundown, which WPR writes at the start and/or the end of the trace. At the end every routine
 * is placed in the kernel driver whose address range holds it.
 */
import {
  DPC_MAX_MODULES,
  OTHER_MODULES,
  UNKNOWN_MODULE,
  addToStat,
  emptyStat,
  mergeStats,
  moduleFileName,
  type DpcModuleRaw,
  type DpcRaw,
  type DpcStat
} from '../../shared/dpcdoc'
import {
  DPC_OPCODES,
  IMAGE_GUID,
  IMAGE_OPCODES,
  ISR_OPCODES,
  PERFINFO_GUID,
  decodeDpcIsr,
  decodeImage,
  microsPerTick,
  pointerSizeOf,
  type ClockScale,
  type EventHead
} from './etw'

/** Lowest kernel-mode address: drivers live above it. */
export function kernelBase(pointerSize: 4 | 8): bigint {
  return pointerSize === 8 ? 0xffff800000000000n : 0x80000000n
}

/** A DPC/ISR longer than this is not a real duration (a clock jump or a broken event) and is counted as bad. */
export const MAX_PLAUSIBLE_US = 5_000_000

interface Image {
  base: bigint
  end: bigint
  path: string
}

export interface TraceMeta {
  cpus: number
  /** TRACE_LOGFILE_HEADER.PointerSize (4 or 8). */
  pointerSize: number
  eventsLost: number
  buffersLost: number
}

export class DpcAggregator {
  private readonly dpc = new Map<bigint, DpcStat>()
  private readonly isr = new Map<bigint, DpcStat>()
  private readonly images = new Map<bigint, Image>()
  private readonly usPerTick: number
  private events = 0
  private dpcIsrEvents = 0
  private badEvents = 0
  private first: bigint | null = null
  private last: bigint | null = null

  constructor(
    private readonly scale: ClockScale,
    private readonly meta: TraceMeta
  ) {
    this.usPerTick = microsPerTick(scale)
  }

  /** One event: its head and its user data (only read for the events this needs). */
  /** Any other event: only counted, and its time widens the trace's span. */
  tick(timestamp: bigint): void {
    this.events++
    if (this.first === null || timestamp < this.first) this.first = timestamp
    if (this.last === null || timestamp > this.last) this.last = timestamp
  }

  feed(head: EventHead, user: () => Uint8Array): void {
    this.tick(head.timestamp)
    const isDpc = DPC_OPCODES.has(head.opcode)
    if ((isDpc || ISR_OPCODES.has(head.opcode)) && head.provider === PERFINFO_GUID) {
      const p = decodeDpcIsr(user(), pointerSizeOf(head.flags, this.meta.pointerSize))
      const us = Number(head.timestamp - p.initialTime) * this.usPerTick
      if (!(us >= 0) || us > MAX_PLAUSIBLE_US) {
        this.badEvents++
        return
      }
      this.dpcIsrEvents++
      const map = isDpc ? this.dpc : this.isr
      let s = map.get(p.routine)
      if (!s) map.set(p.routine, (s = emptyStat()))
      addToStat(s, us)
      return
    }
    if (IMAGE_OPCODES.has(head.opcode) && head.provider === IMAGE_GUID) {
      const size = pointerSizeOf(head.flags, this.meta.pointerSize)
      const img = decodeImage(user(), size, head.version)
      if (img.size === 0n || (img.processId !== 0 && img.base < kernelBase(size))) return
      this.images.set(img.base, { base: img.base, end: img.base + img.size, path: img.fileName })
    }
  }

  finish(): DpcRaw {
    const sorted = [...this.images.values()].sort((a, b) => (a.base < b.base ? -1 : a.base > b.base ? 1 : 0))
    const find = (addr: bigint): Image | null => {
      let lo = 0
      let hi = sorted.length - 1
      while (lo <= hi) {
        const mid = (lo + hi) >> 1
        const img = sorted[mid] as Image
        if (addr < img.base) hi = mid - 1
        else if (addr >= img.end) lo = mid + 1
        else return img
      }
      return null
    }
    const byFile = new Map<string, DpcModuleRaw>()
    const add = (routine: bigint, s: DpcStat, which: 'dpc' | 'isr'): void => {
      const img = find(routine)
      const file = img ? moduleFileName(img.path) || UNKNOWN_MODULE : UNKNOWN_MODULE
      let m = byFile.get(file)
      if (!m) byFile.set(file, (m = { file, path: img ? img.path.slice(0, 300) : '', dpc: emptyStat(), isr: emptyStat() }))
      m[which] = mergeStats(m[which], s)
    }
    for (const [r, s] of this.dpc) add(r, s, 'dpc')
    for (const [r, s] of this.isr) add(r, s, 'isr')
    const all = [...byFile.values()].sort(
      (a, b) => Math.max(b.dpc.maxUs, b.isr.maxUs) - Math.max(a.dpc.maxUs, a.isr.maxUs) || b.dpc.totalUs + b.isr.totalUs - (a.dpc.totalUs + a.isr.totalUs) || a.file.localeCompare(b.file)
    )
    const modules = all.slice(0, DPC_MAX_MODULES)
    const rest = all.slice(DPC_MAX_MODULES)
    if (rest.length > 0) {
      modules.push({
        file: OTHER_MODULES,
        path: '',
        dpc: rest.reduce((a, m) => mergeStats(a, m.dpc), emptyStat()),
        isr: rest.reduce((a, m) => mergeStats(a, m.isr), emptyStat())
      })
    }
    const span = this.first !== null && this.last !== null ? Number(this.last - this.first) * this.usPerTick : 0
    return {
      seconds: span / 1e6,
      cpus: this.meta.cpus,
      clock: this.scale.clock,
      events: this.events,
      dpcIsrEvents: this.dpcIsrEvents,
      skipped: this.badEvents,
      eventsLost: this.meta.eventsLost,
      buffersLost: this.meta.buffersLost,
      images: sorted.length,
      modules
    }
  }
}
