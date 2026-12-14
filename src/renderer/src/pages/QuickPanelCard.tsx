/**
 * Overlay page: the quick panel (one hotkey in a game opens a panel of tiles; press it again or Esc to close).
 *   Basic: on/off with "Show the panel", and the hotkey, as rows in one list; what it cannot do (exclusive fullscreen) behind More.
 *   Advanced: which tiles show, and their order.
 *   Debug: what the window, the focus and the last tile did.
 * The state comes from the main process (quickpanel:get / quickpanel:state).
 */
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, Bug, Eye, EyeOff, Keyboard, LayoutGrid, ListOrdered } from 'lucide-react'
import { invoke, on, errorMessage } from '../api'
import { Rows, SettingRow, StatusChip } from '../components/ds'
import { splitHelp } from '../../../shared/layout' // pdisplay
import { AsyncButton, Button, Card, CheckRow, HotkeyInput, Notice, Spinner, Switch } from '../components/ui'
import { pretty } from '../format'
import { useT } from '../i18n'
import { Level } from '../levels'
import { useApp } from '../state'
import { moveTile, type QpPatch, type QpSnapshot, type QpTileView } from '../../../shared/quickpanel'
import './quickpanel-card.css'
import { QuickPanelPadCard } from './QuickPanelPadCard' // pad

function useQuickPanel(): { snap: QpSnapshot | null; setSnap: (s: QpSnapshot) => void; loadError: string | null } {
  const [snap, setSnap] = useState<QpSnapshot | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  useEffect(() => {
    let active = true
    const off = on('quickpanel:state', (s) => {
      if (active) setSnap(s)
    })
    invoke('quickpanel:get').then(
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
  return { snap, setSnap, loadError }
}

export function QuickPanelCard(): ReactNode {
  const t = useT()
  const { run } = useApp()
  const { snap, setSnap, loadError } = useQuickPanel()
  const take = useCallback(
    async (label: string, action: () => Promise<QpSnapshot>): Promise<boolean> => {
      const s = await run(label, action)
      if (s) setSnap(s)
      return s !== undefined
    },
    [run, setSnap]
  )
  if (loadError) {
    return (
      <Notice tone="danger" title={t('quickpanel.card.title')}>
        {loadError}
      </Notice>
    )
  }
  if (!snap) return <Spinner label={t('quickpanel.card.title')} />
  const f = snap.file
  const save = (patch: QpPatch): Promise<boolean> => take(t('quickpanel.run.save'), () => invoke('quickpanel:set', patch))
  const keyHint = splitHelp(t('quickpanel.card.keyHint')) // pdisplay: one line, the rest behind More

  return (
    <div className="stack qp-card" style={{ gap: 16 }}>
      {snap.loadError && (
        <Notice tone="danger" title={t('quickpanel.card.loadError')}>
          {snap.loadError}
          <div style={{ marginTop: 8 }}>
            <Button size="small" variant="danger" onClick={() => void take(t('quickpanel.run.reset'), () => invoke('quickpanel:resetBroken'))}>
              {t('quickpanel.card.startFresh')}
            </Button>
          </div>
        </Notice>
      )}

      {/* planc step 6a: on/off and the key as rows in one list ("Show the panel" left of the switch); the notes under their row */}
      <Card>
        <Rows>
          <SettingRow
            searchId="quickpanel.toggle"
            icon={LayoutGrid}
            title={t('quickpanel.card.title')}
            help={f.hotkey ? t('quickpanel.card.desc', { key: pretty(f.hotkey) }) : t('quickpanel.card.descNoKey')}
            extra={snap.safeMode && <Notice tone="info">{t('quickpanel.card.safeMode')}</Notice>}
          >
            <AsyncButton size="small" icon={snap.visible ? EyeOff : Eye} onRun={() => take(t('quickpanel.run.open'), () => invoke('quickpanel:open', !snap.visible))}>
              {snap.visible ? t('quickpanel.card.close') : t('quickpanel.card.open')}
            </AsyncButton>
            <Switch checked={f.enabled} label={t('quickpanel.card.title')} onChange={(v) => void take(t('quickpanel.run.toggle'), () => invoke('quickpanel:set', { enabled: v }))} />
          </SettingRow>
          <SettingRow
            searchId="quickpanel.key"
            icon={Keyboard}
            title={t('quickpanel.card.keyInput')}
            desc={keyHint.line}
            more={
              <div className="stack tight">
                {keyHint.more && <span>{keyHint.more}</span>}
                <span>{t('quickpanel.card.openHint')}</span>
                <span>
                  {t('quickpanel.card.fullscreen')} {t('quickpanel.card.focus')}
                </span>
              </div>
            }
            extra={
              f.enabled &&
              ((!snap.safeMode && snap.hotkeyProblem) || snap.hotkeyWarning) && (
                <div className="stack tight">
                  {!snap.safeMode && snap.hotkeyProblem && (
                    <Notice tone="warn" title={t('quickpanel.card.keyProblem')}>
                      {snap.hotkeyProblem}
                    </Notice>
                  )}
                  {snap.hotkeyWarning && <Notice tone="warn">{snap.hotkeyWarning}</Notice>}
                </div>
              )
            }
          >
            <Button size="small" variant="ghost" disabled={f.hotkey === null} onClick={() => void take(t('quickpanel.run.hotkey'), () => invoke('quickpanel:setHotkey', null))}>
              {t('quickpanel.card.clearKey')}
            </Button>
            <HotkeyInput
              label={t('quickpanel.card.keyInput')}
              value={f.hotkey ?? ''}
              emptyText={t('quickpanel.card.keyEmpty')}
              onChange={(a) => void take(t('quickpanel.run.hotkey'), () => invoke('quickpanel:setHotkey', a))}
            />
          </SettingRow>
        </Rows>
      </Card>
      <TilesCard snap={snap} save={save} />

      <QuickPanelPadCard />

      <Level min="debug">
        <DiagnosticsCard snap={snap} />
      </Level>
    </div>
  )
}

function TileState({ v }: { v: QpTileView }): ReactNode {
  return <StatusChip tone={!v.available ? 'off' : v.on === null ? 'info' : v.on ? 'on' : 'off'}>{v.state}</StatusChip>
}

function TilesCard({ snap, save }: { snap: QpSnapshot; save: (p: QpPatch) => Promise<boolean> }): ReactNode {
  const t = useT()
  const f = snap.file
  const shown = f.tiles.filter((x) => x.show).length
  return (
    <Card searchId="quickpanel.tiles" min="advanced" title={t('quickpanel.card.tilesTitle')} icon={ListOrdered}>
      <div className="stack tight">
        <p className="small muted" style={{ margin: 0 }}>
          {t('quickpanel.card.tilesHint')}
        </p>
        {shown === 0 && <Notice tone="warn">{t('quickpanel.card.noneShown')}</Notice>}
        <ol className="qp-tiles">
          {f.tiles.map((x, i) => {
            const v = snap.tiles.find((tv) => tv.id === x.id)
            const label = t(`quickpanel.tile.${x.id}`)
            return (
              <li key={x.id} className="qp-tile-row">
                <CheckRow label={label} desc={v ? <TileState v={v} /> : undefined} checked={x.show} onChange={(show) => void save({ tiles: f.tiles.map((y) => (y.id === x.id ? { ...y, show } : y)) })} />
                <div className="qp-move">
                  <Button size="small" variant="ghost" iconOnly icon={ArrowUp} aria-label={t('quickpanel.card.moveUp', { tile: label })} disabled={i === 0} onClick={() => void save({ tiles: moveTile(f.tiles, x.id, -1) })} />
                  <Button size="small" variant="ghost" iconOnly icon={ArrowDown} aria-label={t('quickpanel.card.moveDown', { tile: label })} disabled={i === f.tiles.length - 1} onClick={() => void save({ tiles: moveTile(f.tiles, x.id, 1) })} />
                </div>
              </li>
            )
          })}
        </ol>
      </div>
    </Card>
  )
}

function DiagnosticsCard({ snap }: { snap: QpSnapshot }): ReactNode {
  const t = useT()
  const d = snap.diag
  const rows: [string, string][] = [
    [t('quickpanel.debug.hotkeyActive'), snap.hotkeyActive ? t('quickpanel.debug.yes') : t('quickpanel.debug.no')],
    [t('quickpanel.debug.opens'), String(d.opens)],
    [t('quickpanel.debug.shownAt'), d.lastShownAt ?? '-'],
    [t('quickpanel.debug.hiddenAt'), d.lastHiddenAt ? `${d.lastHiddenAt} (${d.lastHideReason ?? '-'})` : '-'],
    [t('quickpanel.debug.focus'), `${d.foregroundBefore ?? '-'} -> ${d.foregroundWhileShown ?? '-'} (${d.focusKept === null ? '?' : d.focusKept ? t('quickpanel.debug.kept') : t('quickpanel.debug.lost')})`],
    [t('quickpanel.debug.focusable'), String(d.focusable)],
    [t('quickpanel.debug.bounds'), d.bounds ? `${d.bounds.x},${d.bounds.y} ${d.bounds.width}x${d.bounds.height}` : '-'],
    [t('quickpanel.debug.nav'), d.navRegistered.join(' ') || '-'],
    [t('quickpanel.debug.navProblems'), d.navProblems.join('; ') || '-'],
    [t('quickpanel.debug.poll'), `${d.pollMs} ms`],
    [t('quickpanel.debug.lastAction'), d.lastAction ? `${d.lastAction.tileId} ${d.lastAction.kind ?? '-'} (${d.lastAction.via}) ${d.lastAction.at}${d.lastAction.error ? `: ${d.lastAction.error}` : ''}` : '-']
  ]
  return (
    <Card searchId="quickpanel.debug" title={t('quickpanel.debug.title')} icon={Bug}>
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
