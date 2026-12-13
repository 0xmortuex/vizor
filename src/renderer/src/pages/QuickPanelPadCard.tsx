/**
 * Overlay page, quick panel: the game controller (pad).
 *   Basic: "Use a controller", which buttons open the panel, why a chord, and that the game still sees the presses.
 *   Advanced: connected / none found, and how often it is read.
 *   Debug: the raw buttons, sticks and triggers.
 * The state comes from the main process (quickpanel:padGet / the quickpanel:pad event).
 */
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Bug, Gamepad2 } from 'lucide-react'
import { invoke, on, errorMessage } from '../api'
import { Rows, SettingRow, StatusChip } from '../components/ds'
import { Button, Card, Notice, Segmented, Spinner, Switch } from '../components/ui'
import { useT } from '../i18n'
import { Level } from '../levels'
import { useApp } from '../state'
import { QP_PAD_CHORD_IDS, type QpPadPatch, type QpPadSnapshot } from '../../../shared/qp-pad'

export function QuickPanelPadCard(): ReactNode {
  const t = useT()
  const { run } = useApp()
  const [snap, setSnap] = useState<QpPadSnapshot | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  useEffect(() => {
    let active = true
    const off = on('quickpanel:pad', (s) => {
      if (active) setSnap(s)
    })
    invoke('quickpanel:padGet').then(
      (s) => {
        if (active) setSnap((cur) => cur ?? s)
      },
      (err: unknown) => {
        if (active) setLoadError(errorMessage(err))
      }
    )
    return () => {
      active = false
      off()
    }
  }, [])
  const take = useCallback(
    async (label: string, action: () => Promise<QpPadSnapshot>): Promise<void> => {
      const s = await run(label, action)
      if (s) setSnap(s)
    },
    [run]
  )
  if (loadError) {
    return (
      <Notice tone="danger" title={t('quickpanel.pad.title')}>
        {loadError}
      </Notice>
    )
  }
  if (!snap) return <Spinner label={t('quickpanel.pad.title')} />
  const f = snap.file
  const save = (patch: QpPadPatch): void => void take(t('quickpanel.pad.run.save'), () => invoke('quickpanel:padSet', patch))
  const chordName = t(`quickpanel.pad.chord.${f.chord}`)

  return (
    <>
      <Card searchId="quickpanel.pad" title={t('quickpanel.pad.title')} icon={Gamepad2}>
        <div className="stack">
          {snap.loadError && (
            <Notice tone="danger" title={t('quickpanel.pad.loadError')}>
              {snap.loadError}
              <div style={{ marginTop: 8 }}>
                <Button size="small" variant="danger" onClick={() => void take(t('quickpanel.pad.run.reset'), () => invoke('quickpanel:padResetBroken'))}>
                  {t('quickpanel.card.startFresh')}
                </Button>
              </div>
            </Notice>
          )}
          {/* pdisplay: setting rows, the first sentence shown and the rest behind More */}
          <Rows>
            <SettingRow title={t('quickpanel.pad.use')} help={t('quickpanel.pad.useDesc', { chord: chordName })}>
              <Switch checked={f.enabled} label={t('quickpanel.pad.use')} onChange={(v) => save({ enabled: v })} />
            </SettingRow>
            <SettingRow title={t('quickpanel.pad.chord')} help={t('quickpanel.pad.chordHint')} searchId="quickpanel.padChord">
              <Segmented label={t('quickpanel.pad.chord')} value={f.chord} options={QP_PAD_CHORD_IDS.map((id) => ({ value: id, label: t(`quickpanel.pad.chord.${id}`) }))} onChange={(chord) => save({ chord })} />
            </SettingRow>
          </Rows>
          {f.enabled && snap.panelOff && <Notice tone="warn">{t('quickpanel.pad.panelOff')}</Notice>}
          {snap.error && (
            <Notice tone="danger" title={t('quickpanel.pad.status.error')}>
              {snap.error}
            </Notice>
          )}
          {snap.safeMode && <Notice tone="info">{t('quickpanel.pad.safeMode')}</Notice>}
          <Notice tone="warn">{t('quickpanel.pad.gameSees')}</Notice>
          <Level min="advanced">
            <PadStatus snap={snap} />
          </Level>
        </div>
      </Card>
      <Level min="debug">
        <PadDebug snap={snap} />
      </Level>
    </>
  )
}

function PadStatus({ snap }: { snap: QpPadSnapshot }): ReactNode {
  const t = useT()
  const n = snap.connected.length
  const [tone, text, hint] = snap.error
    ? (['danger', t('quickpanel.pad.status.error'), null] as const)
    : snap.polling === 'off'
      ? (['off', t('quickpanel.pad.status.off'), t('quickpanel.pad.statusHint.off')] as const)
      : n > 0
        ? (['ok', n === 1 ? t('quickpanel.pad.status.connected') : t('quickpanel.pad.status.connectedMany', { count: n }), t('quickpanel.pad.statusHint.fast')] as const)
        : (['warn', t('quickpanel.pad.status.none'), t('quickpanel.pad.statusHint.slow')] as const)
  return (
    <div className="row" style={{ gap: 8, flexWrap: 'wrap' }} data-search-id="quickpanel.padStatus" role="status">
      <span className="small">{t('quickpanel.pad.status')}:</span>
      <StatusChip tone={tone}>{text}</StatusChip>
      {hint && <span className="small muted">{hint}</span>}
    </div>
  )
}

function PadDebug({ snap }: { snap: QpPadSnapshot }): ReactNode {
  const t = useT()
  const r = snap.raw
  const rows: [string, string][] = [
    [t('quickpanel.pad.debug.source'), t(`quickpanel.pad.debug.source.${snap.source}`)],
    [t('quickpanel.pad.debug.poll'), snap.pollMs === null ? '-' : `${snap.pollMs} ms (${snap.polling})`],
    [t('quickpanel.pad.debug.slots'), snap.connected.join(', ') || '-'],
    [t('quickpanel.pad.debug.buttons'), r ? `${r.names.join(' ') || '-'} (0x${r.buttons.toString(16).padStart(4, '0')})` : '-'],
    [t('quickpanel.pad.debug.sticks'), r ? `${r.lx}, ${r.ly} / ${r.rx}, ${r.ry}` : '-'],
    [t('quickpanel.pad.debug.triggers'), r ? `${r.lt} / ${r.rt}` : '-'],
    [t('quickpanel.pad.debug.packet'), r ? String(r.packet) : '-'],
    [t('quickpanel.pad.debug.lastEvent'), snap.lastEvent ? `${snap.lastEvent.event} ${snap.lastEvent.at}` : '-']
  ]
  return (
    <Card searchId="quickpanel.padDebug" title={t('quickpanel.pad.debug.title')} icon={Bug}>
      <dl className="qp-diag">
        {rows.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd className="mono">{v}</dd>
          </div>
        ))}
      </dl>
    </Card>
  )
}
