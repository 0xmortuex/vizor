/**
 * hpeq: the Headphone EQ service. Keeps hpeq.json (on or off, the model and its checked correction, the
 * device), downloads the AutoEq model list and corrections into Vizor's data folder (autoeq-cache), and
 * writes vizor-headphone.txt / its Include line in Equalizer APO's config folder through footeq's eapo.ts.
 *
 * Rules (the same as the Game EQ):
 *  - Nothing is written in EAPO's folder until the owner turns it on. Off removes the line and empties the file.
 *  - The file is written first and the Include line after, so config.txt never points at a missing file.
 *  - A downloaded file is checked strictly before anything is written; a refused file changes nothing.
 *  - A model can only be chosen from the downloaded list (its path is never taken from the page as it is).
 *  - Compare writes the file without the correction for a moment; it ends with Compare again, at quit, and,
 *    after a crash, at the next start (`start`).
 *  - Every failure raises with the reason in plain words.
 */
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { hasInclude, type EqDevice } from '../../shared/footeq'
import {
  AUTOEQ_INDEX_CACHE,
  AUTOEQ_INDEX_MAX_BYTES,
  AUTOEQ_INDEX_URL,
  AUTOEQ_PROFILE_MAX_BYTES,
  createDefaultHpEqFile,
  EAPO_HPEQ_BACKUP_FILE,
  EAPO_HPEQ_FILE,
  hpEapoText,
  hpEqFileSchema,
  HPEQ_FILE_VERSION,
  hpPreamp,
  parseIndex,
  parseParametricEq,
  profileUrl,
  sameModel,
  searchModels,
  type HpEqFile,
  type HpEqState,
  type HpModel,
  type HpSearchResult
} from '../../shared/hpeq'
import { writeTextFileAtomic } from '../json-file'
import { VersionedStore, type VersionedFileSpec } from '../versioned-store'
import { t } from '../i18n'
import { addIncludeLine, readConfig, readVizorFile, removeIncludeLine, writeVizorFile, type EapoFinder, type EapoLocation } from '../footeq/eapo'
import type { AutoEqSource } from './source'

export const HPEQ_SPEC: VersionedFileSpec<HpEqFile> = {
  label: 'hpeq.json',
  version: HPEQ_FILE_VERSION,
  schema: hpEqFileSchema,
  migrations: {},
  createDefault: createDefaultHpEqFile
}

export interface HpEqDeps {
  filePath: string
  /** autoeq-cache in Vizor's data folder. */
  cacheDir: string
  finder: EapoFinder
  source: AutoEqSource
  safeMode: boolean
  now: () => Date
  log: (line: string) => void
  changed?: () => void
}

const msg = (err: unknown): string => (err instanceof Error ? err.message : String(err))

export class HpEqService {
  private readonly store: VersionedStore<HpEqFile>
  private loc: EapoLocation | null = null
  private models: HpModel[] | null = null
  private comparing = false

  constructor(private readonly d: HpEqDeps) {
    this.store = VersionedStore.open(d.filePath, HPEQ_SPEC)
  }

  // ---- paths ------------------------------------------------------------------------------------------

  private get indexFile(): string {
    return path.join(this.d.cacheDir, AUTOEQ_INDEX_CACHE)
  }

  private profileFile(model: HpModel): string {
    const id = crypto.createHash('sha1').update(`${model.source}\n${model.path}`).digest('hex').slice(0, 16)
    return path.join(this.d.cacheDir, 'profiles', `${id}.txt`)
  }

  private writeCache(file: string, text: string): void {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true })
      writeTextFileAtomic(file, text)
    } catch (err) {
      throw new Error(t('footeq.err.write', { file, error: msg(err) }), { cause: err })
    }
  }

  // ---- reading ----------------------------------------------------------------------------------------

  async refresh(): Promise<HpEqState> {
    this.loc = await this.d.finder.locate()
    return this.state()
  }

  async state(): Promise<HpEqState> {
    const loc = this.loc ?? (await this.d.finder.locate())
    this.loc = loc
    const file = this.store.get()
    let includePresent: boolean | null = null
    let configProblem: string | null = null
    let written: string | null = null
    if (loc.status === 'found' && loc.configDir !== null) {
      try {
        includePresent = hasInclude(readConfig(loc.configDir), EAPO_HPEQ_FILE)
        written = readVizorFile(loc.configDir, EAPO_HPEQ_FILE)
      } catch (err) {
        configProblem = msg(err)
      }
    }
    const profileFile = file.model ? this.profileFile(file.model) : null
    let rawProfile: string | null = null
    if (profileFile !== null) {
      try {
        rawProfile = fs.readFileSync(profileFile, 'utf8')
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') configProblem ??= t('footeq.err.read', { file: profileFile, error: msg(err) })
      }
    }
    return {
      file,
      eapo: { status: loc.status, configDir: loc.configDir, problem: loc.problem },
      includePresent,
      configProblem,
      comparing: this.comparing,
      preamp: file.profile ? hpPreamp(file.profile) : null,
      paths: { cacheDir: this.d.cacheDir, indexFile: this.indexFile, profileFile, eapoFile: loc.configDir !== null ? path.join(loc.configDir, EAPO_HPEQ_FILE) : null },
      rawProfile,
      written,
      loadError: this.store.loadError,
      safeMode: this.d.safeMode
    }
  }

  // ---- the model list ---------------------------------------------------------------------------------

  /** The list, from the copy in the data folder, else downloaded. */
  private async loadModels(): Promise<HpModel[]> {
    if (this.models) return this.models
    let text: string | null = null
    try {
      text = fs.readFileSync(this.indexFile, 'utf8')
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw new Error(t('footeq.err.read', { file: this.indexFile, error: msg(err) }), { cause: err })
    }
    if (text === null) return this.downloadIndex()
    try {
      this.models = parseIndex(text)
    } catch (err) {
      throw new Error(t('hpeq.err.cacheBroken', { file: this.indexFile, error: msg(err) }), { cause: err })
    }
    return this.models
  }

  private async downloadIndex(): Promise<HpModel[]> {
    this.needFile()
    const text = await this.d.source.fetchText(AUTOEQ_INDEX_URL, AUTOEQ_INDEX_MAX_BYTES)
    let models: HpModel[]
    try {
      models = parseIndex(text)
    } catch (err) {
      throw new Error(t('hpeq.err.badIndex', { error: msg(err) }), { cause: err })
    }
    this.writeCache(this.indexFile, text)
    this.models = models
    this.store.update((f) => ({ ...f, indexFetchedAt: this.d.now().toISOString() }))
    this.d.log(`hpeq: downloaded the AutoEq model list (${models.length} models) to ${this.indexFile}`)
    return models
  }

  async search(query: string): Promise<HpSearchResult> {
    const models = await this.loadModels()
    return { ...searchModels(models, query), indexFetchedAt: this.store.get().indexFetchedAt }
  }

  /** Download the model list again. */
  async refreshIndex(): Promise<HpEqState> {
    await this.downloadIndex()
    this.d.changed?.()
    return this.state()
  }

  // ---- choosing ---------------------------------------------------------------------------------------

  private needFile(): void {
    if (this.store.loadError) throw new Error(t('hpeq.err.broken', { error: this.store.loadError }))
  }

  private async configDir(): Promise<string> {
    const loc = this.loc ?? (await this.refresh()).eapo
    if (loc.status !== 'found' || loc.configDir === null) throw new Error(loc.problem ?? t('footeq.err.notInstalled'))
    return loc.configDir
  }

  private writeEapo(dir: string, f: HpEqFile, bypass: boolean): void {
    if (!f.model || !f.profile) throw new Error(t('hpeq.err.noModel'))
    writeVizorFile(dir, hpEapoText(f.model, f.profile, f.device, bypass), EAPO_HPEQ_FILE)
  }

  /** Download and check the model's correction, then keep it. When on, the file in EAPO's folder is rewritten. */
  async choose(model: HpModel): Promise<HpEqState> {
    this.needFile()
    const known = (await this.loadModels()).find((m) => sameModel(m, model))
    if (!known) throw new Error(t('hpeq.err.unknownModel', { name: model.name }))
    const text = await this.d.source.fetchText(profileUrl(known), AUTOEQ_PROFILE_MAX_BYTES)
    let profile
    try {
      profile = parseParametricEq(text)
    } catch (err) {
      throw new Error(t('hpeq.err.badProfile', { name: known.name, error: msg(err) }), { cause: err })
    }
    const next = hpEqFileSchema.parse({ ...this.store.get(), model: known, profile, profileFetchedAt: this.d.now().toISOString() })
    if (next.enabled) {
      this.comparing = false
      this.writeEapo(await this.configDir(), next, false)
    }
    this.writeCache(this.profileFile(known), text)
    this.store.update(() => next)
    this.d.log(`hpeq: chose ${known.name} (${known.source}), ${profile.filters.length} filters, preamp ${hpPreamp(profile)} dB`)
    this.d.changed?.()
    return this.state()
  }

  async setDevice(device: EqDevice | null): Promise<HpEqState> {
    this.needFile()
    const next = hpEqFileSchema.parse({ ...this.store.get(), device })
    if (next.enabled) this.writeEapo(await this.configDir(), next, this.comparing)
    this.store.update(() => next)
    this.d.changed?.()
    return this.state()
  }

  // ---- on / off / compare -----------------------------------------------------------------------------

  async setEnabled(on: boolean): Promise<HpEqState> {
    this.needFile()
    const loc = (await this.refresh()).eapo
    if (!on && loc.status === 'missing') {
      // EAPO was uninstalled: its folder (and Vizor's line in it) went with it.
      this.comparing = false
      this.store.update((f) => ({ ...f, enabled: false }))
      this.d.log('hpeq: turned off (Equalizer APO is not installed any more)')
      this.d.changed?.()
      return this.state()
    }
    const dir = await this.configDir()
    this.comparing = false
    if (on) {
      const f = this.store.get()
      this.writeEapo(dir, f, false)
      const added = addIncludeLine(dir, EAPO_HPEQ_FILE, EAPO_HPEQ_BACKUP_FILE)
      this.store.update((x) => ({ ...x, enabled: true }))
      this.d.log(`hpeq: on in ${dir}${added ? ` (line added to config.txt, copy kept as ${EAPO_HPEQ_BACKUP_FILE})` : ' (the line was already there)'}`)
    } else {
      const removed = removeIncludeLine(dir, EAPO_HPEQ_FILE)
      writeVizorFile(dir, '', EAPO_HPEQ_FILE)
      this.store.update((x) => ({ ...x, enabled: false }))
      this.d.log(`hpeq: off${removed ? ' (line removed from config.txt)' : ' (the line was not in config.txt)'}`)
    }
    this.d.changed?.()
    return this.state()
  }

  /** Compare: true bypasses the correction for now, false puts it back. Only while on. */
  async compare(on: boolean): Promise<HpEqState> {
    this.needFile()
    const f = this.store.get()
    if (!f.enabled) throw new Error(t('hpeq.err.notOn'))
    const dir = await this.configDir()
    if (!hasInclude(readConfig(dir), EAPO_HPEQ_FILE)) throw new Error(t('hpeq.err.lineGone'))
    this.writeEapo(dir, f, on)
    this.comparing = on
    this.d.log(`hpeq: compare ${on ? 'on (correction bypassed)' : 'off (correction back)'}`)
    this.d.changed?.()
    return this.state()
  }

  /** At quit: put the correction back when Compare was left on. Synchronous (will-quit). */
  endCompareSync(): void {
    if (!this.comparing) return
    const dir = this.loc?.configDir
    const f = this.store.get()
    this.comparing = false
    if (!dir || !f.enabled) return
    this.writeEapo(dir, f, false)
    this.d.log('hpeq: compare ended at quit (correction back)')
  }

  /**
   * At start: when on, make the file in EAPO's folder match the saved correction (Compare may have been on
   * when Vizor stopped). Changes nothing when it already matches, when off, or when the line is gone.
   */
  async start(): Promise<void> {
    const f = this.store.get()
    if (this.store.loadError || !f.enabled || !f.model || !f.profile) return
    const loc = (await this.refresh()).eapo
    if (loc.status !== 'found' || loc.configDir === null) return
    if (!hasInclude(readConfig(loc.configDir), EAPO_HPEQ_FILE)) return
    const want = hpEapoText(f.model, f.profile, f.device)
    if (readVizorFile(loc.configDir, EAPO_HPEQ_FILE) === want) return
    writeVizorFile(loc.configDir, want, EAPO_HPEQ_FILE)
    this.d.log('hpeq: the headphone file did not match the saved correction (Compare left on?); written again')
  }

  async resetBroken(): Promise<HpEqState> {
    this.store.resetBroken()
    this.d.changed?.()
    return this.state()
  }
}
