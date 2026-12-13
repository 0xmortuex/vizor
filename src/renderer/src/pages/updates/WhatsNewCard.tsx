/** Dashboard: the running version's notes from the bundled CHANGELOG.md, once per version, until dismissed. */
import type { ReactNode } from 'react'
import { History, Sparkles, X } from 'lucide-react'
import { invoke } from '../../api'
import { AsyncButton, Button, Card } from '../../components/ui'
import { useI18n } from '../../i18n'
import { useApp } from '../../state'
import { ChangelogBody, changelogFor } from './ChangelogEntry'
import { requestChangelog, useUpdates } from './useUpdates'
import { requestSearchTab } from '../../search/tabs' // layout
import './updates.css'

export function WhatsNewCard(): ReactNode {
  const { run, go } = useApp()
  const { t, lang } = useI18n()
  const { snapshot, set } = useUpdates()
  const version = snapshot?.whatsNew ?? null
  if (!version) return null
  const entry = changelogFor(version, lang)
  const dismiss = (): Promise<unknown> => run(t('updates.whatsNew.dismissRun'), async () => set(await invoke('updates:dismissWhatsNew')))
  return (
    <div className="whatsnew-wrap">
      <Card
        title={t('updates.whatsNew.title', { version })}
        icon={Sparkles}
        actions={
          <AsyncButton variant="ghost" size="small" iconOnly icon={X} aria-label={t('updates.whatsNew.dismissLabel', { version })} title={t('updates.whatsNew.dismiss')} onRun={dismiss} />
        }
      >
        <div className="stack">
          {entry ? (
            <div className="whatsnew-scroll" tabIndex={0} aria-label={t('updates.whatsNew.title', { version })}>
              <ChangelogBody entry={entry} headingLevel={3} />
            </div>
          ) : (
            <p className="muted small" style={{ margin: 0 }}>
              {t('updates.whatsNew.missing')}
            </p>
          )}
          <div className="btn-row">
            <Button
              icon={History}
              onClick={() => {
                requestChangelog()
                requestSearchTab('settings', 'updates') // layout: open Settings › Updates
                go('settings')
              }}
            >
              {t('updates.whatsNew.seeAll')}
            </Button>
            <AsyncButton variant="ghost" onRun={dismiss}>
              {t('updates.whatsNew.dismiss')}
            </AsyncButton>
          </div>
        </div>
      </Card>
    </div>
  )
}
