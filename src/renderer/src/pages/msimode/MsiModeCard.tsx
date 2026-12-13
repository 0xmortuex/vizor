/**
 * msimode: the MSI mode card in Doctor (Advanced). Lists the graphics card, USB controllers, network adapters,
 * audio controllers and NVMe drives with their interrupt mode, MSI support, message limit and shared IRQs, and
 * switches one device between MSI and line-based: a preview first, then a restore point, the change through the
 * admin helper, and Undo (here, in Doctor › History, or from Safe Mode with the undo file). Debug adds the raw
 * values and device ids.
 */
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Cpu, FileDown, RefreshCw, Undo2, Zap } from 'lucide-react'
import type { MsiChange, MsiPlan, MsiRow, MsiSnapshot, MsiValue } from '../../../../shared/msimode'
import { errorMessage, invoke } from '../../api'
import { AsyncButton, Badge, Button, Card, Modal, Notice, Spinner } from '../../components/ui'
import { HelpLine } from '../../components/ds' // phealth
import { Level } from '../../levels'
import { useApp } from '../../state'
import { useI18n, useT } from '../../i18n'
import './msimode.css'

type T = ReturnType<typeof useT>

export function valueText(v: MsiValue, t: T): string {
  if (v.kind === 'absent') return t('msimode.value.absent')
  if (v.kind === 'other') return t('msimode.value.other')
  return v.value === 0 ? t('msimode.value.zero') : t('msimode.value.on', { n: v.value ?? 0 })
}

function modeTone(row: MsiRow): 'ok' | 'warn' | 'default' {
  if (row.mode === 'line') return 'warn'
  if (row.mode === 'unknown') return 'default'
  return 'ok'
}

function hwText(row: MsiRow, t: T): string {
  if (row.hwMsi === null) return t('msimode.hw.unknown')
  if (row.hwMsi && row.hwMsix) return t('msimode.hw.both')
  if (row.hwMsix) return t('msimode.hw.msix')
  if (row.hwMsi) return t('msimode.hw.msi')
  return t('msimode.hw.none')
}

function sharedText(row: MsiRow, t: T): string {
  if (row.lineIrqs.length === 0) return t('msimode.shared.none')
  const irq = row.lineIrqs.join(', ')
  return row.sharedWith.length === 0 ? t('msimode.shared.alone', { irq }) : t('msimode.shared.with', { irq, names: row.sharedWith.join(', ') })
}

function PlanDialog({ plan, regPath, onClose, onApplied }: { plan: MsiPlan; regPath: string; onClose: () => void; onApplied: (s: MsiSnapshot) => void }): ReactNode {
  const t = useT()
  const { run } = useApp()
  return (
    <Modal
      title={t(plan.enable ? 'msimode.dialog.titleOn' : 'msimode.dialog.titleOff', { name: plan.name })}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>{t('msimode.dialog.cancel')}</Button>
          <AsyncButton
            variant="primary"
            icon={Zap}
            onRun={async () => {
              const r = await run(t('msimode.dialog.applyRun'), () => invoke('msimode:apply', plan.id), t('msimode.dialog.applied'))
              if (r) onApplied(r.snapshot)
            }}
          >
            {t('msimode.dialog.apply')}
          </AsyncButton>
        </>
      }
    >
      <div className="stack">
        {plan.recommended && <Notice tone="ok">{t('msimode.dialog.recommended')}</Notice>}
        <table className="table msimode-plan" aria-label={t('msimode.dialog.tableAria')}>
          <thead>
            <tr>
              <th scope="col">{t('msimode.dialog.colValue')}</th>
              <th scope="col">{t('msimode.dialog.colNow')}</th>
              <th scope="col">{t('msimode.dialog.colAfter')}</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="mono small">MSISupported</td>
              <td>{valueText(plan.before, t)}</td>
              <td>
                <strong>{valueText(plan.after, t)}</strong>
              </td>
            </tr>
          </tbody>
        </table>
        <Level min="debug">
          <div className="small mono msimode-id">{plan.keyPath}</div>
        </Level>
        <ol className="msimode-steps small">
          <li>{t('msimode.dialog.stepRestorePoint')}</li>
          <li>{t('msimode.dialog.stepSave')}</li>
          <li>{t('msimode.dialog.stepHelper')}</li>
          <li>
            <strong>{t('msimode.dialog.stepRestart')}</strong>
          </li>
        </ol>
        <Notice tone="warn" title={t('msimode.warn.title')}>
          <p className="msimode-p">{t('msimode.warn.body')}</p>
          <p className="msimode-p">{t('msimode.warn.safeMode')}</p>
          <div className="small mono msimode-id">{regPath}</div>
        </Notice>
      </div>
    </Modal>
  )
}

function SwitchCell({ row, onPlan, onUndo }: { row: MsiRow; onPlan: (row: MsiRow) => Promise<void>; onUndo: (changeId: string) => Promise<void> }): ReactNode {
  const t = useT()
  const changeId = row.changeId
  if (changeId !== null) {
    return (
      <AsyncButton size="small" icon={Undo2} onRun={() => onUndo(changeId)} aria-label={t('msimode.row.undoAria', { name: row.name })}>
        {t('msimode.row.undo')}
      </AsyncButton>
    )
  }
  if (row.offer === null) return <span className="small muted">{t(`msimode.why.${row.block ?? 'no-driver-key'}`)}</span>
  return (
    <div className="msimode-switch">
      <AsyncButton size="small" variant={row.recommended ? 'primary' : 'default'} onRun={() => onPlan(row)} aria-label={t(row.offer === 'on' ? 'msimode.row.onAria' : 'msimode.row.offAria', { name: row.name })}>
        {t(row.offer === 'on' ? 'msimode.row.on' : 'msimode.row.off')}
      </AsyncButton>
      {row.recommended && <Badge tone="accent">{t('msimode.row.recommended')}</Badge>}
    </div>
  )
}

function DeviceTable({ rows, onPlan, onUndo }: { rows: MsiRow[]; onPlan: (row: MsiRow) => Promise<void>; onUndo: (changeId: string) => Promise<void> }): ReactNode {
  const t = useT()
  return (
    <div className="msimode-scroll">
      <table className="table msimode-table" aria-label={t('msimode.table.aria')}>
        <thead>
          <tr>
            <th scope="col">{t('msimode.table.device')}</th>
            <th scope="col">{t('msimode.table.mode')}</th>
            <th scope="col">{t('msimode.table.support')}</th>
            <th scope="col">{t('msimode.table.limit')}</th>
            <th scope="col">{t('msimode.table.shared')}</th>
            <th scope="col">{t('msimode.table.switch')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.instanceId}>
              <td>
                <div>{r.name}</div>
                <div className="small muted">
                  {t(`msimode.kind.${r.kind}`)} · {t(`msimode.vendor.${r.vendor}`)}
                </div>
                <Level min="debug">
                  <div className="small mono msimode-id">{r.instanceId}</div>
                </Level>
              </td>
              <td>
                <Badge tone={modeTone(r)}>{t(`msimode.mode.${r.mode}`)}</Badge>
                {r.requested !== null && (r.requested === 'msi') !== (r.mode === 'msi' || r.mode === 'msix' || r.mode === 'message') && r.mode !== 'unknown' && (
                  <div className="small msimode-next">{t(r.requested === 'msi' ? 'msimode.next.msi' : 'msimode.next.line')}</div>
                )}
              </td>
              <td>
                <div className="small">{hwText(r, t)}</div>
                {!r.driverKey && <div className="small muted">{t('msimode.hw.noKey')}</div>}
                <Level min="debug">
                  <div className="small mono muted">MSISupported: {valueText(r.msiSupported, t)}</div>
                </Level>
              </td>
              <td className="small">
                {r.messageLimit ?? t('msimode.limit.none')}
                <Level min="debug">
                  <div className="mono muted">{t('msimode.limit.max', { n: r.messageMax ?? '?' })}</div>
                </Level>
              </td>
              <td className="small">{sharedText(r, t)}</td>
              <td>
                <SwitchCell row={r} onPlan={onPlan} onUndo={onUndo} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function ChangeList({ changes, onUndo }: { changes: MsiChange[]; onUndo: (changeId: string) => Promise<void> }): ReactNode {
  const { t, fmt } = useI18n()
  if (changes.length === 0) return null
  const when = (iso: string): string => fmt.date(new Date(iso), { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
  return (
    <div className="stack tight">
      <h3 className="msimode-h3">{t('msimode.changes.title')}</h3>
      <ul className="msimode-changes">
        {changes.map((c) => (
          <li key={c.id}>
            <div className="msimode-change-head">
              <Badge tone={c.state === 'applied' ? 'accent' : c.state === 'undone' ? 'default' : c.state === 'applying' ? 'warn' : 'danger'}>{t(`msimode.state.${c.state}`)}</Badge>
              <span className="small">{t(c.enable ? 'msimode.changes.lineOn' : 'msimode.changes.lineOff', { name: c.name, when: when(c.appliedAt) })}</span>
              {(c.state === 'applied' || c.state === 'undo-failed') && (
                <AsyncButton size="small" icon={Undo2} onRun={() => onUndo(c.id)} aria-label={t('msimode.row.undoAria', { name: c.name })}>
                  {t('msimode.row.undo')}
                </AsyncButton>
              )}
            </div>
            <div className="small muted">
              {t('msimode.changes.values', { before: valueText(c.before, t), after: valueText(c.after, t) })}
              {c.undoneAt && ` ${t('msimode.changes.undoneAt', { when: when(c.undoneAt) })}`}
            </div>
            {c.note && <div className="small muted">{c.note}</div>}
          </li>
        ))}
      </ul>
    </div>
  )
}

export function MsiModeCard(): ReactNode {
  const { t, fmt } = useI18n()
  const { run } = useApp()
  const [snap, setSnap] = useState<MsiSnapshot | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [plan, setPlan] = useState<MsiPlan | null>(null)

  const load = useCallback(async () => {
    try {
      setSnap(await invoke('msimode:get'))
      setError(null)
    } catch (e) {
      setError(errorMessage(e))
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const onPlan = useCallback(
    async (row: MsiRow) => {
      const p = await run(t('msimode.row.planRun'), () => invoke('msimode:plan', row.instanceId, row.offer === 'on'))
      if (p) setPlan(p)
    },
    [run, t]
  )
  const onUndo = useCallback(
    async (changeId: string) => {
      const s = await run(t('msimode.row.undoRun'), () => invoke('msimode:undo', changeId), t('msimode.row.undone'))
      if (s) setSnap(s)
    },
    [run, t]
  )

  return (
    <Card
      min="advanced"
      title={t('msimode.card.title')}
      icon={Cpu}
      searchId="msimode.card"
      actions={
        <AsyncButton size="small" variant="ghost" icon={RefreshCw} onRun={load}>
          {t('msimode.card.refresh')}
        </AsyncButton>
      }
    >
      <div className="stack">
        <div className="small"><HelpLine text={t('msimode.card.intro')} /></div> {/* phealth: text diet */}
        {error && (
          <Notice tone="danger" title={t('msimode.card.couldNotLoad')}>
            {error}
          </Notice>
        )}
        {!snap && !error && <Spinner label={t('msimode.card.loading')} />}
        {snap?.safeMode && <Notice tone="info">{t('msimode.card.safeMode')}</Notice>}
        {snap?.loadError && (
          <Notice tone="danger" title={t('msimode.card.loadError')}>
            <div className="stack tight">
              <span>{snap.loadError}</span>
              <div>
                <Button size="small" variant="danger" onClick={() => void run(t('msimode.card.resetRun'), () => invoke('msimode:resetBroken')).then((s) => s && setSnap(s))}>
                  {t('msimode.card.reset')}
                </Button>
              </div>
            </div>
          </Notice>
        )}
        {snap?.restartRequired && (
          <Notice tone="warn" title={t('msimode.restart.title')}>
            {t('msimode.restart.body')}
          </Notice>
        )}
        {snap && (
          <Notice tone="warn" title={t('msimode.warn.title')}>
            <p className="msimode-p">{t('msimode.warn.body')}</p>
            <p className="msimode-p">{t('msimode.warn.safeMode')}</p>
            {snap.regFile.exists ? (
              <div className="msimode-reg">
                <span className="small mono msimode-id">{snap.regFile.path}</span>
                <AsyncButton size="small" icon={FileDown} onRun={() => run(t('msimode.reg.showRun'), () => invoke('msimode:showRegFile'))}>
                  {t('msimode.reg.show')}
                </AsyncButton>
              </div>
            ) : (
              <p className="small muted msimode-p">{t('msimode.reg.none')}</p>
            )}
          </Notice>
        )}
        {snap?.readError && (
          <Notice tone="danger" title={t('msimode.card.readError')}>
            {snap.readError}
          </Notice>
        )}
        {snap && !snap.readError && snap.rows.length === 0 && <p className="small muted">{t('msimode.card.noDevices')}</p>}
        {snap && snap.rows.length > 0 && <DeviceTable rows={snap.rows} onPlan={onPlan} onUndo={onUndo} />}
        {snap?.lastRestorePoint && (
          <p className="small muted">
            {t(snap.lastRestorePoint.created ? 'msimode.rp.made' : 'msimode.rp.reused', {
              when: fmt.date(new Date(snap.lastRestorePoint.at), { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
            })}
          </p>
        )}
        {snap && <ChangeList changes={snap.changes} onUndo={onUndo} />}
      </div>
      {plan && snap && (
        <PlanDialog
          plan={plan}
          regPath={snap.regFile.path}
          onClose={() => setPlan(null)}
          onApplied={(s) => {
            setPlan(null)
            setSnap(s)
          }}
        />
      )}
    </Card>
  )
}
