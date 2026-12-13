/**
 * hotkeys: Settings › All keyboard shortcuts. Every Vizor hotkey in one table, grouped by feature, with what is
 * wrong with a key in plain words (two actions on it, another program holds it, Windows or a common program
 * uses it). "Open its page" opens the feature's own setting through the search's reveal.
 * hotkeyedit: a row whose feature hands in a setter can be changed right here (the HotkeyInput recorder) or
 * cleared. Saving goes through `hotkeys:set`, which calls that feature's own setter: no second copy of a key.
 * Before saving, the list's own conflict check runs on the new keys (previewKey): another Vizor action on them
 * asks to clear that one first; a Windows or common-program combination warns and still allows.
 * The list and its checks: src/shared/hotkey-registry.ts and src/main/hotkey-registry.ts.
 */
import { Fragment, useCallback, useEffect, useState, type ReactNode } from 'react'
import { CircleAlert, Keyboard, RefreshCw, TriangleAlert } from 'lucide-react'
import { groupByFeature, keyCaps, normalizeHotkey, previewKey, type HotkeyConflict, type HotkeyOverview, type HotkeyRegistration, type HotkeyRow, type KnownComboId } from '../../../shared/hotkey-registry'
import { translate } from '../../../shared/i18n'
import { levelAllows } from '../../../shared/levels'
import { errorMessage, invoke, on } from '../api'
import { StatusChip, type ChipTone, HelpLine } from '../components/ds' // layout
import { Button, Card, HotkeyInput, Notice } from '../components/ui'
import { useI18n } from '../i18n'
import { Level, useLevel } from '../levels'
import { registeredSearch, revealAnchor, type SettingDef } from '../search'
import { requestSearchTab } from '../search/tabs'
import { useApp } from '../state'
import './hotkeys-card.css'

const TONE: Record<HotkeyRegistration, ChipTone> = { registered: 'on', failed: 'danger', blocked: 'warn', 'safe-mode': 'off', off: 'off', 'in-app': 'info' }

function Caps({ accel }: { accel: string }): ReactNode {
  return (
    <span className="hk-caps">
      {keyCaps(accel).map((k, i) => (
        <kbd key={i}>{k}</kbd>
      ))}
    </span>
  )
}

const plain = (accel: string): string => keyCaps(accel).join('+')

/** hotkeyedit: new keys that need an answer before they are saved. */
interface Pending {
  id: string
  accelerator: string
  /** Other Vizor actions on the new keys. */
  clashes: HotkeyRow[]
  known: KnownComboId | null
}

function settingDef(id: string): SettingDef | null {
  const d = registeredSearch().find((x) => x.id === id)
  return d && d.kind === 'setting' ? d : null
}

export function HotkeysCard(): ReactNode {
  const { t, lang } = useI18n()
  const { run, go, setAudioTab, status } = useApp()
  const lv = useLevel()
  const [overview, setOverview] = useState<HotkeyOverview | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState<Pending | null>(null) // hotkeyedit
  const [cleared, setCleared] = useState<string | null>(null) // hotkeyedit

  const load = useCallback(
    () =>
      invoke('hotkeys:overview').then(
        (o) => {
          setOverview(o)
          setError(null)
        },
        (err: unknown) => {
          setError(errorMessage(err))
          throw err
        }
      ),
    []
  )

  // The overlay / gamma / crosshair results come with the status; the other features push their own state.
  const coreKey = JSON.stringify(status.hotkeys)
  useEffect(() => {
    load().catch((err: unknown) => console.error('hotkeys: the list could not be read', err))
  }, [coreKey, load])
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const again = (): void => {
      clearTimeout(timer)
      timer = setTimeout(() => load().catch((err: unknown) => console.error('hotkeys: the list could not be read', err)), 250)
    }
    const offs = [on('data', again), on('quick:state', again), on('voice:state', again), on('screen:color', again), on('voicefx:state', again), on('sboverlay:state', again), on('sounds:snapshot', again), on('obs:state', again)] // obs: obs:state
    return () => {
      clearTimeout(timer)
      for (const off of offs) off()
    }
  }, [load])

  const label = (r: HotkeyRow): string => translate(lang, r.label, r.labelVars)
  const byId = new Map((overview?.rows ?? []).map((r) => [r.id, r]))

  const conflictText = (r: HotkeyRow, c: HotkeyConflict): string => {
    const keys = plain(r.accelerator)
    switch (c.kind) {
      case 'duplicate':
        if (r.scope === 'app') return t('hotkeys.conflict.inApp', { keys })
        return t('hotkeys.conflict.duplicate', { keys, others: c.with.map((id) => { const o = byId.get(id); return o ? label(o) : id }).join(', ') })
      case 'taken':
        return t('hotkeys.conflict.taken', { keys })
      case 'known':
        return t('hotkeys.conflict.known', { keys, what: translate(lang, `hotkeys.known.${c.combo}`) })
    }
  }

  const change = (r: HotkeyRow, def: SettingDef): void => {
    void run(t('hotkeys.changeRun'), async () => {
      if (!levelAllows(lv.level, def.min)) await lv.raiseTo(def.min)
      if (def.audioTab) setAudioTab(def.audioTab)
      if (def.tab) requestSearchTab(def.page, def.tab)
      go(def.page)
      if (def.anchor) await revealAnchor(def.anchor, t('ui.search.anchorMissing', { title: label(r), page: t(`shell.nav.${def.page}`) }))
    })
  }

  const changeCell = (r: HotkeyRow): ReactNode => {
    if (r.settingId === null) return <span className="small muted">{t('hotkeys.fixed')}</span>
    const def = settingDef(r.settingId)
    if (!def) return <span className="small" role="note">{t('hotkeys.notFound')}</span>
    const raise = !levelAllows(lv.level, def.min)
    return (
      <Button size="small" variant="ghost" aria-label={t('hotkeys.changeLabel', { action: label(r) })} onClick={() => change(r, def)}>
        {raise ? t('hotkeys.changeRaise', { level: t(`ui.level.${def.min}`) }) : t('hotkeys.change')}
      </Button>
    )
  }

  // ---- hotkeyedit: editing in the list ------------------------------------------------------------

  /** Clears the other actions on the keys (after the person said yes), then saves; the answer is the new list. */
  const save = (r: HotkeyRow, accelerator: string, clear: readonly HotkeyRow[]): void => {
    setPending(null)
    setCleared(null)
    void run(t('hotkeys.edit.saveRun'), async () => {
      for (const o of clear) setOverview(await invoke('hotkeys:set', o.id, null))
      try {
        setOverview(await invoke('hotkeys:set', r.id, accelerator))
      } catch (err) {
        if (clear.length === 0) throw err
        throw new Error(t('hotkeys.edit.partial', { others: clear.map(label).join(', '), keys: plain(accelerator), action: label(r), error: errorMessage(err) }), { cause: err })
      }
    })
  }

  const propose = (r: HotkeyRow, accelerator: string): void => {
    if (!overview || normalizeHotkey(accelerator) === r.normalized) return
    const p = previewKey(overview.rows, r.id, accelerator)
    const clashes = p.clashes.map((id) => {
      const o = byId.get(id)
      if (!o) throw new Error(`hotkeys: the clashing row ${id} is not in the list`)
      return o
    })
    if (clashes.length === 0 && p.known === null) save(r, accelerator, [])
    else setPending({ id: r.id, accelerator, clashes, known: p.known })
  }

  const clear = (r: HotkeyRow): void => {
    setPending(null)
    setCleared(null)
    void run(t('hotkeys.edit.clearRun'), async () => {
      setOverview(await invoke('hotkeys:set', r.id, null))
      setCleared(t('hotkeys.edit.cleared', { action: label(r) }))
    })
  }

  const keysCell = (r: HotkeyRow): ReactNode => {
    if (r.edit === undefined) return <Caps accel={r.accelerator} />
    return (
      <div className="hk-edit">
        <HotkeyInput value={r.accelerator} label={t('hotkeys.edit.label', { action: label(r) })} onChange={(a) => propose(r, a)} />
        {r.edit === 'change-or-clear' && (
          <Button size="small" variant="ghost" aria-label={t('hotkeys.edit.clearLabel', { action: label(r) })} onClick={() => clear(r)}>
            {t('hotkeys.edit.clear')}
          </Button>
        )}
      </div>
    )
  }

  const prompt = (r: HotkeyRow, p: Pending): ReactNode => {
    const keys = plain(p.accelerator)
    const blocker = p.clashes.find((o) => o.edit !== 'change-or-clear')
    const others = p.clashes.map(label).join(', ')
    const cancel = (): void => setPending(null)
    return (
      <tr className="hk-prompt-row">
        <td colSpan={4}>
          <div
            className="hk-prompt"
            role="group"
            aria-label={t('hotkeys.edit.promptLabel', { keys, action: label(r) })}
            onKeyDown={(e) => {
              if (e.key === 'Escape') cancel()
            }}
          >
            {p.clashes.length > 0 && (
              <div className="hk-conflict" data-tone="danger">
                <CircleAlert size={14} aria-hidden="true" />
                <span>{blocker ? t('hotkeys.edit.clashFixed', { keys, other: label(blocker) }) : `${t('hotkeys.edit.clash', { keys, others })} ${t('hotkeys.edit.clashAsk', { others })}`}</span>
              </div>
            )}
            {p.known && (
              <div className="hk-conflict" data-tone="warn">
                <TriangleAlert size={14} aria-hidden="true" />
                <span>{t('hotkeys.conflict.known', { keys, what: translate(lang, `hotkeys.known.${p.known}`) })}</span>
              </div>
            )}
            <div className="row hk-prompt-actions">
              {!blocker && (
                <Button size="small" variant={p.clashes.length > 0 ? 'danger' : 'primary'} autoFocus onClick={() => save(r, p.accelerator, p.clashes)}>
                  {p.clashes.length > 0 ? t('hotkeys.edit.useAnyway') : t('hotkeys.edit.saveAnyway')}
                </Button>
              )}
              <Button size="small" autoFocus={Boolean(blocker)} onClick={cancel}>
                {t('hotkeys.edit.cancel')}
              </Button>
            </div>
          </div>
        </td>
      </tr>
    )
  }

  const alsoHeld = (r: HotkeyRow): string | null => {
    const extra = r.alsoUses ?? []
    const first = extra[0]
    const last = extra[extra.length - 1]
    if (first === undefined || last === undefined) return null
    return t('hotkeys.alsoHeld', { keys: first === last ? plain(first) : `${plain(first)} … ${plain(last)}` })
  }

  const groups = overview ? groupByFeature(overview.rows) : []

  return (
    <Card
      className="span-all hk-card"
      title={t('hotkeys.title')}
      icon={Keyboard}
      searchId="hotkeys.overview"
      actions={
        <Button size="small" variant="ghost" icon={RefreshCw} onClick={() => void run(t('hotkeys.refreshRun'), load)}>
          {t('hotkeys.refresh')}
        </Button>
      }
    >
      <div className="stack">
        <div className="muted small"><HelpLine text={t('hotkeys.desc')} /></div> {/* layout: the text diet */}
        {error && <Notice tone="danger">{t('hotkeys.loadFailed', { error })}</Notice>}
        {cleared && <Notice tone="ok">{cleared}</Notice>}
        {overview && (
          <>
            {overview.safeMode && <Notice tone="info">{t('hotkeys.safeMode')}</Notice>}
            {overview.conflictCount === 0 ? <Notice tone="ok">{t('hotkeys.allClear')}</Notice> : <Notice tone="warn">{t('hotkeys.needsLook', { count: overview.conflictCount })}</Notice>}
            {groups.length === 0 ? (
              <p className="muted">{t('hotkeys.empty')}</p>
            ) : (
              <div className="hk-scroll">
                <table className="table hk-table">
                  <thead>
                    <tr>
                      <th scope="col">{t('hotkeys.col.action')}</th>
                      <th scope="col">{t('hotkeys.col.keys')}</th>
                      <th scope="col">{t('hotkeys.col.state')}</th>
                      <th scope="col">
                        <span className="sr-only">{t('hotkeys.col.change')}</span>
                      </th>
                    </tr>
                  </thead>
                  {groups.map((g) => (
                    <tbody key={g.feature}>
                      <tr className="hk-group">
                        <th scope="rowgroup" colSpan={4}>
                          {t(`hotkeys.feature.${g.feature}`)}
                        </th>
                      </tr>
                      {g.rows.map((r) => {
                        const worst = r.conflicts.some((c) => c.kind !== 'known') ? 'danger' : r.conflicts.length > 0 ? 'warn' : undefined
                        const held = alsoHeld(r)
                        return (
                          <Fragment key={r.id}>
                            <tr className="hk-row" data-conflict={worst} data-editing={pending?.id === r.id || undefined}>
                              <td>
                                <div className="hk-action">{label(r)}</div>
                                <div className="small muted">{t(r.scope === 'app' ? 'hotkeys.scope.app' : 'hotkeys.scope.global')}</div>
                                {r.conflicts.map((c, i) => (
                                  <div key={i} className="hk-conflict small" data-tone={c.kind === 'known' ? 'warn' : 'danger'}>
                                    {c.kind === 'known' ? <TriangleAlert size={14} aria-hidden="true" /> : <CircleAlert size={14} aria-hidden="true" />}
                                    <span>{conflictText(r, c)}</span>
                                  </div>
                                ))}
                                {r.registration === 'blocked' && r.problem && r.conflicts.length === 0 && <div className="small muted">{r.problem}</div>}
                              </td>
                              <td>
                                {keysCell(r)}
                                {held && <div className="small muted">{held}</div>}
                              </td>
                              <td>
                                <StatusChip tone={TONE[r.registration]}>{t(`hotkeys.reg.${r.registration}`)}</StatusChip>
                              </td>
                              <td className="hk-change">{changeCell(r)}</td>
                            </tr>
                            {pending?.id === r.id && prompt(r, pending)}
                          </Fragment>
                        )
                      })}
                    </tbody>
                  ))}
                </table>
              </div>
            )}

            <Level min="debug">
              <details className="hk-debug">
                <summary>{t('hotkeys.debug.title')}</summary>
                <div className="hk-scroll">
                  <table className="table hk-debug-table">
                    <thead>
                      <tr>
                        <th scope="col">{t('hotkeys.debug.id')}</th>
                        <th scope="col">{t('hotkeys.debug.raw')}</th>
                        <th scope="col">{t('hotkeys.debug.normalized')}</th>
                        <th scope="col">{t('hotkeys.debug.registration')}</th>
                        <th scope="col">{t('hotkeys.debug.problem')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {overview.rows.map((r) => (
                        <tr key={r.id}>
                          <td><code>{r.id}</code></td>
                          <td><code>{r.accelerator}</code></td>
                          <td><code>{r.normalized}</code></td>
                          <td><code>{r.registration}</code></td>
                          <td className="small">{r.problem ?? '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <h3 className="hk-debug-head">{t('hotkeys.debug.records')}</h3>
                {overview.records.length === 0 ? (
                  <p className="small muted">{t('hotkeys.debug.noRecords')}</p>
                ) : (
                  <ul className="hk-records small">
                    {overview.records.map((rec) => (
                      <li key={`${rec.accelerator}-${rec.at}`}>
                        <code>{rec.accelerator}</code> → {rec.ok ? t('hotkeys.debug.ok') : t('hotkeys.debug.refused')} · {new Date(rec.at).toLocaleTimeString(lang)}
                      </li>
                    ))}
                  </ul>
                )}
              </details>
            </Level>
          </>
        )}
      </div>
    </Card>
  )
}
