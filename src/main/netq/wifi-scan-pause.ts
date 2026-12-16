/**
 * wifiscan: "Pause scanning while I play". Keeps wifiscan.json (the switch, what is paused now, the last problem).
 *
 * When a game starts (switch on) it pauses Windows' background Wi-Fi scanning on each connected interface where
 * it is on, journal first, and reads it back. When the last game closes, when Vizor quits, and at the next start
 * after a crash, it turns scanning back on and closes its WLAN client. Windows also turns scanning back on by
 * itself when the Wi-Fi disconnects. A driver that refuses is said plainly on the card and as an app error.
 * Every call runs through one queue.
 */
import { createDefaultWifiScanFile, WIFISCAN_FILE_VERSION, wifiScanFileSchema, type WifiScanFile, type WifiScanPauseState } from '../../shared/wifi'
import type { JournalEntry } from '../../shared/restore'
import type { ChangeRecorder } from '../restore/types'
import type { RestoreOwner } from '../restore/service'
import { VersionedStore, type VersionedFileSpec } from '../versioned-store'
import { WlanError, type WlanBackend } from './wlan-win'
import { t } from '../i18n'

export const WIFISCAN_SPEC: VersionedFileSpec<WifiScanFile> = {
  label: 'wifiscan.json',
  version: WIFISCAN_FILE_VERSION,
  schema: wifiScanFileSchema,
  migrations: {},
  createDefault: createDefaultWifiScanFile
}

/** The journal target (one entry covers every connected interface). */
export const WIFISCAN_TARGET = 'WLAN background scan'

export interface WifiScanDeps {
  filePath: string
  wlan: WlanBackend
  recorder: ChangeRecorder
  now: () => Date
  log: (line: string) => void
  changed?: () => void
}

interface GameRef {
  id: string
  name: string
}

const msg = (err: unknown): string => (err instanceof Error ? err.message : String(err))
const why = (err: unknown): string => (err instanceof WlanError ? t('network.ws.scan.code', { code: err.code }) : msg(err))

export class WifiScanPause {
  private readonly store: VersionedStore<WifiScanFile>
  private chain: Promise<unknown> = Promise.resolve()
  private readonly running = new Map<string, string>()

  constructor(private readonly d: WifiScanDeps) {
    this.store = VersionedStore.open(d.filePath, WIFISCAN_SPEC)
  }

  state(): WifiScanPauseState {
    const f = this.store.get()
    return { enabled: f.enabled, paused: f.active !== null, problem: f.problem, loadError: this.store.loadError }
  }

  private queue<T>(work: () => Promise<T>): Promise<T> {
    const run = this.chain.then(work)
    this.chain = run.then(
      () => undefined,
      () => undefined
    )
    return run
  }

  private update(patch: Partial<WifiScanFile>): void {
    this.store.update((f) => ({ ...f, ...patch }))
    this.d.changed?.()
  }

  /** The switch. Turning it off while scanning is paused turns scanning back on now. */
  setEnabled(enabled: boolean): Promise<WifiScanPauseState> {
    return this.queue(async () => {
      if (this.store.loadError) throw new Error(t('network.ws.scan.broken', { error: this.store.loadError }))
      this.update({ enabled, problem: null })
      this.d.log(`wifiscan: switch ${enabled ? 'on' : 'off'}`)
      if (!enabled) {
        const left = await this.resume('exit')
        if (left.length > 0) throw new Error(left.join(' '))
      } else if (this.running.size > 0) {
        const [id, name] = [...this.running][0] as [string, string]
        await this.pause({ id, name })
      }
      return this.state()
    })
  }

  /** A game runs. Raises (with a plain reason) when scanning could not be paused; the caller reports it. */
  gameStarted(game: GameRef): Promise<void> {
    this.running.set(game.id, game.name)
    return this.queue(async () => {
      if (!this.running.has(game.id)) return // it closed while waiting in the queue
      await this.pause(game)
    })
  }

  private async pause(game: GameRef): Promise<void> {
    const f = this.store.get()
    if (!f.enabled || f.active) return
    if (this.store.loadError) throw new Error(t('network.ws.scan.broken', { error: this.store.loadError }))
    const guids = this.d.wlan.connected().filter((g) => this.d.wlan.scanOn(g))
    if (guids.length === 0) {
      this.d.log(`wifiscan: ${game.name}: no connected Wi-Fi with scanning on, nothing to pause`)
      return
    }
    // Raises when the journal cannot be written: then nothing is changed.
    const jid = this.d.recorder.begin({
      source: 'wifiscan',
      what: t('network.ws.scan.journal', { game: game.name }),
      target: WIFISCAN_TARGET,
      before: t('network.ws.scan.valueOn'),
      after: t('network.ws.scan.valueOff'),
      reversible: 'yes',
      ref: { guids }
    })
    this.update({ active: { guids, gameName: game.name.slice(0, 120), startedAt: this.d.now().toISOString(), journalId: jid } })
    try {
      for (const g of guids) {
        this.d.wlan.setScan(g, false)
        if (this.d.wlan.scanOn(g)) throw new Error(t('network.ws.scan.ignored'))
      }
    } catch (err) {
      const text = t('network.ws.scan.refused', { error: why(err) })
      this.d.recorder.failed(jid, text)
      this.d.log(`wifiscan: ${game.name}: could not pause scanning: ${msg(err)}`)
      // Closing the client takes back whatever was set before the refusal.
      const left = await this.resume('exit')
      this.update({ problem: [text, ...left].join(' ').slice(0, 600) })
      throw new Error(text, { cause: err })
    }
    this.d.recorder.applied(jid)
    this.update({ problem: null })
    this.d.log(`wifiscan: ${game.name}: background scanning paused on ${guids.length} interface(s)`)
  }

  /** A game closed: when it was the last one running, scanning goes back on. Returns what could not be put back. */
  gameExited(game: GameRef): Promise<string[]> {
    this.running.delete(game.id)
    return this.queue(async () => (this.running.size > 0 ? [] : this.resume('exit')))
  }

  /** Vizor quits. */
  shutdown(): Promise<string[]> {
    this.running.clear()
    return this.queue(() => this.resume('exit'))
  }

  /** Start-up: scanning the last run left paused (a crash, Windows shutting down) is turned back on. */
  recoverOnStartup(): Promise<string[]> {
    return this.queue(() => this.resume('recover'))
  }

  /**
   * Scanning back on for each interface still connected (a disconnect already turned it on), checked with the
   * same client, then the client is closed. On failure the record stays, so game exit, quit or the next start
   * tries again.
   */
  private async resume(reason: 'exit' | 'recover'): Promise<string[]> {
    const a = this.store.get().active
    if (!a) return []
    try {
      const connected = this.d.wlan.connected()
      const mine = a.guids.filter((x) => connected.includes(x))
      for (const g of mine) {
        if (!this.d.wlan.scanOn(g)) this.d.wlan.setScan(g, true)
      }
      const still = mine.filter((g) => !this.d.wlan.scanOn(g))
      if (still.length > 0) throw new Error(t('network.ws.scan.stillOff'))
      this.d.wlan.close()
    } catch (err) {
      const text = t('network.ws.scan.notBack', { error: why(err) })
      this.d.recorder.reverted('wifiscan', WIFISCAN_TARGET, { ok: false, error: text })
      this.d.log(`wifiscan: could not turn scanning back on: ${msg(err)}`)
      this.update({ problem: text.slice(0, 600) })
      return [text]
    }
    this.d.recorder.reverted('wifiscan', WIFISCAN_TARGET, { ok: true, ...(reason === 'recover' ? { note: t('network.ws.scan.recovered') } : {}) })
    this.update({ active: null })
    this.d.log(`wifiscan: background scanning back on${reason === 'recover' ? ' (after the app stopped)' : ''}`)
    return []
  }

  /** How Doctor > History reads and undoes this change. */
  owner(): RestoreOwner {
    return {
      source: 'wifiscan',
      current: async () => {
        const guids = this.d.wlan.connected()
        if (guids.length === 0) return null
        return t(guids.every((g) => this.d.wlan.scanOn(g)) ? 'network.ws.scan.valueOn' : 'network.ws.scan.valueOff')
      },
      hasRecord: async (e: JournalEntry) => this.store.get().active?.journalId === e.id,
      undo: (e: JournalEntry) =>
        this.queue(async () => {
          if (this.store.get().active?.journalId !== e.id) {
            // Not paused by this run: closing the client is all that is left to do.
            this.d.wlan.close()
            return
          }
          const left = await this.resume('exit')
          if (left.length > 0) throw new Error(left.join(' '))
        })
    }
  }
}
