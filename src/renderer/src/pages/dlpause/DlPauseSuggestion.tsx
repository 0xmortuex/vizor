/**
 * dlpause: under "What slowed you down" in the game recap. When a ping spike came with a busy connection
 * (or with no recorded cause), and "Pause downloads while I play" is off, suggest turning it on. Windows does
 * not say which program used the network, so the text says it is a suggestion and names no program.
 */
import { useEffect, useState, type ReactNode } from 'react'
import { Download } from 'lucide-react'
import { downloadSuggestion } from '../../../../shared/dlpause'
import type { Recap } from '../../../../shared/recap'
import { errorMessage, invoke } from '../../api'
import { AsyncButton, Button, Notice } from '../../components/ui'
import { useI18n } from '../../i18n'
import { useApp } from '../../state'
import { revealAnchor } from '../../search/highlight'

export function DlPauseSuggestion({ recap }: { recap: Recap }): ReactNode {
  const { t } = useI18n()
  const { run, go } = useApp()
  const kind = downloadSuggestion(recap.slowdowns?.moments ?? [])
  const [enabled, setEnabled] = useState<boolean | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  useEffect(() => {
    if (kind === null) return
    invoke('dlpause:get').then(
      (s) => setEnabled(s.settings.enabled),
      (e: unknown) => setError(errorMessage(e))
    )
  }, [kind])
  if (kind === null) return null
  if (error) return <Notice tone="danger">{error}</Notice>
  if (enabled === null || (enabled && !done)) return null
  return (
    <div data-search-id="dlpause.recap">
      <Notice tone={done ? 'ok' : 'info'} title={done ? t('dlpause.recap.done') : t(kind === 'busy-network' ? 'dlpause.recap.busy' : 'dlpause.recap.ping')}>
        {!done && <p className="dlpause-p">{t('dlpause.recap.why')}</p>}
        <div className="btn-row">
          {!done && (
            <AsyncButton
              size="small"
              icon={Download}
              onRun={async () => {
                const s = await run(t('dlpause.recap.turnOnRun'), () => invoke('dlpause:set', { enabled: true, windows: true }))
                if (s) {
                  setEnabled(s.settings.enabled)
                  setDone(true)
                }
              }}
            >
              {t('dlpause.recap.turnOn')}
            </AsyncButton>
          )}
          <Button
            size="small"
            variant="ghost"
            onClick={() =>
              void run(t('dlpause.recap.open'), async () => {
                go('network')
                await revealAnchor('dlpause.card', t('ui.search.anchorMissing', { title: t('dlpause.card.title'), page: t('shell.nav.network') }))
              })
            }
          >
            {t('dlpause.recap.open')}
          </Button>
        </div>
      </Notice>
    </div>
  )
}
