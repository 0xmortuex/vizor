/**
 * micdoc: "Windows audio is broken for this mic". The loop guard, the plain words for a PortAudio open
 * failure, the endpoint check (parsed from what the read-only script prints), the helper's audio restart
 * command and the service that ties them together. Everything runs on fakes: no registry is read, no
 * service is restarted, no audio device is opened.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { setMainLanguage, t } from '../src/main/i18n'
import {
  bareDeviceName,
  cableEnd,
  endpointName,
  endpointState,
  foundEffects,
  isOwnCableLoop,
  knownEffectName,
  loopInputs,
  matchEndpoint,
  micDocVerdict,
  parsePaOpenFailure,
  plainOpenError,
  type MicDocProblem,
  type MicDocState
} from '../src/shared/micdoc'
import { resolveVoiceFxOutput } from '../src/shared/voicefx'
import { APO_CLASS_GUID, checkFromScan, componentName, endpointEffects, ENDPOINT_SCAN_SCRIPT, fixtureScan, parseEndpointScan, type EndpointScan } from '../src/main/micdoc/endpoint'
import { parseRestartOutput, restartAudioServices, RESTART_AUDIO_SCRIPT } from '../src/main/micdoc/audio-services'
import { MicDocService, type MicDocDeps, type MicDocEngine } from '../src/main/micdoc/service'
import { helperCommandSchema } from '../src/main/helper/protocol'
import { HelperHandlers } from '../src/helper/handlers'
import { validateIpcArgs } from '../src/main/ipc-validation'

afterEach(() => setMainLanguage('en'))

const ARCTIS = 'Kulaklık Mikrofon Bölümü (SteelSeries Arctis Nova 5)'
/** The real engine's text when Windows refuses the Arctis in shared mode (the stale WDM-KS host text included). */
const VFX_RAW = `Windows did not open the microphone "${ARCTIS}" (Error opening InputStream: Unanticipated host error [PaErrorCode -9999]: 'Windows WDM-KS error' [Windows WDM-KS error 0]). If Windows asked whether vizor-voice-engine may use the microphone, allow it`

describe('the loop guard', () => {
  it('knows each cable and its two ends', () => {
    expect(cableEnd('CABLE Output (VB-Audio Virtual Cable)')).toEqual({ kind: 'vb', end: 'output' })
    expect(cableEnd('CABLE Input (VB-Audio Virtual Cable)')).toEqual({ kind: 'vb', end: 'input' })
    expect(cableEnd('[Windows WASAPI] CABLE Output (VB-Audio Virtual Cable)')).toEqual({ kind: 'vb', end: 'output' })
    expect(cableEnd('CABLE Output (VB-Audio Virtual ')).toEqual({ kind: 'vb', end: 'output' }) // cut by MME
    expect(cableEnd('Hi-Fi Cable Output (VB-Audio Hi-Fi Cable)')).toEqual({ kind: 'hifi', end: 'output' })
    expect(cableEnd('CABLE-A Input (VB-Audio Cable A)')).toEqual({ kind: 'cable-a', end: 'input' })
    expect(cableEnd('CABLE-B Output (VB-Audio Cable B)')).toEqual({ kind: 'cable-b', end: 'output' })
    expect(cableEnd(ARCTIS)).toBeNull()
    expect(cableEnd('Speakers (Realtek)')).toBeNull()
  })

  it('a loop is the recording end of the very cable played into, nothing else', () => {
    expect(isOwnCableLoop('CABLE Output (VB-Audio Virtual Cable)', 'CABLE Input (VB-Audio Virtual Cable)')).toBe(true)
    expect(isOwnCableLoop('Hi-Fi Cable Output (VB-Audio Hi-Fi Cable)', 'Hi-Fi Cable Input (VB-Audio Hi-Fi Cable)')).toBe(true)
    expect(isOwnCableLoop('CABLE-A Output (VB-Audio Cable A)', 'CABLE-A Input (VB-Audio Cable A)')).toBe(true)
    expect(isOwnCableLoop('CABLE-B Output (VB-Audio Cable B)', 'CABLE-A Input (VB-Audio Cable A)')).toBe(false) // another cable
    expect(isOwnCableLoop('Hi-Fi Cable Output (VB-Audio Hi-Fi Cable)', 'CABLE Input (VB-Audio Virtual Cable)')).toBe(false)
    expect(isOwnCableLoop('CABLE Output (VB-Audio Virtual Cable)', 'CABLE-A Input (VB-Audio Cable A)')).toBe(false)
    expect(isOwnCableLoop(ARCTIS, 'CABLE Input (VB-Audio Virtual Cable)')).toBe(false)
    expect(isOwnCableLoop('CABLE Input (VB-Audio Virtual Cable)', 'CABLE Output (VB-Audio Virtual Cable)')).toBe(false) // ends swapped is not a recording
    expect(loopInputs([ARCTIS, 'CABLE Output (VB-Audio Virtual Cable)', 'Hi-Fi Cable Output (VB-Audio Hi-Fi Cable)'], 'CABLE Input (VB-Audio Virtual Cable)')).toEqual(['CABLE Output (VB-Audio Virtual Cable)'])
    expect(loopInputs(['CABLE Output (VB-Audio Virtual Cable)'], null)).toEqual([])
  })

  it('the automatic output never is the cable the chosen mic records', () => {
    const outputs = ['Speakers (Realtek)', 'CABLE Input (VB-Audio Virtual Cable)', 'Hi-Fi Cable Input (VB-Audio Hi-Fi Cable)']
    expect(resolveVoiceFxOutput(null, outputs)).toBe('CABLE Input (VB-Audio Virtual Cable)')
    expect(resolveVoiceFxOutput(null, outputs, ARCTIS)).toBe('CABLE Input (VB-Audio Virtual Cable)')
    expect(resolveVoiceFxOutput(null, outputs, 'CABLE Output (VB-Audio Virtual Cable)')).toBeNull()
    // a saved output is the person's choice and stays; the start refuses the loop with a reason (voicefx tests)
    expect(resolveVoiceFxOutput('CABLE Input (VB-Audio Virtual Cable)', outputs, 'CABLE Output (VB-Audio Virtual Cable)')).toBe('CABLE Input (VB-Audio Virtual Cable)')
  })
})

describe('a PortAudio open failure in plain words', () => {
  it('reads the side and the code from the engine text', () => {
    expect(parsePaOpenFailure(VFX_RAW)).toEqual({ code: -9999, side: 'input' })
    expect(parsePaOpenFailure("could not start audio: Error opening InputStream: Invalid device [PaErrorCode -9996]")).toEqual({ code: -9996, side: 'input' })
    expect(parsePaOpenFailure('the output "CABLE Input (VB-Audio Virtual Cable)" could not be opened (Error opening OutputStream: Invalid device [PaErrorCode -9996])')).toEqual({ code: -9996, side: 'output' })
    expect(parsePaOpenFailure('the microphone and the output could not be opened together (Error opening Stream: Unanticipated host error [PaErrorCode -9999])')).toEqual({ code: -9999, side: 'both' })
  })

  it('leaves -9993 (its own Fix button) and every other text alone', () => {
    expect(parsePaOpenFailure('could not start audio: Error opening Stream: Illegal combination of I/O devices [PaErrorCode -9993]')).toBeNull()
    expect(parsePaOpenFailure("input_name '[Windows WASAPI] No Such Mic' not found")).toBeNull()
    expect(parsePaOpenFailure(null)).toBeNull()
    expect(plainOpenError('text-to-speech is playing; stop it first', { input: ARCTIS, output: null }, t)).toBeNull()
  })

  it('names the mic, says Windows refused it and the next step; no PaErrorCode or WDM-KS in it', () => {
    const plain = plainOpenError(VFX_RAW, { input: ARCTIS, output: 'CABLE Input (VB-Audio Virtual Cable)' }, t) ?? ''
    expect(plain).toContain(`Windows refused to open the microphone "${ARCTIS}"`)
    expect(plain).toContain('Audio page')
    expect(plain).not.toMatch(/PaErrorCode|WDM-KS|-9999/)
    expect(plainOpenError('[PaErrorCode -9996]', { input: `[Windows WASAPI] ${ARCTIS}`, output: null }, t)).toContain(`"${ARCTIS}"`) // no host prefix
    expect(plainOpenError('the output "X" could not be opened (Error opening OutputStream: x [PaErrorCode -9996])', { input: ARCTIS, output: 'Speakers' }, t)).toContain('"Speakers" for sound output')
    setMainLanguage('tr')
    expect(plainOpenError(VFX_RAW, { input: ARCTIS, output: null }, t)).toContain('açmayı reddetti')
  })
})

describe('the endpoint check', () => {
  it('turns DeviceState into words (the high bits are flags)', () => {
    expect(endpointState(1)).toBe('active')
    expect(endpointState(268435457)).toBe('active')
    expect(endpointState(2)).toBe('disabled')
    expect(endpointState(838860804)).toBe('notPresent')
    expect(endpointState(8)).toBe('unplugged')
    expect(endpointState(null)).toBe('unknown')
  })

  it('matches the engine name to the endpoint: exact, host prefix, MME cut, present before remembered', () => {
    const eps = [
      { id: 'old', deviceState: 4, desc: 'Kulaklık Mikrofon Bölümü', iface: 'SteelSeries Arctis Nova 5' },
      { id: 'live', deviceState: 1, desc: 'Kulaklık Mikrofon Bölümü', iface: 'SteelSeries Arctis Nova 5' },
      { id: 'cam', deviceState: 1, desc: 'Mikrofon', iface: 'Logi C270 HD WebCam' }
    ]
    expect(endpointName(eps[0] as (typeof eps)[number])).toBe(ARCTIS)
    expect(matchEndpoint(ARCTIS, eps)?.id).toBe('live')
    expect(matchEndpoint(`[Windows WASAPI] ${ARCTIS}`, eps)?.id).toBe('live')
    expect(matchEndpoint(ARCTIS.slice(0, 31), eps)?.id).toBe('live')
    expect(matchEndpoint('Mikrofon', eps)).toBeNull() // short and not exact: never guessed
    expect(matchEndpoint('Mikrofon (Logi C270 HD WebCam)', eps)?.id).toBe('cam')
    expect(bareDeviceName('[MME] Mic ')).toBe('Mic')
  })

  it('lists the effect plugins on the mic: SWD components and third-party CLSIDs; not Windows\' own, not property pages or modes', () => {
    const scan: Pick<EndpointScan, 'apos' | 'clsids' | 'components'> = {
      apos: [
        { clsid: '{C9453E73-8C5C-4463-9984-AF8BAB2F5447}', name: 'WM audio LFX APO', copyright: 'Copyright Microsoft' },
        { clsid: '{27384E53-9860-0AC3-9519-C60EBCAA2C71}', name: 'UniteFx', copyright: 'Copyright (C) 2016-2024 Leppsoft' }
      ],
      clsids: [{ clsid: '{AAAAAAAA-0000-0000-0000-000000000001}', name: 'Nahimic Capture APO' }],
      components: [{ instance: '{96bedf2c-18cb-4a15-b821-5e95ed0fea61}#VocaEffectPack&1&370cfc78&0', classGuid: APO_CLASS_GUID, friendly: '', desc: '@oem12.inf,%apo.componentdesc%;Voice Clarity' }]
    }
    const fx = [
      { key: '{b725f130-47ef-101a-a5f1-02608c9eebac},10', values: ['Microsoft Audio Home Theater Effects'] },
      { key: '{d04e05a6-594b-4fb6-a80d-01af5eed7d1d},0', values: ['{00000000-0000-0000-0000-000000000000}'] },
      { key: '{d04e05a6-594b-4fb6-a80d-01af5eed7d1d},3', values: ['{5860E1C5-F95C-4a7a-8EC8-8AEF24F379A1}'] },
      { key: '{d04e05a6-594b-4fb6-a80d-01af5eed7d1d},5', values: ['{C9453E73-8C5C-4463-9984-AF8BAB2F5447}'] },
      { key: '{d04e05a6-594b-4fb6-a80d-01af5eed7d1d},2', values: ['{27384E53-9860-0AC3-9519-C60EBCAA2C71}'] },
      { key: '{d04e05a6-594b-4fb6-a80d-01af5eed7d1d},6', values: ['{AAAAAAAA-0000-0000-0000-000000000001}'] },
      { key: '{d3993a3f-99c2-4402-b5ec-a92a0367664b},5', values: ['{C18E2F7E-933D-4965-B7D1-1EEF228D2AF3}'] },
      { key: '{9e6136e0-57ab-4949-b57a-3627be142855},100', values: ['SWD\\DRIVERENUM\\{96bedf2c-18cb-4a15-b821-5e95ed0fea61}#VocaEffectPack&1&370cfc78&0'] }
    ]
    expect(endpointEffects(fx, scan).map((e) => e.name)).toEqual(['UniteFx', 'Nahimic', 'Voice Clarity'])
    expect(componentName({ friendly: '', desc: '@oem53.inf,%apo.componentdesc%;Sonar APO' })).toBe('Sonar APO')
    expect(knownEffectName('SWD\\DRIVERENUM\\{x}#VocaEffectPack&1')).toBe('Voice Clarity')
    expect(knownEffectName('Some Invocation Handler')).toBe('Some Invocation Handler') // "voca" inside a word is not Voice Clarity
  })

  it('the owner\'s Arctis: Voice Clarity on it, Sonar installed; the sentence names both', () => {
    const check = checkFromScan(ARCTIS, fixtureScan(), '2026-12-08T10:00:00.000Z')
    expect(check.endpoint).toMatchObject({ id: '{243ded93-df2d-46ab-a9b7-2cc518b07cce}', name: ARCTIS, state: 'active', enhancementsOff: false })
    expect(check.endpoint?.effects.map((e) => e.name)).toEqual(['Voice Clarity'])
    expect(check.installed).toEqual(['Voice Clarity', 'Sonar APO'])
    expect(foundEffects(check)).toEqual(['Voice Clarity', 'Sonar APO'])
    const problem: MicDocProblem = { source: 'voicefx', kind: 'openFailed', device: ARCTIS, detail: VFX_RAW, at: check.at }
    const v = micDocVerdict(problem, check, t)
    expect(v?.kind).toBe('effects')
    expect(v?.title).toBe(`Windows can't open ${ARCTIS} for apps`)
    expect(v?.text).toBe('Usually an audio effect plugin on it is broken (found: Voice Clarity, Sonar APO).')
    expect(v?.todo).toContain('Audio enhancements off')
  })

  it('a mic Windows does not list, one turned off, one with nothing on it, and a failed read each say so', () => {
    const problem: MicDocProblem = { source: 'mic', kind: 'silent', device: 'Gone Mic (USB)', detail: 'x', at: 'now' }
    const scan = fixtureScan()
    expect(micDocVerdict(problem, checkFromScan('Gone Mic (USB)', scan, 'now'), t)?.kind).toBe('notFound')
    const off: EndpointScan = { ...scan, endpoints: scan.endpoints.map((e) => ({ ...e, deviceState: 2 })) }
    const disabled = micDocVerdict({ ...problem, device: ARCTIS }, checkFromScan(ARCTIS, off, 'now'), t)
    expect(disabled?.kind).toBe('disabled')
    expect(disabled?.text).toContain('turned off')
    const bare: EndpointScan = { ...scan, components: [], endpoints: scan.endpoints.map((e) => ({ ...e, fx: [] })) }
    expect(micDocVerdict({ ...problem, kind: 'openFailed', device: ARCTIS }, checkFromScan(ARCTIS, bare, 'now'), t)?.kind).toBe('noEffects')
    // silence from a working endpoint (e.g. a headset that is switched off) is not blamed on effect plugins
    const silent = micDocVerdict({ ...problem, device: ARCTIS }, checkFromScan(ARCTIS, scan, 'now'), t)
    expect(silent?.kind).toBe('silent')
    expect(silent?.todo).toContain('Turn the headset on')
    const unreadable = micDocVerdict(problem, { device: problem.device, endpoint: null, installed: [], error: 'Access is denied', at: 'now' }, t)
    expect(unreadable?.kind).toBe('unreadable')
    expect(unreadable?.text).toContain('Access is denied')
    expect(micDocVerdict(null, null, t)).toBeNull()
  })

  it('parses what the script prints, single elements included; refuses anything else', () => {
    const one = parseEndpointScan(JSON.stringify({ endpoints: { id: '{x}', deviceState: 1, desc: 'Mic', iface: '', sysfxOff: true, fx: { key: 'k', values: 'v' } }, apos: null, clsids: [], components: [] }))
    expect(one.endpoints).toHaveLength(1)
    expect(one.endpoints[0]?.fx[0]?.values).toEqual(['v'])
    expect(one.apos).toEqual([])
    expect(() => parseEndpointScan('')).toThrow('printed nothing')
    expect(() => parseEndpointScan('Get-ChildItem : Access denied')).toThrow('did not print JSON')
    expect(() => parseEndpointScan('{"endpoints":[{"desc":1}]}')).toThrow('unexpected')
  })

  it('the read script only reads: no Set-, New-, Remove- or Restart- anywhere', () => {
    expect(ENDPOINT_SCAN_SCRIPT).not.toMatch(/\b(Set|New|Remove|Restart|Stop|Start)-[A-Z]/)
    expect(ENDPOINT_SCAN_SCRIPT).not.toMatch(/SetValue|DeleteValue|CreateSubKey/)
  })
})

describe('the helper\'s audio.restartServices', () => {
  it('takes no fields at all', () => {
    expect(helperCommandSchema.safeParse({ type: 'audio.restartServices' }).success).toBe(true)
    expect(helperCommandSchema.safeParse({ type: 'audio.restartServices', name: 'Spooler' }).success).toBe(false)
    expect(helperCommandSchema.safeParse({ type: 'audio.restartServices', services: ['Audiosrv'] }).success).toBe(false)
  })

  it('runs only the fixed script and checks both services run again', async () => {
    const scripts: string[] = []
    const logs: string[] = []
    const h = new HelperHandlers({
      zapretDir: null,
      winwsSha256: null,
      elevated: true,
      emit: () => undefined,
      log: (l) => logs.push(l),
      audioRestartRun: (script) => {
        scripts.push(script)
        return Promise.resolve('AudioEndpointBuilder=Running\r\nAudiosrv=Running\r\nSonarSvc=Running\r\n')
      }
    })
    await expect(h.handle({ type: 'audio.restartServices' })).resolves.toEqual({ services: { AudioEndpointBuilder: 'Running', Audiosrv: 'Running', SonarSvc: 'Running' }, dependentsFailed: [] })
    expect(scripts).toEqual([RESTART_AUDIO_SCRIPT])
    expect(logs.some((l) => l.includes('restarting AudioEndpointBuilder and Audiosrv'))).toBe(true)
    // the only services named in the script
    const named = [...RESTART_AUDIO_SCRIPT.matchAll(/-Name '([^']+)'/g)].map((m) => m[1])
    expect(new Set(named)).toEqual(new Set(['AudioEndpointBuilder']))
    expect(RESTART_AUDIO_SCRIPT).toContain("@('AudioEndpointBuilder', 'Audiosrv')")
    expect(RESTART_AUDIO_SCRIPT).not.toMatch(/Set-Service|Stop-Computer|Remove-|sc\.exe|reg /i)
  })

  it('a service that is not running afterwards is a failure, said plainly', async () => {
    expect(() => parseRestartOutput('AudioEndpointBuilder=Running\nAudiosrv=Stopped\n')).toThrow('Audiosrv is Stopped after the restart')
    expect(() => parseRestartOutput('AudioEndpointBuilder=Running\n')).toThrow('did not report the state of Audiosrv')
    expect(parseRestartOutput('dependent-failed=SonarSvc\nAudioEndpointBuilder=Running\nAudiosrv=Running\n').dependentsFailed).toEqual(['SonarSvc'])
    await expect(restartAudioServices(() => Promise.reject(new Error('Access is denied')), () => undefined)).rejects.toThrow('Access is denied')
  })
})

/** A fake engine: running or not, and a record of what was asked. */
function engine(name: string, calls: string[], running: boolean, fail: { stop?: string; start?: string } = {}): MicDocEngine & { on: boolean } {
  const e = {
    on: running,
    running: () => e.on,
    stop: () => {
      calls.push(`${name}.stop`)
      if (fail.stop) return Promise.reject(new Error(fail.stop))
      e.on = false
      return Promise.resolve()
    },
    start: () => {
      calls.push(`${name}.start`)
      if (fail.start) return Promise.reject(new Error(fail.start))
      e.on = true
      return Promise.resolve()
    }
  }
  return e
}

function service(over: Partial<MicDocDeps> = {}) {
  const calls: string[] = []
  const logs: string[] = []
  const pushed: MicDocState[] = []
  let scans = 0
  const deps: MicDocDeps = {
    safeMode: false,
    scan: () => {
      scans += 1
      calls.push('scan')
      return Promise.resolve(fixtureScan())
    },
    restartServices: () => {
      calls.push('services')
      return Promise.resolve({ services: { AudioEndpointBuilder: 'Running', Audiosrv: 'Running' }, dependentsFailed: [] })
    },
    mic: engine('mic', calls, true),
    voiceFx: engine('vfx', calls, true),
    chosenInputs: () => [`[Windows WASAPI] ${ARCTIS}`],
    push: (s) => pushed.push(s),
    log: (l) => logs.push(l),
    sleep: () => Promise.resolve(),
    ...over
  }
  const s = new MicDocService(deps)
  return { s, calls, logs, pushed, scans: () => scans, deps }
}

const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 10))

describe('the micdoc service', () => {
  it('a report is checked once (read-only), shown, and gone when the mic works again', async () => {
    const { s, logs, pushed, scans } = service()
    s.report({ source: 'voicefx', kind: 'openFailed', device: ARCTIS, detail: VFX_RAW })
    await settle()
    expect(scans()).toBe(1)
    expect(s.state().problem).toMatchObject({ source: 'voicefx', kind: 'openFailed', device: ARCTIS })
    expect(s.state().check?.endpoint?.effects.map((e) => e.name)).toEqual(['Voice Clarity'])
    expect(pushed.some((p) => p.checking)).toBe(true)
    expect(logs.some((l) => l.includes('PaErrorCode -9999'))).toBe(true) // the raw text is logged
    expect(logs.some((l) => l.includes('{243ded93-df2d-46ab-a9b7-2cc518b07cce} active'))).toBe(true)
    s.report({ source: 'voicefx', kind: 'openFailed', device: ARCTIS, detail: VFX_RAW }) // the hotkey pressed again
    await settle()
    expect(scans()).toBe(1)
    s.resolved('mic') // another engine: not its problem
    expect(s.state().problem).not.toBeNull()
    s.resolved('voicefx')
    expect(s.state().problem).toBeNull()
  })

  it('a failed read is part of the state, never "nothing found"', async () => {
    const { s } = service({ scan: () => Promise.reject(new Error('powershell.exe exited with code 1')) })
    s.report({ source: 'mic', kind: 'silent', device: ARCTIS, detail: 'stuck at -120 dB' })
    await settle()
    expect(s.state().check?.error).toBe('powershell.exe exited with code 1')
    expect(micDocVerdict(s.state().problem, s.state().check, t)?.kind).toBe('unreadable')
  })

  it('the Doctor row: passes without a problem (reading nothing), fails with the finding after a failed open', async () => {
    const { s, scans } = service()
    await expect(s.doctorCheck()).resolves.toMatchObject({ id: 'micdoc', group: 'audio', status: 'pass', todo: null })
    expect(scans()).toBe(0)
    s.report({ source: 'voicefx', kind: 'openFailed', device: ARCTIS, detail: VFX_RAW })
    const row = await s.doctorCheck()
    expect(row.status).toBe('fail')
    expect(row.detail).toBe(`Windows can't open ${ARCTIS} for apps. Usually an audio effect plugin on it is broken (found: Voice Clarity, Sonar APO).`)
    expect(row.todo).toContain('Audio enhancements off')
    s.dismiss()
    s.report({ source: 'mic', kind: 'silent', device: ARCTIS, detail: 'x' })
    expect((await s.doctorCheck()).status).toBe('warn')
  })

  it('Check again without a problem checks the mic the engines use; without one it says to choose one', async () => {
    const { s } = service()
    const st = await s.recheck()
    expect(st.check?.endpoint?.name).toBe(ARCTIS)
    expect(st.problem).toBeNull()
    const none = service({ chosenInputs: () => [] })
    await expect(none.s.recheck()).rejects.toThrow('No microphone is chosen yet')
  })

  it('restart: stops Vizor\'s engines, restarts the services, starts them again, reports every step and clears the problem', async () => {
    const { s, calls, logs } = service()
    s.report({ source: 'voicefx', kind: 'openFailed', device: ARCTIS, detail: VFX_RAW })
    await settle()
    calls.length = 0
    const st = await s.restartAudio()
    expect(calls).toEqual(['vfx.stop', 'mic.stop', 'services', 'mic.start', 'vfx.start'])
    expect(st.restart.phase).toBe('ok')
    expect(st.restart.message).toBe('Windows audio was restarted.')
    expect(st.restart.steps.map((x) => [x.id, x.ok])).toEqual([
      ['stopVoiceFx', true],
      ['stopMic', true],
      ['services', true],
      ['startMic', true],
      ['startVoiceFx', true]
    ])
    expect(st.problem).toBeNull()
    expect(logs.some((l) => l.includes('restart: ok: The Windows audio services were restarted.'))).toBe(true)
  })

  it('restart: engines that were off stay off', async () => {
    const calls: string[] = []
    const { s } = service({ mic: engine('mic', calls, false), voiceFx: engine('vfx', calls, false), restartServices: () => (calls.push('services'), Promise.resolve({ services: {}, dependentsFailed: [] })) })
    await s.restartAudio()
    expect(calls).toEqual(['services'])
  })

  it('restart: the helper refusing is reported, Vizor\'s engines are started again anyway, the problem stays', async () => {
    const calls: string[] = []
    const { s } = service({
      mic: engine('mic', calls, true),
      voiceFx: engine('vfx', calls, false),
      restartServices: () => (calls.push('services'), Promise.reject(new Error('The admin helper is not running.')))
    })
    s.report({ source: 'mic', kind: 'silent', device: ARCTIS, detail: 'x' })
    await settle()
    await expect(s.restartAudio()).rejects.toThrow('Windows audio was not restarted. The Windows audio services were not restarted: The admin helper is not running.')
    expect(calls).toEqual(['mic.stop', 'services', 'mic.start'])
    expect(s.state().restart.phase).toBe('failed')
    expect(s.state().problem).not.toBeNull()
  })

  it('restart: an engine that does not come back makes it "partly", said with the reason', async () => {
    const calls: string[] = []
    const { s } = service({ voiceFx: engine('vfx', calls, true, { start: 'Windows refused to open the microphone' }), mic: engine('mic', calls, false) })
    await expect(s.restartAudio()).rejects.toThrow('not everything came back. The voice changer did not start again: Windows refused to open the microphone')
    expect(s.state().restart.steps.find((x) => x.id === 'startVoiceFx')?.ok).toBe(false)
  })

  it('restart: when Vizor cannot stop its own engine first, nothing is restarted', async () => {
    const calls: string[] = []
    const { s } = service({ mic: engine('mic', calls, true, { stop: 'engine did not answer' }), voiceFx: engine('vfx', calls, false) })
    await expect(s.restartAudio()).rejects.toThrow('Windows audio was not restarted: Vizor could not stop')
    expect(calls).toEqual(['mic.stop'])
  })

  it('restart: one at a time', async () => {
    let release: () => void = () => undefined
    const { s } = service({ restartServices: () => new Promise((resolve) => (release = () => resolve({ services: {}, dependentsFailed: [] }))) })
    const first = s.restartAudio()
    await settle()
    await expect(s.restartAudio()).rejects.toThrow('being restarted already')
    release()
    await first
  })

  it('the micdoc:* channels take no arguments', () => {
    expect(() => validateIpcArgs('micdoc:restartAudio', [])).not.toThrow()
    expect(() => validateIpcArgs('micdoc:restartAudio', ['Audiosrv'])).toThrow()
    expect(() => validateIpcArgs('micdoc:get', [])).not.toThrow()
  })
})
