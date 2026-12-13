/** pivotlook: Settings › About. The app and its version, and the credit for the features taken over from Pivot. */
import type { ReactNode } from 'react'
import { Info } from 'lucide-react'
import { APP_NAME } from '../../../../shared/app'
import { useT } from '../../i18n'
import { useApp } from '../../state'
import { Card } from '../../components/ui'

export function AboutCard(): ReactNode {
  const { info } = useApp()
  const t = useT()
  return (
    <Card title={t('pivotlook.about.title')} icon={Info} searchId="pivotlook.about">
      <div className="stack">
        <p style={{ margin: 0 }}>
          {APP_NAME} {info.version}
        </p>
        <p className="muted small" style={{ margin: 0 }}>
          {t('pivotlook.about.credit')}
        </p>
      </div>
    </Card>
  )
}
