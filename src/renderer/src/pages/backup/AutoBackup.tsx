/**
 * Automatic backups, inside the Back up and restore card.
 * Basic: how often, how many to keep, when the last one was made, a failure or a damaged file, and the
 * list of automatic backups with "Restore this one" (the card's own preview and restore).
 * Advanced: play history and sound files in or out, and another folder (e.g. OneDrive). Debug: the
 * schedule's state, the folders and the file names.
 */
import { useCallback, useEffect, useId, useState, type ReactNode } from 'react'
import { FolderOpen, RefreshCw, RotateCcw, Stethoscope } from 'lucide-react'
import { AUTO_BACKUP_FREQUENCIES, AUTO_KEEP_MAX, AUTO_KEEP_MIN, type AutoBackupDecision, type AutoBackupSettingsPatch, type AutoBackupState } from '../../../../shared/auto-backup'
import type { BackupPreview } from '../../../../shared/settings-backup'
import { errorMessage, invoke } from '../../api'
import { useI18n } from '../../i18n'
import { Level } from '../../levels'
import { useApp } from '../../state'
import { AsyncButton, Badge, Button, CheckRow, Notice, Segmented } from '../../components/ui'

export function AutoBackupSection({ where, onPreview }: { where: 'settings' | 'doctor'; onPreview: (p: BackupPreview) => void }): ReactNode {
  const { run, go } = useApp()
  const { t, fmt } = useI18n()
  const keepId = useId()
  const [s, setS] = useState<AutoBackupState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [keep, setKeep] = useState<string>('')

  const load = useCallback(async () => {
    try {
      const next = await invoke('autobackup:get')
      setS(next)
      setKeep(String(next.settings.keep))
      setError(null)
    } catch (err) {
      setError(errorMessage(err))
    }
  }, [])
  useEffect(() => void load(), [load])

  const apply = (next: AutoBackupState | null | undefined): void => {
    if (!next) return
    setS(next)
    setKeep(String(next.settings.keep))
  }
  const set = async (patch: AutoBackupSettingsPatch): Promise<void> => apply(await run(t('autobackup.ui.saveRun'), () => invoke('autobackup:set', patch)))
  const when = (iso: string): string => fmt.date(new Date(iso), { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
  const kb = (bytes: number): string => fmt.number(Math.max(1, Math.round(bytes / 1024)))

  const commitKeep = (): void => {
    if (!s) return
    const n = Number(keep)
    if (!Number.isInteger(n) || n < AUTO_KEEP_MIN || n > AUTO_KEEP_MAX) {
      setKeep(String(s.settings.keep))
      setError(t('autobackup.ui.keepRange', { min: AUTO_KEEP_MIN, max: AUTO_KEEP_MAX }))
      return
    }
    setError(null)
    if (n !== s.settings.keep) void set({ keep: n })
  }

  const decisionText = (d: AutoBackupDecision): string => {
    if (d.kind === 'notDue') return t('autobackup.dec.notDue', { at: when(d.dueAt) })
    if (d.kind === 'waitGame') return t('autobackup.dec.waitGame', { at: when(d.dueAt) })
    if (d.kind === 'retryLater') return t('autobackup.dec.retryLater', { at: when(d.at) })
    if (d.kind === 'run') return t('autobackup.dec.run', { at: when(d.dueAt) })
    return t(`autobackup.dec.${d.kind}`)
  }

  return (
    // Literal search anchor (tests read it from the source). Only one page shows the card at a time.
    <section className="autobackup stack" aria-labelledby={`${keepId}-title`} data-search-id="settings.autobackup">
      <h3 id={`${keepId}-title`} className="autobackup-title">
        {t('autobackup.ui.title')}
      </h3>
      {error && <Notice tone="danger">{error}</Notice>}
      {s?.loadError && (
        <Notice tone="danger" title={t('autobackup.ui.loadError', { error: s.loadError })}>
          <div className="btn-row">
            <AsyncButton size="small" onRun={async () => apply(await run(t('autobackup.ui.resetRun'), () => invoke('autobackup:resetBroken')))}>
              {t('autobackup.ui.reset')}
            </AsyncButton>
          </div>
        </Notice>
      )}
      {s && (
        <>
          <div className="autobackup-controls">
            <div className="field">
              <span className="label" id={`${keepId}-freq`}>
                {t('autobackup.ui.freqLabel')}
              </span>
              <Segmented
                label={t('autobackup.ui.freqLabel')}
                value={s.settings.frequency}
                options={AUTO_BACKUP_FREQUENCIES.map((f) => ({ value: f, label: t(`autobackup.freq.${f}`) }))}
                onChange={(frequency) => void set({ frequency })}
              />
            </div>
            <div className="field">
              <label htmlFor={keepId}>{t('autobackup.ui.keepLabel')}</label>
              <input
                id={keepId}
                className="input autobackup-keep"
                type="number"
                min={AUTO_KEEP_MIN}
                max={AUTO_KEEP_MAX}
                value={keep}
                disabled={s.settings.frequency === 'off'}
                aria-describedby={`${keepId}-hint`}
                onChange={(e) => setKeep(e.target.value)}
                onBlur={commitKeep}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commitKeep()
                }}
              />
            </div>
          </div>
          <p id={`${keepId}-hint`} className="small faint" style={{ margin: 0 }}>
            {t('autobackup.ui.keepHint')}
          </p>

          <p className="small" style={{ margin: 0 }}>
            {s.lastSuccess ? t('autobackup.ui.last', { at: when(s.lastSuccess.at), count: s.files.length }) : s.settings.frequency === 'off' ? t('autobackup.ui.offNote') : t('autobackup.ui.none')}
          </p>
          {s.settings.frequency !== 'off' && s.lastSuccess && s.nextDueAt && s.decision.kind === 'notDue' && (
            <p className="small muted" style={{ margin: 0 }}>
              {t('autobackup.ui.next', { at: when(s.nextDueAt) })}
            </p>
          )}
          {s.decision.kind === 'waitGame' && <Notice tone="info">{t('autobackup.ui.waitGame')}</Notice>}

          {s.lastFailure && (
            <Notice tone="danger" title={t('autobackup.ui.failedTitle')}>
              <span>{t('autobackup.ui.failedText', { at: when(s.lastFailure.at), reason: s.lastFailure.reason })}</span>
              <div className="btn-row">
                <AsyncButton size="small" icon={RefreshCw} onRun={async () => apply(await run(t('autobackup.ui.runRun'), () => invoke('autobackup:runNow')))}>
                  {t('autobackup.ui.runNow')}
                </AsyncButton>
              </div>
            </Notice>
          )}
          {!s.lastFailure && s.lastDamaged.length > 0 && (
            <Notice tone="warn" title={t('autobackup.ui.damagedTitle')}>
              <span>{t('autobackup.ui.damagedText')}</span>
              <ul className="backup-leftout">
                {s.lastDamaged.map((d) => (
                  <li key={d.name}>
                    <strong>{d.name}</strong> <span className="muted">{d.reason}</span>
                  </li>
                ))}
              </ul>
              {where !== 'doctor' && (
                <div className="btn-row">
                  <Button size="small" icon={Stethoscope} onClick={() => go('doctor')}>
                    {t('backup.ui.openDoctor')}
                  </Button>
                </div>
              )}
            </Notice>
          )}

          <Level min="advanced">
            <CheckRow label={t('autobackup.ui.includeHistory')} desc={t('autobackup.ui.includeHistoryDesc')} checked={s.settings.includeHistory} onChange={(v) => void set({ includeHistory: v })} />
            <CheckRow label={t('autobackup.ui.includeSounds')} desc={t('autobackup.ui.includeSoundsDesc')} checked={s.settings.includeSoundFiles} onChange={(v) => void set({ includeSoundFiles: v })} />
            <div className="field">
              <span className="label">{t('autobackup.ui.folderLabel')}</span>
              <span className="mono small autobackup-folder">{s.settings.folder ?? `${s.folder} (${t('autobackup.ui.folderDefault')})`}</span>
              <span className="hint">{t('autobackup.ui.folderHint')}</span>
            </div>
            <div className="btn-row">
              <AsyncButton size="small" icon={FolderOpen} onRun={async () => apply(await run(t('autobackup.ui.pickRun'), () => invoke('autobackup:pickFolder')))}>
                {t('autobackup.ui.pickFolder')}
              </AsyncButton>
              {s.settings.folder !== null && (
                <AsyncButton size="small" onRun={async () => apply(await run(t('autobackup.ui.useDefault'), () => invoke('autobackup:useDefaultFolder')))}>
                  {t('autobackup.ui.useDefault')}
                </AsyncButton>
              )}
              <AsyncButton size="small" icon={RefreshCw} onRun={async () => apply(await run(t('autobackup.ui.runRun'), () => invoke('autobackup:runNow')))}>
                {t('autobackup.ui.runNow')}
              </AsyncButton>
            </div>
          </Level>

          <details className="autobackup-list">
            <summary>{t('autobackup.ui.listTitle', { count: s.files.length })}</summary>
            {s.listError && <Notice tone="danger">{t('autobackup.ui.listError', { error: s.listError })}</Notice>}
            {s.files.length === 0 && !s.listError && <p className="small muted">{t('autobackup.ui.listEmpty')}</p>}
            <ul>
              {s.files.map((f) => (
                <li key={f.file} className="row between">
                  <div>
                    <div>{when(f.at)}</div>
                    <div className="small muted">
                      {t('autobackup.ui.size', { kb: kb(f.bytes) })} ·{' '}
                      {f.damaged === null ? t('autobackup.ui.unknownRun') : f.damaged.length > 0 ? <Badge tone="warn">{t('autobackup.ui.leftOut', { files: f.damaged.map((d) => d.name).join(', ') })}</Badge> : t('autobackup.ui.complete')}
                    </div>
                    <Level min="debug">
                      <div className="small mono faint">{f.file}</div>
                    </Level>
                  </div>
                  <AsyncButton
                    size="small"
                    icon={RotateCcw}
                    aria-label={t('autobackup.ui.restoreAria', { at: when(f.at) })}
                    onRun={async () => {
                      const p = await run(t('autobackup.ui.readRun'), () => invoke('autobackup:preview', f.file))
                      if (p) onPreview(p)
                    }}
                  >
                    {t('autobackup.ui.restoreThis')}
                  </AsyncButton>
                </li>
              ))}
            </ul>
          </details>

          <Level min="debug">
            <details className="backup-debug" open>
              <summary>{t('autobackup.ui.debugTitle')}</summary>
              <ul className="small mono">
                <li>{t('autobackup.ui.debugDecision', { state: decisionText(s.decision) })}</li>
                <li>{t('autobackup.ui.debugFolder', { folder: s.folder })}</li>
                <li>{t('autobackup.ui.debugDefault', { folder: s.defaultFolder })}</li>
                <li>{t('autobackup.ui.debugGame', { yes: s.gameRunning ? t('autobackup.ui.yes') : t('autobackup.ui.no') })}</li>
                <li>{t('autobackup.ui.debugLast', { value: s.lastSuccess ? `${s.lastSuccess.at} ${s.lastSuccess.file} (${s.lastSuccess.bytes} B)` : t('autobackup.ui.dash') })}</li>
                <li>{t('autobackup.ui.debugFail', { value: s.lastFailure ? `${s.lastFailure.at} ${s.lastFailure.reason}` : t('autobackup.ui.dash') })}</li>
                {s.files.map((f) => (
                  <li key={f.file}>
                    {f.file} · {f.bytes} B
                  </li>
                ))}
              </ul>
            </details>
          </Level>
        </>
      )}
    </section>
  )
}
