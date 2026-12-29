/**
 * Back up and restore Vizor's own data: the one card, shown in Settings (Basic) and on the Doctor page.
 * Basic: two buttons, the sound-files option with its size, and the preview before a restore.
 * Advanced: tick the areas (when backing up and when restoring). Debug: every data file with its size,
 * version and SHA-256, and why each left-out file is never backed up.
 */
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Archive, FileDown, FileUp, RotateCcw, Stethoscope } from 'lucide-react'
import { BACKUP_AREAS, areaTickedByDefault, type BackupApplyResult, type BackupArea, type BackupExportResult, type BackupInventory, type BackupPreview } from '../../../../shared/settings-backup'
import { errorMessage, invoke } from '../../api'
import { useI18n } from '../../i18n'
import { Level, useLevel } from '../../levels'
import { useApp } from '../../state'
import { AsyncButton, Badge, Button, Card, CheckRow, Modal, Notice } from '../../components/ui'
import { AutoBackupSection } from './AutoBackup' // autobackup
import { HelpLine } from '../../components/ds' // layout
import './backup.css'

function mb(bytes: number, fmt: { number: (n: number, o?: Intl.NumberFormatOptions) => string }): string {
  return fmt.number(bytes / 1048576, { maximumFractionDigits: bytes < 10 * 1048576 ? 1 : 0 })
}

function kb(bytes: number, fmt: { number: (n: number, o?: Intl.NumberFormatOptions) => string }): string {
  return fmt.number(Math.max(1, Math.round(bytes / 1024)))
}

export function BackupCard({ where, onRestored }: { where: 'settings' | 'doctor'; onRestored?: () => void }): ReactNode {
  const { run, info, go } = useApp()
  const { t, fmt } = useI18n()
  const lv = useLevel()
  const [inv, setInv] = useState<BackupInventory | null>(null)
  const [invError, setInvError] = useState<string | null>(null)
  const [areas, setAreas] = useState<BackupArea[]>(() => BACKUP_AREAS.filter(areaTickedByDefault))
  const [withSounds, setWithSounds] = useState<boolean | null>(null)
  const [saved, setSaved] = useState<BackupExportResult | null>(null)
  const [preview, setPreview] = useState<BackupPreview | null>(null)
  const [applied, setApplied] = useState<BackupApplyResult | null>(null)

  const load = useCallback(async () => {
    try {
      setInv(await invoke('backup:inventory'))
      setInvError(null)
    } catch (err) {
      setInvError(errorMessage(err))
    }
  }, [])
  useEffect(() => void load(), [load])

  const soundsOn = withSounds ?? inv?.soundFiles.defaultOn ?? false
  // In Basic the areas are the defaults; only Advanced shows the ticks.
  const chosen = lv.allows('advanced') ? areas : BACKUP_AREAS.filter(areaTickedByDefault)
  const toggle = (a: BackupArea, on: boolean): void => setAreas((cur) => (on ? BACKUP_AREAS.filter((x) => x === a || cur.includes(x)) : cur.filter((x) => x !== a)))

  const body = (
    <>
      <div className="stack">
        <div className="small muted"><HelpLine text={t('backup.ui.intro')} /></div> {/* layout: the text diet */}
        {invError && <Notice tone="danger" title={t('backup.ui.invError')}>{invError}</Notice>}

        <Level min="advanced">
          <fieldset className="backup-areas">
            <legend>{t('backup.ui.areasLegend')}</legend>
            {BACKUP_AREAS.map((a) => {
              const row = inv?.areas.find((x) => x.area === a)
              return (
                <CheckRow
                  key={a}
                  label={t(`backup.area.${a}`)}
                  desc={row && !row.present ? t('backup.ui.areaEmpty') : `${t(`backup.areaDesc.${a}`)}${row ? ` · ${t('backup.ui.kb', { kb: kb(row.bytes, fmt) })}` : ''}`}
                  checked={areas.includes(a)}
                  onChange={(v) => toggle(a, v)}
                />
              )
            })}
          </fieldset>
        </Level>

        {inv && inv.soundFiles.count > 0 && chosen.includes('sounds') && (
          <CheckRow
            label={t('backup.ui.soundFiles', { count: inv.soundFiles.count, mb: mb(inv.soundFiles.bytes, fmt) })}
            desc={inv.soundFiles.tooBig ? t('backup.ui.soundFilesTooBig') : inv.soundFiles.missing > 0 ? t('backup.ui.soundFilesMissing', { count: inv.soundFiles.missing }) : t('backup.ui.soundFilesDesc')}
            checked={soundsOn && !inv.soundFiles.tooBig}
            disabled={inv.soundFiles.tooBig}
            onChange={setWithSounds}
          />
        )}

        <div className="btn-row">
          <AsyncButton
            variant="primary"
            icon={FileDown}
            disabled={chosen.length === 0}
            onRun={async () => {
              setApplied(null)
              const r = await run(t('backup.ui.saveRun'), () => invoke('backup:export', { areas: chosen, includeSoundFiles: soundsOn && !(inv?.soundFiles.tooBig ?? false) }))
              if (r) setSaved(r)
            }}
          >
            {t('backup.ui.save')}
          </AsyncButton>
          <AsyncButton
            icon={FileUp}
            onRun={async () => {
              setSaved(null)
              setApplied(null)
              const p = await run(t('backup.ui.readRun'), () => invoke('backup:preview'))
              if (p) setPreview(p)
            }}
          >
            {t('backup.ui.restore')}
          </AsyncButton>
        </div>

        {saved && (
          <Notice tone={saved.leftOut.length > 0 ? 'warn' : 'ok'} title={t('backup.ui.saved')}>
            <span>{t('backup.ui.savedText', { path: saved.path, count: saved.files.length, kb: kb(saved.bytes, fmt) })}</span>
            {saved.soundFiles > 0 && <span> {t('backup.ui.savedSounds', { count: saved.soundFiles })}</span>}
            {saved.leftOut.length > 0 && (
              <ul className="backup-leftout">
                {saved.leftOut.map((l) => (
                  <li key={l.name}>
                    <strong>{t(l.kind === 'damaged' ? 'backup.ui.leftDamaged' : 'backup.ui.leftSecret', { name: l.name })}</strong> <span className="muted">{l.reason}</span>
                    {l.kind === 'damaged' && <div>{t('backup.ui.repairHint')}</div>}
                  </li>
                ))}
              </ul>
            )}
            {saved.leftOut.some((l) => l.kind === 'damaged') && where !== 'doctor' && (
              <div className="btn-row">
                <Button size="small" icon={Stethoscope} onClick={() => go('doctor')}>
                  {t('backup.ui.openDoctor')}
                </Button>
              </div>
            )}
          </Notice>
        )}

        {applied && (
          <Notice tone="ok" title={t('backup.ui.readyTitle')}>
            <span>{t('backup.ui.readyText', { path: applied.autoBackupPath })}</span>
            <div className="btn-row">
              <AsyncButton size="small" variant="primary" icon={RotateCcw} disabled={!applied.canRestart} onRun={() => run(t('backup.ui.restartRun'), () => invoke('backup:restart'))}>
                {t('backup.ui.restartNow')}
              </AsyncButton>
            </div>
            {!applied.canRestart && <p className="faint small">{t('common.disabledInSafeMode')}</p>}
          </Notice>
        )}

        {/* autobackup: the schedule and the list of automatic backups; "Restore this one" opens the same preview */}
        <AutoBackupSection
          where={where}
          onPreview={(p) => {
            setSaved(null)
            setApplied(null)
            setPreview(p)
          }}
        />

        <Level min="debug">
          <DebugFiles inv={inv} />
        </Level>
        {info.safeMode && <p className="faint small">{t('backup.ui.safeMode')}</p>}
      </div>

      {preview && (
        <RestoreDialog
          preview={preview}
          onClose={() => setPreview(null)}
          onApply={async (picked) => {
            const r = await run(t('backup.ui.applyRun'), () => invoke('backup:apply', preview.id, picked))
            setPreview(null)
            if (r) {
              setApplied(r)
              onRestored?.()
            }
          }}
        />
      )}
    </>
  )
  // Literal search anchors (tests/search.test.ts reads them from the source).
  return where === 'doctor' ? (
    <Card min="advanced" title={t('backup.ui.title')} icon={Archive} searchId="doctor.backup">
      {body}
    </Card>
  ) : (
    <Card title={t('backup.ui.title')} icon={Archive} searchId="settings.backup">
      {body}
    </Card>
  )
}

function RestoreDialog({ preview, onClose, onApply }: { preview: BackupPreview; onClose: () => void; onApply: (areas: BackupArea[]) => Promise<void> }): ReactNode {
  const { t, fmt } = useI18n()
  const lv = useLevel()
  const held = preview.areas.map((a) => a.area)
  const [picked, setPicked] = useState<BackupArea[]>(held)
  const chosen = lv.allows('advanced') ? picked : held
  const changes = preview.areas.filter((a) => chosen.includes(a.area)).flatMap((a) => a.files).filter((f) => f.change !== 'identical')
  const nothing = changes.length === 0 && !(chosen.includes('sounds') && preview.soundFiles.count > 0)
  return (
    <Modal
      title={t('backup.preview.title')}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>{t('backup.preview.cancel')}</Button>
          <AsyncButton variant="danger" disabled={nothing || chosen.length === 0} onRun={() => onApply(chosen)}>
            {t('backup.preview.apply')}
          </AsyncButton>
        </>
      }
    >
      <div className="stack backup-preview">
        <p className="small" style={{ margin: 0 }}>
          {t('backup.preview.made', {
            version: preview.appVersion,
            at: fmt.date(new Date(preview.createdAt), { year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' })
          })}
        </p>
        {preview.olderApp && <Notice tone="info">{t('backup.preview.older')}</Notice>}
        <ul className="backup-preview-areas" aria-label={t('backup.preview.areasLabel')}>
          {preview.areas.map((a) => {
            const on = chosen.includes(a.area)
            const replaced = a.files.filter((f) => f.change !== 'identical').length
            return (
              <li key={a.area} className={on ? '' : 'off'}>
                <div className="row between">
                  {lv.allows('advanced') ? (
                    <CheckRow label={t(`backup.area.${a.area}`)} checked={on} onChange={(v) => setPicked((cur) => (v ? held.filter((x) => x === a.area || cur.includes(x)) : cur.filter((x) => x !== a.area)))} />
                  ) : (
                    <strong>{t(`backup.area.${a.area}`)}</strong>
                  )}
                  <Badge tone={!on ? 'default' : replaced > 0 ? 'warn' : 'ok'}>{!on ? t('backup.preview.skipped') : replaced > 0 ? t('backup.preview.willReplace') : t('backup.preview.same')}</Badge>
                </div>
                {on && (
                  <ul className="backup-preview-files">
                    {a.files.map((f) => (
                      <li key={f.name}>
                        <span>{f.label}</span>
                        <span className="muted"> — {t(`backup.change.${f.change}`)}</span>
                        {f.after.length > 0 && <div className="small muted">{f.after.join(', ')}</div>}
                        <Level min="debug">
                          <div className="small mono faint">
                            {f.name} · v{f.version}
                            {f.version < f.currentVersion ? ` → v${f.currentVersion}` : ''} · {kb(f.bytes, fmt)} KB · {f.sha256.slice(0, 16)}
                          </div>
                        </Level>
                      </li>
                    ))}
                    {a.area === 'sounds' && preview.soundFiles.count > 0 && <li>{t('backup.preview.soundFiles', { count: preview.soundFiles.count, mb: mb(preview.soundFiles.bytes, fmt) })}</li>}
                  </ul>
                )}
              </li>
            )
          })}
        </ul>
        {preview.notInBackup.length > 0 && <p className="small muted" style={{ margin: 0 }}>{t('backup.preview.notInBackup', { areas: preview.notInBackup.map((a) => t(`backup.area.${a}`)).join(', ') })}</p>}
        <Notice tone="warn" title={t('backup.preview.howTitle')}>
          {t('backup.preview.how')}
        </Notice>
        {nothing && <Notice tone="info">{t('backup.preview.nothing')}</Notice>}
      </div>
    </Modal>
  )
}

function DebugFiles({ inv }: { inv: BackupInventory | null }): ReactNode {
  const { t, fmt } = useI18n()
  if (!inv) return null
  return (
    <details className="backup-debug">
      <summary>{t('backup.debug.title', { version: inv.appVersion })}</summary>
      <table className="backup-files">
        <thead>
          <tr>
            <th scope="col">{t('backup.debug.file')}</th>
            <th scope="col">{t('backup.debug.area')}</th>
            <th scope="col">{t('backup.debug.size')}</th>
            <th scope="col">{t('backup.debug.version')}</th>
            <th scope="col">SHA-256</th>
          </tr>
        </thead>
        <tbody>
          {inv.files.map((f) => (
            <tr key={f.name} className={f.excludedReason ? 'excluded' : ''}>
              <td className="mono">{f.name}</td>
              <td>
                {f.excludedReason ? t('backup.debug.never', { reason: f.excludedReason }) : f.areas.map((a) => t(`backup.area.${a}`)).join(', ')}
                {f.problem && <div className="backup-problem">{t('backup.debug.problem', { problem: f.problem })}</div>}
              </td>
              <td>{f.bytes === null ? t('backup.debug.absent') : `${kb(f.bytes, fmt)} KB`}</td>
              <td>{f.version ?? '—'}</td>
              <td className="mono" title={f.sha256 ?? undefined}>
                {f.sha256 ? f.sha256.slice(0, 12) : '—'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="small muted">{t('backup.debug.neverTitle')}</p>
      <ul className="small">
        {inv.neverIncluded.map((n) => (
          <li key={n.what}>
            <span className="mono">{n.what}</span> — {n.reason}
          </li>
        ))}
      </ul>
    </details>
  )
}
