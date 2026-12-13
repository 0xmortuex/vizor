import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Keyboard, MessageSquareText, Mic, Power, RefreshCw, SlidersHorizontal, Square, Volume2, X } from 'lucide-react'
import { resolveVoiceFxOutput /* micdoc */, VOICEFX_MAX_PHRASE_CHARS, VOICEFX_MAX_TEXT_CHARS, voiceFxHasCable, voicesForLanguage, type VoiceFxLanguage, type VoiceFxPatch, type VoiceFxSnapshot } from '../../../../shared/voicefx'
import { errorMessage, invoke, on } from '../../api'
import { DependencyCard } from '../../components/DependencyCard' // deps: VB-Cable setup lives there, not here
import { AsyncButton, Badge, Button, Card, Field, HotkeyInput, Notice, Spinner, Switch, SwitchRow } from '../../components/ui'
import { pretty } from '../../format'
import { useI18n, useT } from '../../i18n'
import { CardGrid, Rows, Section, SettingRow } from '../../components/ds' // psound
import { DevicePicker } from '../Microphone'
import { MoreEffectSliders, VoiceFxDebugCard, VoicePresets } from './VoiceFxPresets' // vfxpresets
import { NoiseSuppression } from './VoiceFxNoise' // noise
import type { DetailLevel } from '../../../../shared/levels' // noise
import { TeammatesCard } from './TeammatesCard' // mate
import { loopInputs } from '../../../../shared/micdoc' // micdoc
import { Slider } from '../../components/controls'

type Run = <T>(label: string, action: () => Promise<T>, okText?: string) => Promise<T | undefined>

/** The tab's state while it is open; opening it starts the engine (without audio) so the lists are real. */
function useVoiceFx(): { snap: VoiceFxSnapshot | null; setSnap: (s: VoiceFxSnapshot) => void; level: number; loadError: string | null } {
  const [snap, setSnap] = useState<VoiceFxSnapshot | null>(null)
  const [level, setLevel] = useState(0)
  const [loadError, setLoadError] = useState<string | null>(null)
  useEffect(() => {
    let active = true
    const offState = on('voicefx:state', (s) => {
      if (active) setSnap(s)
    })
    const offLevel = on('voicefx:level', (l) => {
      if (active) setLevel(l.level)
    })
    invoke('voicefx:subscribe', true).then(
      (s) => {
        if (active) setSnap((cur) => cur ?? s)
      },
      (err: unknown) => setLoadError(errorMessage(err))
    )
    return () => {
      active = false
      offState()
      offLevel()
      void invoke('voicefx:subscribe', false)
    }
  }, [])
  return { snap, setSnap, level, loadError }
}

/** A 0..100 slider that keeps its own value while dragging and saves shortly after the last move. */
function PercentSlider({ label, desc, value, onSave, searchId, min }: { label: (v: string) => string; desc?: string; value: number; onSave: (v: number) => Promise<unknown>; searchId?: string; min?: DetailLevel }): ReactNode {
  const id = useId()
  const { fmt } = useI18n()
  const [draft, setDraft] = useState<number | null>(null)
  const timer = useRef<number | null>(null)
  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current)
    },
    []
  )
  const shown = draft ?? value
  const text = fmt.percent(shown)
  return (
    <Field label={label(text)} htmlFor={id} hint={desc} searchId={searchId} min={min}>
      <Slider
        id={id}
        min={0}
        max={100}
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
    </Field>
  )
}

/**
 * The Voice changer tab of the Audio page: Vizor's voice changer (crackle and bass on your
 * microphone, sent to the cable) and its text-to-speech with saved phrases. The sound work is done by
 * vizor-voice-engine.exe; `micRunning` comes from the microphone engine, which uses the same cable.
 */
export function VoiceFxTab({ run, micRunning }: { run: Run; micRunning: boolean }): ReactNode {
  const t = useT()
  const { snap, setSnap, level, loadError } = useVoiceFx()

  if (loadError) {
    return (
      <Notice tone="danger" title={t('audio.vfx.problemTitle')}>
        {loadError}
      </Notice>
    )
  }
  if (!snap) return <Spinner label={t('audio.page.loading')} />
  return <VoiceFxBody snap={snap} setSnap={setSnap} level={level} run={run} micRunning={micRunning} />
}

function VoiceFxBody({ snap, setSnap, level, run, micRunning }: { snap: VoiceFxSnapshot; setSnap: (s: VoiceFxSnapshot) => void; level: number; run: Run; micRunning: boolean }): ReactNode {
  const { t, fmt } = useI18n()
  const f = snap.file
  const take = useCallback(
    async <T extends VoiceFxSnapshot>(label: string, action: () => Promise<T>, okText?: string): Promise<boolean> => {
      const s = await run(label, action, okText)
      if (s) setSnap(s)
      return s !== undefined
    },
    [run, setSnap]
  )
  const save = (patch: VoiceFxPatch): Promise<boolean> => take(t('audio.vfx.run.save'), () => invoke('voicefx:set', patch))
  const [text, setText] = useState('')
  const [newPhrase, setNewPhrase] = useState('')
  const [enginePath, setEnginePath] = useState(f.enginePath ?? '')
  const [languageFilter, setVoiceLanguage] = useState<VoiceFxLanguage | null>(null)
  const textId = useId()
  const voiceId = useId()
  const languageId = useId()
  const rateId = useId()
  const phraseId = useId()
  const engineId = useId()

  const busy = snap.phase === 'starting' || snap.phase === 'restarting' || snap.phase === 'stopping'
  const noEngine = snap.engine.path === null && !snap.safeMode
  const devices = snap.devices
  const cableMissing = devices !== null && !voiceFxHasCable(devices.outputs)
  const loopMics = loopInputs(devices?.inputs ?? [], resolveVoiceFxOutput(f.outputName, devices?.outputs ?? null)) // micdoc: mics that record the cable it plays into
  const blockedByMic = micRunning && !snap.running
  const voices = snap.voices
  const savedLanguage = voices?.find((voice) => voice.name === f.ttsVoice)?.language?.split('-')[0]?.toLowerCase()
  const voiceLanguage = languageFilter ?? (savedLanguage === 'en' || savedLanguage === 'tr' ? savedLanguage : 'all')
  const filteredVoices = voicesForLanguage(voices ?? [], voiceLanguage)
  const languageReady = voiceLanguage === 'all' || filteredVoices.some((voice) => voice.name === f.ttsVoice)
  const changeVoiceLanguage = (language: VoiceFxLanguage): void => {
    setVoiceLanguage(language)
    if (language === 'all') return
    const available = voicesForLanguage(voices ?? [], language)
    if (!available.some((voice) => voice.name === f.ttsVoice) && available[0]) void save({ ttsVoice: available[0].name })
  }
  const savedVoiceMissing = f.ttsVoice !== null && voices !== null && !voices.some((v) => v.name === f.ttsVoice)
  const speak = (words: string): Promise<boolean> => take(t('audio.vfx.run.speak'), () => languageReady ? invoke('voicefx:speak', words) : Promise.reject(new Error(t('audio.vfx.tts.chooseVoice'))))

  return (
    <>
      {/* psound: the intro line is the Voice changer section's subtitle now */}
      <div className="lyt-stack">
        {snap.loadError && (
          <Notice tone="danger" title={t('audio.vfx.loadErrorTitle')}>
            {t('audio.vfx.loadErrorBody', { error: snap.loadError })}
            <div style={{ marginTop: 8 }}>
              <Button size="small" variant="danger" onClick={() => void take(t('audio.vfx.startFreshRun'), () => invoke('voicefx:resetBroken'))}>
                {t('audio.vfx.startFresh')}
              </Button>
            </div>
          </Notice>
        )}
        {snap.safeMode && (
          <Notice tone="info" title={t('audio.vfx.safeModeTitle')}>
            {t('audio.vfx.safeMode')}
          </Notice>
        )}
        {snap.phase === 'starting' && (
          <Notice tone="info" title={t('audio.vfx.startingTitle')}>
            {t('audio.vfx.starting')}
          </Notice>
        )}
        {noEngine && (
          <Notice tone="danger" title={t('audio.vfx.noEngineTitle')}>
            {snap.error}
          </Notice>
        )}
        {!noEngine && snap.error && (
          <Notice tone={snap.phase === 'restarting' ? 'warn' : 'danger'} title={snap.phase === 'restarting' ? t('audio.vfx.restartingTitle') : snap.phase === 'failed' ? t('audio.vfx.failedTitle') : t('audio.vfx.problemTitle')}>
            {snap.error}
          </Notice>
        )}
        {blockedByMic && (
          <Notice tone="warn" title={t('audio.vfx.micRunningTitle')}>
            {t('audio.vfx.micRunning')}
          </Notice>
        )}
        {cableMissing && (
          <Notice tone="warn" title={t('audio.vfx.cableTitle')}>
            {t('audio.vfx.cable')}
          </Notice>
        )}
        {cableMissing && <DependencyCard id="vbcable" />}
      </div>

      <VoicePresets snap={snap} take={take} disabled={busy || noEngine} /> {/* vfxpresets */}

      <Section title={t('psound.vfx.sec.changer')} sub={t('psound.vfx.sec.changerSub')}>
      <CardGrid columns={2}>
        <Card searchId="p.sound.audio.voicefx.audio.vfx.changer.title"
          title={t('audio.vfx.changer.title')}
          icon={Power}
          actions={<Badge tone={snap.running ? 'ok' : 'default'} live>{snap.running ? t('audio.vfx.changer.on') : t('audio.vfx.changer.off')}</Badge>}
        >
          <div className="stack">
            <p className="small muted" style={{ margin: 0 }}>
              {snap.running ? t('audio.vfx.changer.onHint') : f.hotkey ? t('audio.vfx.changer.keyHint', { key: pretty(f.hotkey) }) : t('audio.vfx.changer.desc')}
            </p>
            <div className="btn-row">
              {snap.running ? (
                <AsyncButton icon={Square} disabled={busy} onRun={() => take(t('audio.vfx.run.stop'), () => invoke('voicefx:stop'))}>
                  {t('audio.vfx.changer.stop')}
                </AsyncButton>
              ) : (
                <AsyncButton variant="primary" icon={Power} disabled={busy || noEngine || blockedByMic || snap.speaking} onRun={() => take(t('audio.vfx.run.start'), () => invoke('voicefx:start'))}>
                  {t('audio.vfx.changer.start')}
                </AsyncButton>
              )}
            </div>
            <div className="mic-bar" role="meter" aria-label={t('audio.vfx.changer.level')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((snap.running ? level : 0) * 100)}>
              <div className={`mic-bar-fill${level > 0.9 && snap.running ? ' warn' : ''}`} style={{ width: `${(snap.running ? level : 0) * 100}%` }} />
            </div>
            <NoiseSuppression snap={snap} save={save} Slider={PercentSlider} /> {/* noise */}
            <Rows>
              <SettingRow searchId="p.sound.audio.voicefx.audio.vfx.monitor.title" title={t('audio.vfx.monitor.title')} desc={t('audio.vfx.monitor.desc')}>
                <Switch label={t('audio.vfx.monitor.title')} checked={snap.monitoring} disabled={!snap.running} onChange={(v) => void take(t('audio.vfx.run.monitor'), () => invoke('voicefx:monitor', v))} />
              </SettingRow>
            </Rows>
            <PercentSlider label={(v) => t('audio.vfx.monitor.volume', { value: v })} value={f.monitorVolume} onSave={(v) => save({ monitorVolume: v })} />
          </div>
        </Card>

        <Card searchId="p.sound.audio.voicefx.audio.vfx.dev.title"
          title={t('audio.vfx.dev.title')}
          icon={Mic}
          actions={
            <AsyncButton size="small" icon={RefreshCw} disabled={busy || noEngine || snap.running} onRun={() => take(t('audio.vfx.run.refresh'), () => invoke('voicefx:refreshDevices'))}>
              {t('audio.vfx.dev.refresh')}
            </AsyncButton>
          }
        >
          <div className="stack">
            <p className="small muted" style={{ margin: 0 }}>
              {t('audio.vfx.dev.desc')}
            </p>
            {devices === null && <p className="muted small">{t('audio.vfx.dev.waiting')}</p>}
            {/* micdoc: the recording end of the cable it plays into is listed, but cannot be picked (a loop) */}
            <DevicePicker label={t('audio.vfx.dev.mic')} value={f.inputName} options={(devices?.inputs ?? []).filter((i) => !loopMics.includes(i))} unusable={loopMics} unusableLabel={t('micdoc.loopGroup')} hint={f.inputName !== null && loopMics.includes(f.inputName) ? t('micdoc.loopHint') : undefined} onChange={(v) => void save({ inputName: v })} />
            <DevicePicker
              label={t('audio.vfx.dev.output')}
              value={f.outputName}
              options={devices?.outputs ?? []}
              onChange={(v) => void save({ outputName: v })}
              hint={f.outputName === null ? (snap.output !== null ? t('audio.vfx.dev.outputAuto', { device: snap.output }) : t('audio.vfx.dev.outputNone')) : undefined}
            />
            <p className="faint small" style={{ margin: 0 }}>
              {t('audio.vfx.dev.nextStart')}
            </p>
          </div>
        </Card>

        <Card searchId="p.sound.audio.voicefx.audio.vfx.key.title" title={t('audio.vfx.key.title')} icon={Keyboard}>
          <div className="stack">
            {snap.hotkeyProblem && <Notice tone="warn">{snap.hotkeyProblem}</Notice>}
            <Field searchId="p.sound.audio.voicefx.audio.vfx.key.field" label={t('audio.vfx.key.field')} hint={t('audio.vfx.key.hint')}>
              <div className="row" style={{ gap: 8 }}>
                <div style={{ flex: 1 }}>
                  <HotkeyInput
                    label={t('audio.vfx.key.input')}
                    value={f.hotkey ?? ''}
                    emptyText={t('audio.vfx.key.empty')}
                    onChange={(a) => void take(t('audio.vfx.run.hotkey'), () => invoke('voicefx:setHotkey', a))}
                  />
                </div>
                <Button size="small" variant="ghost" disabled={f.hotkey === null} onClick={() => void take(t('audio.vfx.run.hotkey'), () => invoke('voicefx:setHotkey', null))}>
                  {t('audio.vfx.key.clear')}
                </Button>
              </div>
            </Field>
            <Field searchId="p.sound.audio.voicefx.audio.vfx.engine.field" label={t('audio.vfx.engine.field')} htmlFor={engineId} hint={snap.engine.path ? t('audio.vfx.engine.using', { path: snap.engine.path }) : t('audio.vfx.engine.empty')}>
              <div className="row">
                <input id={engineId} className="input" style={{ flex: 1 }} value={enginePath} placeholder="vizor-voice-engine.exe" onChange={(e) => setEnginePath(e.target.value)} />
                <Button size="small" onClick={() => void save({ enginePath: enginePath.trim() === '' ? null : enginePath.trim() })}>
                  {t('audio.vfx.engine.save')}
                </Button>
              </div>
            </Field>
            {snap.engineVersion && (
              <p className="faint small" style={{ margin: 0 }}>
                {t('audio.vfx.engine.version', { version: snap.engineVersion })}
              </p>
            )}
          </div>
        </Card>
        <TeammatesCard run={run} /> {/* mate: noise suppression on what you hear (its own engine process) */}
        {/* psound: the Advanced effects take the whole last row, so Basic and Advanced both fill the grid */}
        <Card searchId="p.sound.audio.voicefx.audio.vfx.fx.title" min="advanced" title={t('audio.vfx.fx.title')} icon={SlidersHorizontal} className="span-all">
          <div className="stack">
            <p className="small muted" style={{ margin: 0 }}>
              {t('audio.vfx.fx.desc')}
            </p>
            <PercentSlider label={(v) => t('audio.vfx.fx.crackle', { value: v })} desc={t('audio.vfx.fx.crackleDesc')} value={f.crackle} onSave={(v) => save({ crackle: v })} />
            <PercentSlider label={(v) => t('audio.vfx.fx.bass', { value: v })} desc={t('audio.vfx.fx.bassDesc')} value={f.bass} onSave={(v) => save({ bass: v })} />
            <MoreEffectSliders snap={snap} save={save} /> {/* vfxpresets */}
          </div>
        </Card>
      </CardGrid>
      </Section>

      <Section title={t('psound.vfx.sec.tts')} sub={t('psound.vfx.sec.ttsSub')}>
      <Card searchId="p.sound.audio.voicefx.audio.vfx.tts.title"
        title={t('audio.vfx.tts.title')}
        icon={MessageSquareText}
        actions={snap.speaking ? <Badge tone="accent" live>{t('audio.vfx.tts.speaking')}</Badge> : undefined}
      >
        <div className="stack">
          <p className="small muted" style={{ margin: 0 }}>
            {t('audio.vfx.tts.desc')}
          </p>
          {snap.running && <Notice tone="info">{t('audio.vfx.tts.notWithChanger')}</Notice>}
          <Field searchId="p.sound.audio.voicefx.audio.vfx.tts.text" label={t('audio.vfx.tts.text')} htmlFor={textId} hint={t('audio.vfx.tts.chars', { count: text.length })}>
            <textarea id={textId} className="input" rows={4} maxLength={VOICEFX_MAX_TEXT_CHARS} value={text} onChange={(e) => setText(e.target.value)} />
          </Field>
          <div className="grid cols-2">
            <Field label={t('audio.vfx.tts.language')} htmlFor={languageId} searchId="audio.ttsLanguage">
              <select id={languageId} className="input" value={voiceLanguage} disabled={voices === null} onChange={(event) => changeVoiceLanguage(event.target.value as VoiceFxLanguage)}>
                {(['all', 'en', 'tr'] as const).map((language) => <option key={language} value={language}>{t(`audio.vfx.tts.lang.${language}`)}</option>)}
              </select>
            </Field>
            <Field searchId="p.sound.audio.voicefx.audio.vfx.tts.voice" label={t('audio.vfx.tts.voice')} htmlFor={voiceId}>
              <div className="row" style={{ gap: 8 }}>
                <select id={voiceId} className="input" style={{ flex: 1 }} value={f.ttsVoice ?? ''} disabled={voices === null} onChange={(e) => void save({ ttsVoice: e.target.value })}>
                  {voices === null ? (
                    <option value={f.ttsVoice ?? ''}>{t('audio.vfx.tts.voicesLoading')}</option>
                  ) : (
                    <>
                      {(f.ttsVoice === null || !languageReady) && <option value={f.ttsVoice ?? ''}>{voiceLanguage === 'all' ? t('audio.vfx.tts.voiceDefault') : t('audio.vfx.tts.chooseVoice')}</option>}
                      {savedVoiceMissing && f.ttsVoice !== null && <option value={f.ttsVoice}>{t('audio.vfx.tts.voiceMissing', { voice: f.ttsVoice })}</option>}
                      {filteredVoices.map((v) => (
                        <option key={v.name} value={v.name}>
                          {v.language ? t('audio.vfx.tts.voiceLabel', { voice: v.name, language: v.language }) : v.name}
                        </option>
                      ))}
                    </>
                  )}
                </select>
                <AsyncButton size="small" icon={RefreshCw} iconOnly aria-label={t('audio.vfx.tts.refreshVoices')} title={t('audio.vfx.tts.refreshVoices')} disabled={busy || noEngine} onRun={() => take(t('audio.vfx.tts.refreshVoices'), () => invoke('voicefx:refreshVoices'))} />
              </div>
            </Field>
            <Field label={t('audio.vfx.tts.rate', { value: fmt.number(f.ttsRate) })} htmlFor={rateId}>
              <Slider id={rateId} min={-10} max={10} step={1} value={f.ttsRate} aria-valuetext={fmt.number(f.ttsRate)} onChange={(e) => void save({ ttsRate: Number(e.target.value) })} />
            </Field>
          </div>
          {voices !== null && voiceLanguage !== 'all' && filteredVoices.length === 0 && (
            <Notice tone="warn">
              {t('audio.vfx.tts.noLanguageVoice', { language: t(`audio.vfx.tts.lang.${voiceLanguage}`) })}
              <div className="btn-row"><AsyncButton onRun={() => run(t('audio.vfx.tts.addVoices'), () => invoke('library:openSettingsPage', 'ms-settings:speech'))}>{t('audio.vfx.tts.addVoices')}</AsyncButton></div>
            </Notice>
          )}
          <SwitchRow searchId="p.sound.audio.voicefx.audio.vfx.tts.hear" title={t('audio.vfx.tts.hear')} checked={f.ttsHear} onChange={(v) => void save({ ttsHear: v })} />
          <div className="btn-row">
            <AsyncButton variant="primary" icon={Volume2} disabled={text.trim() === '' || snap.running || noEngine || busy || !languageReady} onRun={() => speak(text.trim())}>
              {t('audio.vfx.tts.speak')}
            </AsyncButton>
            <AsyncButton icon={Square} disabled={!snap.speaking} onRun={() => take(t('audio.vfx.run.stopSpeaking'), () => invoke('voicefx:stopSpeaking'))}>
              {t('audio.vfx.tts.stop')}
            </AsyncButton>
            <Button variant="ghost" disabled={text === ''} onClick={() => setText('')}>
              {t('audio.vfx.tts.clear')}
            </Button>
          </div>
        </div>
      </Card>

      <Card searchId="p.sound.audio.voicefx.audio.vfx.phrases.title" title={t('audio.vfx.phrases.title')} icon={MessageSquareText}>
        <div className="stack">
          <p className="small muted" style={{ margin: 0 }}>
            {t('audio.vfx.phrases.desc')}
          </p>
          {f.phrases.length === 0 ? (
            <p className="small muted" style={{ margin: 0 }}>
              {t('audio.vfx.phrases.empty')}
            </p>
          ) : (
            <div className="vfx-phrases">
              {f.phrases.map((p) => (
                <span key={p} className="vfx-phrase">
                  <Button size="small" disabled={snap.running || noEngine || busy || !languageReady} onClick={() => void speak(p)}>
                    {p}
                  </Button>
                  <Button
                    size="small"
                    variant="ghost"
                    icon={X}
                    iconOnly
                    aria-label={t('audio.vfx.phrases.remove', { phrase: p })}
                    title={t('audio.vfx.phrases.remove', { phrase: p })}
                    onClick={() => void take(t('audio.vfx.run.phrase'), () => invoke('voicefx:removePhrase', p))}
                  />
                </span>
              ))}
            </div>
          )}
          <form
            className="row"
            style={{ gap: 8 }}
            onSubmit={(e) => {
              e.preventDefault()
              const p = newPhrase.trim()
              if (p === '') return
              void take(t('audio.vfx.run.phrase'), () => invoke('voicefx:addPhrase', p)).then((ok) => ok && setNewPhrase(''))
            }}
          >
            <label className="sr-only" htmlFor={phraseId}>
              {t('audio.vfx.phrases.new')}
            </label>
            <input id={phraseId} className="input" style={{ flex: 1 }} maxLength={VOICEFX_MAX_PHRASE_CHARS} placeholder={t('audio.vfx.phrases.new')} value={newPhrase} onChange={(e) => setNewPhrase(e.target.value)} />
            <Button type="submit" variant="primary" disabled={newPhrase.trim() === ''}>
              {t('audio.vfx.phrases.add')}
            </Button>
          </form>
        </div>
      </Card>
      </Section>
      <div className="lyt-stack"><VoiceFxDebugCard /></div> {/* vfxpresets; psound: spaced like a section */}
      <p className="sr-only" aria-live="polite" role="status">
        {snap.running ? t('audio.vfx.status.on') : t('audio.vfx.status.off')}
      </p>
    </>
  )
}
