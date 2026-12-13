/**
 * notifprefs: Settings > Notifications (Basic). A master switch and one switch per kind of Windows
 * notification (src/shared/notice-prefs.ts), grouped, each with a plain line and "Show an example".
 * Safety-relevant kinds say what is lost while they are off. Turned-off notifications still go to the
 * bell (the in-app notification centre). Debug: each kind's id.
 */
import { useId, type ReactNode } from 'react'
import { Eye, TriangleAlert } from 'lucide-react'
import { NOTICE_GROUPS, NOTICE_PREFS, noticeKindOn, noticeKindsOf, withNoticeKind, withNoticesAll, type NoticePrefs } from '../../../shared/notice-prefs'
import type { NoticeAbout } from '../../../shared/notice-targets'
import { invoke } from '../api'
import { useI18n } from '../i18n'
import { Level } from '../levels'
import { useApp } from '../state'
import { AsyncButton, Card, Notice, Switch } from '../components/ui'
import { Section, SettingRow } from '../components/ds' // layout
import { splitHelp } from '../../../shared/layout' // layout
import './notifprefs.css'
import { QuietPlaySection } from './QuietPlaySection' // dnd

function KindRow({ about, prefs, allOn, save }: { about: NoticeAbout; prefs: NoticePrefs | undefined; allOn: boolean; save: (next: NoticePrefs) => void }): ReactNode {
  const { t } = useI18n()
  const { run, info } = useApp()
  const descId = useId()
  const on = noticeKindOn(prefs, about)
  const title = t(`notifprefs.kind.${about}.title`)
  const lost = NOTICE_PREFS[about].safety && !on ? lostText(about, t) : null
  return (
    <div className="notifprefs-row" data-search-id={`notifprefs.kind.${about}`}>
      <div className="text">
        <span>{title}</span>
        <span className="desc" id={descId}>
          {t(`notifprefs.kind.${about}.desc`)}
        </span>
        {lost && (
          <span className="notifprefs-lost">
            <TriangleAlert size={14} aria-hidden="true" />
            {lost}
          </span>
        )}
        <Level min="debug">
          <span className="faint small mono">{t('notifprefs.card.kindId', { id: about })}</span>
        </Level>
      </div>
      <div className="notifprefs-controls">
        <AsyncButton size="small" variant="ghost" icon={Eye} disabled={info.safeMode} aria-label={t('notifprefs.card.exampleAria', { kind: title })} onRun={() => run(t('notifprefs.card.exampleRun'), () => invoke('notifprefs:example', about), t('notifprefs.card.exampleDone'))}>
          {t('notifprefs.card.example')}
        </AsyncButton>
        <Switch checked={on} label={title} describedBy={descId} disabled={!allOn} onChange={(v) => save(withNoticeKind(prefs, about, v))} />
      </div>
    </div>
  )
}

/** "Off: you won't be told when …" for the safety-relevant kinds. */
function lostText(about: NoticeAbout, t: ReturnType<typeof useI18n>['t']): string | null {
  switch (about) {
    case 'gate':
      return t('notifprefs.card.lost', { what: t('notifprefs.kind.gate.lost') })
    case 'bypass-failed':
      return t('notifprefs.card.lost', { what: t('notifprefs.kind.bypass-failed.lost') })
    case 'bypass-stopped':
      return t('notifprefs.card.lost', { what: t('notifprefs.kind.bypass-stopped.lost') })
    default:
      return null
  }
}

export function NotificationsCard(): ReactNode {
  const { data, run, info } = useApp()
  const { t } = useI18n()
  const prefs = data.settings.notices
  const allOn = prefs?.all ?? true
  const save = (notices: NoticePrefs): void => void run(t('notifprefs.card.save'), () => invoke('settings:update', { notices }))
  // layout: three sections (all of them, while you play, each kind), each kind on one full-width row
  return (
    <>
      <Section title={t('layout.notifications.sec.main')} sub={t('layout.notifications.sec.mainSub')}>
        <Card searchId="notifprefs.card">
          <div className="stack">
            {/* layout: the text diet: one line, the rest (and where turned-off notifications go) under "More" */}
            <SettingRow searchId="notifprefs.all" title={t('notifprefs.card.all')} desc={splitHelp(t('notifprefs.card.allDesc')).line} more={`${splitHelp(t('notifprefs.card.allDesc')).more ?? ''} ${t('notifprefs.card.bell')}`.trim()}>
              <Switch checked={allOn} label={t('notifprefs.card.all')} onChange={(v) => save(withNoticesAll(prefs, v))} />
            </SettingRow>
            {!allOn && <Notice tone="warn">{t('notifprefs.card.allOff')}</Notice>}
            {info.safeMode && <p className="faint small" style={{ margin: 0 }}>{t('notifprefs.card.safeModeNote')}</p>}
          </div>
        </Card>
      </Section>
      <Section title={t('dnd.card.heading')} sub={t('layout.notifications.sec.quietSub')}>
        <Card>
          <QuietPlaySection /> {/* dnd */}
        </Card>
      </Section>
      <Section title={t('layout.notifications.sec.kinds')} sub={t('layout.notifications.sec.kindsSub')}>
        <Card>
          <div className="notifprefs-groups lyt-one-col">
            {NOTICE_GROUPS.map((group) => (
              <section key={group} className="notifprefs-group" aria-labelledby={`notifprefs-group-${group}`}>
                <h3 id={`notifprefs-group-${group}`}>{t(`notifprefs.group.${group}`)}</h3>
                {noticeKindsOf(group).map((about) => (
                  <KindRow key={about} about={about} prefs={prefs} allOn={allOn} save={save} />
                ))}
              </section>
            ))}
          </div>
        </Card>
      </Section>
    </>
  )
}
