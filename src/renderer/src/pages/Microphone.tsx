import { Level } from '../levels'
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { AudioLines, FileInput, RefreshCw, Power } from 'lucide-react'
import {
  applyMicPatch,
  hasVirtualCable,
  micEchoWarnings,
  micPresetHint,
  micPresetLabel,
  micSystemMismatch,
  splitOutputsForMic,
  MIC_PRESET_NAMES,
  MIC_RANGES,
  type MicImportResult,
  type MicNumericKey,
  type MicPresetName,
  type MicSettings,
  type MicSettingsPatch,
  type MicSnapshot
} from '../../../shared/mic'
import { plainMicEngineError } from '../../../shared/friendly'
import { errorMessage, invoke, on } from '../api'
import { useMicMeters } from '../mic-meters'
import { DependencyCard } from '../components/DependencyCard' // deps
import { AsyncButton, Badge, Button, Card, Field, Notice, Segmented, Switch, SwitchRow } from '../components/ui'
import { CardGrid, Fold, Rows, Section, SettingRow } from '../components/ds' // psound; planc step 4: Fold
import type { DetailLevel } from '../../../shared/levels'
import type { Formatter } from '../../../shared/i18n'
import { useI18n, useT } from '../i18n'
import { keep, rich } from './Audio/rich'
import { MicLive } from './MicrophoneLive'
import { StripMeter } from './Audio/AudioStrip' // planc step 4: the strip's meter beside the microphone picker
import './Microphone.css'
import { Slider } from '../components/controls'

/** Slider values in the active language's digits ("12,5" in Turkish, "%50"); the units dB, Hz and ms are the same in both. */
const NUMBER_FORMAT: Record<MicNumericKey, (v: number, fmt: Formatter) => string> = {
  target: (v, f) => `${fixed(f, v, 0)} dB`,
  clarity: (v, f) => `${fixed(f, v, 0)} / 10`,
  denoise: (v, f) => f.percent(v * 100),
  drive: (v, f) => `+${fixed(f, v, 0)} dB`,
  gain: (v, f) => `+${fixed(f, v, 0)} dB`,
  threshold: (v, f) => `${fixed(f, v, 0)} dB`,
  ratio: (v, f) => `${fixed(f, v, 1)} : 1`,
  makeup: (v, f) => `+${fixed(f, v, 0)} dB`,
  gate_threshold: (v, f) => `${fixed(f, v, 0)} dB`,
  gate_range: (v, f) => `${fixed(f, v, 0)} dB`,
  highpass: (v, f) => `${fixed(f, v, 0)} Hz`,
  release: (v, f) => `${fixed(f, v, 0)} ms`,
  ceiling: (v, f) => `${fixed(f, v, 1)} dB`,
  max_boost: (v, f) => `+${fixed(f, v, 0)} dB`,
  level_speed: (v, f) => `${fixed(f, v, 0)} ms`
}

/** Like toFixed(digits), in the active language. */
function fixed(fmt: Formatter, v: number, digits: number): string {
  return fmt.number(v, { minimumFractionDigits: digits, maximumFractionDigits: digits })
}

const STEP: Partial<Record<MicNumericKey, number>> = { denoise: 0.01, ratio: 0.1, ceiling: 0.5, target: 1, threshold: 1 }

/** planc step 4: one mic slider as a setting row: the name with its value, the hint as the line, the slider on the right. */
function MicSlider({ k, label, hint, value, onChange, disabled, min, searchId }: { k: MicNumericKey; label: string; hint?: string; value: number; onChange: (k: MicNumericKey, v: number) => void; disabled?: boolean; min?: DetailLevel; searchId?: string }): ReactNode {
  const { t, fmt } = useI18n()
  const [lo, hi] = MIC_RANGES[k]
  const text = NUMBER_FORMAT[k](value, fmt)
  const title = t('mic.slider.label', { label, value: text })
  return (
    <SettingRow title={title} desc={hint} min={min} searchId={searchId}>
      <Slider aria-label={title} min={lo} max={hi} step={STEP[k] ?? (hi - lo > 100 ? 1 : 0.5)} value={value} disabled={disabled} aria-valuetext={text} onChange={(e) => onChange(k, Number(e.target.value))} />
    </SettingRow>
  )
}

interface DeviceChoice {
  value: string | null
  options: string[]
  /**
   * Devices that exist but cannot start together with the chosen microphone (another Windows audio system).
   * They are listed apart and cannot be picked, so the broken pair cannot be chosen by hand.
   */
  unusable?: string[]
  /** micdoc */
  unusableLabel?: string
  onChange: (v: string) => void
}

/** True when the saved device is not in a known list (the list is empty while the engine is not up). */
function deviceMissing({ value, options, unusable = [] }: DeviceChoice): boolean {
  return value !== null && value !== '' && options.length + unusable.length > 0 && !options.includes(value) && !unusable.includes(value)
}

/** The device select itself; DevicePicker (a field) and DeviceRow (a setting row) put it in place. */
function DeviceSelect({ id, label, choice }: { id?: string; label?: string; choice: DeviceChoice }): ReactNode {
  const t = useT()
  const { value, options, unusable = [], unusableLabel, onChange } = choice
  const known = options.length + unusable.length
  const missing = deviceMissing(choice)
  const usableOptions = options.map((o) => (
    <option key={o} value={o}>
      {o}
    </option>
  ))
  return (
    <select id={id} className="input" aria-label={label} value={value ?? ''} onChange={(e) => onChange(e.target.value)}>
      {value === null || value === '' ? <option value="">{t('mic.picker.choose')}</option> : null}
      {missing && value !== null && <option value={value}>{t('mic.picker.notFound', { device: value })}</option>}
      {value !== null && value !== '' && known === 0 && <option value={value}>{value}</option>}
      {unusable.length === 0 ? (
        usableOptions
      ) : (
        <>
          <optgroup label={t('mic.picker.works')}>{usableOptions}</optgroup>
          <optgroup label={unusableLabel ?? t('mic.picker.cannot')}>
            {unusable.map((o) => (
              <option key={o} value={o} disabled>
                {o}
              </option>
            ))}
          </optgroup>
        </>
      )}
    </select>
  )
}

export function DevicePicker({ label, hint, missingHint = true, ...choice }: DeviceChoice & { label: string; hint?: string; missingHint?: boolean }): ReactNode {
  const id = useId()
  const t = useT()
  return (
    <Field label={label} htmlFor={id} hint={deviceMissing(choice) && missingHint ? t('mic.picker.missing', { device: choice.value ?? '' }) : hint}>
      <DeviceSelect id={id} choice={choice} />
    </Field>
  )
}

/** planc step 4: a device choice as a setting row; a missing saved device says so on the row's line. `before`: shown left of the select (a meter). */
export function DeviceRow({ label, hint, help, before, min, searchId, ...choice }: DeviceChoice & { label: string; hint?: string; help?: string; before?: ReactNode; min?: DetailLevel; searchId?: string }): ReactNode {
  const t = useT()
  return (
    <SettingRow title={label} desc={deviceMissing(choice) ? t('mic.picker.missing', { device: choice.value ?? '' }) : hint} help={help} min={min} searchId={searchId}>
      {before}
      <DeviceSelect label={label} choice={choice} />
    </SettingRow>
  )
}

/**
 * On every Audio tab: the microphone and "Send your voice to" are on different Windows audio systems,
 * so the microphone cannot start. One button picks the same output on the microphone's system.
 */
export function MicSystemNotice({ snap, run }: { snap: MicSnapshot; run: <T>(label: string, action: () => Promise<T>, okText?: string) => Promise<T | undefined> }): ReactNode {
  const t = useT()
  const mismatch = micSystemMismatch(snap.settings, snap.status.devices?.outputs ?? [])
  if (mismatch === null) return null
  const fix = mismatch.fix
  return (
    <div style={{ marginBottom: 16 }}>
      <Notice tone="warn" title={t('mic.system.title')}>
        {t('mic.system.text', { micSystem: mismatch.micSystem, outputSystem: mismatch.outputSystem })}
        {fix === null ? (
          <> {t('mic.system.pick', { micSystem: mismatch.micSystem })}</>
        ) : (
          <div className="btn-row" style={{ marginTop: 8 }}>
            <AsyncButton size="small" variant="primary" onRun={() => run(t('mic.run.microphone'), () => invoke('mic:set', { output_name: fix }), t('mic.system.fixed'))}>
              {t('mic.system.fix', { device: fix })}
            </AsyncButton>
          </div>
        )}
      </Notice>
    </div>
  )
}

// micstart: begin
/**
 * On every Audio tab: the last start was refused because the chosen microphone or "Send to" device is
 * not in the engine's fresh device list. Names it and offers the picker; nothing is switched by itself.
 */
export function MicMissingDeviceNotice({ snap, run }: { snap: MicSnapshot; run: <T>(label: string, action: () => Promise<T>, okText?: string) => Promise<T | undefined> }): ReactNode {
  const t = useT()
  const miss = snap.status.missingDevice
  if (miss === null) return null
  const devices = snap.status.devices
  const input = miss.role === 'input'
  const sendTo = splitOutputsForMic(snap.settings.input_name, devices?.outputs ?? [])
  const pick = (v: string): void => {
    if (v === '' || v === miss.name) return
    void run(t('mic.run.microphone'), () => invoke('mic:set', input ? { input_name: v } : { output_name: v }), t('mic.missing.picked'))
  }
  return (
    <div style={{ marginBottom: 16 }}>
      <Notice tone="warn" title={t(input ? 'mic.missing.inputTitle' : 'mic.missing.outputTitle')}>
        {input && miss.name === '' ? t('mic.missing.none') : t(input ? 'mic.missing.input' : 'mic.missing.output', { device: miss.name })}
        <div style={{ marginTop: 8, maxWidth: 560 }}>
          {input ? (
            <DevicePicker label={t('mic.devices.mic')} value={miss.name} options={devices?.inputs ?? []} onChange={pick} missingHint={false} />
          ) : (
            <DevicePicker label={t('mic.devices.sendTo')} value={miss.name} options={sendTo.usable} unusable={sendTo.other} onChange={pick} missingHint={false} />
          )}
        </div>
      </Notice>
    </div>
  )
}
// micstart: end

/** The sliders the page shows while a drag is in flight, so the thumb never jumps back to an older engine echo. */
function usePendingSettings(snapshot: MicSnapshot, send: (patch: MicSettingsPatch) => Promise<void>): { settings: MicSettings; change: (patch: MicSettingsPatch) => void } {
  const [pending, setPending] = useState<MicSettingsPatch>({})
  const timer = useRef<number | null>(null)
  const latest = useRef<MicSettingsPatch>({})

  const flush = useCallback(() => {
    timer.current = null
    const patch = latest.current
    latest.current = {}
    if (Object.keys(patch).length === 0) return
    void send(patch).finally(() => {
      // Drop only the keys nobody changed since.
      setPending((p) => {
        const sent = patch as Record<string, unknown>
        const kept = Object.entries(p).filter(([k, v]) => sent[k] !== v)
        return Object.fromEntries(kept) as MicSettingsPatch
      })
    })
  }, [send])

  const change = useCallback(
    (patch: MicSettingsPatch) => {
      setPending((p) => ({ ...p, ...patch }))
      latest.current = { ...latest.current, ...patch }
      if (timer.current === null) timer.current = window.setTimeout(flush, 90)
    },
    [flush]
  )
  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current)
    },
    []
  )
  // Pending values are applied the way micboost applies them (sliders make the sound Custom).
  const settings = useMemo(() => (Object.keys(pending).length === 0 ? snapshot.settings : applyMicPatch(snapshot.settings, pending)), [snapshot.settings, pending])
  return { settings, change }
}

const ignoreMeters = (): void => undefined

/**
 * The microphone's state while the Audio page is open: the snapshot the main process keeps, pushed
 * whenever it changes. Opening it also holds a meters subscription (which starts an idle engine so
 * the device lists are real); closing it lets go of that hold.
 */
export function useMicSnapshot(): { snap: MicSnapshot | null; loadError: string | null } {
  const [snap, setSnap] = useState<MicSnapshot | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    const off = on('mic:state', (s) => {
      if (active) setSnap(s)
    })
    invoke('mic:snapshot').then(
      (s) => {
        if (active) setSnap((cur) => cur ?? s)
      },
      (err: unknown) => setLoadError(errorMessage(err))
    )
    return () => {
      active = false
      off()
    }
  }, [])
  useMicMeters(ignoreMeters) // only the hold (and its engine warm-up): MicLive and the strip meter show the levels

  return { snap, loadError }
}

/** The microphone tab of the Audio page: sound, live levels, devices, startup, import. Start and Stop live in the Audio page's top strip. */
export function MicPanel({ snap, run }: { snap: MicSnapshot; run: <T>(label: string, action: () => Promise<T>, okText?: string) => Promise<T | undefined> }): ReactNode {
  const { status } = snap
  const t = useT()
  const send = useCallback((patch: MicSettingsPatch) => run(t('mic.run.microphone'), () => invoke('mic:set', patch)).then(() => undefined), [run, t])
  const { settings: s, change } = usePendingSettings(snap, send)

  const slider = (k: MicNumericKey, v: number): void => change({ [k]: v } as MicSettingsPatch)
  const devices = status.devices
  const blocked = (status.conflict?.processes.length ?? 0) > 0 && !status.safeMode
  const busy = status.phase === 'starting' || status.phase === 'restarting' || status.phase === 'stopping'
  const noEngine = status.engine.path === null
  const cableMissing = devices !== null && !hasVirtualCable(devices.outputs)
  const sendTo = splitOutputsForMic(s.input_name, devices?.outputs ?? [])
  const preset = s.preset
  const customPending = preset === 'Custom'

  return (
    <>
      <div className="lyt-stack mic-notices">
        {status.phase === 'starting' && (
          <Notice tone="info" title={t('mic.notice.startingTitle')}>
            {t('mic.notice.starting')}
          </Notice>
        )}
        {status.phase === 'restarting' && (
          <Notice tone="warn" title={t('mic.notice.restartingTitle')}>
            {status.error}
          </Notice>
        )}
        {status.phase === 'failed' && (
          <Notice tone="danger" title={t('mic.notice.failedTitle')}>
            {status.error ?? t('mic.notice.failedDefault')} {t('mic.notice.failedRetry')}
          </Notice>
        )}
        {blocked && status.conflict && (
          <Notice tone="danger" title={t('mic.notice.conflictTitle')}>
            {t('mic.notice.conflictText', {
              processes: status.conflict.processes
                .map((p) => (p.path ? t('mic.notice.conflictProcess', { name: p.name, path: p.path, pid: String(p.pid) }) : t('mic.notice.conflictProcessNoPath', { name: p.name, pid: String(p.pid) })))
                .join('; ')
            })}
            <div className="btn-row" style={{ marginTop: 8 }}>
              <AsyncButton size="small" onRun={() => run(t('mic.run.check'), () => invoke('mic:checkConflict'))}>
                {t('mic.notice.checkAgain')}
              </AsyncButton>
            </div>
          </Notice>
        )}
        {status.safeMode && (
          <Notice tone="info" title={t('mic.notice.safeModeTitle')}>
            {t('mic.notice.safeMode')}
            {status.conflict && status.conflict.processes.length > 0 ? ` ${t('mic.notice.safeModeConflict', { name: status.conflict.processes[0]?.name ?? '' })}` : ''}
          </Notice>
        )}
        {noEngine && (
          <Notice tone="danger" title={t('mic.notice.noEngineTitle')}>
            {status.error}
          </Notice>
        )}
        {status.error && !noEngine && status.phase !== 'failed' && status.phase !== 'restarting' && !blocked && (
          <Notice tone="danger" title={t('mic.notice.problemTitle')}>
            {plainMicEngineError(status.error, t)}
          </Notice>
        )}
        {status.notice && (
          <Notice tone="warn" title={t('mic.notice.noInputTitle')}>
            {status.notice}
          </Notice>
        )}
        {status.engineWarning && (
          <Notice tone="warn" title={t('mic.notice.engineBuildTitle')}>
            {status.engineWarning}
          </Notice>
        )}
        {micEchoWarnings(s, status.monitoring, t).map((w) => (
          <Notice key={w.title} tone="warn" title={w.title}>
            {w.text}
          </Notice>
        ))}
        {cableMissing && (
          <Notice tone="warn" title={t('mic.notice.cableTitle')}>
            {t('mic.notice.cable')}
          </Notice>
        )}
        {cableMissing && <DependencyCard id="vbcable" /> /* deps */}
      </div>

      {/* planc step 4: the everyday rows in a card, the rest in one fold at the section's end; the preset name is the subtitle */}
      <Section
        title={t('psound.mic.sec.voice')}
        sub={micPresetLabel(preset, t)}
        actions={
          <AsyncButton size="small" icon={RefreshCw} disabled={blocked || noEngine || busy || status.running} onRun={() => run(t('mic.run.refresh'), () => invoke('mic:refreshDevices'))}>
            {t('mic.devices.refresh')}
          </AsyncButton>
        }
      >
        <Card>
          <Rows>
            <DeviceRow
              searchId="p.sound.microphone.mic.devices.title"
              label={t('mic.devices.mic')}
              hint={t('mic.devices.nextStart')}
              help={devices === null ? t('mic.devices.waiting') : undefined}
              before={<span className="mic-row-meter"><StripMeter running={status.running} /></span>}
              value={s.input_name}
              options={devices?.inputs ?? []}
              onChange={(v) => change({ input_name: v })}
            />
            <DeviceRow label={t('mic.devices.sendTo')} hint={t('mic.devices.sendToHint')} value={s.output_name} options={sendTo.usable} unusable={sendTo.other} onChange={(v) => change({ output_name: v })} />
            <SettingRow searchId="p.sound.microphone.mic.sound.title" title={t('mic.sound.preset')} help={micPresetHint(preset, t)} extra={
              <Segmented<MicPresetName>
                label={t('mic.sound.presetLabel')}
                value={preset as MicPresetName}
                options={MIC_PRESET_NAMES.map((n) => ({ value: n, label: micPresetLabel(n, t) }))}
                onChange={(name) => void run(t('mic.run.preset'), () => invoke('mic:preset', name))}
              />
            }>
              <Badge tone={customPending ? 'accent' : 'default'}>{micPresetLabel(preset, t)}</Badge>
            </SettingRow>
            <MicSlider k="denoise" label={t('mic.sound.denoise')} value={s.denoise} onChange={slider} />
            <SettingRow searchId="p.sound.microphone.mic.devices.hear" title={t('mic.devices.hear')} help={t('mic.devices.hearDesc')}>
              <Switch label={t('mic.devices.hear')} checked={status.monitoring} disabled={!status.running} onChange={(v) => void run(t('mic.run.hearYourself'), () => invoke('mic:monitor', v))} />
            </SettingRow>
          </Rows>
        </Card>
        {/* planc: "More options (n)": only SettingRows in here (the fold counts them); Advanced adds the tuning rows */}
        <Fold id="audio.mic">
          {s.auto_level ? (
            <MicSlider k="target" label={t('mic.sound.loudness')} hint={t('mic.sound.loudnessHint')} value={s.target} onChange={slider} />
          ) : (
            <MicSlider k="gain" label={t('mic.sound.loudnessFixed')} hint={t('mic.sound.loudnessFixedHint')} value={s.gain} onChange={slider} />
          )}
          <MicSlider k="drive" label={t('mic.sound.drive')} hint={t('mic.sound.driveHint')} value={s.drive} onChange={slider} />
          <MicSlider k="clarity" label={t('mic.sound.clarity')} value={s.clarity} onChange={slider} />
          <SettingRow searchId="p.sound.microphone.mic.sound.steady" title={t('mic.sound.steady')} desc={t('mic.sound.steadyDesc')}>
            <Switch label={t('mic.sound.steady')} checked={s.auto_level} onChange={(v) => change({ auto_level: v })} />
          </SettingRow>
          <SettingRow searchId="p.sound.microphone.mic.sound.gate" title={t('mic.sound.gate')} desc={t('mic.sound.gateDesc')}>
            <Switch label={t('mic.sound.gate')} checked={s.gate} onChange={(v) => change({ gate: v })} />
          </SettingRow>
          {s.gate && <MicSlider k="gate_threshold" label={t('mic.sound.gateThreshold')} value={s.gate_threshold} onChange={slider} />}
          <SettingRow searchId="p.sound.microphone.mic.sound.callSafe" title={t('mic.sound.callSafe')} help={t('mic.sound.callSafeDesc')}>
            <Switch label={t('mic.sound.callSafe')} checked={s.call_safe} onChange={(v) => change({ call_safe: v })} />
          </SettingRow>
          <DeviceRow label={t('mic.devices.headphones')} value={s.monitor_name} options={devices?.outputs ?? []} onChange={(v) => change({ monitor_name: v })} />
          {s.auto_level && <MicSlider min="advanced" k="gain" label={t('mic.sound.fixedGain')} hint={t('mic.sound.fixedGainHint')} value={s.gain} onChange={slider} />}
          <MicSlider min="advanced" k="threshold" label={t('mic.sound.threshold')} value={s.threshold} onChange={slider} />
          <MicSlider min="advanced" k="ratio" label={t('mic.sound.ratio')} value={s.ratio} onChange={slider} />
          <MicSlider min="advanced" k="makeup" label={t('mic.sound.makeup')} value={s.makeup} onChange={slider} />
          <MicSlider min="advanced" k="gate_range" label={t('mic.sound.gateRange')} hint={t('mic.sound.gateRangeHint')} value={s.gate_range} onChange={slider} />
          <MicSlider min="advanced" k="highpass" label={t('mic.sound.highpass')} hint={t('mic.sound.highpassHint')} value={s.highpass} onChange={slider} />
          <MicSlider min="advanced" k="release" label={t('mic.sound.release')} value={s.release} onChange={slider} />
          <MicSlider min="advanced" k="ceiling" label={t('mic.sound.ceiling')} hint={t('mic.sound.ceilingHint')} value={s.ceiling} onChange={slider} />
          <MicSlider min="advanced" k="max_boost" label={t('mic.sound.maxBoost')} value={s.max_boost} onChange={slider} />
          <MicSlider min="advanced" k="level_speed" label={t('mic.sound.levelSpeed')} hint={t('mic.sound.levelSpeedHint')} value={s.level_speed} onChange={slider} />
        </Fold>
      </Section>
      <Level min="debug"><div className="lyt-stack"><MicLive running={status.running} /></div></Level>
      <p className="sr-only" aria-live="polite" role="status">
        {status.running ? t('mic.status.on') : t('mic.status.off')}
      </p>
    </>
  )
}

/** psound: the Microphone tab's Advanced section: startup, import from Mic Boost and the engine file. */
export function MicEngineSection({ snap, run }: { snap: MicSnapshot; run: <T>(label: string, action: () => Promise<T>, okText?: string) => Promise<T | undefined> }): ReactNode {
  const { status, app } = snap
  const { t, fmt } = useI18n()
  const [importPath, setImportPath] = useState(app.importPath ?? '')
  const [importResult, setImportResult] = useState<MicImportResult | null>(null)
  const [enginePath, setEnginePath] = useState(app.enginePath ?? '')
  const importId = useId()
  const engineId = useId()
  return (
    <Section min="advanced" title={t('psound.mic.sec.engine')} sub={t('psound.mic.sec.engineSub')}>
      <CardGrid columns={2}>
        <Card searchId="p.sound.microphone.mic.startup.title" min="advanced" title={t('mic.startup.title')} icon={Power}>
          <div className="stack tight">
            <SwitchRow searchId="p.sound.microphone.mic.startup.processing"
              title={t('mic.startup.processing')}
              checked={app.startProcessing}
              onChange={(v) => void run(t('mic.run.save'), () => invoke('mic:saveApp', { startProcessing: v }))}
            />
            <SwitchRow searchId="p.sound.microphone.mic.startup.minimised"
              title={t('mic.startup.minimised')}
              desc={t('mic.startup.minimisedDesc')}
              checked={app.startMinimised}
              onChange={(v) => void run(t('mic.run.save'), () => invoke('mic:saveApp', { startMinimised: v }))}
            />
          </div>
        </Card>
        <Card searchId="p.sound.microphone.mic.import.title" min="advanced" title={t('mic.import.title')} icon={FileInput}>
          <div className="stack">
            <Field searchId="p.sound.microphone.mic.import.file" label={t('mic.import.file')} htmlFor={importId} hint={t('mic.import.fileHint')}>
              <div className="row">
                <input id={importId} className="input" style={{ flex: 1 }} value={importPath} placeholder="C:\Users\...\mic-boost\settings.json" onChange={(e) => setImportPath(e.target.value)} />
                <Button
                  size="small"
                  icon={FileInput}
                  onClick={() => void run(t('mic.run.chooseFile'), () => invoke('mic:browse', 'import')).then((p) => p && setImportPath(p))}
                >
                  {t('mic.import.browse')}
                </Button>
              </div>
            </Field>
            <div className="btn-row">
              <AsyncButton
                icon={FileInput}
                onRun={async () => {
                  const r = await run(t('mic.run.import'), () => invoke('mic:import', importPath.trim() === '' ? null : importPath.trim()), t('mic.run.imported'))
                  if (r) setImportResult(r)
                }}
              >
                {t('mic.import.button')}
              </AsyncButton>
            </div>
            {importResult && (
              <Notice tone="ok" title={t('mic.import.done', { count: importResult.imported })}>
                {importResult.extraKeys.length > 0 ? `${t('mic.import.kept', { keys: importResult.extraKeys.join(', ') })} ` : ''}
                {importResult.clamped.length > 0
                  ? `${t('mic.import.clamped', { items: importResult.clamped.map((c) => t('mic.import.clampItem', { key: c.key, requested: fmt.number(c.requested), applied: fmt.number(c.applied) })).join(', ') })} `
                  : ''}
                {importResult.missing.length > 0 ? `${t('mic.import.missing', { keys: importResult.missing.join(', ') })} ` : ''}
                {importResult.notes.join(' ')}
              </Notice>
            )}
            {snap.extraKeys.length > 0 && <p className="small muted">{t('mic.import.unknownKeys', { keys: snap.extraKeys.join(', ') })}</p>}
            <Field searchId="p.sound.microphone.mic.import.engine" label={t('mic.import.engine')} htmlFor={engineId} hint={status.engine.path ? t('mic.import.engineUsing', { path: status.engine.path }) : t('mic.import.engineEmpty')}>
              <div className="row">
                <input id={engineId} className="input" style={{ flex: 1 }} value={enginePath} placeholder="micboost-engine.exe" onChange={(e) => setEnginePath(e.target.value)} />
                <Button size="small" onClick={() => void run(t('mic.run.chooseFile'), () => invoke('mic:browse', 'engine')).then((p) => p && setEnginePath(p))}>
                  {t('mic.import.browse')}
                </Button>
                <Button size="small" onClick={() => void run(t('mic.run.save'), () => invoke('mic:saveApp', { enginePath: enginePath.trim() === '' ? null : enginePath.trim() }), t('mic.run.enginePathSaved'))}>
                  {t('mic.import.save')}
                </Button>
              </div>
            </Field>
            <p className="faint small" style={{ margin: 0 }}>
              <AudioLines size={13} aria-hidden="true" style={{ verticalAlign: '-2px' }} /> {rich(t('mic.import.engineFile', keep('path')), { path: <span className="mono">{snap.engineSettingsPath}</span> })}
              {status.engineVersion ? ` ${t('mic.import.engineVersion', { version: status.engineVersion })}` : ''}
            </p>
          </div>
        </Card>
      </CardGrid>
    </Section>
  )
}
