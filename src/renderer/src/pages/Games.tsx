import { Level } from '../levels'
import { useEffect, useState, type ReactNode } from 'react'
import { ChevronDown, Gamepad2, Library, Plus, Rocket, Trash, Undo2 } from 'lucide-react'
import type { GameProfile, GammaPresetId } from '../../../shared/schemas'
import type { ProcessGroup } from '../../../shared/types'
import { libraryHint } from '../../../shared/game-tree'
import { invoke } from '../api'
import { useT } from '../i18n'
import { useApp } from '../state'
import { AsyncButton, Badge, Button, EmptyState, Field, Modal, Notice, Spinner, Switch } from '../components/ui'
import { HelpLine, Page, PageHeader, PageHero, Rows, Section, SettingRow, StatusChip } from '../components/ds' // pplay
import { GameBlockHead } from './pplay/GameBlockHead' // pplay
import { CrosshairGameChoice } from '../components/CrosshairGame'
import { GameDisplayChoice } from '../components/GameDisplay' // extras
import { GameSceneChoice } from '../components/ScenesPanel' // scenes
import { GameAntiCheat } from '../components/AntiCheatPanel' // acgate
import { GameRunSheet } from '../components/RunSheetPanel' // conductor
import { GameProfilePanel } from './GameProfilePanel' // profiles
import { NvProfileCard } from './nvprofile/NvProfileCard' // nvprofile
import { PlayButton, PlayNotices, usePlay } from '../components/PlayButton' // launch
import { ForecastSummary, ForecastView, useForecast } from '../components/ForecastPanel' // forecast
import { gateModeLabel, resolveGateMode } from '../../../shared/acgate' // acgate
import { slug } from '../format'
import { checkNewGame, MAX_GAME_EXE, MAX_GAME_NAME } from './games-logic'
import { matchingPreset, PRESETS, TWEAKS, type ConfigPatch, type GameAdvancedConfig, type GamesBoostOverview } from '../../../shared/boost2'
import { useSnapshot } from './Boost2'
import { requestSearchTab, useSearchTab } from '../search/tabs'
import './games.css'

function newGame(name: string, exe: string): GameProfile {
  return {
    id: slug(name),
    name,
    exe,
    bypassProfileId: null,
    boost: { enabled: false, auto: false, closeApps: [], suspendApps: [], raisePriority: true, powerPlan: 'none', relaunchClosed: true },
    gammaPreset: 'off',
    overlay: false
  }
}

function AddGameModal({ onClose }: { onClose: () => void }): ReactNode {
  const { run, data } = useApp()
  const t = useT()
  const [name, setName] = useState('')
  const [exe, setExe] = useState('')
  const [groups, setGroups] = useState<ProcessGroup[] | null>(null)
  useEffect(() => {
    void run(t('games.listProcesses'), () => invoke('processes:list')).then((g) => setGroups(g ?? []))
  }, [run, t])
  const check = checkNewGame(name, exe, data.games, t)
  return (
    <Modal
      title={t('games.addAGame')}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('games.cancel')}
          </Button>
          <AsyncButton
            variant="primary"
            disabled={!check.ok}
            onRun={async () => {
              const r = await run(t('games.add'), () => invoke('games:save', newGame(name.trim(), exe.trim())), t('games.added', { name: name.trim() }))
              if (r) onClose()
            }}
          >
            {t('games.add')}
          </AsyncButton>
        </>
      }
    >
      <div className="stack">
        {check.listProblem && <Notice tone="warn">{check.listProblem}</Notice>}
        <Field label={t('games.name')} htmlFor="ng-name" hint={check.nameProblem ?? undefined}>
          <input
            id="ng-name"
            className="input"
            value={name}
            placeholder={t('games.namePlaceholder')}
            maxLength={MAX_GAME_NAME + 20}
            aria-invalid={check.nameProblem ? true : undefined}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        <Field label={t('games.exe')} htmlFor="ng-exe" hint={check.exeProblem ?? t('games.exeHint')}>
          <input
            id="ng-exe"
            className="input mono"
            value={exe}
            placeholder={t('games.exePlaceholder')}
            maxLength={MAX_GAME_EXE + 20}
            aria-invalid={check.exeProblem ? true : undefined}
            onChange={(e) => setExe(e.target.value)}
          />
        </Field>
        <div className="field">
          <span className="label">{t('games.runningNow')}</span>
          {groups === null ? (
            <div className="row">
              <Spinner /> <span className="muted small">{t('games.readingProcesses')}</span>
            </div>
          ) : (
            <div className="list" style={{ maxHeight: 220, overflow: 'auto' }}>
              {groups
                .filter((g) => g.name.toLowerCase().endsWith('.exe'))
                .map((g) => (
                  <button
                    key={g.name}
                    type="button"
                    className="list-item"
                    aria-selected={g.name === exe}
                    onClick={() => {
                      setExe(g.name)
                      if (!name) setName(g.name.replace(/\.exe$/i, ''))
                    }}
                  >
                    <span className="grow mono small">{g.name}</span>
                  </button>
                ))}
            </div>
          )}
        </div>
      </div>
    </Modal>
  )
}

function GameTechnicalOptions({ game, save }: { game: GameProfile; save: (patch: Partial<GameProfile>) => void }): ReactNode {
  const t = useT()
  const forecast = useForecast(game.id)
  return <div className="stack">
    <div className="pplay-fields">{/* pplay */}<Field searchId="p.play.games.games.gammaWhilePlaying" label={t('games.gammaWhilePlaying')} htmlFor={`gg-${game.id}`}>
      <select id={`gg-${game.id}`} className="input" value={game.gammaPreset} onChange={(e) => save({ gammaPreset: e.target.value as GammaPresetId })}>
        {(['off', 'light', 'strong', 'custom'] as const).map((preset) => <option value={preset} key={preset}>{t(`games.gamma.${preset}`)}</option>)}
      </select>
    </Field></div>
    {/* forecast: begin */}
    <Level min="advanced"><details className="xh-gamerow" data-testid={`forecast-${game.id}`}>
      <summary>
        <span className="xh-gamerow-name">{t('games.beforeYouPlay')}</span>
        <ForecastSummary state={forecast} />
      </summary>
      <Level min="advanced"><ForecastView gameId={game.id} state={forecast} showHead={false} /></Level>
    </details></Level>
    {/* forecast: end */}
    {/* acgate: begin */}
    <details className="xh-gamerow" data-testid={`ac-${game.id}`}>
      <summary>
        <span className="xh-gamerow-name">{t('games.antiCheat')}</span>
        <span className="small muted">{gateModeLabel(resolveGateMode(game), t)}</span>
      </summary>
      <GameAntiCheat game={game} />
    </details>
    {/* acgate: end */}
    {/* conductor: begin */}
    <Level min="advanced"><details className="xh-gamerow">
      <summary>
        <span className="xh-gamerow-name">{t('games.runSheet')}</span>
        <span className="small muted">{t('games.runSheetSub')}</span>
      </summary>
      <Level min="advanced"><GameRunSheet game={game} /></Level>
    </details></Level>
    {/* conductor: end */}
    {/* extras: begin */}
    <Level min="advanced"><details className="xh-gamerow">
      <summary>
        <span className="xh-gamerow-name">{t('games.refreshRate')}</span>
      </summary>
      <Level min="advanced"><GameDisplayChoice game={game} /></Level>
    </details></Level>
    {/* extras: end */}
    {/* scenes: begin */}
    <Level min="advanced"><details className="xh-gamerow">
      <summary>
        <span className="xh-gamerow-name">{t('games.scene')}</span>
      </summary>
      <Level min="advanced"><GameSceneChoice gameId={game.id} /></Level>
    </details></Level>
    {/* scenes: end */}
    <Level min="debug"><span className="mono small muted">{game.exe}</span></Level>
  </div>
}

function GameOptions({ game, config, locked, change, running }: { game: GameProfile; config: GameAdvancedConfig; locked: boolean; change: (patch: ConfigPatch) => Promise<void>; running: boolean /* profiles */ }): ReactNode {
  const { data, run, go } = useApp()
  const t = useT()
  const selected = matchingPreset(config.tweaks)
  const effectiveTweaks = config.tweaks.length ? config.tweaks : (PRESETS.find((p) => p.id === 'safe')?.tweaks ?? [])
  const save = (patch: Partial<GameProfile>): void => {
    void run(t('games.save'), () => invoke('games:save', { ...game, ...patch }))
  }
  return (
    <div className="game-options" id={`game-options-${game.id}`}>
      {/* pplay: the boost block */}
      <div className="pplay-block game-presets" data-search-id="games.boostPreset">
        <GameBlockHead title={t('pplay.games.opt.boost')} sub={t('pplay.games.opt.boostSub')} actions={config.tweaks.length > 0 && !selected ? <Badge>{t('tune.ui.customMix')}</Badge> : undefined} />
        <div className="game-preset-choices">
          {PRESETS.filter((p) => p.id !== 'everything').map((preset) => (
            <button key={preset.id} type="button" className="game-preset" aria-pressed={selected === preset.id || (!config.tweaks.length && preset.id === 'safe')} disabled={locked} onClick={() => void change({ preset: preset.id })}>
              <strong>{t(`tune.preset.${preset.id}.title`)}</strong>
              <span>{t(`tune.preset.${preset.id}.desc`)}</span>
            </button>
          ))}
        </div>
        {!config.tweaks.length && <p className="small muted">{t('games.rows.defaultSafe')}</p>}
        <details className="game-disclosure lyt-more">
          <summary>{t('games.rows.fineTune')}</summary>
          <div className="game-tweaks">
            <Rows>
              {TWEAKS.filter((tw) => PRESETS.find((p) => p.id === 'competitive')?.tweaks.includes(tw.id)).map((tw) => (
                <SettingRow key={tw.id} title={t(`tune.tweak.${tw.id}.title`)} desc={`${t(`tune.tweak.${tw.id}.summary`)} ${tw.persistent ? t('games.rows.persistent') : ''}`.trim()}>
                  <Switch label={t(`tune.tweak.${tw.id}.title`)} checked={effectiveTweaks.includes(tw.id)} disabled={locked || (effectiveTweaks.length === 1 && effectiveTweaks.includes(tw.id))} onChange={(on) => void change({ tweaks: on ? [...effectiveTweaks, tw.id] : effectiveTweaks.filter((id) => id !== tw.id) })} />
                </SettingRow>
              ))}
            </Rows>
            <div className="btn-row"><Button size="small" variant="ghost" onClick={() => go('boost', game.id)}>{t('games.rows.advancedBoost')}</Button></div>
          </div>
        </details>
      </div>
      {/* pplay: the start block */}
      <div className="pplay-block">
        <GameBlockHead title={t('pplay.games.opt.start')} sub={t('pplay.games.opt.startSub')} />
        <Rows>
          <SettingRow searchId="p.play.games.games.bypassWhenStarts" title={t('games.rows.bypass')}>
            <select id={`gb-${game.id}`} className="input" aria-label={t('games.rows.bypass')} value={game.bypassProfileId ?? ''} onChange={(e) => save({ bypassProfileId: e.target.value || null })}>
              <option value="">{t('games.none')}</option>
              {data.bypassProfiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </SettingRow>
          <SettingRow title={t('games.rows.overlay')}>
            <Switch label={t('games.overlayFor', { name: game.name })} checked={game.overlay} onChange={(v) => save({ overlay: v })} />
          </SettingRow>
        </Rows>
        <HelpLine text={t('games.rows.startChoices')} title={t('pplay.games.opt.start')} />
      </div>
      <GameProfilePanel game={game} running={running} /> {/* profiles: "When I play this game" */}
      <NvProfileCard game={game} /> {/* nvprofile: NVIDIA driver settings (nothing without an NVIDIA card) */}
      <details className="game-disclosure pplay-block">
        <summary>{t('games.rows.more')}</summary>
        <div className="stack game-more">
          <Rows>
            <SettingRow title={t('games.rows.auto')}>
              <Switch label={t('games.rows.auto')} checked={config.auto} disabled={locked} onChange={(auto) => void change({ auto, ...(!config.tweaks.length ? { preset: 'safe' as const } : {}) })} />
            </SettingRow>
          </Rows>
          <details className="xh-gamerow"><summary>{t('games.crosshair')}</summary><CrosshairGameChoice game={game} /></details>
          <Level min="advanced"><GameTechnicalOptions game={game} save={save} /></Level>
          <div className="row between">
            {game.presetId && <Button size="small" variant="ghost" icon={Library} onClick={() => go('library', game.presetId ?? undefined)}>{t('games.fromLibrary')}</Button>}
            <AsyncButton size="small" variant="ghost" icon={Trash} onRun={() => run(t('games.deleteRun'), () => invoke('games:delete', game.id))}>{t('games.deleteAria', { name: game.name })}</AsyncButton>
          </div>
        </div>
      </details>
    </div>
  )
}

export function GamesPage(): ReactNode {
  const { data, status, run, focusGameId } = useApp()
  const t = useT()
  const [adding, setAdding] = useState(false)
  const [openId, setOpenId] = useState<string | null>(focusGameId)
  const [view, setView] = useSearchTab<'list' | 'options'>('games', ['list', 'options'], focusGameId ? 'options' : 'list')
  const [filter, setFilter] = useState('')
  const [busy, setBusy] = useState(false)
  const overview = useSnapshot<GamesBoostOverview>(() => invoke('boost2:overview'), 2500, 'games')
  const play = usePlay() // launch: one launch state for every row
  useEffect(() => {
    if (focusGameId) { setOpenId(focusGameId); setFilter(''); requestSearchTab('games', 'options') }
  }, [focusGameId])
  useEffect(() => { if (view === 'options') setFilter('') }, [view])
  const selectedId = view === 'options' ? (data.games.some((g) => g.id === openId) ? openId : data.games[0]?.id) : null
  const perform = async (label: string, action: () => Promise<unknown>): Promise<void> => {
    setBusy(true)
    try { await run(label, action) } finally { await overview.reload(); setBusy(false) }
  }
  const filtered = data.games.filter((game) => game.name.toLocaleLowerCase().includes(filter.toLocaleLowerCase()))
  // pplay: the hero shows the game that runs now (the first one), and whether a boost is on
  const nowRunning = status.runningGames[0]
  const boosted = !!overview.value?.session || !!status.boost.active
  return (
    <Page className="games-page">
      <PageHeader title={t('games.title')} description={t('games.sub')} />
      <PageHero
        label={t('pplay.games.hero.label')}
        searchId="games.profiles"
        icon={Gamepad2}
        tone={nowRunning ? 'ok' : 'accent'}
        eyebrow={t('pplay.games.hero.eyebrow')}
        title={nowRunning ? t('pplay.games.hero.running', { name: nowRunning.name }) : t('pplay.games.hero.none')}
        status={boosted ? <StatusChip tone="on">{t('pplay.games.hero.boosted')}</StatusChip> : undefined}
        actions={<Button variant="primary" icon={Plus} onClick={() => setAdding(true)}>{t('games.add')}</Button>}
      >
        <p>{nowRunning ? t('pplay.games.hero.runningText') : t('pplay.games.hero.noneText')}</p>
      </PageHero>
      {(overview.error || overview.value?.loadError || (overview.value?.session?.errors.length ?? 0) > 0) && <div className="lyt-stack">
        {overview.error && <Notice tone="warn">{overview.error}</Notice>}
        {overview.value?.loadError && <Notice tone="warn">{overview.value.loadError}</Notice>}
        {overview.value?.session?.errors.map((error, index) => <Notice key={index} tone="warn">{error}</Notice>)}
      </div>}
      {!data.games.length ? <EmptyState icon={Gamepad2} title={t('games.emptyTitle')} action={<Button icon={Plus} onClick={() => setAdding(true)}>{t('games.addAGame')}</Button>}>{t('games.emptyBody')}</EmptyState> : <Section
        title={`${t('pplay.games.sec.list')} · ${data.games.length}`}
        sub={t('pplay.games.sec.listSub')}
        actions={<input className="input games-filter" aria-label={t('games.rows.filter')} placeholder={t('games.rows.filter')} value={filter} onChange={(e) => { setFilter(e.target.value); setView('list') }} />}
      >
        <div className="games-list" data-search-id="games.play" /* launch */>
          {filtered.map((game) => {
            const running = status.runningGames.find((r) => r.gameId === game.id)
            const config = overview.value?.configs[game.id]
            const session = overview.value?.session
            const active = session?.gameId === game.id
            const otherActive = !!session && !active
            const expanded = selectedId === game.id
            const preset = config?.tweaks.length ? matchingPreset(config.tweaks) : 'safe'
            const reason = otherActive ? t('games.rows.otherActive') : !running ? t('games.rows.startFirst') : null
            const locked = busy || !config || !!overview.error || !!overview.value?.loadError
            return <section key={game.id} className="game-row" data-expanded={expanded} aria-label={game.name}>
              <div className="game-row-main">
                <button type="button" className="game-row-select" aria-expanded={expanded} aria-controls={`game-options-${game.id}`} onClick={() => { setOpenId(game.id); setView(expanded ? 'list' : 'options') }}>
                  <span className="game-row-icon"><Gamepad2 size={23} /></span>
                  <span className="game-row-name"><strong>{game.name}</strong><span className="small muted">{active ? t('games.rows.active') : running ? t('games.rows.running') : t('games.notRunning')}<span aria-hidden="true"> · </span>{preset ? t(`tune.preset.${preset}.title`) : t('tune.ui.customMix')}</span></span>
                  <ChevronDown size={18} className="game-row-chevron" />
                </button>
                <div className="game-row-action">
                  <PlayButton game={game} model={play} running={!!running} /> {/* launch */}
                  <Button icon={active ? Undo2 : Rocket} variant={active ? 'default' : 'primary'} busy={busy} disabled={locked || (!active && (!!reason || !!status.boost.active))} aria-describedby={reason ? `game-reason-${game.id}` : undefined} onClick={() => void perform(active ? t('games.rows.restore') : t('games.rows.boost'), async () => {
                    if (active) {
                      const result = await invoke('boost2:restore')
                      if (result.errors.length) throw new Error(result.errors.join('\n'))
                    } else {
                      if (!config?.tweaks.length) await invoke('boost2:setConfig', game.id, { preset: 'safe' })
                      const result = await invoke('boost2:apply', game.id)
                      if (result.session?.errors.length) throw new Error(result.session.errors.join('\n'))
                    }
                  })}>{active ? t('games.rows.restore') : t('games.rows.boost')}</Button>
                  {reason && !active && <span className="game-row-reason" id={`game-reason-${game.id}`}>{reason}</span>}
                  {status.boost.active && !active && <span className="game-row-reason">{t('games.rows.legacyActive')}</span>}
                </div>
              </div>
              <PlayNotices game={game} model={play} /> {/* launch */}
              {expanded && (config ? <GameOptions game={game} config={config} locked={locked || active || otherActive} change={(patch) => perform(t('games.save'), () => invoke('boost2:setConfig', game.id, patch))} running={!!running} /> : <Spinner />)}
              {expanded && running?.children?.filter((c) => !c.inLibrary).slice(0, 1).map((c) => <p className="small muted" key={c.pid}>{libraryHint(game.exe, c.name)}</p>)}
            </section>
          })}
          {!filtered.length && <p className="muted">{t('games.rows.noMatches')}</p>}
        </div>
      </Section>}
      {adding && <AddGameModal onClose={() => setAdding(false)} />}
    </Page>
  )
}

