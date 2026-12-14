/**
 * Voice changer presets (Audio page, Voice changer view):
 *  - Basic: big preset tiles; picking one sets every effect value. Each tile previews its sound on the
 *    Windows default output (the headphones) only; the engine refuses when that output is the cable.
 *  - Advanced: the extra effect sliders (pitch, robot, radio, echo), next to crackle and bass.
 *  - Debug: the engine's protocol lines and its delay numbers.
 * The values and presets are in src/shared/voicefx-effects.ts; the sound work is vizor-voice-engine.exe.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Activity, Bot, ChevronsDown, ChevronsUp, Headphones, Mountain, Radio, RefreshCw, Smile, Square, type LucideIcon } from 'lucide-react'
import type { VoiceFxSnapshot } from '../../../../shared/voicefx'
import { estimatedDelayMs, liveDelayMs, noiseDelayMs, presetFor, VOICEFX_EFFECT_RANGES, VOICEFX_PRESET_IDS, type VoiceFxDebug, type VoiceFxEffectKey, type VoiceFxPresetId } from '../../../../shared/voicefx-effects'
import { errorMessage, invoke } from '../../api'
import { More, Section, SettingRow, StatusChip, TileGrid } from '../../components/ds' // psound: Section; planc step 4: SettingRow
import { splitHelp } from '../../../../shared/layout' // psound
import { Button, Card, Notice } from '../../components/ui'
import { NoiseSuppressorDebug } from './VoiceFxNoise' // dfn
import { useI18n } from '../../i18n'
import { Level } from '../../levels'
import './VoiceFxPresets.css'
import { Slider } from '../../components/controls'

type Take = (label: string, action: () => Promise<VoiceFxSnapshot>) => Promise<boolean>

const ICONS: Record<VoiceFxPresetId, LucideIcon> = {
  natural: Smile,
  robot: Bot,
  radio: Radio,
  deep: ChevronsDown,
  chipmunk: ChevronsUp,
  echo: Mountain
}

/** Basic: the preset tiles with their Preview buttons. */
export function VoicePresets({ snap, take, disabled }: { snap: VoiceFxSnapshot; take: Take; disabled: boolean }): ReactNode {
  const { t } = useI18n()
  const chosen = presetFor(snap.file)
  const known = snap.phase === 'ready'
  const oldEngine = known && !snap.engineFeatures.includes('effects')
  const canPreview = !disabled && !snap.speaking && !(known && !snap.engineFeatures.includes('preview'))
  const name = (id: VoiceFxPresetId): string => t(`audio.vfx.preset.${id}`)
  const help = splitHelp(t('audio.vfx.preset.sub')) // psound: the text diet
  return (
    <Section
      searchId="audio.vfx.presets"
      title={t('audio.vfx.preset.title')}
      sub={help.line}
      actions={chosen === 'custom' ? <StatusChip tone="info">{t('audio.vfx.preset.custom')}</StatusChip> : undefined}
    >
    <div className="stack vfx-presets">
      {help.more && <More title={t('audio.vfx.preset.title')}>{help.more}</More>}
      {oldEngine && <Notice tone="warn">{t('audio.vfx.preset.oldEngine', { version: snap.engineVersion ?? '?' })}</Notice>}
      {chosen === 'custom' && <p className="small muted" style={{ margin: 0 }}>{t('audio.vfx.preset.customHint')}</p>}
      <TileGrid columns={3}>
        {VOICEFX_PRESET_IDS.map((id) => {
          const Icon = ICONS[id]
          const selected = chosen === id
          const playing = snap.previewing === id
          return (
            <div key={id} className="ds-tile vfx-preset" data-selected={selected ? 'true' : undefined}>
              <button
                type="button"
                className="vfx-preset-pick"
                aria-pressed={selected}
                disabled={oldEngine && id !== 'natural'}
                onClick={() => void take(t('audio.vfx.run.preset'), () => invoke('voicefx:preset', id))}
              >
                <span className="ds-tile-top">
                  <span className="vfx-preset-name">
                    <Icon size={22} aria-hidden="true" />
                    {name(id)}
                  </span>
                  {selected && <StatusChip tone="on">{t('audio.vfx.preset.inUse')}</StatusChip>}
                </span>
                <span className="vfx-preset-desc">{t(`audio.vfx.preset.${id}.desc`)}</span>
              </button>
              {playing ? (
                <Button size="small" icon={Square} aria-label={t('audio.vfx.preset.stopAria', { preset: name(id) })} onClick={() => void take(t('audio.vfx.run.stopPreview'), () => invoke('voicefx:stopPreview'))}>
                  {t('audio.vfx.preset.stop')}
                </Button>
              ) : (
                <Button size="small" icon={Headphones} disabled={!canPreview} aria-label={t('audio.vfx.preset.previewAria', { preset: name(id) })} onClick={() => void take(t('audio.vfx.run.preview'), () => invoke('voicefx:preview', id))}>
                  {t('audio.vfx.preset.preview')}
                </Button>
              )}
            </div>
          )
        })}
      </TileGrid>
      {!snap.sampleReady && canPreview && <p className="faint small" style={{ margin: 0 }}>{t('audio.vfx.preset.preparing')}</p>}
      <p className="sr-only" aria-live="polite" role="status">
        {snap.previewing ? t('audio.vfx.preset.playing', { preset: name(snap.previewing) }) : ''}
      </p>
    </div>
    </Section>
  )
}

/** A slider over one effect's range that keeps its own value while dragging and saves shortly after the last move. */
function EffectSlider({ k, label, desc, value, format, onSave }: { k: VoiceFxEffectKey; label: (v: string) => string; desc: string; value: number; format: (v: number) => string; onSave: (v: number) => Promise<unknown> }): ReactNode {
  const [draft, setDraft] = useState<number | null>(null)
  const timer = useRef<number | null>(null)
  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current)
    },
    []
  )
  const r = VOICEFX_EFFECT_RANGES[k]
  const shown = draft ?? value
  const text = format(shown)
  // planc step 4: an Advanced row of the Voice changer fold
  return (
    <SettingRow min="advanced" title={label(text)} help={desc}>
      <Slider
        aria-label={label(text)}
        min={r.min}
        max={r.max}
        step={r.step}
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

/** Advanced: the effects beyond crackle and bass (shown under them in the Effects card). */
export function MoreEffectSliders({ snap, save }: { snap: VoiceFxSnapshot; save: (patch: Partial<Record<VoiceFxEffectKey, number>>) => Promise<unknown> }): ReactNode {
  const { t, fmt } = useI18n()
  const f = snap.file
  const pct = (v: number): string => fmt.percent(v)
  return (
    <>
      <EffectSlider k="pitch" label={(v) => t('audio.vfx.fx.pitch', { value: v })} desc={t('audio.vfx.fx.pitchDesc')} value={f.pitch} format={(v) => t('audio.vfx.fx.semitones', { value: v > 0 ? `+${fmt.number(v)}` : fmt.number(v) })} onSave={(v) => save({ pitch: v })} />
      <EffectSlider k="robot" label={(v) => t('audio.vfx.fx.robot', { value: v })} desc={t('audio.vfx.fx.robotDesc')} value={f.robot} format={pct} onSave={(v) => save({ robot: v })} />
      <EffectSlider k="robotFreq" label={(v) => t('audio.vfx.fx.robotFreq', { value: v })} desc={t('audio.vfx.fx.robotFreqDesc')} value={f.robotFreq} format={(v) => t('audio.vfx.fx.hz', { value: fmt.number(v) })} onSave={(v) => save({ robotFreq: v })} />
      <EffectSlider k="radio" label={(v) => t('audio.vfx.fx.radio', { value: v })} desc={t('audio.vfx.fx.radioDesc')} value={f.radio} format={pct} onSave={(v) => save({ radio: v })} />
      <EffectSlider k="echo" label={(v) => t('audio.vfx.fx.echo', { value: v })} desc={t('audio.vfx.fx.echoDesc')} value={f.echo} format={pct} onSave={(v) => save({ echo: v })} />
      <EffectSlider k="echoDelay" label={(v) => t('audio.vfx.fx.echoDelay', { value: v })} desc={t('audio.vfx.fx.echoDelayDesc')} value={f.echoDelay} format={(v) => t('audio.vfx.fx.ms', { value: fmt.number(v) })} onSave={(v) => save({ echoDelay: v })} />
    </>
  )
}

/** Debug: the engine's numbers and protocol lines, read once a second while shown. */
export function VoiceFxDebugCard(): ReactNode {
  return (
    <Level min="debug">
      <DebugBody />
    </Level>
  )
}

function DebugBody(): ReactNode {
  const { t, fmt } = useI18n()
  const [debug, setDebug] = useState<VoiceFxDebug | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [tick, setTick] = useState(0)
  useEffect(() => {
    let active = true
    const read = (): void => {
      invoke('voicefx:debug').then(
        (d) => {
          if (!active) return
          setDebug(d)
          setError(null)
        },
        (err: unknown) => {
          if (active) setError(errorMessage(err))
        }
      )
    }
    read()
    const timer = window.setInterval(read, 1000)
    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [tick])
  const ms = (v: number): string => t('audio.vfx.fx.ms', { value: fmt.number(v, { maximumFractionDigits: 1 }) })
  const s = debug?.stats ?? null
  const delay = s ? estimatedDelayMs(s) : null
  const live = s ? liveDelayMs(s) : null // vfxlat
  return (
    <Card
      searchId="audio.vfx.debug"
      min="debug"
      title={t('audio.vfx.debug.title')}
      icon={Activity}
      actions={
        <Button size="small" icon={RefreshCw} onClick={() => setTick((n) => n + 1)}>
          {t('audio.vfx.debug.refresh')}
        </Button>
      }
    >
      <div className="stack">
        <p className="small muted" style={{ margin: 0 }}>{t('audio.vfx.debug.desc')}</p>
        {error && <Notice tone="danger">{error}</Notice>}
        {debug && (
          <p className="small mono" style={{ margin: 0 }}>
            {t('audio.vfx.debug.version', { version: debug.version ?? '?', features: debug.features.length > 0 ? debug.features.join(', ') : t('audio.vfx.debug.noFeatures') })}
          </p>
        )}
        {debug && s === null && <p className="small muted" style={{ margin: 0 }}>{t('audio.vfx.debug.noStats')}</p>}
        {s && (
          <dl className="vfx-debug-stats">
            <dt>{t('audio.vfx.debug.delay')}</dt>
            <dd>{delay === null ? t('audio.vfx.debug.delayStopped') : ms(delay)}</dd>
            {/* vfxlat: begin */}
            {s.hostApi !== null && (
              <>
                <dt>{t('audio.vfx.debug.live')}</dt>
                <dd>
                  {live === null || s.measuredMs === null
                    ? t('audio.vfx.debug.delayStopped')
                    : t('audio.vfx.debug.liveValue', { total: ms(live), stream: ms(s.measuredMs), pitch: ms(s.pitchDelayMs), noise: ms(noiseDelayMs(s)) })}
                </dd>
                <dt>{t('audio.vfx.debug.hostApi')}</dt>
                <dd>{s.hostApi}</dd>
              </>
            )}
            {/* vfxlat: end */}
            {/* noise: begin */}
            {s.noise && (
              <>
                <dt>{t('audio.vfx.debug.noise')}</dt>
                <dd>
                  {t('audio.vfx.debug.noiseValue', {
                    state: s.noise.on ? t('audio.vfx.debug.noiseOn') : t('audio.vfx.debug.noiseOff'),
                    strength: fmt.percent(s.noise.strength),
                    delay: ms(s.noise.delayMs),
                    ms: ms(s.noise.msAvg),
                    max: ms(s.noise.msMax)
                  })}
                </dd>
                {s.noise.speech !== null && (
                  <>
                    <dt>{t('audio.vfx.debug.speech')}</dt>
                    <dd>{fmt.percent(Math.round(s.noise.speech * 100))}</dd>
                  </>
                )}
                <dt>{t('audio.vfx.debug.cpu')}</dt>
                <dd>{s.cpuPercent === null ? t('audio.vfx.debug.cpuWaiting') : fmt.percent(s.cpuPercent, 1)}</dd>
              </>
            )}
            {/* noise: end */}
            <NoiseSuppressorDebug stats={s} /> {/* dfn */}
            <dt>{t('audio.vfx.debug.rate')}</dt>
            <dd>{t('audio.vfx.fx.hz', { value: fmt.number(s.rate) })}</dd>
            <dt>{t('audio.vfx.debug.block')}</dt>
            <dd>{ms(s.blockMs)}</dd>
            <dt>{t('audio.vfx.debug.proc')}</dt>
            <dd>{`${ms(s.procMsAvg)} / ${ms(s.procMsMax)}`}</dd>
            <dt>{t('audio.vfx.debug.pitchDelay')}</dt>
            <dd>{ms(s.pitchDelayMs)}</dd>
            {s.streamLatencyMs && (
              <>
                <dt>{t('audio.vfx.debug.streamIn')}</dt>
                <dd>{ms(s.streamLatencyMs.input)}</dd>
                <dt>{t('audio.vfx.debug.streamOut')}</dt>
                <dd>{ms(s.streamLatencyMs.output)}</dd>
              </>
            )}
            {s.lastPreview && (
              <>
                <dt>{t('audio.vfx.debug.lastPreview')}</dt>
                <dd>
                  {t('audio.vfx.debug.lastPreviewValue', {
                    sample: fmt.number(s.lastPreview.sampleMs),
                    cached: s.lastPreview.cached ? t('audio.vfx.debug.cached') : '',
                    render: fmt.number(s.lastPreview.renderMs),
                    seconds: fmt.number(s.lastPreview.seconds),
                    output: s.lastPreview.output
                  })}
                </dd>
              </>
            )}
          </dl>
        )}
        <h3 className="vfx-debug-log-title">{t('audio.vfx.debug.log')}</h3>
        {debug && debug.log.length === 0 ? (
          <p className="small muted" style={{ margin: 0 }}>{t('audio.vfx.debug.logEmpty')}</p>
        ) : (
          <pre className="vfx-debug-log mono small" tabIndex={0} aria-label={t('audio.vfx.debug.log')}>
            {(debug?.log ?? [])
              .slice()
              .reverse()
              .map((l) => `${fmt.time(l.at, { hour: '2-digit', minute: '2-digit', second: '2-digit' })} ${l.dir === 'in' ? t('audio.vfx.debug.in') : t('audio.vfx.debug.out')}  ${l.line}`)
              .join('\n')}
          </pre>
        )}
      </div>
    </Card>
  )
}
