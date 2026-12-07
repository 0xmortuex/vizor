/**
 * dnd: "Quiet while I play" inside Settings > Notifications (Basic). One switch (`settings.quietPlay`, off by
 * default), the kinds that are always shown, and a pointer to Windows' own "do not disturb while playing a
 * game" option. Vizor never switches Windows' Do Not Disturb itself (no supported way exists).
 */
import type { ReactNode } from 'react'
import { ExternalLink } from 'lucide-react'
import { QUIET_PLAY_EXEMPT } from '../../../shared/quiet-play'
import { invoke } from '../api'
import { useI18n } from '../i18n'
import { useApp } from '../state'
import { AsyncButton, SwitchRow } from '../components/ui'

export function QuietPlaySection(): ReactNode {
  const { data, run, info } = useApp()
  const { t } = useI18n()
  const on = data.settings.quietPlay === true
  const always = QUIET_PLAY_EXEMPT.map((about) => t(`notifprefs.kind.${about}.title`)).join(', ')
  return (
    <section className="notifprefs-quiet stack" aria-labelledby="dnd-heading">
      <h3 id="dnd-heading">{t('dnd.card.heading')}</h3>
      <SwitchRow
        searchId="dnd.quiet"
        title={t('dnd.card.quiet')}
        desc={
          <>
            {t('dnd.card.quietDesc')} {t('dnd.card.always', { list: always })}
          </>
        }
        checked={on}
        onChange={(v) => void run(t('notifprefs.card.save'), () => invoke('settings:update', { quietPlay: v }))}
      />
      <p className="muted small" style={{ margin: 0 }}>
        {t('dnd.card.windows')}
      </p>
      <div className="btn-row">
        <AsyncButton size="small" variant="ghost" icon={ExternalLink} disabled={info.safeMode} onRun={() => run(t('dnd.card.openWindowsRun'), () => invoke('library:openSettingsPage', 'ms-settings:notifications'))}>
          {t('dnd.card.openWindows')}
        </AsyncButton>
      </div>
    </section>
  )
}
