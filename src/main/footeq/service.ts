/**
 * footeq: the Game EQ service. Keeps footeq.json (connected or not, the preset now, the custom bands, the
 * device), finds Equalizer APO and writes vizor.txt / the Include line through `eapo.ts`.
 *
 * Rules:
 *  - Nothing is written in EAPO's folder until the owner clicks Connect. Disconnect removes the line and
 *    empties vizor.txt.
 *  - vizor.txt is written first and the Include line after, so config.txt never points at a missing file.
 *  - The preset can be chosen while not connected: it is kept and written at Connect.
 *  - A game profile changes the preset through `profileApply` (refused, with the reason, when Vizor is not
 *    connected) and puts the previous one back through `profileRestore`. The files stay on the disk across a
 *    crash, so putting back after a restart is the same call.
 *  - Every failure raises with the file and Windows' reason.
 */
import path from 'node:path'
import {
  bandsOf,
  autoPreamp,
  createDefaultFootEqFile,
  eapoText,
  endpointGuid,
  FOOTEQ_FILE_VERSION,
  footEqFileSchema,
  footEqPatchSchema,
  hasInclude,
  type EapoInfo,
  type EqPresetId,
  type FootEqFile,
  type FootEqPatch,
  type FootEqState
} from '../../shared/footeq'
import type { OutputDeviceBackend } from '../audio/output-device'
import { VersionedStore, type VersionedFileSpec } from '../versioned-store'
import { t } from '../i18n'
import { addIncludeLine, readConfig, removeIncludeLine, writeVizorFile, type EapoFinder } from './eapo'

export const FOOTEQ_SPEC: VersionedFileSpec<FootEqFile> = {
  label: 'footeq.json',
  version: FOOTEQ_FILE_VERSION,
  schema: footEqFileSchema,
  migrations: {},
  createDefault: createDefaultFootEqFile
}

export interface FootEqDeps {
  filePath: string
  finder: EapoFinder
  /** The playback devices (the default one is checked for EAPO). */
  output: OutputDeviceBackend
  safeMode: boolean
  log: (line: string) => void
  /** The state changed (the page reads it again). */
  changed?: () => void
}

const msg = (err: unknown): string => (err instanceof Error ? err.message : String(err))

export class FootEqService {
  private readonly store: VersionedStore<FootEqFile>
  private eapo: EapoInfo | null = null

  constructor(private readonly d: FootEqDeps) {
    this.store = VersionedStore.open(d.filePath, FOOTEQ_SPEC)
  }

  // ---- reading ----------------------------------------------------------------------------------------

  /** Look for EAPO again (the registry, config.txt, the default device). */
  async refresh(): Promise<FootEqState> {
    const loc = await this.d.finder.locate()
    const device = await this.deviceStatus()
    this.eapo = { status: loc.status, configDir: loc.configDir, problem: loc.problem, device }
    return this.state()
  }

  private async deviceStatus(): Promise<EapoInfo['device']> {
    let name: string | null
    let guid: string | null
    try {
      const list = await this.d.output.list()
      const id = list.console
      name = list.devices.find((x) => x.id === id)?.name ?? null
      guid = id !== null ? endpointGuid(id) : null
    } catch (err) {
      return { name: null, status: 'unknown', why: t('footeq.device.listFailed', { error: msg(err) }) }
    }
    if (guid === null) return { name, status: 'unknown', why: t('footeq.device.noDefault') }
    let guids: string[] | null
    try {
      guids = await this.d.finder.deviceGuids()
    } catch (err) {
      return { name, status: 'unknown', why: t('footeq.device.regFailed', { error: msg(err) }) }
    }
    if (guids === null) return { name, status: 'no', why: null }
    return { name, status: guids.includes(guid.toLowerCase()) ? 'yes' : 'no', why: null }
  }

  async state(): Promise<FootEqState> {
    const eapo = this.eapo ?? (await this.refresh()).eapo
    const file = this.store.get()
    let includePresent: boolean | null = null
    let configProblem: string | null = null
    if (eapo.status === 'found' && eapo.configDir !== null) {
      try {
        includePresent = hasInclude(readConfig(eapo.configDir))
      } catch (err) {
        configProblem = msg(err)
      }
    }
    const bands = bandsOf(file.active, file.custom)
    return { file, eapo, includePresent, configProblem, bands, preamp: autoPreamp(bands), loadError: this.store.loadError, safeMode: this.d.safeMode }
  }

  /** The preset now (for the game profile). */
  activePreset(): EqPresetId {
    return this.store.get().active
  }

  // ---- connecting -------------------------------------------------------------------------------------

  private async configDir(): Promise<string> {
    const eapo = this.eapo ?? (await this.refresh()).eapo
    if (eapo.status !== 'found' || eapo.configDir === null) throw new Error(eapo.problem ?? t('footeq.err.notInstalled'))
    return eapo.configDir
  }

  private writePreset(dir: string, f: FootEqFile): void {
    writeVizorFile(dir, eapoText(f.active, f.custom, f.device))
  }

  /** Is Vizor's line in config.txt now? Raises with the reason when it is not (or EAPO is not there). */
  private async connectedDir(): Promise<string> {
    const dir = await this.configDir()
    if (!this.store.get().connected || !hasInclude(readConfig(dir))) throw new Error(t('footeq.err.notConnected'))
    return dir
  }

  async connect(): Promise<FootEqState> {
    this.needFile()
    await this.refresh()
    const dir = await this.configDir()
    this.writePreset(dir, this.store.get())
    const added = addIncludeLine(dir)
    this.store.update((f) => ({ ...f, connected: true }))
    this.d.log(`footeq: connected to Equalizer APO in ${dir}${added ? ` (line added to ${path.join(dir, 'config.txt')}, copy kept)` : ' (the line was already there)'}`)
    this.d.changed?.()
    return this.state()
  }

  async disconnect(): Promise<FootEqState> {
    this.needFile()
    const eapo = (await this.refresh()).eapo
    if (eapo.status === 'missing') {
      // EAPO was uninstalled: its folder (and Vizor's line in it) went with it.
      this.store.update((f) => ({ ...f, connected: false }))
      this.d.log('footeq: disconnected (Equalizer APO is not installed any more)')
      this.d.changed?.()
      return this.state()
    }
    const dir = await this.configDir()
    const removed = removeIncludeLine(dir)
    writeVizorFile(dir, '')
    this.store.update((f) => ({ ...f, connected: false }))
    this.d.log(`footeq: disconnected from Equalizer APO${removed ? ' (line removed from config.txt)' : ' (the line was not in config.txt)'}`)
    this.d.changed?.()
    return this.state()
  }

  // ---- choosing ---------------------------------------------------------------------------------------

  private needFile(): void {
    if (this.store.loadError) throw new Error(t('footeq.err.broken', { error: this.store.loadError }))
  }

  /** Save `next` and, when connected, write vizor.txt. The file is saved only when the write worked. */
  private async save(change: (f: FootEqFile) => FootEqFile): Promise<FootEqState> {
    this.needFile()
    const next = footEqFileSchema.parse(change(structuredClone(this.store.get())))
    if (next.connected) this.writePreset(await this.configDir(), next)
    this.store.update(() => next)
    this.d.changed?.()
    return this.state()
  }

  choose(id: EqPresetId): Promise<FootEqState> {
    return this.save((f) => ({ ...f, active: id }))
  }

  update(patch: FootEqPatch): Promise<FootEqState> {
    const p = footEqPatchSchema.parse(patch)
    return this.save((f) => ({ ...f, ...(p.custom !== undefined ? { custom: p.custom } : {}), ...(p.device !== undefined ? { device: p.device } : {}) }))
  }

  async resetBroken(): Promise<FootEqState> {
    this.store.resetBroken()
    this.d.changed?.()
    return this.state()
  }

  // ---- the game profile step --------------------------------------------------------------------------

  /** Raises with the reason when a profile cannot change the preset now. */
  async profileReady(): Promise<void> {
    this.needFile()
    await this.connectedDir()
  }

  /** Switch to `id` for a game. Raises (nothing changed) when Vizor is not connected to EAPO. */
  async profileApply(id: EqPresetId): Promise<void> {
    this.needFile()
    const dir = await this.connectedDir()
    const next = { ...this.store.get(), active: id }
    this.writePreset(dir, next)
    this.store.update(() => next)
    this.d.changed?.()
  }

  /** Put the preset from before the game back. When Vizor was disconnected meanwhile it is only saved. */
  async profileRestore(id: EqPresetId): Promise<void> {
    await this.save((f) => ({ ...f, active: id }))
  }
}
