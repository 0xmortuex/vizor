import { Level, useLevel } from '../levels'
// screen: the Screen page's eye protection and picture filter cards (from Vizor)
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { RotateCcw, Save, SlidersHorizontal, Trash2, Upload } from 'lucide-react'
import {
  currentLook,
  EYE_PRESETS,
  eyePresetOf,
  FILTER_SLIDERS,
  LOOKS,
  type EyePreset,
  type FilterGroup,
  type FilterKey,
  type FilterMode,
  type FilterParams,
  type FilterPreview,
  type LookKey,
  type ScreenColorState
} from '../../../shared/screen-color'
import { invoke } from '../api'
import { errorMessage } from '../errors'
import { useT } from '../i18n'
import { useApp } from '../state'
import { AsyncButton, Button, Card, HotkeyInput, Notice, Segmented } from '../components/ui'
import { Fold, Rows, SettingRow, StatusChip } from '../components/ds' // pdisplay; planc step 6b: Fold
import './screen-color.css'
import { Slider } from '../components/controls'

type SetState = (s: ScreenColorState) => void
const png = (p: FilterPreview): string => `data:image/png;base64,${p.png}`

// ---- eye protection ----------------------------------------------------------------------------------------------

export function EyeCard({ state, setState, extraRows }: { state: ScreenColorState; setState: SetState; extraRows?: ReactNode }): ReactNode {
  const t = useT()
  const { allows } = useLevel() // pdisplay
  const { run } = useApp()
  const eye = state.file.eye
  const [level, setLevel] = useState(eye.level)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => setLevel(eye.level), [eye.level])

  const send = async (patch: { on?: boolean; level?: number }, label: string): Promise<void> => {
    const next = await run(label, () => invoke('screen:eyeSet', patch))
    if (next) setState(next)
  }
  const slide = (v: number): void => {
    setLevel(v)
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => void send({ level: v }, t('screen.eye.run.level')), 150)
  }
  const preset: EyePreset | 'custom' = eyePresetOf(level) ?? 'custom'
  const [r, g, b] = state.eyeRgb
  const tint = `rgb(${Math.round(246 * r)}, ${Math.round(246 * g)}, ${Math.round(246 * b)})`

  return (
    // pdisplay: rows with the controls on the right; the on/off key (pivottools) comes in as extraRows (in the fold)
    <>
    <Card searchId="p.display.screencolor.screen.eye.title">
      <div className="stack">
        {state.matrixProblem && <Notice tone="warn">{state.matrixProblem}</Notice>}
        <Rows>
          <SettingRow title={t('screen.eye.title')} help={t('screen.eye.sub')} more={allows('advanced') ? t('screen.eye.about') : undefined}>
            <StatusChip tone={eye.on ? 'on' : 'off'}>{eye.on ? t('screen.eye.stateOn', { level: eye.level }) : t('screen.eye.stateOff')}</StatusChip>
            <AsyncButton size="small" variant={eye.on ? 'default' : 'primary'} onRun={() => send({ on: !eye.on }, t('screen.eye.run.toggle'))}>
              {eye.on ? t('screen.eye.turnOff') : t('screen.eye.turnOn')}
            </AsyncButton>
          </SettingRow>
          <SettingRow title={t('screen.eye.howStrong')}>
            <Segmented<EyePreset | 'custom'>
              label={t('screen.eye.howStrong')}
              value={preset}
              options={[
                { value: 'light', label: t('screen.eye.preset.light') },
                { value: 'mid', label: t('screen.eye.preset.mid') },
                { value: 'strong', label: t('screen.eye.preset.strong') },
                { value: 'custom', label: t('screen.eye.preset.custom') }
              ]}
              onChange={(v) => {
                if (v !== 'custom') slide(EYE_PRESETS[v])
              }}
            />
          </SettingRow>
        </Rows>
        <div className="sc-eye-preview" aria-hidden="true">
          <div>
            <div className="sc-eye-swatch" style={{ background: '#f6f6f6' }}>
              {t('screen.eye.sample')}
            </div>
            <span className="small muted">{t('screen.eye.normal')}</span>
          </div>
          <div>
            <div className="sc-eye-swatch" style={{ background: tint }}>
              {t('screen.eye.sample')}
            </div>
            <span className="small muted">{t('screen.eye.withEye')}</span>
          </div>
        </div>
      </div>
    </Card>
    {/* planc step 6b: "More options (n)": only SettingRows in here (the fold counts them); all Advanced */}
    <Fold id="screen.eye">
      <SettingRow min="advanced" title={`${t('screen.eye.strength')}: ${level}`} desc={t('screen.eye.strengthHint')}>
        <Slider id="eye-level" className="sc-range" min={0} max={100} step={1} value={level} aria-label={t('screen.eye.strength')} onChange={(e) => slide(Number(e.target.value))} />
      </SettingRow>
      {extraRows}
    </Fold>
    </>
  )
}

// ---- the picture filter ------------------------------------------------------------------------------------------

function EngineMissing({ state }: { state: ScreenColorState }): ReactNode {
  const t = useT()
  return (
    <div className="stack tight">
      {state.engine.path === null && (
        <Notice tone="warn" title={t('screen.engine.missingTitle')}>
          {t('screen.engine.missingBody')}
          <Level min="debug"><ul className="small">
            {state.engine.tried.map((c) => (
              <li key={c.source}>
                {t(`screen.engine.where.${c.source}`)}: <span className="mono">{c.path}</span>
              </li>
            ))}
          </ul></Level>
        </Notice>
      )}
      {state.engine.error && <Notice tone="warn">{state.engine.error}</Notice>}
      {state.engine.path !== null && (
        <Level min="debug"><p className="small muted">
          {t('screen.engine.found', { path: state.engine.path })}
          {state.engine.version ? ` ${t('screen.engine.version', { version: state.engine.version })}` : ''}
        </p></Level>
      )}
    </div>
  )
}

/** planc step 6b: the engine path as a row of the filter's "More options" fold. */
function EnginePathRow({ state, setState }: { state: ScreenColorState; setState: SetState }): ReactNode {
  const t = useT()
  const { run } = useApp()
  const [p, setP] = useState(state.file.enginePath ?? '')
  const save = async (value: string | null): Promise<void> => {
    const next = await run(t('screen.engine.run.path'), () => invoke('screen:enginePath', value))
    if (next) setState(next)
  }
  return (
    <SettingRow min="advanced" searchId="p.display.screencolor.screen.engine.path" title={t('screen.engine.path')}>
      <input id="sc-engine" className="input" style={{ flex: 1 }} aria-label={t('screen.engine.path')} value={p} placeholder="vizor-filter-engine.exe" onChange={(e) => setP(e.target.value)} />
      <Button size="small" disabled={p.trim() === ''} onClick={() => void save(p.trim())}>
        {t('screen.engine.save')}
      </Button>
      {state.file.enginePath !== null && (
        <Button size="small" variant="ghost" onClick={() => void save(null).then(() => setP(''))}>
          {t('screen.engine.clear')}
        </Button>
      )}
    </SettingRow>
  )
}

export function FilterCard({ state, setState }: { state: ScreenColorState; setState: SetState }): ReactNode {
  const t = useT()
  const { run } = useApp()
  const mode = state.file.filter.mode
  const act = async (label: string, action: () => Promise<ScreenColorState>): Promise<void> => {
    const next = await run(label, action)
    if (next) setState(next)
  }
  return (
    // pdisplay: on/off, mode and key as rows; the safe-mode and anti-cheat notes under the row they belong to
    <>
    <Card searchId="p.display.screencolor.screen.filter.title">
      <div className="stack">
        {state.safeMode && <Notice>{t('screen.filter.safeMode')}</Notice>}
        {state.notes.map((n) => (
          <Notice key={n} tone="warn">
            {n}
          </Notice>
        ))}
        {state.matrixProblem && <Notice tone="warn">{state.matrixProblem}</Notice>}
        <Rows>
          <SettingRow
            title={t('screen.filter.title')}
            help={t('screen.filter.sub')}
            extra={state.fitting && <span className="small muted">{t('screen.filter.fitting')}</span>}
          >
            <StatusChip tone={state.filterOn ? 'on' : 'off'}>{state.filterOn ? (mode === 'performance' ? t('screen.filter.modePerf') : t('screen.filter.modeFull')) : t('screen.filter.off')}</StatusChip>
            <AsyncButton
              size="small"
              variant={state.filterOn ? 'default' : 'primary'}
              disabled={state.engine.path === null && !state.filterOn}
              onRun={() => act(t('screen.filter.run.toggle'), () => invoke('screen:filterSet', !state.filterOn))}
            >
              {state.filterOn ? t('screen.filter.turnOff') : t('screen.filter.turnOn')}
            </AsyncButton>
          </SettingRow>
          <SettingRow
            title={t('screen.filter.mode')}
            help={mode === 'performance' ? t('screen.filter.modeInfo.performance') : t('screen.filter.modeInfo.full')}
            extra={
              mode === 'full' && (
                <Notice tone="warn" title={t('screen.filter.antiCheatTitle')}>
                  {t('screen.filter.antiCheat')}
                </Notice>
              )
            }
          >
            <Segmented<FilterMode>
              label={t('screen.filter.mode')}
              value={mode}
              options={[
                { value: 'performance', label: t('screen.filter.mode.performance') },
                { value: 'full', label: t('screen.filter.mode.full') }
              ]}
              onChange={(m) => void act(t('screen.filter.run.mode'), () => invoke('screen:filterMode', m))}
            />
          </SettingRow>
        </Rows>
        <EngineMissing state={state} />
      </div>
    </Card>
    {/* planc step 6b: "More options (n)": only SettingRows in here (the fold counts them); all Advanced */}
    <Fold id="screen.filter">
      <SettingRow
        min="advanced"
        searchId="p.display.screencolor.screen.filter.hotkey"
        title={t('screen.filter.hotkey')}
        desc={t('screen.lyt.hotkeyDesc')}
        tone={state.hotkeyProblem ? 'warn' : undefined} // planc: a problem opens the fold
        extra={state.hotkeyProblem && <span className="small muted">{state.hotkeyProblem}</span>}
      >
        {state.file.hotkey !== null && (
          <Button size="small" variant="ghost" onClick={() => void act(t('screen.filter.run.hotkey'), () => invoke('screen:filterHotkey', null))}>
            {t('screen.filter.hotkeyClear')}
          </Button>
        )}
        <HotkeyInput
          value={state.file.hotkey ?? ''}
          emptyText={t('screen.filter.hotkeyNone')}
          label={t('screen.filter.hotkey')}
          onChange={(accel) => void act(t('screen.filter.run.hotkey'), () => invoke('screen:filterHotkey', accel))}
        />
      </SettingRow>
      <EnginePathRow state={state} setState={setState} />
    </Fold>
    </>
  )
}

// ---- ready-made looks and the before/after preview ---------------------------------------------------------------

function usePreviewKey(state: ScreenColorState): string {
  return JSON.stringify([state.file.filter.params, state.file.filter.mode, state.fitGeneration, state.engine.path])
}

export function LooksCard({ state, setState }: { state: ScreenColorState; setState: SetState }): ReactNode {
  const t = useT()
  const { run } = useApp()
  const [thumbs, setThumbs] = useState<Partial<Record<LookKey, string>>>({})
  const [thumbError, setThumbError] = useState<string | null>(null)
  const [scene, setScene] = useState(0)
  const [before, setBefore] = useState<string | null>(null)
  const [previewError, setPreviewError] = useState<string | null>(null)
  const mode = state.file.filter.mode
  const engineThere = state.engine.path !== null
  const selected = currentLook(state.file.filter.params)
  const previewKey = usePreviewKey(state)

  useEffect(() => {
    if (!engineThere) return
    let alive = true
    invoke('screen:lookThumbs', 192, 108).then(
      (list) => {
        if (!alive) return
        setThumbs(Object.fromEntries(list.map((x) => [x.key, png(x.preview)])))
        setThumbError(null)
      },
      (e: unknown) => alive && setThumbError(errorMessage(e))
    )
    return () => {
      alive = false
    }
  }, [mode, engineThere, state.fitGeneration])

  useEffect(() => {
    if (!engineThere) return
    let alive = true
    const timer = setTimeout(() => {
      invoke('screen:filterPreview', scene, 384, 216).then(
        (p) => {
          if (!alive) return
          setBefore(png(p))
          setPreviewError(null)
        },
        (e: unknown) => alive && setPreviewError(errorMessage(e))
      )
    }, 60)
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [previewKey, scene, engineThere])

  return (
    <Card searchId="p.display.screencolor.screen.looks.title">
      <div className="stack">
        {!engineThere && <p className="small muted">{t('screen.looks.noEngine')}</p>}
        {thumbError && <Notice tone="warn">{t('screen.preview.failed', { error: thumbError })}</Notice>}
        <div className="sc-looks" role="list">
          {LOOKS.map((l) => (
            <button
              key={l.key}
              type="button"
              role="listitem"
              className="sc-look"
              aria-pressed={selected === l.key}
              disabled={!engineThere}
              onClick={() =>
                void run(t('screen.looks.run'), () => invoke('screen:filterLook', l.key)).then((next) => {
                  if (next) setState(next)
                })
              }
            >
              {thumbs[l.key] ? <img src={thumbs[l.key]} alt="" width={192} height={108} /> : <span className="sc-look-blank" />}
              <strong>{t(`screen.look.${l.key}.name`)}</strong>
              <span className="small muted">{t(`screen.look.${l.key}.desc`)}</span>
            </button>
          ))}
        </div>
        {/* pdisplay: the before/after picture on the left, its title and notes beside it */}
        <div className="sc-preview">
          <button type="button" className="sc-ba" disabled={!engineThere} aria-label={t('screen.preview.alt', { n: scene + 1 })} onClick={() => setScene((s) => (s + 1) % 3)}>
            {before ? <img src={before} alt="" width={384} height={216} /> : <span className="sc-ba-blank" />}
            <span className="sc-ba-line" />
            <span className="sc-ba-tag left">{t('screen.preview.before')}</span>
            <span className="sc-ba-tag right">{t('screen.preview.after')}</span>
          </button>
          <div className="stack tight">
            <strong>{t('screen.preview.title')}</strong>
            <span className="small muted">{t('screen.preview.next')}</span>
            <p className="small muted">{mode === 'performance' ? t('screen.preview.notePerf') : t('screen.preview.noteFull')}</p>
            {previewError && <Notice tone="warn">{t('screen.preview.failed', { error: previewError })}</Notice>}
          </div>
        </div>
      </div>
    </Card>
  )
}

// ---- every slider ------------------------------------------------------------------------------------------------

const GROUPS: readonly FilterGroup[] = ['boost', 'color', 'light', 'details']

export function SlidersCard({ state, setState }: { state: ScreenColorState; setState: SetState }): ReactNode {
  const t = useT()
  const { run } = useApp()
  const saved = state.file.filter.params
  const [local, setLocal] = useState<FilterParams>(saved)
  const pending = useRef<Partial<FilterParams>>({})
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const savedKey = JSON.stringify(saved)
  useEffect(() => {
    if (Object.keys(pending.current).length === 0) setLocal(saved)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- follow the saved values, not the object identity
  }, [savedKey])

  const flush = (): void => {
    const patch = pending.current
    pending.current = {}
    void run(t('screen.filter.run.param'), () => invoke('screen:filterParams', patch)).then((next) => {
      if (next) setState(next)
    })
  }
  const change = (key: FilterKey, v: number): void => {
    setLocal((l) => ({ ...l, [key]: v }))
    pending.current = { ...pending.current, [key]: v }
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(flush, 150)
  }

  return (
    <Card searchId="p.display.screencolor.screen.sliders.title" min="advanced"
      title={t('screen.sliders.title')}
      icon={SlidersHorizontal}
      actions={
        <AsyncButton
          size="small"
          variant="ghost"
          icon={RotateCcw}
          onRun={async () => {
            const next = await run(t('screen.filter.run.reset'), () => invoke('screen:filterReset'), t('screen.sliders.resetDone'))
            if (next) setState(next)
          }}
        >
          {t('screen.sliders.reset')}
        </AsyncButton>
      }
    >
      <div className="sc-groups">
        {GROUPS.map((g) => (
          <div key={g} className="stack tight">
            <strong>{t(`screen.group.${g}`)}</strong>
            {g === 'boost' && <span className="small muted">{t('screen.group.boostSub')}</span>}
            {FILTER_SLIDERS.filter((s) => s.group === g).map((s) => (
              <div key={s.key} className="field">
                <label htmlFor={`sc-${s.key}`}>
                  {t(`screen.key.${s.key}`)}: <strong>{s.step < 1 ? local[s.key].toFixed(1) : local[s.key]}</strong>
                </label>
                <Slider
                  id={`sc-${s.key}`}
                  min={s.min}
                  max={s.max}
                  step={s.step}
                  value={local[s.key]}
                  onChange={(e) => change(s.key, Number(e.target.value))}
                  onDoubleClick={() => change(s.key, s.def)}
                />
              </div>
            ))}
            {g === 'details' && <span className="small muted">{t('screen.group.detailsNote')}</span>}
          </div>
        ))}
      </div>
    </Card>
  )
}

// ---- profiles ----------------------------------------------------------------------------------------------------

export function ProfilesCard({ state, setState }: { state: ScreenColorState; setState: SetState }): ReactNode {
  const t = useT()
  const { run } = useApp()
  const [name, setName] = useState('')
  const [confirm, setConfirm] = useState<string | null>(null)
  const num = (v: number): string => String(Math.round(v * 10) / 10)
  const save = async (): Promise<void> => {
    const shown = name.trim() === '' ? t('screen.profiles.defaultName', { n: state.file.profiles.length + 1 }) : name.trim()
    const next = await run(t('screen.profiles.run.save'), () => invoke('screen:profileSave', name), t('screen.profiles.saved', { name: shown }))
    if (next) {
      setState(next)
      setName('')
    }
  }
  return (
    <Card searchId="p.display.screencolor.screen.profiles.title" min="advanced" title={t('screen.profiles.title')} icon={Save}>
      <div className="stack">
        <p className="small muted" style={{ margin: 0 }}>{t('screen.profiles.sub')}</p>
        <div className="row">
          <input
            className="input"
            style={{ flex: 1 }}
            aria-label={t('screen.profiles.name')}
            placeholder={t('screen.profiles.placeholder')}
            maxLength={60}
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void save()}
          />
          <AsyncButton icon={Save} onRun={save}>
            {t('screen.profiles.save')}
          </AsyncButton>
        </div>
        {state.file.profiles.length === 0 ? (
          <p className="small muted">{t('screen.profiles.empty')}</p>
        ) : (
          <div className="stack tight" role="list">
            {state.file.profiles.map((p) => (
              <div key={p.name} className="row between" role="listitem">
                <div className="stack tight">
                  <strong>{p.name}</strong>
                  <span className="small muted">
                    {t('screen.profiles.info', {
                      mode: p.mode === 'performance' ? t('screen.filter.modePerf') : t('screen.filter.modeFull'),
                      boost: num(p.params.boost),
                      vibrance: num(p.params.vibrance),
                      contrast: num(p.params.contrast)
                    })}
                  </span>
                </div>
                <div className="row">
                  <AsyncButton
                    size="small"
                    icon={Upload}
                    onRun={async () => {
                      const next = await run(t('screen.profiles.run.load'), () => invoke('screen:profileLoad', p.name), t('screen.profiles.loaded', { name: p.name }))
                      if (next) setState(next)
                    }}
                  >
                    {t('screen.profiles.load')}
                  </AsyncButton>
                  {confirm === p.name ? (
                    <Button
                      size="small"
                      variant="danger"
                      onClick={() => {
                        setConfirm(null)
                        void run(t('screen.profiles.run.delete'), () => invoke('screen:profileDelete', p.name), t('screen.profiles.deleted', { name: p.name })).then((next) => {
                          if (next) setState(next)
                        })
                      }}
                    >
                      {t('screen.profiles.deleteConfirm')}
                    </Button>
                  ) : (
                    <Button size="small" variant="ghost" iconOnly icon={Trash2} aria-label={t('screen.profiles.delete', { name: p.name })} onClick={() => setConfirm(p.name)} />
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </Card>
  )
}
