// pivottools: release every Vizor hotkey while VALORANT runs (Vanguard), with what is happening now.
import type { ReactNode } from 'react'
import { PauseCircle } from 'lucide-react'
import { invoke } from '../../api'
import { useT } from '../../i18n'
import { useApp } from '../../state'
import { Card, Notice, SwitchRow } from '../../components/ui'
import { StatusChip } from '../../components/ds'
import { usePivot } from './usePivot'

export function ValorantPauseCard(): ReactNode {
  const t = useT()
  const { run } = useApp()
  const { state, error, setState } = usePivot()
  const status = !state ? null : state.hotkeysPaused ? 'paused' : state.valorantRunning === true ? 'runningOff' : 'idle'
  return (
    <Card searchId="pivottools.valorant" title={t('pivottools.val.title')} icon={PauseCircle}>
      <div className="stack">
        {error && <Notice tone="danger">{error}</Notice>}
        {state && (
          <>
            <SwitchRow
              title={t('pivottools.val.toggle')}
              desc={t('pivottools.val.sub')}
              checked={state.valorantPause}
              onChange={(on) =>
                void run(t('pivottools.val.run'), () => invoke('pivottools:valorantPause', on)).then((next) => {
                  if (next) setState(next)
                })
              }
            />
            <div role="status">
              {status === 'paused' && <StatusChip tone="warn">{t('pivottools.val.statusPaused')}</StatusChip>}
              {status === 'runningOff' && <StatusChip tone="info">{t('pivottools.val.statusRunningOff')}</StatusChip>}
              {status === 'idle' && <StatusChip tone="off">{t('pivottools.val.statusIdle')}</StatusChip>}
            </div>
          </>
        )}
      </div>
    </Card>
  )
}
