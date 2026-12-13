// pivottools: the eye protection on/off key (also listed and editable in Settings › Keyboard shortcuts).
import type { ReactNode } from 'react'
import { Keyboard } from 'lucide-react'
import { invoke } from '../../api'
import { useT } from '../../i18n'
import { useApp } from '../../state'
import { Button, Card, Field, HotkeyInput, Notice } from '../../components/ui'
import { usePivot } from './usePivot'

export function EyeHotkeyCard(): ReactNode {
  const t = useT()
  const { run } = useApp()
  const { state, error, setState } = usePivot()
  const save = async (accel: string | null): Promise<void> => {
    const next = await run(t('pivottools.eye.run'), () => invoke('pivottools:eyeHotkey', accel))
    if (next) setState(next)
  }
  return (
    <Card min="advanced" searchId="pivottools.eyeHotkey" title={t('pivottools.eye.title')} icon={Keyboard}>
      <div className="stack">
        <p className="small muted">{t('pivottools.eye.sub')}</p>
        {error && <Notice tone="danger">{error}</Notice>}
        {state && (
          <Field label={t('pivottools.eye.hotkey')} hint={state.eyeHotkeyProblem ?? undefined}>
            <div className="row">
              <HotkeyInput value={state.eyeHotkey ?? ''} emptyText={t('pivottools.eye.none')} label={t('pivottools.eye.hotkey')} onChange={(accel) => void save(accel)} />
              {state.eyeHotkey !== null && (
                <Button size="small" variant="ghost" onClick={() => void save(null)}>
                  {t('pivottools.eye.clear')}
                </Button>
              )}
            </div>
          </Field>
        )}
      </div>
    </Card>
  )
}
