/**
 * nvprofile: "NVIDIA driver settings" in a game's options on the Games page. Shows nothing on a PC without
 * an NVIDIA card. Basic: Low Latency Mode and the frame rate cap. Advanced: power management, texture
 * filtering, vertical sync, the global shader cache size and (unofficial) Resizable BAR. Debug: the setting
 * ids and raw values. Each change goes through the admin helper and is listed in Doctor › History; Undo puts
 * the earlier state back exactly. Read once when opened (reading the driver's settings takes a moment), and
 * again after every change or on "Read again".
 */
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import {
  CUSTOM,
  DWORD_MAX,
  hex,
  NV_DEFAULT,
  NV_GROUP_DEFS,
  NV_ID_NAMES,
  TEXTURE,
  VSYNC,
  effectiveValue,
  type NvGroup,
  type NvGroupView,
  type NvProfileSnapshot,
  type NvSource,
  type NvValue
} from '../../../../shared/nvprofile'
import type { GameProfile } from '../../../../shared/schemas'
import { errorMessage, invoke } from '../../api'
import { useT } from '../../i18n'
import { Level } from '../../levels'
import { useApp } from '../../state'
import { HelpLine, LevelTag, StatusChip } from '../../components/ds' // pplay: HelpLine
import { GameBlockHead } from '../pplay/GameBlockHead' // pplay
import { AsyncButton, Button, Field, Notice } from '../../components/ui'
import './nvprofile.css'

type T = ReturnType<typeof useT>

/** Common caps offered for the frame rate limiter (any other value already set is listed too). */
const FPS_PRESETS = [30, 60, 72, 75, 90, 100, 120, 141, 144, 160, 165, 180, 200, 237, 240, 300, 360]
const GB = 1024 * 1024 * 1024

function choiceLabel(group: NvGroup, value: string, t: T): string {
  const n = Number(value)
  switch (group) {
    case 'lowLatency':
      return t(`nvprofile.ll.${value as 'off' | 'on' | 'ultra'}`)
    case 'fpsCap':
      return n === 0 ? t('nvprofile.fps.off') : t('nvprofile.fps.n', { n })
    case 'power':
      return n === 0 ? t('nvprofile.power.adaptive') : n === 1 ? t('nvprofile.power.max') : t('nvprofile.power.normal')
    case 'texture':
      return n === TEXTURE.HIGH_QUALITY ? t('nvprofile.texture.hq') : n === TEXTURE.QUALITY ? t('nvprofile.texture.q') : n === TEXTURE.PERFORMANCE ? t('nvprofile.texture.p') : t('nvprofile.texture.hp')
    case 'vsync':
      return n === VSYNC.APP ? t('nvprofile.vsync.app') : n === VSYNC.OFF ? t('nvprofile.vsync.off') : n === VSYNC.ON ? t('nvprofile.vsync.on') : t('nvprofile.vsync.fast')
    case 'shaderCache':
      return n === 0 ? t('nvprofile.size.off') : n === DWORD_MAX ? t('nvprofile.size.unlimited') : n >= 1024 ? t('nvprofile.size.gb', { n: n / 1024 }) : t('nvprofile.size.mb', { n })
    case 'rbar':
      return n === 1 ? t('nvprofile.rbar.on') : t('nvprofile.rbar.off')
    case 'rbarSize':
      return t('nvprofile.size.gb', { n: n / GB })
  }
}

function rawText(v: NvValue | null): string {
  if (v === null) return '—'
  return v.type === 'other' ? `type ${v.typeCode}` : `0x${v.type === 'qword' ? v.value.toString(16).toUpperCase().padStart(16, '0') : hex(v.value)} (${v.type})`
}

const SOURCE_TONE: Record<NvSource, 'off' | 'info' | 'ok' | 'warn'> = { default: 'off', nvidia: 'info', user: 'ok', mixed: 'warn' }

export function NvProfileCard({ game }: { game: GameProfile }): ReactNode {
  const t = useT()
  const { run } = useApp()
  const [snap, setSnap] = useState<NvProfileSnapshot | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)

  const load = useCallback(async (): Promise<void> => {
    try {
      setSnap(await invoke('nvprofile:get', game.id))
      setLoadError(null)
    } catch (err) {
      setLoadError(errorMessage(err))
    }
  }, [game.id])
  useEffect(() => {
    setSnap(null)
    void load()
  }, [load])

  // Nothing at all on a PC without an NVIDIA card (and nothing while the first read runs).
  if (snap === null && loadError === null) return null
  if (snap !== null && snap.gpu === 'none') return null

  const id = (what: string): string => `nvp-${what}-${game.id}`
  const change = async (group: NvGroup, value: string): Promise<void> => {
    const r = await run(t('nvprofile.ui.saveAction', { setting: t(`nvprofile.group.${group}.title`) }), () => invoke('nvprofile:set', game.id, { group, value }))
    if (r) setSnap(r)
  }
  const undo = async (g: NvGroupView): Promise<void> => {
    if (!g.undo) return
    const entryId = g.undo.entryId
    const r = await run(t('nvprofile.ui.undoAction', { setting: t(`nvprofile.group.${g.group}.title`) }), () => invoke('nvprofile:undo', game.id, entryId))
    if (r) setSnap(r)
  }
  const view = (group: NvGroup): NvGroupView | undefined => snap?.groups.find((g) => g.group === group)

  const row = (group: NvGroup): ReactNode => {
    const g = view(group)
    if (!g) return null
    const def = NV_GROUP_DEFS[group]
    const choices = def.choices ?? ['0', ...FPS_PRESETS.map(String)]
    const shown = g.source === 'default' ? NV_DEFAULT : g.choice
    const listed = shown === NV_DEFAULT || choices.includes(shown)
    return (
      <div className="nvp-row" key={group}>
        <Field
          label={t(`nvprofile.group.${group}.title`)}
          htmlFor={id(group)}
          hint={
            <>
              <HelpLine text={`${t(`nvprofile.group.${group}.hint`)}${def.scope === 'base' ? ` ${t('nvprofile.ui.allGames')}` : ''}`} />
              {/* pplay: the source chip under the line, the control stays in the right-hand column */}
              <span className="nvp-meta">
                <StatusChip tone={SOURCE_TONE[g.source]}>{t(`nvprofile.src.${g.source}`)}</StatusChip>
                {def.unofficial && <span className="nvp-unofficial">{t('nvprofile.ui.unofficial')}</span>}
              </span>
            </>
          }
        >
          <div className="nvp-control">
            <select id={id(group)} className="input" value={listed ? shown : CUSTOM} onChange={(e) => void change(group, e.target.value)}>
              <option value={NV_DEFAULT}>{t('nvprofile.ui.default')}</option>
              {choices.map((c) => <option key={c} value={c}>{choiceLabel(group, c, t)}</option>)}
              {!listed && <option value={CUSTOM} disabled>{t('nvprofile.ui.other', { value: g.states.map((s) => rawText(effectiveValue(s.state))).join(', ') })}</option>}
            </select>
            {g.undo && (
              <Button size="small" variant="ghost" aria-label={t('nvprofile.ui.undoAria', { setting: t(`nvprofile.group.${group}.title`), before: g.undo.before })} onClick={() => void undo(g)}>
                {t('nvprofile.ui.undo')}
              </Button>
            )}
          </div>
        </Field>
      </div>
    )
  }

  const profileLine =
    snap?.profile == null
      ? t('nvprofile.ui.noProfile', { exe: game.exe, name: `Vizor - ${game.exe}` })
      : snap.profile.predefined
        ? t('nvprofile.ui.profileNvidia', { name: snap.profile.name })
        : t('nvprofile.ui.profileUser', { name: snap.profile.name })

  return (
    <section className="nvp pplay-block" aria-labelledby={id('title')} data-search-id="games.nvprofile">
      <GameBlockHead
        id={id('title')}
        title={t('nvprofile.ui.title')}
        sub={<HelpLine text={t('nvprofile.ui.sub', { exe: game.exe })} title={t('nvprofile.ui.title')} />}
        actions={<AsyncButton size="small" variant="ghost" onRun={load}>{t('nvprofile.ui.reload')}</AsyncButton>}
      /> {/* pplay */}
      {loadError && <Notice tone="warn" title={t('nvprofile.ui.loadFailed')}>{loadError}</Notice>}
      {snap?.gpu === 'unknown' && <Notice tone="warn" title={t('nvprofile.ui.gpuUnknown')}>{snap.gpuError}</Notice>}
      {snap?.readError && <Notice tone="warn" title={t('nvprofile.ui.readFailed')}>{snap.readError}</Notice>}
      {snap?.gpu === 'nvidia' && snap.readError === null && (
        <>
          <p className="small muted nvp-profile">{profileLine}</p>
          {snap.safeMode && <p className="small muted">{t('nvprofile.ui.safeMode')}</p>}
          <div className="nvp-grid pplay-fields">
            <div data-search-id="games.nvprofile.lowLatency">{row('lowLatency')}</div>
            <div data-search-id="games.nvprofile.fpsCap">{row('fpsCap')}</div>
          </div>
          <Level min="advanced">
            <div className="nvp-grid pplay-fields">
              {row('power')}
              {row('texture')}
              {row('vsync')}
              {row('shaderCache')}
            </div>
            <div className="nvp-rbar" data-search-id="games.nvprofile.rbar">
              <div className="nvp-rbar-head">
                <strong>{t('nvprofile.ui.rbarTitle')}</strong>
                <LevelTag level="advanced" />
              </div>
              <Notice tone="warn" title={t('nvprofile.ui.rbarWarnTitle')}>{t('nvprofile.ui.rbarWarn')}</Notice>
              <div className="nvp-grid pplay-fields">
                {row('rbar')}
                {row('rbarSize')}
              </div>
            </div>
          </Level>
          <div className="small muted nvp-note"><HelpLine text={t('nvprofile.ui.note')} /></div>
          <Level min="debug">
            <DebugTable snap={snap} />
          </Level>
        </>
      )}
    </section>
  )
}

function DebugTable({ snap }: { snap: NvProfileSnapshot }): ReactNode {
  const t = useT()
  return (
    <div className="nvp-debug" data-search-id="games.nvprofile.debug">
      <span className="label">{t('nvprofile.ui.debugTitle')}</span>
      <table className="nvp-table">
        <caption className="sr-only">{t('nvprofile.ui.debugTitle')}</caption>
        <thead>
          <tr>
            <th scope="col">{t('nvprofile.ui.colId')}</th>
            <th scope="col">{t('nvprofile.ui.colName')}</th>
            <th scope="col">{t('nvprofile.ui.colState')}</th>
            <th scope="col">{t('nvprofile.ui.colValue')}</th>
            <th scope="col">{t('nvprofile.ui.colPredefined')}</th>
          </tr>
        </thead>
        <tbody>
          {snap.groups.flatMap((g) =>
            g.states.map((s) => (
              <tr key={`${g.group}-${s.id}`}>
                <td className="mono">0x{hex(s.id)}</td>
                <td>{NV_ID_NAMES[s.id] ?? ''}</td>
                <td className="mono">{s.state.kind}{s.state.kind === 'absent' && s.state.from ? ` (${s.state.from})` : ''}</td>
                <td className="mono">{rawText(effectiveValue(s.state))}</td>
                <td className="mono">{rawText(s.state.kind === 'predefined' ? s.state.value : s.state.kind === 'user' ? s.state.predefined : null)}</td>
              </tr>
            ))
          )}
        </tbody>
      </table>
      <p className="small muted mono">{t('nvprofile.ui.debugProfiles', { app: snap.profile ? `${snap.profile.name}${snap.profile.predefined ? ' (predefined)' : ''}` : '—', base: snap.baseProfile?.name ?? '—' })}</p>
    </div>
  )
}
