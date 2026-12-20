/**
 * Settings › Updates. Basic: the state, "Check for updates", "Restart to install" and "See all changes".
 * Advanced: automatic checking and the channel. Debug: the updater's state, last check, feed and raw error,
 * and whether this build is signed and the publisher of an update is checked (SigningDebug).
 */
import { useEffect, useState, type ReactNode } from 'react'
import { Download, History, RefreshCw, RotateCw } from 'lucide-react'
import type { UpdatesSnapshot } from '../../../../shared/updates'
import { invoke } from '../../api'
import { SettingRow } from '../../components/ds'
import { AsyncButton, Button, Card, Modal, Notice, Segmented, Switch } from '../../components/ui'
import { useI18n } from '../../i18n'
import { Level } from '../../levels'
import { useApp } from '../../state'
import { ChangelogBody, changelogIn } from './ChangelogEntry'
import { SigningDebugRows } from './SigningDebug' // signing
import { takeChangelogRequest, useUpdates } from './useUpdates'
import './updates.css'

function StatusLine({ s }: { s: UpdatesSnapshot }): ReactNode {
  const { t, fmt } = useI18n()
  switch (s.phase) {
    case 'off':
      return <p className="muted small updates-status">{s.offReason === 'safe-mode' ? t('updates.phase.safeMode') : t('updates.phase.notPackaged')}</p>
    case 'idle':
      return <p className="muted small updates-status">{t('updates.phase.idle')}</p>
    case 'checking':
      return <p className="muted small updates-status">{t('updates.phase.checking')}</p>
    case 'downloading':
      return <p className="small updates-status">{t('updates.phase.downloading', { version: s.availableVersion ?? '', percent: fmt.percent(s.progress ?? 0) })}</p>
    case 'current':
      return <p className="small updates-status">{t('updates.phase.current')}</p>
    case 'ready':
      return (
        <Notice tone="ok" title={t('updates.phase.readyTitle')}>
          {t('updates.phase.readyText', { version: s.availableVersion ?? '' })}
        </Notice>
      )
    case 'error':
      return null
  }
}

export function UpdatesCard(): ReactNode {
  const { run, info } = useApp()
  const { t, fmt, lang } = useI18n()
  const { snapshot: s, error, set } = useUpdates()
  const [showChanges, setShowChanges] = useState(false)
  useEffect(() => {
    if (takeChangelogRequest()) setShowChanges(true)
  }, [])
  const when = (iso: string): string => fmt.date(new Date(iso), { year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' })
  const save = (patch: { autoCheck?: boolean; channel?: 'stable' | 'beta' }): void => {
    void run(t('updates.run.save'), async () => set(await invoke('updates:settings', patch)))
  }
  const busy = s !== null && (s.phase === 'checking' || s.phase === 'downloading')

  return (
    <Card title={t('updates.card.title')} icon={Download} searchId="settings.updates">
      <div className="stack">
        {error && <Notice tone="danger">{error}</Notice>}
        {s && (
          <>
            <p style={{ margin: 0 }}>{t('updates.card.current', { version: s.currentVersion })}</p>
            <div role="status" aria-live="polite">
              <StatusLine s={s} />
            </div>
            {s.notInstalled && (
              <Notice tone="warn" title={t('updates.notInstalled.title', { version: s.notInstalled })}>
                {t('updates.notInstalled.text')}
              </Notice>
            )}
            {s.phase === 'error' && s.lastError && (
              <Notice tone="danger" title={t('updates.error.title')}>
                {t(`updates.error.kind.${s.lastError.kind}`)}
                {s.lastError.kind === 'other' && <> {s.lastError.message}</>} {t('updates.error.when', { time: when(s.lastError.at) })}
              </Notice>
            )}
            {s.loadError && (
              <Notice tone="warn" title={t('updates.broken.title')}>
                {s.loadError}
              </Notice>
            )}
            <div className="btn-row">
              {s.phase === 'ready' && (
                <AsyncButton variant="primary" icon={RotateCw} onRun={() => run(t('updates.run.install'), () => invoke('updates:install'))}>
                  {t('updates.button.install')}
                </AsyncButton>
              )}
              <AsyncButton
                icon={RefreshCw}
                disabled={s.phase === 'off' || busy || s.phase === 'ready'}
                onRun={() => run(t('updates.run.check'), async () => set(await invoke('updates:check')))}
              >
                {t('updates.button.check')}
              </AsyncButton>
              <Button variant="ghost" icon={History} onClick={() => setShowChanges(true)}>
                {t('updates.button.changes')}
              </Button>
              {s.loadError && (
                <AsyncButton onRun={() => run(t('updates.broken.resetRun'), async () => set(await invoke('updates:resetBroken')), t('updates.broken.resetDone'))}>
                  {t('updates.broken.reset')}
                </AsyncButton>
              )}
            </div>
            {info.safeMode && <p className="faint small" style={{ margin: 0 }}>{t('common.disabledInSafeMode')}</p>}

            <SettingRow min="advanced" title={t('updates.auto.title')} desc={t('updates.auto.desc')} searchId="settings.updates.auto">
              <Switch checked={s.autoCheck} label={t('updates.auto.title')} disabled={s.loadError !== null} onChange={(autoCheck) => save({ autoCheck })} />
            </SettingRow>
            <SettingRow min="advanced" title={t('updates.channel.title')} desc={t('updates.channel.desc')} searchId="settings.updates.channel">
              <Segmented
                label={t('updates.channel.title')}
                value={s.channel}
                onChange={(channel) => save({ channel })}
                options={[
                  { value: 'stable', label: t('updates.channel.stable') },
                  { value: 'beta', label: t('updates.channel.beta') }
                ]}
              />
            </SettingRow>

            <Level min="debug">
              <dl className="kv">
                <dt>{t('updates.debug.phase')}</dt>
                <dd className="mono">
                  {s.phase}
                  {s.offReason ? ` (${s.offReason})` : ''}
                  {s.availableVersion ? ` → ${s.availableVersion}` : ''}
                </dd>
                <dt>{t('updates.debug.lastCheck')}</dt>
                <dd className="mono">{s.lastCheckAt ? when(s.lastCheckAt) : t('updates.debug.never')}</dd>
                <dt>{t('updates.debug.feed')}</dt>
                <dd className="mono">{s.feed}</dd>
                <dt>{t('updates.debug.errorCode')}</dt>
                <dd className="mono">{s.lastError ? `${s.lastError.kind} / ${s.lastError.code ?? '-'}` : t('updates.debug.none')}</dd>
                <dt>{t('updates.debug.errorRaw')}</dt>
                <dd className="mono updates-raw">{s.lastError ? `${when(s.lastError.at)}: ${s.lastError.message}` : t('updates.debug.none')}</dd>
                {/* signing */}
                <SigningDebugRows s={s} />
              </dl>
            </Level>
          </>
        )}
      </div>
      {showChanges && (
        <Modal
          title={t('updates.changes.title')}
          onClose={() => setShowChanges(false)}
          footer={<Button onClick={() => setShowChanges(false)}>{t('updates.changes.close')}</Button>}
        >
          <div className="changelog-scroll" tabIndex={0} aria-label={t('updates.changes.title')}>
            {changelogIn(lang).length === 0 && <p className="muted">{t('updates.changes.empty')}</p>}
            {changelogIn(lang).map((e) => (
              <section key={e.version} className="changelog-entry">
                <h3>{e.date ? t('updates.changes.versionDate', { version: e.version, date: fmt.date(new Date(`${e.date}T12:00:00`), { year: 'numeric', month: 'long', day: 'numeric' }) }) : t('updates.changes.version', { version: e.version })}</h3>
                <ChangelogBody entry={e} headingLevel={4} />
              </section>
            ))}
          </div>
        </Modal>
      )}
    </Card>
  )
}
