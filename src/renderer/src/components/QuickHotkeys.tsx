import type { ReactNode } from 'react'
import { QUICK_OWN_IDS } from '../../../shared/quick-actions'
import { invoke } from '../api'
import { pretty } from '../format'
import { useQuickState } from '../hooks'
import { useApp } from '../state'
import { useT } from '../i18n'
import { Button, HotkeyInput, Notice } from './ui'
import { HelpLine, SettingRow } from './ds' // layout

/**
 * The quick-action hotkeys that are new (the overlay, gamma, crosshair and Stop-all-sounds
 * hotkeys keep their own settings). Each says why it is not active, and a key another action
 * already uses, or Windows reserves, is refused with the reason.
 */
export function QuickHotkeys(): ReactNode {
  const { run } = useApp()
  const t = useT()
  const { state, error } = useQuickState()
  if (error) return <Notice tone="danger">{t('dashboard.quickHotkeys.loadFailed', { error })}</Notice>
  if (!state) return null
  return (
    <>
      {state.loadError && <Notice tone="danger">{state.loadError}</Notice>}
      {QUICK_OWN_IDS.map((id) => {
        const accel = state.file.hotkeys[id]
        const problem = state.problems[id]
        const title = t(`dashboard.quickHotkeys.title.${id}`)
        const hint = id === 'mic' && state.mic === null ? t('dashboard.quickHotkeys.micOff') : id === 'mic' && !state.mic?.engineFound ? t('dashboard.quickHotkeys.micMissing') : undefined
        // layout: one setting row each (Settings › Hotkeys), the field in the right-hand column
        return (
          <SettingRow key={id} title={title} desc={hint} extra={problem && accel !== null ? <Notice tone="warn">{problem}</Notice> : undefined}>
            {/* layout: Clear sits left of the field, so every field's right edge lines up */}
            {accel !== null && (
              <Button variant="ghost" size="small" onClick={() => void run(t('dashboard.quickHotkeys.clearRun'), () => invoke('quick:setHotkey', id, null))}>
                {t('dashboard.quickHotkeys.clear')}
              </Button>
            )}
            <HotkeyInput
              label={t('dashboard.quickHotkeys.inputLabel', { action: title })}
              value={accel ?? ''}
              emptyText={t('dashboard.quickHotkeys.empty')}
              onChange={(a) => void run(t('dashboard.quickHotkeys.saveRun'), () => invoke('quick:setHotkey', id, a))}
            />
          </SettingRow>
        )
      })}
      {/* layout: the text diet: the first sentence, the rest under "More" */}
      <div className="text small muted">
        <HelpLine text={state.sounds?.stopAllHotkey ? t('dashboard.quickHotkeys.noteNow', { keys: pretty(state.sounds.stopAllHotkey) }) : t('dashboard.quickHotkeys.note')} />
      </div>
    </>
  )
}
