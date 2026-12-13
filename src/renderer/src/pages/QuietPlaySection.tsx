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
import { AsyncButton, Switch } from '../components/ui'
import { SettingRow } from '../components/ds' // layout
import { splitHelp } from '../../../shared/layout' // layout

export function QuietPlaySection(): ReactNode {
  const { data, run, info } = useApp()
  const { t } = useI18n()
  const on = data.settings.quietPlay === true
  const quiet = splitHelp(t('dnd.card.quietDesc')) // layout
  const always = QUIET_PLAY_EXEMPT.map((about) => t(`notifprefs.kind.${about}.title`)).join(', ')
  return (
    <section className="notifprefs-quiet stack" aria-label={t('dnd.card.heading')}>
      {/* layout: the heading is the Settings section's title now */}
      {/* layout: one line; the rest, the always-shown kinds and the Windows option under "More" */}
      <SettingRow
        searchId="dnd.quiet"
        title={t('dnd.card.quiet')}
        desc={quiet.line}
        more={
          <div className="stack tight">
            {quiet.more && <span>{quiet.more}</span>}
            <span>{t('dnd.card.always', { list: always })}</span>
            <span>{t('dnd.card.windows')}</span>
            <div className="btn-row">
              <AsyncButton size="small" variant="ghost" icon={ExternalLink} disabled={info.safeMode} onRun={() => run(t('dnd.card.openWindowsRun'), () => invoke('library:openSettingsPage', 'ms-settings:notifications'))}>
                {t('dnd.card.openWindows')}
              </AsyncButton>
            </div>
          </div>
        }
      >
        <Switch checked={on} label={t('dnd.card.quiet')} onChange={(v) => void run(t('notifprefs.card.save'), () => invoke('settings:update', { quietPlay: v }))} />
      </SettingRow>
    </section>
  )
}
