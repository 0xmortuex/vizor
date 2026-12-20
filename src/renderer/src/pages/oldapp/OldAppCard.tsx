/**
 * The old "Game Control Center" install left next to Vizor after the rename (Dashboard and Settings).
 * Basic: what was found, in plain words, and ONE button that removes it; "Not now" / "Don't ask again".
 * Debug: the registry entries, what the old task runs, and the step log of the last removal.
 */
import { useEffect, useState, type ReactNode } from 'react'
import { PackageX, RefreshCw } from 'lucide-react'
import type { OldAppRun, OldAppStatus, OldAppStep } from '../../../../shared/oldapp'
import { errorMessage, invoke } from '../../api'
import { AsyncButton, Button, Card, Notice } from '../../components/ui'
import { StatusChip, type ChipTone } from '../../components/ds'
import { Level } from '../../levels'
import { useT } from '../../i18n'
import { useApp } from '../../state'
import './oldapp.css'

const TONE: Record<OldAppStep['state'], ChipTone> = { ok: 'ok', failed: 'danger', skipped: 'off' }

function Steps({ run }: { run: OldAppRun }): ReactNode {
  const t = useT()
  return (
    <div className="stack">
      <Notice tone={run.ok ? 'ok' : 'danger'} title={run.ok ? t('oldapp.card.done') : t('oldapp.card.failed')} />
      <ol className="oldapp-steps" aria-label={t('oldapp.card.steps')}>
        {run.steps.map((s, i) => (
          <li key={i}>
            <StatusChip tone={TONE[s.state]}>{t(`oldapp.state.${s.state}`)}</StatusChip>
            <div>
              <strong>{t(`oldapp.stepName.${s.id}`)}</strong>
              <p className="small muted">{s.text}</p>
            </div>
          </li>
        ))}
      </ol>
    </div>
  )
}

function DebugDetails({ s }: { s: OldAppStatus }): ReactNode {
  const t = useT()
  return (
    <div className="stack oldapp-debug">
      <h4>{t('oldapp.debug.entries')}</h4>
      {s.entries.length === 0 ? (
        <p className="small muted">{t('oldapp.debug.noEntries')}</p>
      ) : (
        s.entries.map((e) => (
          <dl className="kv" key={e.key}>
            <dt>{t('oldapp.debug.key')}</dt>
            <dd className="mono">{e.key}</dd>
            <dt>{t('oldapp.debug.name')}</dt>
            <dd>{e.displayName}</dd>
            <dt>{t('oldapp.debug.version')}</dt>
            <dd className="mono">{e.displayVersion}</dd>
            <dt>{t('oldapp.debug.quiet')}</dt>
            <dd className="mono">{e.quietUninstallString || '-'}</dd>
            <dt>{t('oldapp.debug.uninstall')}</dt>
            <dd className="mono">{e.uninstallString || '-'}</dd>
          </dl>
        ))
      )}
      <h4>{t('oldapp.debug.task')}</h4>
      {s.task === null ? (
        <p className="small muted">{t('oldapp.debug.noTask')}</p>
      ) : (
        <dl className="kv">
          <dt>{t('oldapp.debug.command')}</dt>
          <dd className="mono">{s.task.command ?? '-'}</dd>
          <dt>{t('oldapp.debug.arguments')}</dt>
          <dd className="mono">{s.task.arguments ?? '-'}</dd>
          <dt>{t('oldapp.debug.runLevel')}</dt>
          <dd className="mono">{s.task.runLevel ?? '-'}</dd>
          <dt>{t('oldapp.debug.isHelper')}</dt>
          <dd>{s.task.looksLikeHelper ? t('oldapp.debug.yes') : t('oldapp.debug.no')}</dd>
        </dl>
      )}
      <dl className="kv">
        <dt>{t('oldapp.debug.pids')}</dt>
        <dd className="mono">{s.runningPids.length > 0 ? s.runningPids.join(', ') : '-'}</dd>
      </dl>
      {s.lastRun && (
        <>
          <h4>{t('oldapp.debug.log')}</h4>
          <pre className="oldapp-log mono">{s.lastRun.log.join('\n')}</pre>
        </>
      )}
    </div>
  )
}

export function OldAppCard({ searchId }: { searchId?: string }): ReactNode {
  const { run } = useApp()
  const t = useT()
  const [status, setStatus] = useState<OldAppStatus | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  /** The removal was started from this card: keep showing its result after the old app is gone. */
  const [ranHere, setRanHere] = useState(false)

  useEffect(() => {
    let alive = true
    invoke('oldapp:get').then(
      (s) => alive && setStatus(s),
      (e: unknown) => alive && setLoadError(errorMessage(e))
    )
    return () => {
      alive = false
    }
  }, [])

  if (loadError) {
    return (
      <Level min="debug">
        <Notice tone="warn" title={t('oldapp.card.detectError')}>
          {loadError}
        </Notice>
      </Level>
    )
  }
  // The Settings card (it has a search id) stays while the old app is there: "Don't ask again" only silences the Dashboard.
  const inSettings = searchId !== undefined
  if (!status || !(status.show || (inSettings && status.found) || (ranHere && status.lastRun))) return null

  const app = status.entries[0]
  const running = status.runningPids.length > 0
  const remove = async (): Promise<void> => {
    const s = await run(t('oldapp.card.removeRun'), () => invoke('oldapp:remove'))
    if (s) {
      setStatus(s)
      setRanHere(true)
    }
  }
  const hide = async (kind: 'version' | 'never'): Promise<void> => {
    const s = await run(t('oldapp.card.hideRun'), () => invoke('oldapp:dismiss', kind))
    if (s) {
      setStatus(s)
      setRanHere(false)
    }
  }
  const checkAgain = async (): Promise<void> => {
    const s = await run(t('oldapp.card.checkRun'), () => invoke('oldapp:refresh'))
    if (s) setStatus(s)
  }

  return (
    <div className="oldapp-wrap">
      <Card
        title={t('oldapp.card.title')}
        icon={PackageX}
        searchId={searchId}
        actions={<AsyncButton variant="ghost" size="small" iconOnly icon={RefreshCw} aria-label={t('oldapp.card.checkAgain')} title={t('oldapp.card.checkAgain')} onRun={checkAgain} />}
      >
        <div className="stack">
          <p className="small">{t('oldapp.card.intro')}</p>
          {status.found && (
            <ul className="oldapp-found small">
              {app && <li>{t('oldapp.card.foundApp', { version: app.displayVersion || '?' })}</li>}
              {status.task && <li>{t('oldapp.card.foundTask', { task: status.task.name })}</li>}
            </ul>
          )}
          <p className="small">{t('oldapp.card.kept')}</p>
          {(status.registryError || status.taskError) && (
            <Notice tone="warn" title={t('oldapp.card.detectError')}>
              {[status.registryError, status.taskError].filter(Boolean).join(' ')}
            </Notice>
          )}
          {status.fileError && (
            <Notice tone="warn" title={t('oldapp.card.fileError', { error: status.fileError })}>
              <Button size="small" variant="danger" onClick={() => void run(t('oldapp.card.resetRun'), () => invoke('oldapp:resetBroken')).then((s) => s && setStatus(s))}>
                {t('oldapp.card.reset')}
              </Button>
            </Notice>
          )}
          {running && status.found && <Notice tone="warn">{t('oldapp.card.running')}</Notice>}
          {ranHere && status.lastRun && <Steps run={status.lastRun} />}
          {status.found && (
            <>
              {app && <p className="small muted">{t('oldapp.card.prompt')}</p>}
              <div className="row wrap oldapp-actions">
                <AsyncButton variant="primary" icon={PackageX} disabled={status.busy} onRun={remove}>
                  {t('oldapp.card.remove')}
                </AsyncButton>
                {!inSettings && (
                  <>
                    <AsyncButton variant="ghost" onRun={() => hide('version')}>
                      {t('oldapp.card.notNow')}
                    </AsyncButton>
                    <AsyncButton variant="ghost" onRun={() => hide('never')}>
                      {t('oldapp.card.never')}
                    </AsyncButton>
                  </>
                )}
              </div>
            </>
          )}
          <Level min="debug">
            <DebugDetails s={status} />
          </Level>
        </div>
      </Card>
    </div>
  )
}
