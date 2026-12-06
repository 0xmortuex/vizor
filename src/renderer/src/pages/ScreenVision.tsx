// cbfilter: the Screen page's colour-vision card (colour-blindness correction and "Enemy visibility")
import type { ReactNode } from 'react'
import { Palette } from 'lucide-react'
import type { ScreenColorState } from '../../../shared/screen-color'
import { VISION_PRESETS, type VisionPreset } from '../../../shared/screen-vision'
import { invoke } from '../api'
import { useT } from '../i18n'
import { Level } from '../levels'
import { useApp } from '../state'
import { AsyncButton, Badge, Button, Card, Field, HotkeyInput, Notice, Segmented } from '../components/ui'

export function VisionCard({ state, setState }: { state: ScreenColorState; setState: (s: ScreenColorState) => void }): ReactNode {
  const t = useT()
  const { run } = useApp()
  const vision = state.file.vision
  const act = async (label: string, action: () => Promise<ScreenColorState>): Promise<void> => {
    const next = await run(label, action)
    if (next) setState(next)
  }
  const presetName = (p: VisionPreset): string => t(`screen.vision.preset.${p}`)

  return (
    <Card
      searchId="cbfilter.screen.vision"
      title={t('screen.vision.title')}
      icon={Palette}
      actions={
        <AsyncButton size="small" variant={vision.on ? 'default' : 'primary'} onRun={() => act(t('screen.vision.run.toggle'), () => invoke('screen:visionSet', { on: !vision.on }))}>
          {vision.on ? t('screen.vision.turnOff') : t('screen.vision.turnOn')}
        </AsyncButton>
      }
    >
      <div className="stack">
        <p className="small muted">{t('screen.vision.sub')}</p>
        <div className="row">
          <Badge tone={vision.on ? 'ok' : 'default'}>{vision.on ? t('screen.vision.stateOn', { preset: presetName(vision.preset) }) : t('screen.vision.stateOff')}</Badge>
        </div>
        {state.matrixProblem && <Notice tone="warn">{state.matrixProblem}</Notice>}
        <strong>{t('screen.vision.which')}</strong>
        {/* Choosing a preset switches it on; while it is off, no preset is shown as pressed. */}
        <Segmented<VisionPreset | 'none'>
          label={t('screen.vision.which')}
          value={vision.on ? vision.preset : 'none'}
          options={VISION_PRESETS.map((p) => ({ value: p, label: presetName(p) }))}
          onChange={(v) => {
            if (v !== 'none') void act(t('screen.vision.run.preset'), () => invoke('screen:visionSet', { preset: v, on: true }))
          }}
        />
        <p className="small muted">{t(`screen.vision.desc.${vision.preset}`)}</p>
        <Notice>{t('screen.vision.fullscreen')}</Notice>
        <Level min="advanced">
          <div className="stack tight">
            <p className="small muted">{t('screen.vision.combine')}</p>
            <p className="small muted">{t('screen.vision.source')}</p>
            <Field searchId="cbfilter.screen.vision.hotkey" label={t('screen.vision.hotkey')} hint={state.visionHotkeyProblem ?? undefined}>
              <div className="row">
                <HotkeyInput
                  value={vision.hotkey ?? ''}
                  emptyText={t('screen.filter.hotkeyNone')}
                  label={t('screen.vision.hotkey')}
                  onChange={(accel) => void act(t('screen.vision.run.hotkey'), () => invoke('screen:visionHotkey', accel))}
                />
                {vision.hotkey !== null && (
                  <Button size="small" variant="ghost" onClick={() => void act(t('screen.vision.run.hotkey'), () => invoke('screen:visionHotkey', null))}>
                    {t('screen.filter.hotkeyClear')}
                  </Button>
                )}
              </div>
            </Field>
          </div>
        </Level>
      </div>
    </Card>
  )
}
