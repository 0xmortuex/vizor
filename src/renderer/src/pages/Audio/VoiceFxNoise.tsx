/**
 * Noise suppression on the Voice changer view (the switch a row, the rest in the section's fold): RNNoise in vizor-voice-engine
 * 1.3.0 removes keyboard clicks, fans and background noise from the microphone before the effects.
 *  - Basic: the switch. It works with every preset and changes live while the voice changer runs.
 *  - Advanced: the strength (how much of the cleaned voice replaces the untouched one).
 * An engine without the "noise" feature (older, or rnnoise did not load) says why; the switch can then
 * still be turned off, not on.
 *
 * dfn: the suppressor (engine 1.4.0, feature "deepfilter"):
 *  - Basic: Standard (RNNoise) or Strong (AI) (DeepFilterNet3), with what each costs.
 *  - Advanced: Strong's attenuation limit in dB (the strength slider is Standard's only).
 *  - Debug: which one runs, the model's load time and the underruns (NoiseSuppressorDebug, in the Debug card).
 * An engine without "deepfilter" (older than 1.4.0, or its DLL did not load) says so; choosing Strong is then
 * refused with that reason, never quietly replaced by Standard.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { VOICEFX_ATTEN_LIMIT, type VoiceFxPatch, type VoiceFxSnapshot, type VoiceFxSuppressor } from '../../../../shared/voicefx'
import type { VoiceFxStats } from '../../../../shared/voicefx-effects'
import type { DetailLevel } from '../../../../shared/levels'
import { SettingRow } from '../../components/ds'
import { Notice, Segmented, Switch } from '../../components/ui'
import { useI18n } from '../../i18n'
import { Slider } from '../../components/controls'

type PercentSliderProps = { label: (v: string) => string; desc?: string; value: number; onSave: (v: number) => Promise<unknown>; searchId?: string; min?: DetailLevel }

/** planc step 4: the Basic switch, a visible row of the Voice changer section. An engine without "noise" says why under it. */
export function NoiseSuppression({ snap, save }: { snap: VoiceFxSnapshot; save: (patch: VoiceFxPatch) => Promise<unknown> }): ReactNode {
  const { t } = useI18n()
  const f = snap.file
  const missing = snap.phase === 'ready' && !snap.engineFeatures.includes('noise')
  const reason = !missing
    ? null
    : snap.noiseError !== null
      ? t('audio.vfx.noise.unavailable', { message: snap.noiseError })
      : t('audio.vfx.noise.oldEngine', { version: snap.engineVersion ?? '?' })
  return (
    <SettingRow searchId="audio.vfx.noise" title={t('audio.vfx.noise.title')} help={t('audio.vfx.noise.desc')} extra={reason ? <Notice tone="warn">{reason}</Notice> : undefined}>
      <Switch label={t('audio.vfx.noise.title')} checked={f.noiseSuppression} disabled={missing && !f.noiseSuppression} onChange={(v) => void save({ noiseSuppression: v })} />
    </SettingRow>
  )
}

/** planc step 4: the suppressor choice (Basic) and its strength or Strong's limit (Advanced), rows of the Voice changer fold. */
export function NoiseFoldRows({ snap, save, Slider }: { snap: VoiceFxSnapshot; save: (patch: VoiceFxPatch) => Promise<unknown>; Slider: (p: PercentSliderProps) => ReactNode }): ReactNode {
  const { t } = useI18n()
  const f = snap.file
  // dfn: begin
  const strong = f.noiseSuppressor === 'deepfilter'
  const noStrong = snap.phase === 'ready' && !snap.engineFeatures.includes('deepfilter')
  const strongReason = !noStrong
    ? null
    : snap.deepfilterError !== null
      ? t('audio.vfx.dfn.unavailable', { message: snap.deepfilterError })
      : t('audio.vfx.dfn.oldEngine', { version: snap.engineVersion ?? '?' })
  // dfn: end
  return (
    <>
      {/* dfn: begin */}
      <SettingRow searchId="audio.vfx.noiseSuppressor" title={t('audio.vfx.dfn.choice')} desc={strong ? t('audio.vfx.dfn.descStrong') : t('audio.vfx.dfn.descStandard')} extra={strongReason ? <Notice tone={strong ? 'warn' : 'info'}>{strongReason}</Notice> : undefined}>
        <Segmented<VoiceFxSuppressor>
          label={t('audio.vfx.dfn.choice')}
          value={f.noiseSuppressor}
          onChange={(v) => void save({ noiseSuppressor: v })}
          options={[
            { value: 'rnnoise', label: t('audio.vfx.dfn.standard') },
            { value: 'deepfilter', label: t('audio.vfx.dfn.strong') }
          ]}
        />
      </SettingRow>
      {strong ? (
        <AttenLimitSlider value={f.noiseAttenLimit} onSave={(v) => save({ noiseAttenLimit: v })} />
      ) : (
        <Slider
          searchId="audio.vfx.noiseStrength"
          min="advanced"
          label={(v) => t('audio.vfx.noise.strength', { value: v })}
          desc={t('audio.vfx.noise.strengthDesc')}
          value={f.noiseStrength}
          onSave={(v) => save({ noiseStrength: v })}
        />
      )}
      {/* dfn: end */}
    </>
  )
}

// dfn: begin ---- Strong's attenuation limit and the Debug rows ---------------------------------------

/** "12 dB", or "no limit" at the top of the range (the model then removes all the noise it finds). */
function useAttenText(): (db: number) => string {
  const { t, fmt } = useI18n()
  return (db) => (db >= VOICEFX_ATTEN_LIMIT.max ? t('audio.vfx.dfn.attenNoLimit') : t('audio.vfx.dfn.attenDb', { value: fmt.number(db, { maximumFractionDigits: 1 }) }))
}

/** Advanced: 6..100 dB. Keeps its own value while dragging and saves shortly after the last move, like the percent sliders. */
function AttenLimitSlider({ value, onSave }: { value: number; onSave: (v: number) => Promise<unknown> }): ReactNode {
  const { t } = useI18n()
  const attenText = useAttenText()
  const [draft, setDraft] = useState<number | null>(null)
  const timer = useRef<number | null>(null)
  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current)
    },
    []
  )
  const shown = draft ?? value
  const text = attenText(shown)
  const title = t('audio.vfx.dfn.atten', { value: text })
  // planc step 4: a row of the Voice changer fold
  return (
    <SettingRow title={title} help={t('audio.vfx.dfn.attenDesc')} searchId="audio.vfx.noiseAttenLimit" min="advanced">
      <Slider
        aria-label={title}
        min={VOICEFX_ATTEN_LIMIT.min}
        max={VOICEFX_ATTEN_LIMIT.max}
        step={1}
        value={shown}
        aria-valuetext={text}
        onChange={(e) => {
          const v = Number(e.target.value)
          setDraft(v)
          if (timer.current !== null) window.clearTimeout(timer.current)
          timer.current = window.setTimeout(() => {
            timer.current = null
            void onSave(v).finally(() => setDraft((d) => (d === v ? null : d)))
          }, 150)
        }}
      />
    </SettingRow>
  )
}

/** Debug card rows (inside its <dl>): which suppressor, and for Strong its limit, model load and underruns. Nothing from engine 1.3.0. */
export function NoiseSuppressorDebug({ stats }: { stats: VoiceFxStats }): ReactNode {
  const { t, fmt } = useI18n()
  const attenText = useAttenText()
  const n = stats.noise
  if (!n || n.suppressor === undefined || n.suppressor === null) return null
  const ms = (v: number): string => t('audio.vfx.fx.ms', { value: fmt.number(v, { maximumFractionDigits: 1 }) })
  const underruns = n.underruns ?? 0
  return (
    <>
      <dt>{t('audio.vfx.debug.suppressor')}</dt>
      <dd>
        {n.suppressor === 'deepfilter'
          ? t('audio.vfx.debug.suppressorStrong', {
              limit: attenText(n.attenLimit ?? VOICEFX_ATTEN_LIMIT.max),
              load: n.loadMs === null || n.loadMs === undefined ? t('audio.vfx.debug.modelNotLoaded') : ms(n.loadMs),
              underruns: fmt.number(underruns)
            })
          : t('audio.vfx.debug.suppressorStandard')}
        {underruns > 0 && <span className="small muted"> {t('audio.vfx.debug.underrunsWarn')}</span>}
      </dd>
    </>
  )
}
// dfn: end
