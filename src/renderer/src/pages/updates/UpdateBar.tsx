/** Top of every page: a downloaded update waits. Hidden while a game runs, and after "Later" until Vizor starts again. */
import { useState, type ReactNode } from 'react'
import { RotateCw } from 'lucide-react'
import { releaseNotesUrl } from '../../../../shared/updates'
import { invoke } from '../../api'
import { AsyncButton, Button } from '../../components/ui'
import { useI18n } from '../../i18n'
import { useApp } from '../../state'
import { useUpdates } from './useUpdates'
import './updates.css'

/** Outside the component: the page area is drawn anew on every page change. */
let laterVersion: string | null = null

export function UpdateBar(): ReactNode {
  const { run, status } = useApp()
  const { t } = useI18n()
  const { snapshot: s } = useUpdates()
  const [, setLater] = useState(laterVersion)
  const version = s?.phase === 'ready' ? s.availableVersion : null
  if (!version || version === laterVersion || status.runningGames.length > 0) return null
  return (
    <div className="wizard-banner update-bar" role="region" aria-label={t('updates.bar.title', { version })}>
      <div className="grow">
        <strong>{t('updates.bar.title', { version })}</strong>
        <p>{t('updates.bar.text')}</p>
      </div>
      <div className="btn-row">
        <Button variant="ghost" onClick={() => window.open(releaseNotesUrl(version), '_blank')}>
          {t('updates.bar.notes')}
        </Button>
        <Button
          title={t('updates.bar.laterTitle')}
          onClick={() => {
            laterVersion = version
            setLater(version)
          }}
        >
          {t('updates.bar.later')}
        </Button>
        <AsyncButton variant="primary" icon={RotateCw} onRun={() => run(t('updates.run.install'), () => invoke('updates:install'))}>
          {t('updates.button.install')}
        </AsyncButton>
      </div>
    </div>
  )
}
