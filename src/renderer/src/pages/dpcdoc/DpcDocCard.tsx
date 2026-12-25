/**
 * dpcdoc: the stutter driver finder (Doctor, focus "stutter") and the crackle doctor (Audio › App volumes, focus
 * "audio"). One engine and one test at a time: a test started on one page shows on the other too, with that
 * page's wording.
 * Basic: start, a countdown with "keep playing", then the drivers to blame in plain words with the fixes.
 * Advanced: the length choice and every driver ranked in a table. Debug: the raw numbers.
 */
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Activity, AudioWaveform, Play, Square, Trash2 } from 'lucide-react'
import {
  culprits,
  recordingProgress,
  secondsLeft,
  type DpcDocSnapshot,
  type DpcFocus,
  type DpcModuleReport,
  type DpcReport,
  type DpcSeconds
} from '../../../../shared/dpcdoc'
import { culpritSentence, durationText, fixTexts, moduleName, riskText } from './dpcdoc-text'
import { errorMessage, invoke } from '../../api'
import { AsyncButton, Button, Card, Notice, Segmented, Spinner } from '../../components/ui'
import { HelpLine, SectionHeader, StatusChip } from '../../components/ds' // phealth: HelpLine
import { ReportProblem } from '../../components/ReportProblem'
import { Level, useLevel } from '../../levels'
import { useI18n } from '../../i18n'
import { useApp } from '../../state'
import './dpcdoc.css'

function Culprit({ m, focus }: { m: DpcModuleReport; focus: DpcFocus }): ReactNode {
  const i = useI18n()
  const often = Math.round(m.over500PerMin)
  return (
    <div className="dpcdoc-culprit">
      <p className="dpcdoc-sentence">{culpritSentence(i, m, focus)}</p>
      {often >= 1 && <p className="small muted">{i.t('dpcdoc.res.often', { n: i.fmt.number(often) })}</p>}
      <p className="small dpcdoc-fixes-title">{i.t('dpcdoc.res.fixes')}</p>
      <ul className="dpcdoc-fixes small">
        {fixTexts(i, m).map((f) => (
          <li key={f}>{f}</li>
        ))}
      </ul>
    </div>
  )
}

function DriverTable({ report }: { report: DpcReport }): ReactNode {
  const i = useI18n()
  const { t, fmt } = i
  return (
    <div className="dpcdoc-scroll">
      <table className="table dpcdoc-table" aria-label={t('dpcdoc.tbl.title')}>
        <thead>
          <tr>
            <th scope="col">{t('dpcdoc.tbl.driver')}</th>
            <th scope="col">{t('dpcdoc.tbl.category')}</th>
            <th scope="col">{t('dpcdoc.tbl.maxDpc')}</th>
            <th scope="col">{t('dpcdoc.tbl.maxIsr')}</th>
            <th scope="col">{t('dpcdoc.tbl.avg')}</th>
            <th scope="col">{t('dpcdoc.tbl.count')}</th>
            <th scope="col">{t('dpcdoc.tbl.share')}</th>
            <th scope="col">{t('dpcdoc.tbl.risk')}</th>
          </tr>
        </thead>
        <tbody>
          {report.modules.map((m) => {
            const count = m.dpc.count + m.isr.count
            const risk = riskText(i, m)
            return (
              <tr key={m.file}>
                <td className="mono">
                  {moduleName(i, m)}
                  {m.vendor && <span className="small muted"> · {m.vendor}</span>}
                </td>
                <td>{t(`dpcdoc.cat.${m.category}`)}</td>
                <td>{m.dpc.count > 0 ? durationText(i, m.dpc.maxUs) : '—'}</td>
                <td>{m.isr.count > 0 ? durationText(i, m.isr.maxUs) : '—'}</td>
                <td>{durationText(i, count > 0 ? m.totalUs / count : 0)}</td>
                <td>{fmt.number(count)}</td>
                <td>{fmt.percent(m.sharePct, m.sharePct < 10 ? 1 : 0)}</td>
                <td>
                  <StatusChip tone={risk.tone}>{risk.text}</StatusChip>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function RawNumbers({ report }: { report: DpcReport }): ReactNode {
  const { t, fmt } = useI18n()
  const n = (v: number): string => String(Math.round(v))
  const line = (s: DpcModuleReport['dpc']): string => `${s.count}/${n(s.totalUs)}/${n(s.maxUs)}/${s.over500}/${s.over1000}/${s.over2000}`
  return (
    <div className="dpcdoc-raw">
      <SectionHeader title={t('dpcdoc.dbg.title')} />
      <p className="small muted">
        {t('dpcdoc.dbg.summary', {
          seconds: fmt.number(report.seconds, { maximumFractionDigits: 1 }),
          cpus: fmt.number(report.cpus),
          clock: report.clock,
          events: fmt.number(report.events),
          dpcIsr: fmt.number(report.dpcIsrEvents),
          skipped: fmt.number(report.skipped),
          images: fmt.number(report.images),
          lostEvents: fmt.number(report.eventsLost),
          lostBuffers: fmt.number(report.buffersLost)
        })}
      </p>
      <p className="small faint">{t('dpcdoc.dbg.cols')}</p>
      <pre className="mono small dpcdoc-pre">
        {report.modules.map((m) => `${m.file} · ${m.path || '-'} · ${line(m.dpc)} · ${line(m.isr)} · ${m.cpuPct.toFixed(3)}`).join('\n')}
      </pre>
    </div>
  )
}

function Result({ report, focus, finishedAt }: { report: DpcReport; focus: DpcFocus; finishedAt: number | null }): ReactNode {
  const i = useI18n()
  const { t, fmt } = i
  const list = culprits(report, focus)
  const stutterOnly = focus === 'audio' ? report.stutter.filter((m) => !m.crackleRisk) : []
  return (
    <div className="stack dpcdoc-result" aria-live="polite">
      {report.empty ? (
        <>
          <Notice tone="warn">{t('dpcdoc.res.empty')}</Notice>
          <ReportProblem />
        </>
      ) : list.length > 0 ? (
        <>
          <SectionHeader
            title={t(focus === 'audio' ? 'dpcdoc.res.title.audioBad' : 'dpcdoc.res.title.stutterBad')}
            actions={<StatusChip tone={list.some((m) => m.severity === 'high') ? 'danger' : 'warn'}>{fmt.number(list.length)}</StatusChip>}
          />
          {list.map((m) => (
            <Culprit key={m.file} m={m} focus={focus} />
          ))}
        </>
      ) : (
        <>
          <SectionHeader title={t(focus === 'audio' ? 'dpcdoc.res.title.audioOk' : 'dpcdoc.res.title.stutterOk')} actions={<StatusChip tone="ok">{t('dpcdoc.risk.none')}</StatusChip>} />
          <p className="small">
            {report.worst
              ? t(focus === 'audio' ? 'dpcdoc.res.ok.audio' : 'dpcdoc.res.ok.stutter', { time: durationText(i, report.worst.maxUs), file: report.worst.file })
              : t('dpcdoc.res.ok.none')}
          </p>
        </>
      )}
      {stutterOnly.length > 0 && <p className="small muted">{t('dpcdoc.res.alsoStutter', { list: fmt.list(stutterOnly.map((m) => m.file)) })}</p>}
      {report.lossy && <Notice tone="warn">{t('dpcdoc.res.lossy', { events: fmt.number(report.eventsLost), buffers: fmt.number(report.buffersLost) })}</Notice>}
      {finishedAt !== null && (
        <p className="small faint">{t('dpcdoc.res.when', { time: fmt.time(new Date(finishedAt), { hour: '2-digit', minute: '2-digit' }), seconds: fmt.number(Math.round(report.seconds)) })}</p>
      )}
      <Level min="advanced">
        <SectionHeader title={t('dpcdoc.tbl.title')} />
        <DriverTable report={report} />
      </Level>
      <Level min="debug">
        <RawNumbers report={report} />
      </Level>
    </div>
  )
}

export function DpcDocCard({ focus }: { focus: DpcFocus }): ReactNode {
  const { t, fmt } = useI18n()
  const { run } = useApp()
  const { allows } = useLevel()
  const [snap, setSnap] = useState<DpcDocSnapshot | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [seconds, setSeconds] = useState<DpcSeconds>(60)
  const [now, setNow] = useState(() => Date.now())

  const load = useCallback(async () => {
    try {
      setSnap(await invoke('dpcdoc:get'))
      setError(null)
    } catch (err) {
      setError(errorMessage(err))
    }
  }, [])

  const busy = snap?.phase === 'starting' || snap?.phase === 'recording' || snap?.phase === 'analyzing'
  useEffect(() => {
    void load()
  }, [load])
  useEffect(() => {
    if (!busy) return
    const timer = setInterval(() => {
      setNow(Date.now())
      void load()
    }, 1000)
    return () => clearInterval(timer)
  }, [busy, load])

  const start = async (): Promise<void> => {
    // The service keeps a failure in the snapshot too; run shows it as a toast.
    await run(t(`dpcdoc.card.${focus}.title`), () => invoke('dpcdoc:start', focus, allows('advanced') ? seconds : 60))
    setNow(Date.now())
    await load()
  }
  const cancel = async (): Promise<void> => {
    await run(t('dpcdoc.card.cancel'), () => invoke('dpcdoc:cancel'))
    await load()
  }
  const clear = async (): Promise<void> => {
    await run(t('dpcdoc.card.clear'), () => invoke('dpcdoc:clear'))
    await load()
  }

  const left = snap ? secondsLeft(snap, now) : 0
  const pct = snap ? Math.round(recordingProgress(snap, now) * 100) : 0
  return (
    <Card title={t(`dpcdoc.card.${focus}.title`)} icon={focus === 'audio' ? AudioWaveform : Activity}>
      <div className="stack dpcdoc">
        <div className="small muted"><HelpLine text={t(`dpcdoc.card.${focus}.intro`)} /></div> {/* phealth: text diet */}
        {snap?.safeMode && <p className="small muted">{t('dpcdoc.card.safe')}</p>}
        {error && <Notice tone="danger">{error}</Notice>}
        {!snap && !error && <Spinner />}
        {snap && !busy && (
          <div className="btn-row dpcdoc-controls">
            <Level min="advanced">
              <Segmented<string>
                label={t('dpcdoc.card.length')}
                value={String(seconds)}
                onChange={(v) => setSeconds(v === '30' ? 30 : 60)}
                options={[
                  { value: '30', label: t('dpcdoc.card.seconds', { n: fmt.number(30) }) },
                  { value: '60', label: t('dpcdoc.card.seconds', { n: fmt.number(60) }) }
                ]}
              />
            </Level>
            <AsyncButton variant="primary" icon={Play} onRun={start}>
              {snap.report ? t('dpcdoc.card.again') : t('dpcdoc.card.start')}
            </AsyncButton>
            {(snap.report || snap.error) && (
              <AsyncButton icon={Trash2} onRun={clear}>
                {t('dpcdoc.card.clear')}
              </AsyncButton>
            )}
          </div>
        )}
        {snap?.phase === 'starting' && <Spinner label={t('dpcdoc.rec.starting')} />}
        {snap?.phase === 'recording' && (
          <div className="dpcdoc-rec">
            <div className="row between">
              <strong>{t('dpcdoc.rec.title')}</strong>
              <span className="dpcdoc-left" aria-live="polite">
                {t('dpcdoc.rec.left', { s: fmt.number(left) })}
              </span>
            </div>
            <div className="dpcdoc-bar" role="progressbar" aria-label={t('dpcdoc.rec.progressAria')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
              <div className="dpcdoc-bar-fill" style={{ width: `${pct}%` }} />
            </div>
            <p className="dpcdoc-tip">{t(focus === 'audio' ? 'dpcdoc.rec.tip.audio' : 'dpcdoc.rec.tip.stutter')}</p>
            <div className="btn-row">
              <Button icon={Square} onClick={() => void cancel()}>
                {t('dpcdoc.card.cancel')}
              </Button>
            </div>
          </div>
        )}
        {snap?.phase === 'analyzing' && <Spinner label={t('dpcdoc.rec.analyzing')} />}
        {snap?.phase === 'error' && snap.error && (
          <Notice tone="danger" title={t('dpcdoc.res.errorTitle')}>
            {snap.error}
          </Notice>
        )}
        {snap?.report && snap.phase !== 'recording' && snap.phase !== 'analyzing' && snap.phase !== 'starting' && <Result report={snap.report} focus={focus} finishedAt={snap.finishedAt} />}
        <p className="small faint">{t('dpcdoc.card.how')}</p>
      </div>
    </Card>
  )
}
