// cbfilter: the Screen page's colour-vision card (colour-blindness correction and "Enemy visibility")
import type { ReactNode } from 'react'
import type { ScreenColorState } from '../../../shared/screen-color'
import { VISION_PRESETS, type VisionPreset } from '../../../shared/screen-vision'
import { invoke } from '../api'
import { useT } from '../i18n'
import { Level } from '../levels'
import { useApp } from '../state'
import { AsyncButton, Button, Card, HotkeyInput, Notice, Segmented } from '../components/ui'
import { More, Rows, SettingRow, StatusChip } from '../components/ds' // pdisplay

export function VisionCard({ state, setState }: { state: ScreenColorState; setState: (s: ScreenColorState) => void }): ReactNode {
  const t = useT()
  const { run } = useApp()
  const vision = state.file.vision
  const act = async (label: string, action: () => Promise<ScreenColorState>): Promise<void> => {
    const next = await run(label, action)
    if (next) setState(next)
  }
  const presetName = (p: VisionPreset): string => t(`screen.vision.preset.${p}`)

  // pdisplay: rows with the controls on the right; the long notes behind "More"
  return (
    <Card searchId="cbfilter.screen.vision">
      <div className="stack">
        {state.matrixProblem && <Notice tone="warn">{state.matrixProblem}</Notice>}
        <Rows>
          <SettingRow title={t('screen.vision.title')} help={t('screen.vision.sub')} more={t('screen.vision.fullscreen')}>
            <StatusChip tone={vision.on ? 'on' : 'off'}>{vision.on ? t('screen.vision.stateOn', { preset: presetName(vision.preset) }) : t('screen.vision.stateOff')}</StatusChip>
            <AsyncButton size="small" variant={vision.on ? 'default' : 'primary'} onRun={() => act(t('screen.vision.run.toggle'), () => invoke('screen:visionSet', { on: !vision.on }))}>
              {vision.on ? t('screen.vision.turnOff') : t('screen.vision.turnOn')}
            </AsyncButton>
          </SettingRow>
          <SettingRow title={t('screen.vision.which')} help={t(`screen.vision.desc.${vision.preset}`)}>
            {/* Choosing a preset switches it on; while it is off, no preset is shown as pressed. */}
            <Segmented<VisionPreset | 'none'>
              label={t('screen.vision.which')}
              value={vision.on ? vision.preset : 'none'}
              options={VISION_PRESETS.map((p) => ({ value: p, label: presetName(p) }))}
              onChange={(v) => {
                if (v !== 'none') void act(t('screen.vision.run.preset'), () => invoke('screen:visionSet', { preset: v, on: true }))
              }}
            />
          </SettingRow>
          <SettingRow
            min="advanced"
            searchId="cbfilter.screen.vision.hotkey"
            title={t('screen.vision.hotkey')}
            extra={state.visionHotkeyProblem && <span className="small muted">{state.visionHotkeyProblem}</span>}
          >
            {vision.hotkey !== null && (
              <Button size="small" variant="ghost" onClick={() => void act(t('screen.vision.run.hotkey'), () => invoke('screen:visionHotkey', null))}>
                {t('screen.filter.hotkeyClear')}
              </Button>
            )}
            <HotkeyInput
              value={vision.hotkey ?? ''}
              emptyText={t('screen.filter.hotkeyNone')}
              label={t('screen.vision.hotkey')}
              onChange={(accel) => void act(t('screen.vision.run.hotkey'), () => invoke('screen:visionHotkey', accel))}
            />
          </SettingRow>
        </Rows>
        <Level min="advanced">
          <More label={t('screen.lyt.visionHow')}>
            <div className="stack tight">
              <span>{t('screen.vision.combine')}</span>
              <span>{t('screen.vision.source')}</span>
            </div>
          </More>
        </Level>
      </div>
    </Card>
  )
}
