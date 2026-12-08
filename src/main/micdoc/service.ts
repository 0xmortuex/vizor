/**
 * micdoc: "Windows audio is broken for this mic". When the voice changer cannot open a microphone, or the
 * microphone engine stays silent after its own restarts, this service looks (read-only) at the mic's Windows
 * endpoint: is it enabled, which audio effect plugins (APOs) sit on it. The Audio page and the Doctor show
 * what it found, with two actions:
 *
 *   - open Windows' sound settings, where the person turns "Audio enhancements" off for that mic;
 *   - "Restart Windows audio": the admin helper's `audio.restartServices` (AudioEndpointBuilder and
 *     Audiosrv). Vizor's own microphone engine and voice changer are stopped first and started again
 *     afterwards when they were running. Every step's result is reported.
 *
 * Everything that touches the system is injected: tests and safe mode use fakes, and nothing on the PC is
 * changed by reading.
 */
import type { DoctorCheck } from '../../shared/doctor'
import { micDocVerdict, type MicDocCheck, type MicDocProblem, type MicDocProblemKind, type MicDocRestart, type MicDocRestartStep, type MicDocState } from '../../shared/micdoc'
import { t } from '../i18n'
import type { AudioRestartResult } from './audio-services'
import { checkFromScan, type EndpointScan } from './endpoint'

/** One of Vizor's own audio engines, as far as a restart of Windows audio needs it. */
export interface MicDocEngine {
  running(): boolean
  stop(): Promise<unknown>
  start(): Promise<unknown>
}

export interface MicDocDeps {
  safeMode: boolean
  /** Read the recording endpoints (read-only; safe mode: a fixture). */
  scan: () => Promise<EndpointScan>
  /** The admin helper's audio.restartServices (safe mode: a fake that touches nothing). */
  restartServices: () => Promise<AudioRestartResult>
  mic: MicDocEngine
  voiceFx: MicDocEngine
  /** The microphones the engines are set to use, for a check without a problem seen yet. */
  chosenInputs: () => string[]
  push: (state: MicDocState) => void
  log: (line: string) => void
  now?: () => Date
  sleep?: (ms: number) => Promise<void>
  /** How long Windows gets to list the endpoints again after the services restart. Default 2 s. */
  settleMs?: number
}

/** What the voice changer or the microphone engine reports. */
export interface MicDocReport {
  source: MicDocProblem['source']
  kind: MicDocProblemKind
  device: string
  detail: string
}

/** A problem already checked this recently is not checked again (a hotkey pressed five times reads the registry once). */
const RECHECK_MS = 60_000

const IDLE_RESTART: MicDocRestart = { phase: 'idle', message: null, steps: [] }

export class MicDocService {
  private problem: MicDocProblem | null = null
  private check: MicDocCheck | null = null
  private checking = false
  private restart: MicDocRestart = IDLE_RESTART

  constructor(private readonly d: MicDocDeps) {}

  private now(): Date {
    return (this.d.now ?? (() => new Date()))()
  }

  state(): MicDocState {
    return { problem: this.problem, check: this.check, checking: this.checking, restart: this.restart, safeMode: this.d.safeMode }
  }

  private push(): void {
    this.d.push(this.state())
  }

  /**
   * A microphone could not be opened, or stays silent. Recorded and checked (read-only); the page and the
   * Doctor show what was found. Never throws: a failed read is part of the state.
   */
  report(r: MicDocReport): void {
    const same = this.problem !== null && this.problem.device === r.device && this.problem.kind === r.kind && this.problem.source === r.source
    const fresh = same && this.check !== null && this.now().getTime() - Date.parse(this.check.at) < RECHECK_MS
    this.problem = { source: r.source, kind: r.kind, device: r.device, detail: r.detail, at: this.now().toISOString() }
    this.d.log(`micdoc: ${r.source} ${r.kind === 'openFailed' ? 'could not open' : 'gets no sound from'} "${r.device}": ${r.detail}`)
    if (fresh) {
      this.push()
      return
    }
    void this.runCheck(r.device)
  }

  /** The engine works again (a start that opened the mic, or sound came through): its problem is gone. */
  resolved(source: MicDocProblem['source']): void {
    if (this.problem === null || this.problem.source !== source) return
    this.d.log(`micdoc: ${source}: the microphone "${this.problem.device}" works again`)
    this.problem = null
    this.check = null
    this.push()
  }

  /** Hide the notice (the next failure shows it again). */
  dismiss(): MicDocState {
    this.problem = null
    this.check = null
    this.push()
    return this.state()
  }

  /** Check again now: the problem's microphone, else the first one the engines are set to. Read-only. */
  async recheck(): Promise<MicDocState> {
    const device = this.problem?.device ?? this.d.chosenInputs()[0] ?? null
    if (device === null) throw new Error(t('micdoc.error.noMic'))
    await this.runCheck(device)
    return this.state()
  }

  private async runCheck(device: string): Promise<MicDocCheck> {
    this.checking = true
    this.push()
    const at = this.now().toISOString()
    let check: MicDocCheck
    try {
      check = checkFromScan(device, await this.d.scan(), at)
      const e = check.endpoint
      this.d.log(
        `micdoc: endpoint check for "${device}": ${e === null ? 'not listed by Windows' : `${e.id} ${e.state}, enhancements ${e.enhancementsOff ? 'off' : 'on'}, effects [${e.effects.map((x) => `${x.name} ${x.ref}`).join('; ')}]`}; APO packages installed [${check.installed.join(', ')}]`
      )
    } catch (err) {
      const message = (err as Error).message
      this.d.log(`micdoc: the endpoint check for "${device}" failed: ${message}`)
      check = { device, endpoint: null, installed: [], error: message, at }
    }
    this.check = check
    this.checking = false
    this.push()
    return check
  }

  /** The Doctor's row. Reads the endpoint again when a problem was seen; otherwise reads nothing. */
  async doctorCheck(): Promise<DoctorCheck> {
    const title = t('micdoc.doctor.title')
    const problem = this.problem
    if (problem === null) return { id: 'micdoc', group: 'audio', title, status: 'pass', detail: t('micdoc.doctor.none'), todo: null }
    const check = await this.runCheck(problem.device)
    const v = micDocVerdict(problem, check, t)
    if (v === null) throw new Error('micdoc: no verdict for a checked problem')
    return {
      id: 'micdoc',
      group: 'audio',
      title,
      status: problem.kind === 'openFailed' ? 'fail' : 'warn',
      detail: `${v.title}. ${v.text}`,
      todo: v.todo
    }
  }

  /**
   * Restart the Windows audio services through the admin helper. The page asks first (all sound stops for a
   * few seconds). Vizor's own engines are stopped before and started again after when they were running.
   * Raises with every step's result when anything failed.
   */
  async restartAudio(): Promise<MicDocState> {
    if (this.restart.phase === 'running') throw new Error(t('micdoc.restart.busy'))
    const steps: MicDocRestartStep[] = []
    const publish = (phase: MicDocRestart['phase'], message: string | null): void => {
      this.restart = { phase, message, steps: [...steps] }
      this.push()
    }
    publish('running', null)
    const wasMic = this.d.mic.running()
    const wasVfx = this.d.voiceFx.running()
    this.d.log(`micdoc: restarting Windows audio${this.d.safeMode ? ' (safe mode: nothing is restarted)' : ''}; microphone engine ${wasMic ? 'running' : 'off'}, voice changer ${wasVfx ? 'running' : 'off'}`)

    // Stop Vizor's own engines first, so they do not hold streams that Windows is about to pull away.
    try {
      if (wasVfx) {
        await this.d.voiceFx.stop()
        steps.push({ id: 'stopVoiceFx', ok: true, text: t('micdoc.restart.step.stopVoiceFx') })
      }
      if (wasMic) {
        await this.d.mic.stop()
        steps.push({ id: 'stopMic', ok: true, text: t('micdoc.restart.step.stopMic') })
      }
    } catch (err) {
      const message = t('micdoc.restart.stopFailed', { message: (err as Error).message })
      this.d.log(`micdoc: ${message}`)
      publish('failed', message)
      throw new Error(message, { cause: err })
    }

    let servicesOk = false
    try {
      const r = await this.d.restartServices()
      servicesOk = true
      steps.push({ id: 'services', ok: true, text: r.dependentsFailed.length > 0 ? t('micdoc.restart.step.servicesPartly', { names: r.dependentsFailed.join(', ') }) : t('micdoc.restart.step.services') })
    } catch (err) {
      steps.push({ id: 'services', ok: false, text: t('micdoc.restart.step.servicesFailed', { message: (err as Error).message }) })
    }
    if (servicesOk) await (this.d.sleep ?? ((ms) => new Promise<void>((resolve) => setTimeout(resolve, ms))))(this.d.settleMs ?? 2000)

    // Start again what Vizor stopped, whether or not the restart worked.
    if (wasMic) {
      try {
        await this.d.mic.start()
        steps.push({ id: 'startMic', ok: true, text: t('micdoc.restart.step.startMic') })
      } catch (err) {
        steps.push({ id: 'startMic', ok: false, text: t('micdoc.restart.step.startMicFailed', { message: (err as Error).message }) })
      }
    }
    if (wasVfx) {
      try {
        await this.d.voiceFx.start()
        steps.push({ id: 'startVoiceFx', ok: true, text: t('micdoc.restart.step.startVoiceFx') })
      } catch (err) {
        steps.push({ id: 'startVoiceFx', ok: false, text: t('micdoc.restart.step.startVoiceFxFailed', { message: (err as Error).message }) })
      }
    }

    for (const s of steps) this.d.log(`micdoc: restart: ${s.ok ? 'ok' : 'FAILED'}: ${s.text}`)
    if (servicesOk) {
      // Windows' audio is new: a mic that still fails reports itself again.
      this.problem = null
      this.check = null
    }
    const ok = steps.every((s) => s.ok)
    const message = ok ? t('micdoc.restart.ok') : servicesOk ? t('micdoc.restart.partly') : t('micdoc.restart.failed')
    publish(ok ? 'ok' : 'failed', message)
    if (!ok) throw new Error(`${message} ${steps.filter((s) => !s.ok).map((s) => s.text).join(' ')}`)
    return this.state()
  }
}

/** Safe mode: the restart is only written to the log. Nothing on the PC is touched. */
export async function fakeRestartServices(log: (line: string) => void, sleep: (ms: number) => Promise<void>): Promise<AudioRestartResult> {
  log('micdoc: safe mode: the Windows audio services would be restarted now (nothing was touched)')
  await sleep(800)
  return { services: { AudioEndpointBuilder: 'Running', Audiosrv: 'Running' }, dependentsFailed: [] }
}

/** Safe mode with VIZOR_MICDOC_FIXTURE=1: the owner's case, for screenshots. */
export const FIXTURE_REPORT: MicDocReport = {
  source: 'voicefx',
  kind: 'openFailed',
  device: 'Kulaklık Mikrofon Bölümü (SteelSeries Arctis Nova 5)',
  detail:
    'Windows did not open the microphone "Kulaklık Mikrofon Bölümü (SteelSeries Arctis Nova 5)" (Error opening InputStream: Unanticipated host error [PaErrorCode -9999]: \'Windows WDM-KS error\' [Windows WDM-KS error 0])'
}
