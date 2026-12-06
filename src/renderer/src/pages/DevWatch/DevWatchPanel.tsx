/**
 * Audio device watcher (devwatch) on the Audio page and in Doctor.
 * Basic: "Your <device> disconnected 3 times today", the likely causes, and the one-click fix (with a
 * preview of exactly what changes, and Undo). Advanced: drops per day for each device and the past
 * changes. Debug: the raw Windows events.
 */
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Cable, RefreshCw, Undo2, Zap } from 'lucide-react'
import type { ApplyFixResult, DeviceDropRow, DevWatchSnapshot, FixTarget, UsbPowerFix, UsbPowerPlan } from '../../../../shared/devwatch'
import { errorMessage, invoke } from '../../api'
import { AsyncButton, Badge, Button, Card, Modal, Notice } from '../../components/ui'
import { StatusChip } from '../../components/ds'
import { Level } from '../../levels'
import { useI18n, useT } from '../../i18n'
import './devwatch.css'

type Run = <T>(label: string, action: () => Promise<T>, okText?: string) => Promise<T | undefined>

const REFRESH_MS = 60_000

export function useDevWatch(): { snap: DevWatchSnapshot | null; error: string | null; setSnap: (s: DevWatchSnapshot) => void } {
  const [snap, setSnap] = useState<DevWatchSnapshot | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    const load = (): void => {
      invoke('devwatch:get').then(
        (s) => {
          if (!alive) return
          setSnap(s)
          setError(null)
        },
        (e: unknown) => {
          if (alive) setError(errorMessage(e))
        }
      )
    }
    load()
    const timer = setInterval(load, REFRESH_MS)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [])
  return { snap, error, setSnap }
}

function deviceName(row: { name: string | null }, t: ReturnType<typeof useT>): string {
  return row.name ?? t('devwatch.unknownName')
}

function FixDialog({ plan, onClose, onApplied, run }: { plan: UsbPowerPlan; onClose: () => void; onApplied: (r: ApplyFixResult) => void; run: Run }): ReactNode {
  const t = useT()
  const name = plan.deviceName ?? t('devwatch.unknownName')
  const changing = new Set(plan.changes.map((c) => c.instanceId))
  return (
    <Modal
      title={t('devwatch.dialog.title')}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>{t('devwatch.dialog.cancel')}</Button>
          <AsyncButton
            variant="primary"
            icon={Zap}
            disabled={plan.changes.length === 0}
            onRun={async () => {
              const r = await run(t('devwatch.applyRun'), () => invoke('devwatch:applyFix', plan.id))
              if (r) onApplied(r)
            }}
          >
            {t('devwatch.dialog.apply')}
          </AsyncButton>
        </>
      }
    >
      <div className="stack">
        <p className="small">{t('devwatch.dialog.intro', { name })}</p>
        {plan.nodes.length === 0 ? (
          <Notice tone="info">{t('devwatch.dialog.noNodes')}</Notice>
        ) : (
          <table className="table devwatch-plan" aria-label={t('devwatch.dialog.tableAria')}>
            <thead>
              <tr>
                <th scope="col">{t('devwatch.dialog.colPart')}</th>
                <th scope="col">{t('devwatch.dialog.colNow')}</th>
                <th scope="col">{t('devwatch.dialog.colAfter')}</th>
              </tr>
            </thead>
            <tbody>
              {plan.nodes.map((n) => (
                <tr key={n.instanceId}>
                  <td>
                    <div>{n.name ?? n.instanceId}</div>
                    <div className="small muted">{t(`devwatch.role.${n.role}`)}</div>
                    <Level min="debug">
                      <div className="small mono devwatch-id">{n.instanceId}</div>
                    </Level>
                  </td>
                  <td>{n.allowPowerOff ? t('devwatch.dialog.allowed') : t('devwatch.dialog.off')}</td>
                  <td>{changing.has(n.instanceId) ? <strong>{t('devwatch.dialog.off')}</strong> : <span className="muted">{t('devwatch.dialog.unchanged')}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {plan.nodes.length > 0 && plan.changes.length === 0 && <Notice tone="info">{t('devwatch.dialog.nothing')}</Notice>}
        <p className="small muted">{t('devwatch.dialog.helper')}</p>
      </div>
    </Modal>
  )
}

function targetProblems(targets: readonly FixTarget[], t: ReturnType<typeof useT>): string {
  return targets
    .filter((x) => x.note)
    .map((x) => t('devwatch.result.problem', { part: x.name ?? x.instanceId, note: x.note ?? '' }))
    .join(' ')
}

/** One device over the threshold: what happened, why it may happen, and the fix (or Undo when the fix is on). */
function DeviceAlert({ row, run, onSnap }: { row: DeviceDropRow; run: Run; onSnap: (s: DevWatchSnapshot) => void }): ReactNode {
  const { t, fmt } = useI18n()
  const [plan, setPlan] = useState<UsbPowerPlan | null>(null)
  const [result, setResult] = useState<ApplyFixResult | null>(null)
  const name = deviceName(row, t)
  const fix = row.fixInEffect
  return (
    <div className="devwatch-alert">
      <Notice tone="warn" title={t('devwatch.notice.title', { name, count: row.today })}>
        <p className="devwatch-p">{t('devwatch.notice.causes')}</p>
        <ul className="devwatch-causes">
          <li>{t('devwatch.cause.power')}</li>
          <li>{t('devwatch.cause.port')}</li>
          <li>{t('devwatch.cause.wireless')}</li>
          <li>{t('devwatch.cause.firmware')}</li>
        </ul>
        {fix ? (
          <div className="row wrap devwatch-actions">
            <span>{t('devwatch.fix.fixedLine', { when: fmt.date(new Date(fix.appliedAt), { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) })}</span>
            <AsyncButton
              size="small"
              icon={Undo2}
              onRun={async () => {
                const s = await run(t('devwatch.fix.undoRun'), () => invoke('devwatch:undoFix', fix.id), t('devwatch.fix.undone'))
                if (s) {
                  setResult(null)
                  onSnap(s)
                }
              }}
            >
              {t('devwatch.fix.undo')}
            </AsyncButton>
          </div>
        ) : (
          <div className="row wrap devwatch-actions">
            <AsyncButton
              size="small"
              icon={Zap}
              onRun={async () => {
                const p = await run(t('devwatch.fix.planRun'), () => invoke('devwatch:planFix', row.instanceId))
                if (p) setPlan(p)
              }}
            >
              {t('devwatch.fix.button')}
            </AsyncButton>
          </div>
        )}
      </Notice>
      {result && (
        <Notice tone={result.verified ? 'ok' : 'danger'} title={result.verified ? t('devwatch.result.ok', { name }) : t('devwatch.result.partial')}>
          {result.verified ? t('devwatch.result.okBody') : targetProblems(result.fix.targets, t)}
        </Notice>
      )}
      {plan && (
        <FixDialog
          plan={plan}
          run={run}
          onClose={() => setPlan(null)}
          onApplied={(r) => {
            setPlan(null)
            setResult(r)
            onSnap(r.snapshot)
          }}
        />
      )}
    </div>
  )
}

/** Audio page: only the notice for a device over the threshold (nothing when all is well). */
export function DevWatchNotice({ run }: { run: Run }): ReactNode {
  const { snap, setSnap } = useDevWatch()
  if (!snap || snap.alerts.length === 0) return null
  return (
    <div className="stack devwatch-notices">
      {snap.alerts.map((row) => (
        <DeviceAlert key={row.instanceId} row={row} run={run} onSnap={setSnap} />
      ))}
    </div>
  )
}

function History({ snap }: { snap: DevWatchSnapshot }): ReactNode {
  const { t, fmt } = useI18n()
  if (snap.devices.length === 0) return <p className="small muted">{t('devwatch.history.empty')}</p>
  return (
    <ul className="devwatch-history">
      {snap.devices.map((d) => {
        const max = Math.max(1, ...d.history.map((h) => h.count))
        const name = deviceName(d, t)
        return (
          <li key={d.instanceId}>
            <div className="row between">
              <strong>{name}</strong>
              <StatusChip tone={d.over ? 'warn' : d.today > 0 ? 'info' : 'ok'}>{t('devwatch.history.today', { count: d.today })}</StatusChip>
            </div>
            <div className="small muted">
              {t('devwatch.history.summary', { count: d.total, last: fmt.date(new Date(d.lastDropAt), { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) })}
            </div>
            <ol className="devwatch-bars" aria-label={t('devwatch.history.aria', { name })}>
              {d.history.map((h) => (
                <li key={h.day} title={t('devwatch.history.day', { day: h.day, count: h.count })}>
                  <span className="devwatch-bar" style={{ height: `${Math.round((h.count / max) * 100)}%` }} data-over={h.count > snap.threshold ? 'yes' : 'no'} />
                  <span className="sr-only">{t('devwatch.history.day', { day: h.day, count: h.count })}</span>
                </li>
              ))}
            </ol>
          </li>
        )
      })}
    </ul>
  )
}

function FixList({ fixes }: { fixes: readonly UsbPowerFix[] }): ReactNode {
  const { t, fmt } = useI18n()
  if (fixes.length === 0) return null
  return (
    <div className="stack tight">
      <h3 className="devwatch-h3">{t('devwatch.history.fixes')}</h3>
      <ul className="devwatch-fixes">
        {fixes.map((f) => (
          <li key={f.id}>
            <div className="small">
              {t('devwatch.history.fixLine', { name: f.deviceName ?? t('devwatch.unknownName'), when: fmt.date(new Date(f.appliedAt), { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) })}
            </div>
            <ul className="devwatch-targets">
              {f.targets.map((x) => (
                <li key={x.instanceId} className="small">
                  <Badge tone={x.state === 'applied' ? 'accent' : x.state === 'undone' ? 'default' : 'danger'}>{t(`devwatch.state.${x.state}`)}</Badge> {x.name ?? x.instanceId}
                  {x.note && <span className="muted"> {x.note}</span>}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </div>
  )
}

function RawEvents({ snap }: { snap: DevWatchSnapshot }): ReactNode {
  const { t, fmt } = useI18n()
  return (
    <div className="stack tight">
      <h3 className="devwatch-h3">{t('devwatch.raw.title')}</h3>
      <p className="small muted">{t('devwatch.raw.intro')}</p>
      {snap.events.length === 0 ? (
        <p className="small muted">{t('devwatch.raw.empty')}</p>
      ) : (
        <div className="devwatch-raw">
          <table className="table" aria-label={t('devwatch.raw.title')}>
            <thead>
              <tr>
                <th scope="col">{t('devwatch.raw.time')}</th>
                <th scope="col">{t('devwatch.raw.event')}</th>
                <th scope="col">{t('devwatch.raw.device')}</th>
                <th scope="col">{t('devwatch.raw.count')}</th>
                <th scope="col">{t('devwatch.raw.audio')}</th>
              </tr>
            </thead>
            <tbody>
              {snap.events.map((e) => (
                <tr key={`${e.recordId}-${e.at}`}>
                  <td className="mono small">{fmt.date(new Date(e.at), { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })}</td>
                  <td className="mono small">{e.eventId} #{e.recordId}</td>
                  <td className="mono small devwatch-id">{e.instanceId}</td>
                  <td className="mono small">{e.count}</td>
                  <td className="small">{e.audio ? t('devwatch.raw.yes') : t('devwatch.raw.no')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {snap.lastPollAt && <p className="small muted">{t('devwatch.raw.lastPoll', { time: snap.lastPollAt })}</p>}
    </div>
  )
}

/** Doctor: the notice and fix (Basic), the history (Advanced) and the raw events (Debug). */
export function DevWatchCard({ run }: { run: Run }): ReactNode {
  const { t, fmt } = useI18n()
  const { snap, error, setSnap } = useDevWatch()
  const refresh = useCallback(async () => {
    const s = await run(t('devwatch.card.checkNowRun'), () => invoke('devwatch:refresh'))
    if (s) setSnap(s)
  }, [run, setSnap, t])
  return (
    <Card
      title={t('devwatch.card.title')}
      icon={Cable}
      searchId="devwatch.doctor"
      actions={
        <AsyncButton size="small" variant="ghost" icon={RefreshCw} onRun={refresh}>
          {t('devwatch.card.checkNow')}
        </AsyncButton>
      }
    >
      <div className="stack">
        {error && (
          <Notice tone="danger" title={t('devwatch.card.couldNotLoad')}>
            {error}
          </Notice>
        )}
        {snap?.safeMode && <Notice tone="info">{t('devwatch.card.safeMode')}</Notice>}
        {snap?.loadError && (
          <Notice tone="danger" title={t('devwatch.card.loadError')}>
            <div className="stack tight">
              <span>{snap.loadError}</span>
              <div>
                <Button size="small" variant="danger" onClick={() => void run(t('devwatch.card.resetRun'), () => invoke('devwatch:resetBroken')).then((s) => s && setSnap(s))}>
                  {t('devwatch.card.reset')}
                </Button>
              </div>
            </div>
          </Notice>
        )}
        {snap?.pollError && (
          <Notice tone="warn" title={t('devwatch.card.pollError')}>
            {snap.pollError}
          </Notice>
        )}
        {snap && snap.alerts.map((row) => <DeviceAlert key={row.instanceId} row={row} run={run} onSnap={setSnap} />)}
        {snap && snap.alerts.length === 0 && !snap.loadError && <p className="small">{t('devwatch.card.fine', { threshold: snap.threshold })}</p>}
        {snap && (
          <Level min="advanced">
            <h3 className="devwatch-h3">{t('devwatch.history.title')}</h3>
            <History snap={snap} />
            <FixList fixes={snap.fixes} />
            {snap.lastPollAt && <p className="small muted">{t('devwatch.card.lastCheck', { time: fmt.time(new Date(snap.lastPollAt), { hour: '2-digit', minute: '2-digit' }) })}</p>}
          </Level>
        )}
        {snap && (
          <Level min="debug">
            <RawEvents snap={snap} />
          </Level>
        )}
      </div>
    </Card>
  )
}
