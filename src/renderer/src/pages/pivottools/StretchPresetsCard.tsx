// pivottools: one click adds a common stretched size (4:3, 5:4, 16:10) to the resolution list; it is applied from the
// list as usual (and then has to be kept within 15 seconds, ResConfirmDialog).
import type { ReactNode } from 'react'
import { Maximize2, Plus } from 'lucide-react'
import { stretchPresets } from '../../../../shared/pivottools'
import type { ScreenState } from '../../../../shared/screen'
import { invoke } from '../../api'
import { useT } from '../../i18n'
import { useApp } from '../../state'
import { AsyncButton, Card, Notice } from '../../components/ui'
import { HelpLine, StatusChip } from '../../components/ds'

export function StretchPresetsCard({ state, setState }: { state: ScreenState; setState: (s: ScreenState) => void }): ReactNode {
  const t = useT()
  const { run } = useApp()
  const presets = stretchPresets(state.native)
  return (
    <Card searchId="pivottools.stretch" title={t('pivottools.stretch.title')} icon={Maximize2}>
      <div className="stack">
        <div className="pd-help">
          <HelpLine text={t('pivottools.stretch.sub')} title={t('pivottools.stretch.title')} /> {/* pdisplay: one line, the rest behind More */}
        </div>
        {presets.length === 0 && <Notice>{t('pivottools.stretch.none')}</Notice>}
        <div className="row wrap">
          {presets.map((p) => {
            const size = `${p.width} x ${p.height}`
            const inList = state.rows.some((r) => r.width === p.width && r.height === p.height)
            return inList ? (
              <StatusChip key={size} tone="ok">
                {t('pivottools.stretch.inList', { size, aspect: p.aspect })}
              </StatusChip>
            ) : (
              <AsyncButton
                key={size}
                size="small"
                variant="ghost"
                icon={Plus}
                onRun={async () => {
                  const next = await run(t('pivottools.stretch.adding'), () => invoke('screen:resAdd', { width: p.width, height: p.height }))
                  if (next) setState(next)
                }}
              >
                {t('pivottools.stretch.add', { size, aspect: p.aspect })}
              </AsyncButton>
            )
          })}
        </div>
      </div>
    </Card>
  )
}
