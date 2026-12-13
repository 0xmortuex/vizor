import { Level, useLevel } from '../levels'
import { doctorFix, doctorVerdict } from '../../../shared/doctor-fixes'
import { requestSearchTab, useSearchTab } from '../search/tabs'
import { revealAnchor } from '../search/highlight'
import { SectionHeader, StatusChip } from '../components/ds'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { RefreshCw, ScrollText, Stethoscope } from 'lucide-react'
import { type CheckGroup, type CheckStatus, type DiagnosticsResult, type DoctorCheck, type DoctorReport } from '../../../shared/doctor'
import { errorMessage, invoke } from '../api'
import { useApp } from '../state'
import { useI18n, useT } from '../i18n'
import { AsyncButton, Badge, Button, Card, Notice, PageHead, Segmented, Spinner } from '../components/ui'
import { FpsDiagPanel } from '../components/FpsDiagPanel'
import { CoachExplain } from '../components/CoachExplain' // coach
import { doctorFindingSubject } from '../../../shared/coach-subjects' // coach
import { RestoreHistory } from '../components/RestoreHistory' // restore
import { HealthPanel } from '../components/HealthPanel' // health
import { takeDoctorTabRequest } from '../restore-nav' // restore
import { DependencyCard } from '../components/DependencyCard' // deps
import { DevWatchCard } from './DevWatch/DevWatchPanel' // devwatch
import { MicDocCard } from './micdoc/MicDocPanel' // micdoc
import { DriverCard } from './driver/DriverCard' // driver
import { HardwareCard } from './pivottools/HardwareCard' // pivottools
import { MsiModeCard } from './msimode/MsiModeCard' // msimode
import { BackupCard } from './backup/BackupCard' // backup
import { DriftCard } from './drift/DriftCard' // drift
import { DpcDocCard } from './dpcdoc/DpcDocCard' // dpcdoc
import './doctor.css'

const STATUS_TONE: Record<CheckStatus, 'ok' | 'warn' | 'danger'> = { pass: 'ok', warn: 'warn', fail: 'danger' }
const GROUP_ORDER: CheckGroup[] = ['helper', 'audio', 'bypass', 'overlay', 'data', 'system', 'game-ready'] // extras: 'game-ready'

function CheckRow({ check, onRecheck }: { check: DoctorCheck; onRecheck: () => Promise<void> }): ReactNode {
  const t = useT()
  const { go, run } = useApp()
  const lv = useLevel()
  const fix = doctorFix(check)
  // uxfix: begin (an information row is neutral and folded; the source citation is for Debug only)
  if (check.info) {
    return (
      <li className="doctor-row info" data-testid={`doctor-${check.id}`}>
        <div className="doctor-status">
          <Badge>{t('doctor.status.info')}</Badge>
        </div>
        <details style={{ minWidth: 0 }}>
          <summary>
            <strong>{check.title}</strong> <span className="small muted">{t('doctor.page.infoMore')}</span>
          </summary>
          <div className="doctor-text" style={{ marginTop: 3 }}>
            <span className="small">{check.detail}</span>
            {check.source && lv.allows('debug') && <span className="small faint">{t('doctor.page.source')} {check.source}</span>}
          </div>
        </details>
      </li>
    )
  }
  // uxfix: end
  return (
    <li className={`doctor-row ${check.status}`} data-testid={`doctor-${check.id}`}>
      <div className="doctor-status">
        <Badge tone={STATUS_TONE[check.status]}>{t(`doctor.status.${check.status}`)}</Badge>
      </div>
      <div className="doctor-text">
        <strong>{check.title}</strong>
        <span className="small">{check.detail}</span>
        {check.todo && (
          <span className="small doctor-todo">
            <em>{t('doctor.page.whatToDo')}</em> {check.todo}
          </span>
        )}
        {fix?.kind === 'open' && <Button size="small" onClick={() => void run(t(`doctor.fix.${fix.label}`), async () => {
          if (fix.anchor === 'doctor.backup') await lv.raiseTo('advanced')
          if (fix.toolsTab) requestSearchTab('tools', fix.toolsTab)
          go(fix.page)
          if (fix.anchor) await revealAnchor(fix.anchor, t('ui.search.anchorMissing', { title: check.title, page: t(`shell.nav.${fix.page}`) }))
        })}>{t(`doctor.fix.${fix.label}`)}</Button>}
        {/* uxfix: begin (Windows Security's page is opened, never changed; then the person checks again) */}
        {fix?.kind === 'core-isolation' && (
          <div className="btn-row">
            <AsyncButton size="small" onRun={() => run(t('doctor.page.coreIsolationRun'), () => invoke('acgate:openCoreIsolation'))}>{t(`doctor.fix.${fix.label}`)}</AsyncButton>
            <AsyncButton size="small" icon={RefreshCw} onRun={onRecheck}>{t('doctor.page.checkAgain')}</AsyncButton>
          </div>
        )}
        {check.source && lv.allows('debug') && <span className="small faint">{t('doctor.page.source')} {check.source}</span>}
        {/* uxfix: end */}
        {/* deps: offer to get what the failing row is about */}
        {check.status !== 'pass' && check.id === 'zapret-files' && <DependencyCard id="zapret" />}
        {check.status !== 'pass' && check.id === 'cable' && <DependencyCard id="vbcable" />}
      </div>
      {check.status !== 'pass' && (
        <div className="doctor-coach">
          <CoachExplain subject={doctorFindingSubject(check)} /> {/* coach */}
        </div>
      )}
    </li>
  )
}

export function DoctorPage(): ReactNode {
  const { run, info } = useApp()
  const { t, fmt } = useI18n()
  const [report, setReport] = useState<DoctorReport | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [diag, setDiag] = useState<DiagnosticsResult | null>(null)
  const busy = useRef(false)
  // restore: the History tab (restore points); Settings can ask for it
  const [initialView] = useState<'checks' | 'history'>(() => takeDoctorTabRequest() ?? 'checks')
  const [view, setView] = useSearchTab<'checks' | 'history'>('doctor', ['checks', 'history'], initialView)
  // restore: end

  const check = useCallback(async () => {
    if (busy.current) return
    busy.current = true
    try {
      setReport(await invoke('doctor:run'))
      setError(null)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      busy.current = false
    }
  }, [])

  useEffect(() => {
    void check()
  }, [check])

  const { allows } = useLevel()
  const groups = GROUP_ORDER.map((g) => ({ group: g, checks: report?.checks.filter((c) => c.group === g && (allows('advanced') || c.status !== 'pass')) ?? [] })).filter((g) => g.checks.length > 0)

  return (
    <div className="page">
      <PageHead
        title={t('shell.nav.doctor')}
        sub={t('doctor.page.sub')}
        actions={
          <AsyncButton icon={RefreshCw} onRun={check}>
            {t('doctor.page.checkAgain')}
          </AsyncButton>
        }
      />
      <Segmented<'checks' | 'history'>
        label={t('doctor.page.view')}
        value={view}
        onChange={setView}
        options={[
          { value: 'checks', label: t('doctor.page.checks') },
          { value: 'history', label: t('doctor.page.history') }
        ]}
      />
      {view === 'history' && <RestoreHistory />}
      <div className="stack" hidden={view !== 'checks'}>
        {error && (
          <Notice tone="danger" title={t('doctor.page.couldNotRun')}>
            {error}
          </Notice>
        )}
        {!report && !error && <Spinner label={t('doctor.page.running')} />}
        {report && (
          <Card searchId="p.devices.doctor.doctor.page.result" title={t('doctor.page.result')} icon={Stethoscope}>
            <SectionHeader title={t(`doctor.verdict.${doctorVerdict(report.counts)}`)} actions={<StatusChip tone={report.counts.fail ? 'danger' : report.counts.warn ? 'warn' : 'ok'}>{t('doctor.page.result')}</StatusChip>} />
            <div className="row doctor-summary">
              <Badge tone="ok">{t('doctor.page.passed', { count: report.counts.pass })}</Badge>
              <Badge tone="warn">{t('doctor.page.toLook', { count: report.counts.warn })}</Badge>
              <Badge tone="danger">{t('doctor.page.failed', { count: report.counts.fail })}</Badge>
              <span className="small muted">{t('doctor.page.checkedAt', { time: fmt.time(new Date(report.at), { hour: '2-digit', minute: '2-digit', second: '2-digit' }) })}</span>
            </div>
            {report.restoreStaged && (
              <Notice tone="warn" title={t('doctor.page.stagedTitle')}>
                <div className="row">
                  <span>{t('doctor.page.stagedText')}</span>
                  <Button size="small" onClick={() => void run(t('doctor.page.cancelRestoreRun'), () => invoke('doctor:backupCancel').then(check), t('doctor.page.restoreCancelled'))}>
                    {t('doctor.page.cancelIt')}
                  </Button>
                </div>
              </Notice>
            )}
          </Card>
        )}
        <DriftCard /> {/* drift: tweaks Windows undid, with Re-apply */}

        {groups.map(({ group, checks }) => (
          <Card key={group} title={t(`doctor.group.${group}`)}>
            <ul className="doctor-list" aria-label={t(`doctor.group.${group}`)}>
              {checks.map((c) => (
                <CheckRow key={c.id} check={c} onRecheck={check} />
              ))}
            </ul>
          </Card>
        ))}

        <DevWatchCard run={run} /> {/* devwatch: audio device disconnects and the USB power-saving fix */}
        <MicDocCard run={run} /> {/* micdoc: a mic Windows will not open for apps, and "Restart Windows audio" */}

        <div data-search-id="dpcdoc.stutter"><DpcDocCard focus="stutter" /></div> {/* dpcdoc: stutter driver finder */}

        <DriverCard /> {/* driver: graphics driver check */}
        <HardwareCard /> {/* pivottools: This PC, and which features work on it */}

        <Level min="advanced"><MsiModeCard /></Level> {/* msimode: MSI mode viewer and switcher */}

        <Level min="advanced"><HealthPanel /></Level> {/* health */}

        <Level min="debug"><FpsDiagPanel /></Level>

        <BackupCard where="doctor" onRestored={() => void check()} /> {/* backup: the one backup, shared with Settings */}

        <Card min="debug" title={t('doctor.diag.title')} icon={ScrollText} searchId="doctor.diag">
          <p className="small muted">{t('doctor.diag.intro')}</p>
          <div className="btn-row">
            <AsyncButton
              icon={ScrollText}
              onRun={async () => {
                const r = await run(t('doctor.diag.run'), () => invoke('doctor:diagnostics'))
                if (r) setDiag(r)
              }}
            >
              {t('doctor.diag.save')}
            </AsyncButton>
          </div>
          {diag && (
            <Notice tone="ok" title={t('doctor.diag.saved')}>
              {diag.masked.length > 0
                ? t('doctor.diag.savedMasked', { path: diag.path, lines: fmt.number(diag.lines), masked: diag.masked.join(', ') })
                : t('doctor.diag.savedClean', { path: diag.path, lines: fmt.number(diag.lines) })}
            </Notice>
          )}
        </Card>
        {info.safeMode && <p className="small muted">{t('doctor.page.safeMode')}</p>}
      </div>

    </div>
  )
}
