/** pivotlook: Settings › About. The app and its version, the credit for the features taken over from Pivot, and (saves) for the game save locations. */
import type { ReactNode } from 'react'
import { Info } from 'lucide-react'
import { APP_NAME } from '../../../../shared/app'
import { useT } from '../../i18n'
import { useApp } from '../../state'
import { Card } from '../../components/ui'
import { ReportProblem } from '../../components/ReportProblem'
import { SavesCredit } from '../saves/SavesUi' // saves

export function AboutCard(): ReactNode {
  const { info } = useApp()
  const t = useT()
  return (
    <Card title={t('pivotlook.about.title')} icon={Info} searchId="pivotlook.about">
      <div className="stack">
        <p style={{ margin: 0 }}>
          {APP_NAME} {info.version}
        </p>
        <div data-search-id="doctor.problem">
          <ReportProblem row />
        </div>
        <p className="muted small" style={{ margin: 0 }}>
          {t('pivotlook.about.credit')}
        </p>
        <SavesCredit /> {/* saves: where the game save locations come from */}
      </div>
    </Card>
  )
}
