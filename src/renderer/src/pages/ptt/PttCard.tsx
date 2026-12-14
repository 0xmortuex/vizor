/**
 * ptt: push-to-talk on the Audio page, Microphone view (off by default). Renders its own "Push to talk" section.
 *   Basic: the switch, a state line (talking / muted / what is muted), the key (a key, a mouse side button
 *   or a controller button) and hold or toggle.
 *   Advanced: the release delay, which microphone is muted (Automatic or a chosen one) and the sound cue.
 *   Debug: the raw state (switches, the time of the last Windows call, the devices to put back).
 * The main process does all of it (src/main/ptt/); this card only shows and saves.
 */
import { useCallback, useEffect, useId, useState, type ReactNode } from 'react'
import { RefreshCw } from 'lucide-react'
import {
  keyLabel,
  MOUSE_EVENT_BUTTON,
  PTT_DELAY_MAX,
  PTT_DELAY_MIN,
  PTT_KEYS,
  PTT_PAD_BUTTONS,
  type CaptureList,
  type PttBinding,
  type PttMode,
  type PttPadButton,
  type PttPatch,
  type PttSnapshot
} from '../../../../shared/ptt'
import type { Translate } from '../../../../shared/i18n'
import { errorMessage, invoke, on } from '../../api'
import { Button, Card, Notice, Segmented, Spinner, Switch } from '../../components/ui'
import { Fold, Rows, Section, SettingRow, StatusChip } from '../../components/ds' // planc step 4: Fold, Rows, Section
import { Level, useLevel } from '../../levels'
import { useT } from '../../i18n'
import { useApp } from '../../state'
import './ptt.css'

export function bindingText(t: Translate, b: PttBinding): string {
  if (b.kind === 'key') return keyLabel(b.vk) ?? `VK ${b.vk}`
  if (b.kind === 'mouse') return t(`ptt.mouse.${b.button}`)
  return t('ptt.pad.with', { button: t(`ptt.pad.${b.button}`) })
}

function usePtt(): { snap: PttSnapshot | null; setSnap: (s: PttSnapshot) => void; error: string | null } {
  const [snap, setSnap] = useState<PttSnapshot | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let active = true
    const off = on('ptt:state', (s) => {
      if (active) setSnap(s)
    })
    invoke('ptt:get').then(
      (s) => {
        if (active) setSnap((cur) => cur ?? s)
      },
      (err: unknown) => {
        if (active) setError(errorMessage(err))
      }
    )
    return () => {
      active = false
      off()
    }
  }, [])
  return { snap, setSnap, error }
}

/** "Press a key or a mouse side button": listens until one comes, Esc cancels. */
function KeyCapture({ onKey, onCancel }: { onKey: (b: PttBinding) => void; onCancel: () => void }): ReactNode {
  const t = useT()
  const [refused, setRefused] = useState<string | null>(null)
  useEffect(() => {
    const key = (e: KeyboardEvent): void => {
      e.preventDefault()
      e.stopPropagation()
      if (e.code === 'Escape') {
        onCancel()
        return
      }
      const k = PTT_KEYS[e.code]
      if (!k) {
        setRefused(e.key === '' ? e.code : e.key)
        return
      }
      onKey({ kind: 'key', vk: k.vk })
    }
    const mouse = (e: MouseEvent): void => {
      const button = MOUSE_EVENT_BUTTON[e.button]
      if (!button) return // the left and right buttons stay free, so the page can still be used
      e.preventDefault()
      e.stopPropagation()
      onKey({ kind: 'mouse', button })
    }
    const swallow = (e: MouseEvent): void => {
      if (MOUSE_EVENT_BUTTON[e.button]) e.preventDefault()
    }
    window.addEventListener('keydown', key, true)
    window.addEventListener('mousedown', mouse, true)
    window.addEventListener('mouseup', swallow, true)
    window.addEventListener('auxclick', swallow, true)
    return () => {
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('mousedown', mouse, true)
      window.removeEventListener('mouseup', swallow, true)
      window.removeEventListener('auxclick', swallow, true)
    }
  }, [onKey, onCancel])
  return (
    <div className="ptt-capture" role="status" aria-live="polite">
      <span className="small">{t('ptt.key.listening')}</span>
      {refused !== null && <span className="small ptt-refused">{t('ptt.key.refused', { key: refused })}</span>}
      <Button size="small" variant="ghost" onClick={onCancel}>
        {t('ptt.key.cancel')}
      </Button>
    </div>
  )
}

function stateLine(t: Translate, s: PttSnapshot): { tone: 'on' | 'off' | 'warn' | 'info'; chip: string; text: string } {
  if (!s.file.enabled) return { tone: 'off', chip: t('ui.ds.off'), text: t('ptt.state.off') }
  if (s.problem !== null) return { tone: 'warn', chip: t('ptt.state.chipProblem'), text: s.problem }
  if (!s.active || s.target === null) return { tone: 'info', chip: t('ptt.state.chipStarting'), text: t('ptt.state.starting') }
  const names = s.target.devices.map((d) => d.name).join(', ')
  const why = t(`ptt.why.${s.target.reason}`)
  return s.talking
    ? { tone: 'on', chip: t('ptt.state.chipTalking'), text: t('ptt.state.talking', { names, why }) }
    : { tone: 'off', chip: t('ptt.state.chipMuted'), text: t('ptt.state.muted', { names, why, key: bindingText(t, s.file.binding) }) }
}

function DelayInput({ value, onSave }: { value: number; onSave: (ms: number) => void }): ReactNode {
  const t = useT()
  const id = useId()
  const [text, setText] = useState(String(value))
  useEffect(() => setText(String(value)), [value])
  const commit = (): void => {
    const n = Number(text)
    if (!Number.isInteger(n) || n < PTT_DELAY_MIN || n > PTT_DELAY_MAX) {
      setText(String(value))
      return
    }
    if (n !== value) onSave(n)
  }
  return (
    <span className="ptt-delay">
      <input
        id={id}
        className="input"
        type="number"
        min={PTT_DELAY_MIN}
        max={PTT_DELAY_MAX}
        step={50}
        value={text}
        aria-label={t('ptt.delay.title')}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit()
        }}
      />
      <label htmlFor={id} className="small muted">
        {t('ptt.delay.unit')}
      </label>
    </span>
  )
}

/** planc step 4: "Microphone to mute" as a fold row (Advanced); the list is read when it mounts, so the card mounts it only at Advanced. */
function DevicePicker({ snap, save }: { snap: PttSnapshot; save: (p: PttPatch) => Promise<void> }): ReactNode {
  const t = useT()
  const [list, setList] = useState<CaptureList | null>(null)
  const [error, setError] = useState<string | null>(null)
  const load = useCallback(() => {
    setError(null)
    invoke('ptt:devices').then(setList, (err: unknown) => setError(errorMessage(err)))
  }, [])
  useEffect(() => load(), [load])
  const chosen = snap.file.device
  const missing = chosen !== null && list !== null && !list.devices.some((d) => d.id === chosen.id)
  return (
    <SettingRow min="advanced" searchId="ptt.device" title={t('ptt.device.title')} help={t('ptt.device.autoHelp')} extra={error ? <Notice tone="danger">{error}</Notice> : undefined}>
      <div className="ptt-device-row">
        <select
          className="input"
          aria-label={t('ptt.device.title')}
          value={chosen?.id ?? ''}
          disabled={list === null}
          onChange={(e) => {
            const v = e.target.value
            const d = list?.devices.find((x) => x.id === v)
            void save({ device: v === '' || !d ? null : { id: d.id, name: d.name } })
          }}
        >
          <option value="">{t('ptt.device.auto')}</option>
          {list?.devices.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
          {missing && chosen && <option value={chosen.id}>{t('ptt.device.missing', { name: chosen.name })}</option>}
        </select>
        <Button size="small" variant="ghost" icon={RefreshCw} iconOnly aria-label={t('ptt.device.refresh')} title={t('ptt.device.refresh')} onClick={load} />
      </div>
    </SettingRow>
  )
}

export function PttCard(): ReactNode {
  const t = useT()
  const { run } = useApp()
  const { allows } = useLevel()
  const { snap, setSnap, error } = usePtt()
  const [capturing, setCapturing] = useState(false)
  const padId = useId()

  const save = useCallback(
    async (patch: PttPatch): Promise<void> => {
      const s = await run(t('ptt.run.save'), () => invoke('ptt:set', patch))
      if (s) setSnap(s)
    },
    [run, setSnap, t]
  )
  const onKey = useCallback(
    (b: PttBinding) => {
      setCapturing(false)
      void save({ binding: b })
    },
    [save]
  )
  const onCancel = useCallback(() => setCapturing(false), [])

  const state = snap ? stateLine(t, snap) : null
  return (
    // planc step 4: the Microphone view's "Push to talk" section: switch and key as rows, the rest in one fold at its end
    <Section title={t('psound.mic.sec.ptt')} sub={t('psound.mic.sec.pttSub')} searchId="ptt.card">
      {Boolean(error || !snap || snap.loadError || snap.safeMode || (snap.lastError && snap.file.enabled)) && (
        <div className="lyt-stack">
          {error && <Notice tone="danger">{error}</Notice>}
          {!snap && !error && <Spinner label={t('ptt.card.loading')} />}
          {snap?.loadError && (
            <Notice tone="danger" title={t('ptt.broken.title', { error: snap.loadError })}>
              <Button
                size="small"
                variant="danger"
                onClick={() =>
                  void run(t('ptt.broken.resetRun'), () => invoke('ptt:resetBroken')).then((s) => {
                    if (s) setSnap(s)
                  })
                }
              >
                {t('ptt.broken.reset')}
              </Button>
            </Notice>
          )}
          {snap && !snap.loadError && snap.safeMode && <Notice tone="info">{t('ptt.card.safeMode')}</Notice>}
          {snap && !snap.loadError && snap.lastError && snap.file.enabled && <Notice tone="warn">{snap.lastError}</Notice>}
        </div>
      )}
      {snap && !snap.loadError && state && (
        <>
          <Card className="ptt-card">
            <Rows>
              <SettingRow
                searchId="ptt.switch"
                title={t('ptt.card.switch')}
                help={t('ptt.card.desc')}
                extra={
                  <div className="ptt-state" role="status">
                    <StatusChip tone={state.tone}>{state.chip}</StatusChip>
                    <span className="small">{state.text}</span>
                  </div>
                }
              >
                <Switch label={t('ptt.card.switch')} checked={snap.file.enabled} onChange={(v) => void save({ enabled: v })} />
              </SettingRow>
              <SettingRow
                title={t('ptt.key.title')}
                desc={t('ptt.key.desc')}
                searchId="ptt.key"
                extra={
                  // the controller button is the other way to pick the key, so it sits under the key
                  <div className="ptt-pad">
                    <label htmlFor={padId} className="small">
                      {t('ptt.pad.title')}
                    </label>
                    <select
                      id={padId}
                      className="input"
                      value={snap.file.binding.kind === 'pad' ? snap.file.binding.button : ''}
                      onChange={(e) => {
                        const v = e.target.value as PttPadButton | ''
                        if (v !== '') void save({ binding: { kind: 'pad', button: v } })
                      }}
                    >
                      <option value="">{t('ptt.pad.none')}</option>
                      {PTT_PAD_BUTTONS.map((b) => (
                        <option key={b} value={b}>
                          {t(`ptt.pad.${b}`)}
                        </option>
                      ))}
                    </select>
                    <span className="small muted">{t('ptt.pad.desc')}</span>
                    {snap.file.binding.kind === 'pad' && snap.file.enabled && snap.padsConnected.length === 0 && <span className="small muted">{t('ptt.pad.noneConnected')}</span>}
                  </div>
                }
              >
                <div className="ptt-key">
                  {capturing ? (
                    <KeyCapture onKey={onKey} onCancel={onCancel} />
                  ) : (
                    <>
                      <kbd className="ptt-kbd">{bindingText(t, snap.file.binding)}</kbd>
                      <Button size="small" onClick={() => setCapturing(true)}>
                        {t('ptt.key.change')}
                      </Button>
                    </>
                  )}
                </div>
              </SettingRow>
            </Rows>
            <Level min="debug">
              <details className="ptt-debug" data-search-id="ptt.debug">
                <summary className="small">{t('ptt.debug.title')}</summary>
                <p className="small mono ptt-p">{t('ptt.debug.line', { presses: snap.presses, ms: snap.lastSwitchMs === null ? '-' : String(snap.lastSwitchMs) })}</p>
                <pre className="mono small ptt-raw">{JSON.stringify(snap, null, 2)}</pre>
              </details>
            </Level>
          </Card>
          {/* planc: "More options (n)": only SettingRows in here (the fold counts them) */}
          <Fold id="audio.ptt">
            <SettingRow title={t('ptt.mode.title')} desc={snap.file.mode === 'hold' ? t('ptt.mode.holdDesc') : t('ptt.mode.toggleDesc')} searchId="ptt.mode">
              <Segmented<PttMode>
                label={t('ptt.mode.title')}
                value={snap.file.mode}
                onChange={(v) => void save({ mode: v })}
                options={[
                  { value: 'hold', label: t('ptt.mode.hold') },
                  { value: 'toggle', label: t('ptt.mode.toggle') }
                ]}
              />
            </SettingRow>
            {allows('advanced') && <DevicePicker snap={snap} save={save} />}
            <SettingRow min="advanced" title={t('ptt.delay.title')} desc={t('ptt.delay.desc')} searchId="ptt.delay">
              <DelayInput value={snap.file.releaseDelayMs} onSave={(ms) => void save({ releaseDelayMs: ms })} />
            </SettingRow>
            <SettingRow min="advanced" searchId="ptt.cue" title={t('ptt.cue.title')} desc={t('ptt.cue.desc')}>
              <Switch label={t('ptt.cue.title')} checked={snap.file.cue} onChange={(v) => void save({ cue: v })} />
            </SettingRow>
          </Fold>
        </>
      )}
    </Section>
  )
}
