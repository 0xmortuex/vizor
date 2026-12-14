/**
 * Soundboard tab: the in-game soundboard overlay (hold a key in a game, pick a pad, let go).
 *   Basic: on/off, the hold key, a preview and what it cannot do (exclusive fullscreen).
 *   Advanced: size, position, opacity and which pads.
 *   Debug: what the window and the focus did the last time it was shown.
 * The state comes from the main process (sboverlay:get / sboverlay:state).
 */
import { Fragment, useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Eye, Keyboard, LayoutGrid, Bug, Palette } from 'lucide-react'
import { invoke, on, errorMessage } from '../../api'
import { Rows, SettingRow } from '../../components/ds'
import { AsyncButton, Button, Card, CheckRow, Field, HotkeyInput, Notice, Segmented, Spinner, Switch } from '../../components/ui'
import { pretty } from '../../format'
import { useI18n, useT } from '../../i18n'
import { Level } from '../../levels'
import { SBO_MAX_PADS, SBO_OPACITY, SBO_PAD_MODES, SBO_POSITIONS, SBO_SIZES, type SboPatch, type SboSnapshot } from '../../../../shared/sboverlay'
import type { SoundsSnapshot } from '../../../../shared/sounds'
import { Slider } from '../../components/controls'
import { splitHelp } from '../../../../shared/layout'

type Run = <T>(label: string, action: () => Promise<T>, okText?: string) => Promise<T | undefined>

function useSbOverlay(): { snap: SboSnapshot | null; setSnap: (s: SboSnapshot) => void; loadError: string | null } {
  const [snap, setSnap] = useState<SboSnapshot | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  useEffect(() => {
    let active = true
    const off = on('sboverlay:state', (s) => {
      if (active) setSnap(s)
    })
    invoke('sboverlay:get').then(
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

export function SbOverlayCard({ run, sounds }: { run: Run; sounds: SoundsSnapshot }): ReactNode {
  const t = useT()
  const { snap, setSnap, loadError } = useSbOverlay()
  const take = useCallback(
    async (label: string, action: () => Promise<SboSnapshot>): Promise<boolean> => {
      const s = await run(label, action)
      if (s) setSnap(s)
      return s !== undefined
    },
    [run, setSnap]
  )
  if (loadError) {
    return (
      <Notice tone="danger" title={t('sboverlay.card.title')}>
        {loadError}
      </Notice>
    )
  }
  if (!snap) return <Spinner label={t('sboverlay.card.title')} />
  const f = snap.file
  const save = (patch: SboPatch): Promise<boolean> => take(t('sboverlay.run.save'), () => invoke('sboverlay:set', patch))
  const noFavourites = f.padMode === 'favourites' && !sounds.file.sounds.some((s) => s.favourite)
  const keyHint = splitHelp(t('sboverlay.card.keyHint'))

  return (
    <div className="stack" style={{ gap: 16 }}>
      {snap.loadError && (
        <Notice tone="danger" title={t('sboverlay.card.loadError')}>
          {snap.loadError}
          <div style={{ marginTop: 8 }}>
            <Button size="small" variant="danger" onClick={() => void take(t('sboverlay.run.reset'), () => invoke('sboverlay:resetBroken'))}>
              {t('sboverlay.card.startFresh')}
            </Button>
          </div>
        </Notice>
      )}

      {/* planc: on/off and the hold key as rows in one list (as the quick panel); the warnings under their row */}
      <Card>
        <Rows>
          <SettingRow
            searchId="sboverlay.toggle"
            icon={LayoutGrid}
            title={t('sboverlay.card.title')}
            help={f.hotkey ? t('sboverlay.card.desc', { key: pretty(f.hotkey) }) : t('sboverlay.card.descNoKey')}
            extra={snap.safeMode && <Notice tone="info">{t('sboverlay.card.safeMode')}</Notice>}
          >
            <Switch checked={f.enabled} label={t('sboverlay.card.title')} onChange={(v) => void take(t('sboverlay.run.toggle'), () => invoke('sboverlay:set', { enabled: v }))} />
          </SettingRow>
          <SettingRow
            searchId="sboverlay.key"
            icon={Keyboard}
            title={t('sboverlay.card.key')}
            desc={keyHint.line} // planc: one "More" for the hint's rest and the preview/fullscreen notes
            more={
              <div className="stack tight">
                {keyHint.more && <span>{keyHint.more}</span>}
                <span>{t('sboverlay.card.previewHint')}</span>
                <span>
                  {t('sboverlay.card.fullscreen')} {t('sboverlay.card.focus')}
                </span>
              </div>
            }
            extra={
              ((f.enabled && !snap.safeMode && snap.hotkeyProblem) || snap.pads.length === 0 || noFavourites) && (
                <div className="stack tight">
                  {f.enabled && !snap.safeMode && snap.hotkeyProblem && (
                    <Notice tone="warn" title={t('sboverlay.card.keyProblem')}>
                      {snap.hotkeyProblem}
                    </Notice>
                  )}
                  {snap.pads.length === 0 && !noFavourites && <Notice tone="warn">{t('sboverlay.card.noPads')}</Notice>}
                  {noFavourites && <Notice tone="warn">{t('sboverlay.card.noFavourites')}</Notice>}
                </div>
              )
            }
          >
            <div className="row" data-search-id="sboverlay.keyField" style={{ gap: 8 }}>
              <Button size="small" variant="ghost" disabled={f.hotkey === null} onClick={() => void take(t('sboverlay.run.hotkey'), () => invoke('sboverlay:setHotkey', null))}>
                {t('sboverlay.card.clearKey')}
              </Button>
              <HotkeyInput
                label={t('sboverlay.card.keyInput')}
                value={f.hotkey ?? ''}
                emptyText={t('sboverlay.card.keyEmpty')}
                onChange={(a) => void take(t('sboverlay.run.hotkey'), () => invoke('sboverlay:setHotkey', a))}
              />
            </div>
            <AsyncButton size="small" icon={Eye} onRun={() => take(t('sboverlay.run.preview'), () => invoke('sboverlay:preview'))}>
              {t('sboverlay.card.preview')}
            </AsyncButton>
          </SettingRow>
        </Rows>
      </Card>

      <Level min="advanced">
        <div className="grid cols-2">
          <LookCard snap={snap} save={save} />
          <PadsCard snap={snap} sounds={sounds} save={save} />
        </div>
      </Level>

      <Level min="debug">
        <DiagnosticsCard snap={snap} />
      </Level>
    </div>
  )
}

function LookCard({ snap, save }: { snap: SboSnapshot; save: (p: SboPatch) => Promise<boolean> }): ReactNode {
  const { t, fmt } = useI18n()
  const f = snap.file
  const positionId = useId()
  const opacityId = useId()
  const [draft, setDraft] = useState<number | null>(null)
  const timer = useRef<number | null>(null)
  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current)
    },
    []
  )
  const opacity = Math.round((draft ?? f.opacity) * 100)
  return (
    <Card searchId="sboverlay.look" title={t('sboverlay.look.title')} icon={Palette}>
      <div className="stack">
        <Field label={t('sboverlay.look.size')}>
          <Segmented label={t('sboverlay.look.size')} value={f.size} onChange={(v) => void save({ size: v })} options={SBO_SIZES.map((s) => ({ value: s, label: t(`sboverlay.size.${s}`) }))} />
        </Field>
        <Field label={t('sboverlay.look.position')} htmlFor={positionId}>
          <select id={positionId} className="input" value={f.position} onChange={(e) => void save({ position: e.target.value as SboSnapshot['file']['position'] })}>
            {SBO_POSITIONS.map((p) => (
              <option key={p} value={p}>
                {t(`sboverlay.pos.${p}`)}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t('sboverlay.look.opacity', { value: fmt.percent(opacity) })} htmlFor={opacityId}>
          <Slider
            id={opacityId}
            min={SBO_OPACITY.min * 100}
            max={SBO_OPACITY.max * 100}
            step={5}
            value={opacity}
            aria-valuetext={fmt.percent(opacity)}
            onChange={(e) => {
              const v = Number(e.target.value) / 100
              setDraft(v)
              if (timer.current !== null) window.clearTimeout(timer.current)
              timer.current = window.setTimeout(() => {
                timer.current = null
                void save({ opacity: v }).finally(() => setDraft((d) => (d === v ? null : d)))
              }, 150)
            }}
          />
        </Field>
      </div>
    </Card>
  )
}

function PadsCard({ snap, sounds, save }: { snap: SboSnapshot; sounds: SoundsSnapshot; save: (p: SboPatch) => Promise<boolean> }): ReactNode {
  const t = useT()
  const f = snap.file
  const full = f.chosen.length >= SBO_MAX_PADS
  return (
    <Card searchId="sboverlay.pads" title={t('sboverlay.pads.title')} icon={LayoutGrid}>
      <div className="stack">
        <p className="small muted" style={{ margin: 0 }}>
          {t('sboverlay.pads.desc')}
        </p>
        <Segmented label={t('sboverlay.pads.mode')} value={f.padMode} onChange={(v) => void save({ padMode: v })} options={SBO_PAD_MODES.map((m) => ({ value: m, label: t(`sboverlay.mode.${m}`) }))} />
        {f.padMode === 'chosen' && (
          <>
            <p className="small muted" style={{ margin: 0 }}>
              {full ? t('sboverlay.pads.full') : t('sboverlay.pads.chooseHint')}
            </p>
            <div className="stack" style={{ gap: 4, maxHeight: 260, overflowY: 'auto' }}>
              {sounds.file.sounds.map((s) => {
                const on = f.chosen.includes(s.id)
                return (
                  <CheckRow
                    key={s.id}
                    label={s.name}
                    checked={on}
                    disabled={!on && full}
                    onChange={(v) => void save({ chosen: v ? [...f.chosen, s.id] : f.chosen.filter((id) => id !== s.id) })}
                  />
                )
              })}
            </div>
          </>
        )}
        <div>
          <div className="small" style={{ fontWeight: 600, marginBottom: 4 }}>
            {t('sboverlay.pads.order')}
          </div>
          {snap.pads.length === 0 ? (
            <p className="small muted" style={{ margin: 0 }}>
              {t('sboverlay.debug.none')}
            </p>
          ) : (
            <ol className="small" style={{ margin: 0, paddingLeft: 18 }}>
              {snap.pads.map((p) => (
                <li key={p.soundId} style={{ listStyle: 'none', marginLeft: -18 }}>
                  {t('sboverlay.pads.item', { key: p.key, name: p.missing ? t('sboverlay.pads.missing', { name: p.name }) : p.name })}
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>
    </Card>
  )
}

function DiagnosticsCard({ snap }: { snap: SboSnapshot }): ReactNode {
  const { t, fmt } = useI18n()
  const d = snap.diag
  const when = (iso: string | null): string => (iso === null ? t('sboverlay.debug.never') : `${fmt.date(new Date(iso))} ${fmt.time(new Date(iso))}`)
  const yesNo = (v: boolean | null): string => (v === null ? t('sboverlay.debug.unknown') : v ? t('sboverlay.debug.yes') : t('sboverlay.debug.no'))
  const rows: [string, string][] = [
    [t('sboverlay.debug.registered'), yesNo(snap.hotkeyActive)],
    [t('sboverlay.debug.presses'), fmt.number(d.presses)],
    [t('sboverlay.debug.shownAt'), when(d.lastShownAt)],
    [t('sboverlay.debug.hiddenAt'), when(d.lastHiddenAt)],
    [t('sboverlay.debug.hideReason'), d.lastHideReason === null ? t('sboverlay.debug.unknown') : t(`sboverlay.reason.${d.lastHideReason}`)],
    [t('sboverlay.debug.shownMs'), d.shownMs === null ? t('sboverlay.debug.unknown') : t('sboverlay.debug.ms', { value: fmt.number(d.shownMs) })],
    [t('sboverlay.debug.fgBefore'), d.foregroundBefore === null ? t('sboverlay.debug.unknown') : String(d.foregroundBefore)],
    [t('sboverlay.debug.fgWhile'), d.foregroundWhileShown === null ? t('sboverlay.debug.unknown') : String(d.foregroundWhileShown)],
    [t('sboverlay.debug.focusKept'), yesNo(d.focusKept)],
    [t('sboverlay.debug.focusable'), yesNo(d.focusable)],
    [t('sboverlay.debug.bounds'), d.bounds === null ? t('sboverlay.debug.unknown') : t('sboverlay.debug.boundsValue', { x: d.bounds.x, y: d.bounds.y, width: d.bounds.width, height: d.bounds.height })],
    [t('sboverlay.debug.holdKeys'), d.holdKeys.length === 0 ? t('sboverlay.debug.none') : d.holdKeys.map((vk) => `0x${vk.toString(16).toUpperCase()}`).join(', ')],
    [t('sboverlay.debug.pollMs'), t('sboverlay.debug.ms', { value: fmt.number(d.pollMs) })],
    [t('sboverlay.debug.digits'), d.digitsRegistered.length === 0 ? t('sboverlay.debug.none') : d.digitsRegistered.join(', ')],
    [t('sboverlay.debug.digitProblems'), d.digitProblems.length === 0 ? t('sboverlay.debug.none') : d.digitProblems.map((p) => p.reason).join(' ')],
    [
      t('sboverlay.debug.lastPick'),
      d.lastPick === null ? t('sboverlay.debug.never') : t('sboverlay.debug.lastPickValue', { name: d.lastPick.name, via: t(`sboverlay.debug.via.${d.lastPick.via}`), at: when(d.lastPick.at) })
    ],
    [t('sboverlay.debug.lastPickError'), d.lastPick?.error ?? t('sboverlay.debug.none')],
    [t('sboverlay.debug.lastError'), d.lastError ?? t('sboverlay.debug.none')]
  ]
  return (
    <Card searchId="sboverlay.debug" title={t('sboverlay.debug.title')} icon={Bug} min="debug">
      <p className="small muted" style={{ marginTop: 0 }}>
        {t('sboverlay.debug.desc')}
      </p>
      <dl className="kv">
        {rows.map(([k, v]) => (
          <Fragment key={k}>
            <dt>{k}</dt>
            <dd className="mono">{v}</dd>
          </Fragment>
        ))}
      </dl>
    </Card>
  )
}
