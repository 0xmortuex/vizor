import fs from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { MicService, type MicServiceDeps } from '../src/main/mic/service'
import type { MicMeters } from '../src/shared/mic'
import { FAKE_ENGINE, FAST, tempDir, waitFor } from './fixtures/mic-helpers'

// The renderer's files are not part of this tsconfig: load the module by a path tsc does not follow.
const metersPath = '../src/renderer/src/mic-meters'
const { MicMeterUsers } = (await import(/* @vite-ignore */ metersPath)) as {
  MicMeterUsers: new <R>(setSubscribed: (on: boolean) => R) => { hold(): { change: R | undefined; release: () => R | undefined } }
}

const services: MicService[] = []
const dirs: string[] = []
afterEach(async () => {
  for (const s of services.splice(0)) await s.shutdown()
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true })
})

function service() {
  const dir = tempDir()
  dirs.push(dir)
  const meters: MicMeters[] = []
  const deps: MicServiceDeps = {
    dataDir: dir,
    safeMode: true,
    resourcesDir: path.join(dir, 'resources'),
    homeDir: path.join(dir, 'home'),
    execPath: process.execPath,
    ownPids: new Set([process.pid]),
    log: () => undefined,
    listProcesses: () => Promise.resolve([]),
    processPaths: () => Promise.resolve(new Map()),
    pushState: () => undefined,
    pushMeters: (m) => meters.push(m),
    browse: () => Promise.resolve(null),
    manager: FAST
  }
  const s = new MicService(deps)
  s.saveApp({ enginePath: FAKE_ENGINE })
  services.push(s)
  return { s, meters }
}

/** Meters still arrive: more of them within a short wait. */
async function flowing(meters: MicMeters[]): Promise<void> {
  const n = meters.length
  await waitFor(() => meters.length > n + 2, 5000, 'more meters')
}

/** Meters stopped: none arrive during a short wait. */
async function stopped(meters: MicMeters[]): Promise<void> {
  const n = meters.length
  await new Promise((r) => setTimeout(r, 250))
  expect(meters.length).toBe(n)
}

describe('mic meters subscribers (one per window)', () => {
  it('keeps meters flowing while another subscriber stays, stops when the last leaves', async () => {
    const { s, meters } = service()
    s.subscribe(true, 1)
    s.subscribe(true, 2)
    await s.start()
    await flowing(meters)
    s.subscribe(false, 1)
    await flowing(meters)
    s.subscribe(false, 2)
    await stopped(meters)
  })

  it('a dropped subscriber (window destroyed) stops the meters when it was the last', async () => {
    const { s, meters } = service()
    s.subscribe(true, 7)
    await s.start()
    await flowing(meters)
    s.dropSubscriber(7)
    await stopped(meters)
  })

  it('reading the snapshot leaves the subscribers alone', async () => {
    const { s, meters } = service()
    await s.start()
    s.snapshot()
    await stopped(meters) // reading never subscribes
    s.subscribe(true, 3)
    await flowing(meters)
    s.snapshot()
    await flowing(meters) // nor unsubscribes
  })
})

describe('MicMeterUsers (renderer: one count per window)', () => {
  it('sends exactly one true and one false for nested and overlapping users', () => {
    const sent: boolean[] = []
    const users = new MicMeterUsers((on) => {
      sent.push(on)
      return on ? 'sub' : 'unsub'
    })
    const a = users.hold()
    expect(a.change).toBe('sub') // the first user's hold made the call
    const b = users.hold() // nested in a
    expect(b.change).toBeUndefined()
    expect(b.release()).toBeUndefined()
    const c = users.hold() // overlaps a's end
    a.release()
    expect(c.release()).toBe('unsub') // the last user out made the call
    expect(sent).toEqual([true, false])
    // a later user subscribes again
    const d = users.hold()
    d.release()
    expect(sent).toEqual([true, false, true, false])
  })

  it('refuses a second release of the same hold', () => {
    const users = new MicMeterUsers(() => undefined)
    const a = users.hold()
    a.release()
    expect(() => a.release()).toThrow('released twice')
  })
})
