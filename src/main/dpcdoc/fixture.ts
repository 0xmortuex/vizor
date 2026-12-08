/**
 * dpcdoc: sample trace summaries. Safe mode's fake recorder returns FIXTURE_RAW (the real PC is never traced),
 * and the tests use them. The numbers are made up but shaped like a real 60-second trace of a gaming PC with a
 * misbehaving Intel Wi-Fi driver: kernel drivers, DPC and ISR counts per minute in the usual range.
 */
import { emptyStat, type DpcRaw, type DpcStat } from '../../shared/dpcdoc'

function stat(count: number, avgUs: number, maxUs: number, over500 = 0, over1000 = 0, over2000 = 0): DpcStat {
  return { count, totalUs: count * avgUs, maxUs, over500, over1000, over2000 }
}

export const FIXTURE_RAW: DpcRaw = {
  seconds: 60,
  cpus: 12,
  clock: 'qpc',
  events: 512_340,
  dpcIsrEvents: 498_120,
  skipped: 0,
  eventsLost: 0,
  buffersLost: 0,
  images: 214,
  modules: [
    { file: 'netwtw10.sys', path: '\\SystemRoot\\System32\\drivers\\Netwtw10.sys', dpc: stat(18_400, 42, 3214, 61, 22, 4), isr: stat(18_900, 3.1, 48) },
    { file: 'nvlddmkm.sys', path: '\\SystemRoot\\System32\\DriverStore\\FileRepository\\nv_dispi.inf_amd64_0a1b2c3d4e5f6a7b\\nvlddmkm.sys', dpc: stat(96_000, 9.8, 1180, 14, 1), isr: stat(97_500, 2.2, 61) },
    { file: 'ndis.sys', path: '\\SystemRoot\\System32\\drivers\\ndis.sys', dpc: stat(41_000, 12.5, 620, 3), isr: emptyStat() },
    { file: 'storport.sys', path: '\\SystemRoot\\System32\\drivers\\storport.sys', dpc: stat(9_800, 14.1, 410), isr: emptyStat() },
    { file: 'usbxhci.sys', path: '\\SystemRoot\\System32\\drivers\\USBXHCI.SYS', dpc: stat(22_000, 4.8, 220), isr: stat(22_100, 1.4, 35) },
    { file: 'hdaudbus.sys', path: '\\SystemRoot\\System32\\drivers\\HDAudBus.sys', dpc: stat(6_000, 6.2, 140), isr: stat(6_000, 1.9, 22) },
    { file: 'ntoskrnl.exe', path: '\\SystemRoot\\system32\\ntoskrnl.exe', dpc: stat(150_000, 1.6, 95), isr: emptyStat() },
    { file: 'acpi.sys', path: '\\SystemRoot\\System32\\drivers\\ACPI.sys', dpc: stat(900, 7.5, 180), isr: stat(1_120, 9.4, 160) }
  ]
}

/** A healthy PC: nothing over half a millisecond. */
export const FIXTURE_CLEAN: DpcRaw = {
  ...FIXTURE_RAW,
  modules: FIXTURE_RAW.modules.map((m) => ({
    ...m,
    dpc: { ...m.dpc, maxUs: Math.min(m.dpc.maxUs, 300), over500: 0, over1000: 0, over2000: 0 },
    isr: { ...m.isr, maxUs: Math.min(m.isr.maxUs, 120), over500: 0, over1000: 0, over2000: 0 }
  }))
}
