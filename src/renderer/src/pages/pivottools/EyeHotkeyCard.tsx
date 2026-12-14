// pivottools: the eye protection on/off key (also listed and editable in Settings › Keyboard shortcuts).
// pdisplay: a row of the Eye protection card (Screen › Eyes & colours) instead of a card of its own.
import type { ReactNode } from 'react'
import { invoke } from '../../api'
import { useT } from '../../i18n'
import { useApp } from '../../state'
import { Button, HotkeyInput, Notice } from '../../components/ui'
import { SettingRow } from '../../components/ds'
import { usePivot } from './usePivot'

export function EyeHotkeyRow(): ReactNode {
  const t = useT()
  const { run } = useApp()
  const { state, error, setState } = usePivot()
  const save = async (accel: string | null): Promise<void> => {
    const next = await run(t('pivottools.eye.run'), () => invoke('pivottools:eyeHotkey', accel))
    if (next) setState(next)
  }
  return (
    <SettingRow
      min="advanced"
      searchId="pivottools.eyeHotkey"
      title={t('pivottools.eye.title')}
      desc={t('pivottools.eye.sub')}
      tone={error ? 'danger' : state?.eyeHotkeyProblem ? 'warn' : undefined} // planc: a problem opens the Eye fold
      extra={
        (error || state?.eyeHotkeyProblem) && (
          <>
            {error && <Notice tone="danger">{error}</Notice>}
            {state?.eyeHotkeyProblem && <span className="small muted">{state.eyeHotkeyProblem}</span>}
          </>
        )
      }
    >
      {state && (
        <>
          {state.eyeHotkey !== null && (
            <Button size="small" variant="ghost" onClick={() => void save(null)}>
              {t('pivottools.eye.clear')}
            </Button>
          )}
          <HotkeyInput value={state.eyeHotkey ?? ''} emptyText={t('pivottools.eye.none')} label={t('pivottools.eye.hotkey')} onChange={(accel) => void save(accel)} />
        </>
      )}
    </SettingRow>
  )
}
