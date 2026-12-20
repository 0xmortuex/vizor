/** "Set up admin helper" next to a message that the helper is missing: the same setup as Settings › Admin helper (one admin prompt). */
import type { ReactNode } from 'react'
import { Lock } from 'lucide-react'
import { invoke } from '../api'
import { useT } from '../i18n'
import { useApp } from '../state'
import { AsyncButton } from './ui'

export function HelperSetupButton(): ReactNode {
  const { run, info } = useApp()
  const t = useT()
  return (
    <div className="btn-row" style={{ marginTop: 10 }}>
      <AsyncButton size="small" icon={Lock} disabled={info.safeMode} onRun={() => run(t('settings.helper.setUpRun'), () => invoke('helper:install'), t('settings.helper.setUpDone'))}>
        {t('settings.helper.setUp')}
      </AsyncButton>
    </div>
  )
}
