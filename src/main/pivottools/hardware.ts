/**
 * pivottools: "This PC". Reads the graphics cards, the displays and the recording devices (read only: nothing here
 * changes the PC) and works out which features work with them (featureSupport in src/shared/pivottools.ts).
 * Each read fails on its own: its row then says why, the others still show. The last answer is kept so a page
 * visit does not start PowerShell again.
 */
import {
  featureSupport,
  isCableName,
  vendorOfName,
  type HardwareSummary,
  type HwDisplay,
  type HwGpu,
  type HwRead,
  type HwVendor
} from '../../shared/pivottools'

export interface HardwareReaders {
  /** The graphics cards (name and vendor as Windows reports them). May raise. */
  gpus(): Promise<{ name: string; vendor: string }[]>
  /** The displays attached to the desktop. May raise. */
  displays(): Promise<HwDisplay[]>
  /** The recording devices by name. May raise. */
  mics(): Promise<string[]>
}

const VENDORS: readonly HwVendor[] = ['nvidia', 'amd', 'intel', 'other']

async function read<T>(f: () => Promise<T>): Promise<HwRead<T>> {
  try {
    return { ok: true, value: await f() }
  } catch (err) {
    return { ok: false, error: (err as Error).message }
  }
}

export class HardwareService {
  private last: HardwareSummary | null = null
  private running: Promise<HardwareSummary> | null = null

  constructor(
    private readonly r: HardwareReaders,
    private readonly now: () => Date,
    private readonly log: (line: string) => void
  ) {}

  async get(): Promise<HardwareSummary> {
    return this.last ?? this.refresh()
  }

  refresh(): Promise<HardwareSummary> {
    this.running ??= this.readAll().finally(() => {
      this.running = null
    })
    return this.running
  }

  private async readAll(): Promise<HardwareSummary> {
    const [gpus, displays, mics] = await Promise.all([
      read(async () =>
        (await this.r.gpus()).map((g): HwGpu => ({ name: g.name, vendor: (VENDORS as readonly string[]).includes(g.vendor) ? (g.vendor as HwVendor) : vendorOfName(g.name) }))
      ),
      read(() => this.r.displays()),
      read(() => this.r.mics())
    ])
    for (const [what, r] of [['graphics cards', gpus], ['displays', displays], ['microphones', mics]] as const) {
      if (!r.ok) this.log(`pivottools: reading the ${what} failed: ${r.error}`)
    }
    const facts = { gpus, displays, mics }
    this.last = { ...facts, cable: mics.ok ? mics.value.some(isCableName) : null, features: featureSupport(facts), at: this.now().toISOString() }
    return this.last
  }
}

/** Safe mode and screenshots: a made-up PC (nothing is read). */
export const FAKE_HARDWARE: HardwareReaders = {
  gpus: () => Promise.resolve([{ name: 'NVIDIA GeForce RTX 4070', vendor: 'nvidia' }]),
  displays: () =>
    Promise.resolve([
      { device: '\\\\.\\DISPLAY1', primary: true, width: 1920, height: 1080, hz: 144, maxHz: 165 },
      { device: '\\\\.\\DISPLAY2', primary: false, width: 1920, height: 1080, hz: 60, maxHz: 60 }
    ]),
  mics: () => Promise.resolve(['Microphone (USB Audio Device)', 'CABLE Output (VB-Audio Virtual Cable)'])
}
