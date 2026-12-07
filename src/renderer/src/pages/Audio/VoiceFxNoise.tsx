/**
 * Noise suppression on the Voice changer tab (in the Voice changer card): RNNoise in vizor-voice-engine
 * 1.3.0 removes keyboard clicks, fans and background noise from the microphone before the effects.
 *  - Basic: the switch. It works with every preset and changes live while the voice changer runs.
 *  - Advanced: the strength (how much of the cleaned voice replaces the untouched one).
 * An engine without the "noise" feature (older, or rnnoise did not load) says why; the switch can then
 * still be turned off, not on.
 */
import type { ReactNode } from 'react'
import type { VoiceFxPatch, VoiceFxSnapshot } from '../../../../shared/voicefx'
import type { DetailLevel } from '../../../../shared/levels'
import { Notice, SwitchRow } from '../../components/ui'
import { useI18n } from '../../i18n'

type PercentSliderProps = { label: (v: string) => string; desc?: string; value: number; onSave: (v: number) => Promise<unknown>; searchId?: string; min?: DetailLevel }

export function NoiseSuppression({ snap, save, Slider }: { snap: VoiceFxSnapshot; save: (patch: VoiceFxPatch) => Promise<unknown>; Slider: (p: PercentSliderProps) => ReactNode }): ReactNode {
  const { t } = useI18n()
  const f = snap.file
  const missing = snap.phase === 'ready' && !snap.engineFeatures.includes('noise')
  const reason = !missing
    ? null
    : snap.noiseError !== null
      ? t('audio.vfx.noise.unavailable', { message: snap.noiseError })
      : t('audio.vfx.noise.oldEngine', { version: snap.engineVersion ?? '?' })
  return (
    <>
      <SwitchRow
        searchId="audio.vfx.noise"
        title={t('audio.vfx.noise.title')}
        desc={t('audio.vfx.noise.desc')}
        checked={f.noiseSuppression}
        disabled={missing && !f.noiseSuppression}
        onChange={(v) => void save({ noiseSuppression: v })}
      />
      {reason && <Notice tone="warn">{reason}</Notice>}
      <Slider
        searchId="audio.vfx.noiseStrength"
        min="advanced"
        label={(v) => t('audio.vfx.noise.strength', { value: v })}
        desc={t('audio.vfx.noise.strengthDesc')}
        value={f.noiseStrength}
        onSave={(v) => save({ noiseStrength: v })}
      />
    </>
  )
}
