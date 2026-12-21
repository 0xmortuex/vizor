import { Level, useLevel } from '../levels'
import { checksToFix, doctorFix, doctorVerdict } from '../../../shared/doctor-fixes'
import { requestSearchTab } from '../search/tabs'
import { revealAnchor } from '../search/highlight'
import { Page, PageHeader, PageHero, ReadyRing, Section, SubNavViews, type HeroTone, type SubView } from '../components/ds' // phealth; planc step 5: ReadyRing, Section
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Activity, Archive, Bug, Cpu, Headphones, History, Lock, Mouse, RefreshCw, ScrollText, ShieldAlert, ShieldCheck, Stethoscope, TriangleAlert } from 'lucide-react' // phealth: group icons
import { type CheckGroup, type CheckStatus, type DiagnosticsResult, type DoctorCheck, type DoctorReport } from '../../../shared/doctor'
import { errorMessage, invoke, on } from '../api'
import { useApp } from '../state'
import { useI18n, useT } from '../i18n'
import { AsyncButton, Badge, Button, Card, Notice } from '../components/ui'
import { FpsDiagPanel } from '../components/FpsDiagPanel'
import { CoachExplain } from '../components/CoachExplain' // coach
import { doctorFindingSubject } from '../../../shared/coach-subjects' // coach
import { RestoreHistory } from '../components/RestoreHistory' // restore
import { CheckupHistory } from './doctor/CheckupHistory' // planc: past scans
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
import { MouseCheckView } from './mousecheck/MouseCheckView' // mousecheck
import { CrashesView } from './doctor/CrashesView' // crash
import './doctor.css'

const STATUS_TONE: Record<CheckStatus, 'ok' | 'warn' | 'danger'> = { pass: 'ok', warn: 'warn', fail: 'danger' }
const GROUP_ORDER: CheckGroup[] = ['helper', 'audio', 'bypass', 'overlay', 'data', 'system', 'game-ready'] // extras: 'game-ready'

function CheckRow({ check, onRecheck }: { check: DoctorCheck; onRecheck: () => Promise<void> }): ReactNode {
  const t = useT()
  const { go, run } = useApp()
  const lv = useLevel()
  const fix = doctorFix(check)
  // uxfix: begin (an information row is neutral and folded; the source citation is for Debug only)
  if (check.info && check.shown) {
    return (
      <li className="doctor-row info" data-testid={`doctor-${check.id}`}>
        <div className="doctor-status">
          <Badge>{t('doctor.status.info')}</Badge>
        </div>
        <div className="doctor-text">
          <strong>{check.title}</strong>
          <span className="small">{check.detail}</span>
        </div>
      </li>
    )
  }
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
  if (check.status === 'pass') {
    // planc step 5: a passed check, in the Advanced fold
    return (
      <li className="doctor-row pass" data-testid={`doctor-${check.id}`}>
        <div className="doctor-status">
          <Badge tone={STATUS_TONE.pass}>{t('doctor.status.pass')}</Badge>
        </div>
        <div className="doctor-text">
          <strong>{check.title}</strong>
          <span className="small">{check.detail}</span>
          {check.source && lv.allows('debug') && <span className="small faint">{t('doctor.page.source')} {check.source}</span>}
        </div>
      </li>
    )
  }
  // planc step 5: a finding: dot, group, title, detail, "What to do", the fix on the right
  return (
    <li className={`doctor-row doctor-find ${check.status}`} data-testid={`doctor-${check.id}`}>
      <span className="doctor-dot" role="img" aria-label={t(`doctor.status.${check.status}`)} />
      <div className="doctor-text">
        {check.id !== check.group && <span className="small faint">{t(`doctor.group.${check.group}`)}</span>} {/* a check that is its whole group (the helper) would name it twice */}
        <strong>{check.title}</strong>
        <span className="small">{check.detail}</span>
        {check.todo && (
          <span className="small doctor-todo">
            <em>{t('doctor.page.whatToDo')}</em> {check.todo}
          </span>
        )}
        {check.source && lv.allows('debug') && <span className="small faint">{t('doctor.page.source')} {check.source}</span>}
        {/* deps: offer to get what the failing row is about */}
        {fix?.kind === 'dependency' && <DependencyCard id={fix.dep} />}
        <div className="doctor-coach">
          <CoachExplain subject={doctorFindingSubject(check)} /> {/* coach */}
        </div>
      </div>
      <div className="doctor-acts">
        {fix?.kind === 'open' && <Button size="small" variant="primary" onClick={() => void run(t(`doctor.fix.${fix.label}`), async () => {
          if (fix.level) await lv.raiseTo(fix.level)
          if (fix.toolsTab) requestSearchTab('tools', fix.toolsTab)
          go(fix.page)
          if (fix.anchor) await revealAnchor(fix.anchor, t('ui.search.anchorMissing', { title: check.title, page: t(`shell.nav.${fix.page}`) }))
        })}>{t(`doctor.fix.${fix.label}`)}</Button>}
        {/* uxfix: Windows Security's page is opened, never changed; then the person checks again */}
        {fix?.kind === 'core-isolation' && (
          <>
            <AsyncButton size="small" variant="primary" onRun={() => run(t('doctor.page.coreIsolationRun'), () => invoke('acgate:openCoreIsolation'))}>{t(`doctor.fix.${fix.label}`)}</AsyncButton>
            <AsyncButton size="small" icon={RefreshCw} onRun={onRecheck}>{t('doctor.page.checkAgain')}</AsyncButton>
          </>
        )}
        {/* guard: Windows Security's page is opened, never changed; Windows asks for any change itself */}
        {fix?.kind === 'windows-security' && (
          <>
            <AsyncButton size="small" variant="primary" onRun={() => run(t(`doctor.fix.${fix.label}`), () => invoke('guard:open', fix.page))}>{t(`doctor.fix.${fix.label}`)}</AsyncButton>
            <AsyncButton size="small" icon={RefreshCw} onRun={onRecheck}>{t('doctor.page.checkAgain')}</AsyncButton>
          </>
        )}
        {/* mouseaccel: Vizor turns it off itself (journal first), then the checks run again */}
        {fix?.kind === 'mouse-accel' && (
          <AsyncButton size="small" variant="primary" onRun={() => run(t('mousecheck.accel.run'), async () => {
            await invoke('mousecheck:accelOff')
            await onRecheck()
          })}>{t(`doctor.fix.${fix.label}`)}</AsyncButton>
        )}
        {fix?.kind === 'outside' && (
          <>
            <Button size="small" icon={Lock} disabled aria-describedby={`doctor-why-${check.id}`}>{t('layout.doc.noFix')}</Button>
            <span id={`doctor-why-${check.id}`} className="small faint doctor-why">{t('layout.doc.noFixWhy')}</span>
          </>
        )}
      </div>
    </li>
  )
}

/** planc: of two reports, the later scan (ISO times compare as text); null only when both are. */
function newer(a: DoctorReport | null, b: DoctorReport | null): DoctorReport | null {
  if (!a) return b
  if (!b) return a
  return b.at >= a.at ? b : a
}

export function DoctorPage(): ReactNode {
  const { run, info } = useApp()
  const { t, fmt } = useI18n()
  const [report, setReport] = useState<DoctorReport | null>(null)
  const [loaded, setLoaded] = useState(false) // planc: the newest saved scan was read (report stays null when there is none)
  const [error, setError] = useState<string | null>(null)
  const [diag, setDiag] = useState<DiagnosticsResult | null>(null)
  const busy = useRef(false)
  // restore: the History tab (restore points); Settings can ask for it
  const [initialView] = useState<'checks' | 'history'>(() => takeDoctorTabRequest() ?? 'checks') // phealth: the sub-navigation keeps the group
  // restore: end

  const check = useCallback(async () => {
    if (busy.current) return
    busy.current = true
    try {
      const r = await invoke('doctor:run')
      setReport((cur) => newer(cur, r)) // planc: a scan that finished meanwhile elsewhere is not overwritten
      setError(null)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      busy.current = false
    }
  }, [])

  // planc: opening the page shows the newest saved scan and runs nothing; a scan finished anywhere (this page's
  // Check again, the Audio guide, a diagnostics report) is saved by main and announced with doctor:last
  useEffect(() => {
    let alive = true
    const load = (): void => {
      invoke('doctor:report', null).then(
        (r) => {
          if (!alive) return
          setReport((cur) => newer(cur, r))
          setError(null)
          setLoaded(true)
        },
        (e: unknown) => {
          if (!alive) return
          setError(errorMessage(e))
          setLoaded(true)
        }
      )
    }
    load()
    const off = on('doctor:last', load)
    return () => {
      alive = false
      off()
    }
  }, [])

  const { allows } = useLevel()
  // planc step 5: findings in one list (failed first); passed and information rows in a fold at Advanced, by group
  const findings = checksToFix(report?.checks.filter((c) => !c.info) ?? [])
  const shown = report?.checks.filter((c) => c.info && c.shown) ?? []
  const passed = GROUP_ORDER.map((g) => ({ group: g, checks: report?.checks.filter((c) => c.group === g && (c.status === 'pass' || c.info) && !c.shown) ?? [] })).filter((g) => g.checks.length > 0)
  const passedCount = passed.reduce((n, g) => n + g.checks.length, 0)

  // phealth: begin (hero = the overall result; the many cards in groups behind a sub-navigation)
  const tone: HeroTone = error ? 'danger' : !report ? 'accent' : report.counts.fail ? 'danger' : report.counts.warn ? 'warn' : 'ok'
  const heroIcon = tone === 'ok' ? ShieldCheck : tone === 'accent' ? Stethoscope : tone === 'warn' ? TriangleAlert : ShieldAlert
  const views: SubView[] = [
    {
      id: 'checks',
      label: t('phealth.doc.view.checks'),
      sub: t('phealth.doc.view.checksSub'),
      icon: Stethoscope,
      content: (
        <div className="lyt-stack">
          <DriftCard /> {/* drift: tweaks Windows undid, with Re-apply */}
          {findings.length > 0 && (
            <Section title={t('layout.doc.toFix', { count: findings.length })}>
              <Card>
                <ul className="doctor-list doctor-finds">
                  {findings.map((c) => (
                    <CheckRow key={c.id} check={c} onRecheck={check} />
                  ))}
                </ul>
              </Card>
            </Section>
          )}
          {report && findings.length === 0 && (
            <Card>
              <p className="muted" style={{ margin: 0 }}>
                {t('phealth.doc.allGood')}
              </p>
            </Card>
          )}
          {shown.length > 0 && (
            <Card>
              <ul className="doctor-list">
                {shown.map((c) => (
                  <CheckRow key={c.id} check={c} onRecheck={check} />
                ))}
              </ul>
            </Card>
          )}
          {allows('advanced') && passedCount > 0 && (
            <details className="doctor-passed">
              <summary>{t('layout.doc.passed', { count: passedCount })}</summary>
              {passed.map(({ group, checks }) => (
                <div key={group} className="doctor-passed-group">
                  <h3>{t(`doctor.group.${group}`)}</h3>
                  <ul className="doctor-list" aria-label={t(`doctor.group.${group}`)}>
                    {checks.map((c) => (
                      <CheckRow key={c.id} check={c} onRecheck={check} />
                    ))}
                  </ul>
                </div>
              ))}
            </details>
          )}
        </div>
      )
    },
    {
      id: 'audio',
      label: t('phealth.doc.view.audio'),
      sub: t('phealth.doc.view.audioSub'),
      icon: Headphones,
      content: (
        <div className="lyt-stack">
          <DevWatchCard run={run} /> {/* devwatch: audio device disconnects and the USB power-saving fix */}
          <MicDocCard run={run} /> {/* micdoc: a mic Windows will not open for apps, and "Restart Windows audio" */}
        </div>
      )
    },
    {
      id: 'stutter',
      label: t('phealth.doc.view.stutter'),
      sub: t('phealth.doc.view.stutterSub'),
      icon: Activity,
      content: (
        <div className="lyt-stack">
          <div data-search-id="dpcdoc.stutter"><DpcDocCard focus="stutter" /></div> {/* dpcdoc: stutter driver finder */}
          <DriverCard /> {/* driver: graphics driver check */}
          <Level min="advanced"><MsiModeCard /></Level> {/* msimode: MSI mode viewer and switcher */}
        </div>
      )
    },
    { id: 'mouse', label: t('mousecheck.view.label'), sub: t('mousecheck.view.sub'), icon: Mouse, content: <MouseCheckView onSaved={() => void check()} /> }, // mousecheck: a kept test rescans, so the mouse row is current
    { id: 'crashes', label: t('sessions.crash.view.label'), sub: t('sessions.crash.view.sub'), icon: Bug, content: <CrashesView /> }, // crash
    {
      id: 'pc',
      label: t('phealth.doc.view.pc'),
      sub: t('phealth.doc.view.pcSub'),
      icon: Cpu,
      content: (
        <div className="lyt-stack">
          <HardwareCard /> {/* pivottools: This PC, and which features work on it */}
          <Level min="advanced"><HealthPanel /></Level> {/* health */}
          <Level min="debug"><FpsDiagPanel /></Level>
          <Card min="advanced" title={t('doctor.diag.title')} icon={ScrollText} searchId="doctor.diag">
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
        </div>
      )
    },
    {
      id: 'backup',
      label: t('phealth.doc.view.backup'),
      sub: t('phealth.doc.view.backupSub'),
      icon: Archive,
      min: 'advanced',
      content: <BackupCard where="doctor" onRestored={() => void check()} /> // backup: the one backup, shared with Settings
    },
    { id: 'history', label: t('phealth.doc.view.history'), sub: t('phealth.doc.view.historySub'), icon: History, content: (
        <div className="lyt-stack">
          <CheckupHistory /> {/* planc: every finished scan */}
          <RestoreHistory />
        </div>
      ) } // restore
  ]

  return (
    <Page>
      <PageHeader title={t('shell.nav.doctor')} description={t('phealth.doc.sub')} />
      <PageHero
        label={t('phealth.doc.heroLabel')}
        tone={tone}
        icon={report ? undefined : heroIcon}
        visual={report ? <ReadyRing passed={report.counts.pass} total={report.counts.pass + report.counts.warn + report.counts.fail} label={t('layout.ring.label', { passed: report.counts.pass, total: report.counts.pass + report.counts.warn + report.counts.fail })} /> : undefined} // planc step 5: the ring Home shows
        eyebrow={t('phealth.doc.eyebrow')}
        searchId="p.devices.doctor.doctor.page.result"
        title={error ? t('doctor.page.couldNotRun') : report ? t(`doctor.verdict.${doctorVerdict(report.counts)}`) : loaded ? t('layout.live.doctorNever') : t('doctor.page.running')}
        actions={
          <AsyncButton icon={RefreshCw} variant="primary" onRun={check}>
            {t(report ? 'doctor.page.checkAgain' : 'doctor.page.checkFirst')}
          </AsyncButton>
        }
      >
        {error && <p className="doctor-hero-line">{error}</p>}
        {report && (
          <div className="row doctor-summary">
            <Badge tone="ok">{t('doctor.page.passed', { count: report.counts.pass })}</Badge>
            <Badge tone="warn">{t('doctor.page.toLook', { count: report.counts.warn })}</Badge>
            <Badge tone="danger">{t('doctor.page.failed', { count: report.counts.fail })}</Badge>
            <span className="small muted">{t('doctor.page.checkedAt', { time: fmt.date(new Date(report.at), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) })}</span>
          </div>
        )}
        {info.safeMode && <p className="small muted doctor-hero-line">{t('doctor.page.safeMode')}</p>}
      </PageHero>
      {report?.restoreStaged && (
        <Notice tone="warn" title={t('doctor.page.stagedTitle')}>
          <div className="row">
            <span>{t('doctor.page.stagedText')}</span>
            <Button size="small" onClick={() => void run(t('doctor.page.cancelRestoreRun'), () => invoke('doctor:backupCancel').then(check), t('doctor.page.restoreCancelled'))}>
              {t('doctor.page.cancelIt')}
            </Button>
          </div>
        </Notice>
      )}
      <SubNavViews page="doctor" label={t('phealth.doc.nav')} views={views} initial={initialView} />
    </Page>
  )
  // phealth: end
}
