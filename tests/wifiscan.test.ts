/**
 * wifiscan: the network-scan rhythm rule (pure) and "Pause scanning while I play" with a fake WLAN backend:
 * pause at game start, back on at the last game's exit, at quit and at the next start after a crash; a refusing
 * driver is said plainly and nothing stays changed.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { correlateSpikes, scanRhythm, WIFI_READ_INTERVAL_MS, type WifiReading } from '../src/shared/wifi'
import type { PingSample } from '../src/shared/types'
import { i18nFor } from '../src/shared/i18n'
import { WifiScanPause, WIFISCAN_TARGET } from '../src/main/netq/wifi-scan-pause'
import { MemoryWlan } from '../src/main/netq/wlan-win'
import { ChangeJournal } from '../src/main/restore/journal'
import { RestoreService } from '../src/main/restore/service'

const en = i18nFor('en')
const tr = i18nFor('tr')

/** A small deterministic random source (mulberry32). */
function rng(seed: number): () => number {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let x = Math.imul(a ^ (a >>> 15), 1 | a)
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296
  }
}

describe('scanRhythm', () => {
  it('finds spikes that come about every 60 s, with jitter, a missed scan and two random extras', () => {
    const r = rng(1)
    const at = Array.from({ length: 12 }, (_, i) => 1_000_000 + i * 60_000 + (r() - 0.5) * 3000).filter((_, i) => i !== 5)
    at.push(1_000_000 + 130_000, 1_000_000 + 400_000)
    const rhythm = scanRhythm(at)
    expect(rhythm).not.toBeNull()
    expect(Math.round((rhythm?.periodMs ?? 0) / 1000)).toBeGreaterThanOrEqual(58)
    expect(Math.round((rhythm?.periodMs ?? 0) / 1000)).toBeLessThanOrEqual(62)
    expect(rhythm?.spikes).toBe(13)
    expect(rhythm?.onBeat).toBe(11)
  })

  it('counts spike samples a second apart as one spike', () => {
    const at = Array.from({ length: 8 }, (_, i) => [i * 30_000, i * 30_000 + 1000, i * 30_000 + 2000]).flat()
    expect(scanRhythm(at)).toEqual({ spikes: 8, onBeat: 8, periodMs: 30_000 })
  })

  it('says nothing about random spikes', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const r = rng(seed)
      let t = 0
      const at: number[] = []
      for (let i = 0; i < 15; i++) {
        t += 6000 - Math.log(1 - r()) * 54_000 // at least 6 s apart, about one a minute
        at.push(t)
      }
      expect(scanRhythm(at), `seed ${seed}`).toBeNull()
    }
  })

  it('needs at least 6 spikes', () => {
    expect(scanRhythm([0, 60_000, 120_000, 180_000, 240_000])).toBeNull()
    expect(scanRhythm([0, 60_000, 120_000, 180_000, 240_000, 300_000])).not.toBeNull()
  })

  it('ignores a rhythm outside 20 s to 3 minutes', () => {
    expect(scanRhythm(Array.from({ length: 20 }, (_, i) => i * 10_000))).toBeNull()
    expect(scanRhythm(Array.from({ length: 8 }, (_, i) => i * 300_000))).toBeNull()
  })
})

describe('the scan cause on the lag card', () => {
  const readings = (count: number): WifiReading[] =>
    Array.from({ length: count }, (_, i) => ({ at: 100_000 + i * WIFI_READ_INTERVAL_MS, ssidMask: 'w-net', bssidMask: 'w-ap1', band: '5', channel: 44, radio: null, signalPercent: 90, rxMbps: 800, txMbps: 800 }))
  function pings(rs: WifiReading[], everyMs: number): PingSample[] {
    const out: PingSample[] = []
    const start = (rs[0] as WifiReading).at - 2500
    const end = (rs[rs.length - 1] as WifiReading).at + 2500
    for (let t = start; t < end; t += 1000) out.push({ at: t, ms: (t - start) % everyMs < 1000 && t > start ? 350 : 20 })
    return out
  }

  it('says Yes with the counts and the period, and mentions Windows Location only when it is on', () => {
    const rs = readings(150)
    const c = correlateSpikes(rs, pings(rs, 60_000), en.t, false)
    expect(c.status).toBe('lines-up')
    const scan = c.causes.find((x) => x.id === 'scan')
    expect(scan?.text).toBe('12 of 12 lag spikes came about every 60 s, in time with the Wi-Fi network scans Windows runs in the background.')
    expect(c.causes.map((x) => x.id)).toEqual(['scan'])
    expect(correlateSpikes(rs, pings(rs, 60_000), en.t, true).causes[0]?.text).toContain('Windows Location is on')
    expect(correlateSpikes(rs, pings(rs, 60_000), tr.t, true).causes[0]?.text).toContain('Windows Konum açık')
  })

  it('has no scan cause for a few spikes', () => {
    const rs = readings(60)
    const c = correlateSpikes(rs, pings(rs, 60_000), en.t, true)
    expect(c.causes.some((x) => x.id === 'scan')).toBe(false)
  })
})

describe('Pause scanning while I play', () => {
  let dir: string
  let journal: ChangeJournal
  let seq = 0
  const game = { id: 'g1', name: 'Arc Raiders' }
  const other = { id: 'g2', name: 'Valorant' }
  const GUID = '0123456789abcdef0123456789abcdef'

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vizor-wifiscan-'))
    seq = 0
    journal = new ChangeJournal({ filePath: path.join(dir, 'journal.json'), now: () => new Date(), newId: () => `j${seq++}`, context: () => null, onProblem: () => undefined })
  })
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true })
  })
  const make = (wlan: MemoryWlan, file = path.join(dir, 'wifiscan.json')): WifiScanPause =>
    new WifiScanPause({ filePath: file, wlan, recorder: journal, now: () => new Date('2026-12-16T10:00:00Z'), log: () => undefined })

  it('changes nothing while the switch is off', async () => {
    const wlan = new MemoryWlan()
    const s = make(wlan)
    await s.gameStarted(game)
    expect(wlan.scan.get(GUID)).toBe(true)
    expect(journal.entries()).toEqual([])
  })

  it('pauses at game start, journal first, and turns it back on when the last game closes', async () => {
    const wlan = new MemoryWlan()
    const s = make(wlan)
    await s.setEnabled(true)
    await s.gameStarted(game)
    expect(wlan.scan.get(GUID)).toBe(false)
    expect(s.state()).toEqual({ enabled: true, paused: true, problem: null, loadError: null })
    expect(journal.entries()[0]).toMatchObject({ source: 'wifiscan', target: WIFISCAN_TARGET, status: 'applied', ref: { guids: [GUID] } })
    await s.gameStarted(other)
    expect(await s.gameExited(game)).toEqual([])
    expect(wlan.scan.get(GUID)).toBe(false) // another game still runs
    expect(await s.gameExited(other)).toEqual([])
    expect(wlan.scan.get(GUID)).toBe(true)
    expect(wlan.closed).toBe(1)
    expect(s.state().paused).toBe(false)
    expect(journal.entries()[0]?.status).toBe('restored')
  })

  it('turns it back on when Vizor quits', async () => {
    const wlan = new MemoryWlan()
    const s = make(wlan)
    await s.setEnabled(true)
    await s.gameStarted(game)
    expect(await s.shutdown()).toEqual([])
    expect(wlan.scan.get(GUID)).toBe(true)
    expect(s.state().paused).toBe(false)
  })

  it('turns it back on at the next start when the last run stopped while it was paused', async () => {
    const wlan = new MemoryWlan()
    await make(wlan).setEnabled(true)
    await make(wlan).gameStarted(game)
    // Vizor crashed; the WLAN service kept the setting (the worst case).
    expect(wlan.scan.get(GUID)).toBe(false)
    const next = make(wlan)
    expect(next.state().paused).toBe(true)
    expect(await next.recoverOnStartup()).toEqual([])
    expect(wlan.scan.get(GUID)).toBe(true)
    expect(next.state().paused).toBe(false)
    expect(journal.entries()[0]).toMatchObject({ status: 'restored', note: 'Turned back on at start-up (the app had stopped while it was paused).' })
  })

  it('does nothing at start-up when nothing was left paused', async () => {
    const wlan = new MemoryWlan()
    expect(await make(wlan).recoverOnStartup()).toEqual([])
    expect(wlan.closed).toBe(0)
  })

  it('skips a Wi-Fi that disconnected meanwhile (Windows turned scanning on by itself)', async () => {
    const wlan = new MemoryWlan()
    const s = make(wlan)
    await s.setEnabled(true)
    await s.gameStarted(game)
    wlan.guids = []
    expect(await s.gameExited(game)).toEqual([])
    expect(s.state().paused).toBe(false)
  })

  it('keeps the record when scanning could not be turned back on, and tries again at quit', async () => {
    const wlan = new MemoryWlan()
    const s = make(wlan)
    await s.setEnabled(true)
    await s.gameStarted(game)
    wlan.refuseOn = 5
    expect(await s.gameExited(game)).toHaveLength(1)
    expect(s.state().paused).toBe(true)
    expect(wlan.closed).toBe(0) // the client that paused it stays open until it is back on
    wlan.refuseOn = null
    expect(await s.shutdown()).toEqual([])
    expect(wlan.scan.get(GUID)).toBe(true)
    expect(s.state().paused).toBe(false)
    expect(wlan.closed).toBe(1)
  })

  it('says plainly when the driver refuses, and leaves nothing changed', async () => {
    const wlan = new MemoryWlan()
    wlan.refuse = 50
    const s = make(wlan)
    await s.setEnabled(true)
    await expect(s.gameStarted(game)).rejects.toThrow('Your Wi-Fi driver refused to pause scanning (Windows error 50). Nothing was changed.')
    expect(wlan.scan.get(GUID)).toBe(true)
    expect(s.state()).toMatchObject({ paused: false, problem: 'Your Wi-Fi driver refused to pause scanning (Windows error 50). Nothing was changed.' })
    expect(journal.entries()[0]).toMatchObject({ status: 'failed', failedAt: 'apply' })
  })

  it('says so when the driver accepts the request but keeps scanning', async () => {
    const wlan = new MemoryWlan()
    wlan.ignore = true
    const s = make(wlan)
    await s.setEnabled(true)
    await expect(s.gameStarted(game)).rejects.toThrow('the driver accepted the request but kept scanning')
    expect(s.state().paused).toBe(false)
  })

  it('turning the switch off while paused turns scanning back on now; on while a game runs pauses now', async () => {
    const wlan = new MemoryWlan()
    const s = make(wlan)
    await s.gameStarted(game)
    expect(wlan.scan.get(GUID)).toBe(true)
    await s.setEnabled(true)
    expect(wlan.scan.get(GUID)).toBe(false)
    await s.setEnabled(false)
    expect(wlan.scan.get(GUID)).toBe(true)
    expect(s.state()).toMatchObject({ enabled: false, paused: false })
  })

  it('Doctor › History reads it and undoes it', async () => {
    const wlan = new MemoryWlan()
    const s = make(wlan)
    const restore = new RestoreService({ journal, now: () => new Date(), safeMode: false, log: () => undefined })
    restore.register(s.owner())
    await s.setEnabled(true)
    await s.gameStarted(game)
    const id = journal.entries()[0]?.id as string
    expect(await s.owner().current(journal.entries()[0] as never)).toBe('Scanning paused')
    const r = await restore.undoOne(id)
    expect(r.result).toBe('restored')
    expect(wlan.scan.get(GUID)).toBe(true)
    expect(s.state().paused).toBe(false)
  })
})
