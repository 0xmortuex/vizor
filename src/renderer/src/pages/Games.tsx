import { Level } from '../levels'
import { Fragment, useEffect, useLayoutEffect, useState, type ReactNode } from 'react'
import { Download, Gauge, Gamepad2, Library, Plus, Rocket, Settings2, Share2, ShieldCheck, SunMedium, Trash, Undo2, Zap } from 'lucide-react'
import type { GameProfile, GammaPresetId } from '../../../shared/schemas'
import type { ProcessGroup, RunningGame } from '../../../shared/types'
import { libraryHint } from '../../../shared/game-tree'
import { invoke } from '../api'
import { useT } from '../i18n'
import { useApp } from '../state'
import { AsyncButton, Badge, Button, Card, EmptyState, Field, Modal, Notice, Spinner, Switch, SwitchRow } from '../components/ui'
import { HelpLine, Page, PageHeader, PageHero, PresetCards, Rows, Section, SettingRow, StatusChip } from '../components/ds' // pplay; planc: PresetCards
import { CrosshairGameChoice } from '../components/CrosshairGame'
import { GameDisplayChoice } from '../components/GameDisplay' // extras
import { GameSceneChoice } from '../components/ScenesPanel' // scenes
import { GameAntiCheat } from '../components/AntiCheatPanel' // acgate
import { GameRunSheet } from '../components/RunSheetPanel' // conductor
import { GameProfilePanel } from './GameProfilePanel' // profiles
import { NvProfileCard } from './nvprofile/NvProfileCard' // nvprofile
import { GameSavesSection } from './saves/SavesUi' // saves
import { GameStayInGame } from '../components/StayInGame' // stayingame
import { PlayButton, PlayNotices, usePlay, type PlayModel } from '../components/PlayButton' // launch
import { ForecastSummary, ForecastView, useForecast } from '../components/ForecastPanel' // forecast
import { gateModeLabel, resolveGateMode } from '../../../shared/acgate' // acgate
import { slug } from '../format'
import { checkNewGame, GAME_PAGE, GAMES_VIEWS, MAX_GAME_EXE, MAX_GAME_NAME, openGamePage, type GamesView } from './games-logic'
import { matchingPreset, PRESETS, TWEAKS, type ConfigPatch, type GameAdvancedConfig, type GamesBoostOverview } from '../../../shared/boost2'
import { useSnapshot, type SnapshotHandle } from './Boost2'
import { requestSearchTab, useSearchTab } from '../search/tabs'
import { SETUP_CODE_PREFIX, setupLines, type SharedSetup } from '../../../shared/setup-share' // setupshare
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

// setupshare: begin
function SetupLines({ setup }: { setup: SharedSetup }): ReactNode {
  const t = useT()
  return <dl className="kv">{setupLines(t, setup).map((l) => <Fragment key={l.label}><dt>{l.label}</dt><dd>{l.value}</dd></Fragment>)}</dl>
}

/** "Share" on a game's page: the code and what it holds. Nothing is written. */
function ShareSetupModal({ game, onClose }: { game: GameProfile; onClose: () => void }): ReactNode {
  const { run } = useApp()
  const t = useT()
  // false: the code could not be made (run() already showed why)
  const [made, setMade] = useState<{ setup: SharedSetup; code: string } | null | false>(null)
  useEffect(() => {
    void run(t('games.share.title'), () => invoke('setupShare:make', game.id)).then((r) => setMade(r ?? false))
  }, [run, t, game.id])
  return (
    <Modal
      title={t('games.share.title')}
      onClose={onClose}
      footer={<>
        <Button variant="ghost" onClick={onClose}>{t('games.cancel')}</Button>
        <AsyncButton variant="primary" disabled={!made} onRun={() => run(t('games.share.copy'), () => invoke('setupShare:copy', game.id), t('games.share.copied'))}>{t('games.share.copy')}</AsyncButton>
      </>}
    >
      {made === null ? <Spinner /> : made && <div className="stack">
        <textarea className="input mono" rows={3} readOnly value={made.code} aria-label={t('games.share.code')} spellCheck={false} />
        <SetupLines setup={made.setup} />
        <p className="small muted">{t('games.share.intro')}</p>
      </div>}
    </Modal>
  )
}

/** "Import a setup" on the Games list: paste, preview, then Apply. Nothing is written before Apply. */
function ImportSetupModal({ onClose }: { onClose: () => void }): ReactNode {
  const { run, data } = useApp()
  const t = useT()
  const [text, setText] = useState('')
  const [preview, setPreview] = useState<SharedSetup | null>(null)
  const [targetId, setTargetId] = useState('')
  const read = async (): Promise<void> => {
    const setup = await run(t('games.share.read'), () => invoke('setupShare:read', text))
    if (!setup) return
    setPreview(setup)
    setTargetId((data.games.find((g) => setup.libraryId !== null && g.presetId === setup.libraryId) ?? data.games[0])?.id ?? '')
  }
  const target = data.games.find((g) => g.id === targetId)
  return (
    <Modal
      title={t('games.share.import')}
      onClose={onClose}
      footer={<>
        <Button variant="ghost" onClick={onClose}>{t('games.cancel')}</Button>
        {!preview ? <AsyncButton variant="primary" disabled={!text.trim()} onRun={read}>{t('games.share.read')}</AsyncButton>
          : <AsyncButton variant="primary" disabled={!target} onRun={async () => {
            if (!target) return
            const r = await run(t('games.share.apply'), () => invoke('setupShare:apply', target.id, text), t('games.share.applied', { name: target.name }))
            if (r) onClose()
          }}>{t('games.share.apply')}</AsyncButton>}
      </>}
    >
      <div className="stack">
        <Field label={t('games.share.code')} htmlFor="gs-code" hint={t('games.share.pasteHint', { prefix: SETUP_CODE_PREFIX })}>
          <textarea id="gs-code" className="input mono" rows={3} value={text} spellCheck={false} onChange={(e) => { setText(e.target.value); setPreview(null) }} />
        </Field>
        {preview && <>
          <strong>{t('games.share.from', { game: preview.game })}</strong>
          <SetupLines setup={preview} />
          {data.games.length === 0 ? <Notice tone="warn">{t('games.share.noGames')}</Notice> : <Field label={t('games.share.target')} htmlFor="gs-target">
            <select id="gs-target" className="input" value={targetId} onChange={(e) => setTargetId(e.target.value)}>
              {data.games.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
            </select>
          </Field>}
          <p className="small muted">{t('games.share.previewNote')}</p>
        </>}
      </div>
    </Modal>
  )
}
// setupshare: end

/** planc step 3: what a list row and the game page share: the boost overview and one boost action at a time. */
interface BoostModel {
  overview: SnapshotHandle<GamesBoostOverview>
  busy: boolean
  perform: (label: string, action: () => Promise<unknown>) => Promise<void>
}

/** One game's boost state, from typed fields only. */
interface GameFacts {
  running: RunningGame | undefined
  config: GameAdvancedConfig | undefined
  active: boolean
  otherActive: boolean
  /** The preset the switches equal ('safe' while none are set), or null for a custom mix. */
  preset: ReturnType<typeof matchingPreset>
  /** No boost call now: busy, not read yet, or the overview failed. */
  locked: boolean
}

function gameFacts(game: GameProfile, model: BoostModel, runningGames: readonly RunningGame[]): GameFacts {
  const config = model.overview.value?.configs[game.id]
  const session = model.overview.value?.session
  const active = session?.gameId === game.id
  return {
    running: runningGames.find((r) => r.gameId === game.id),
    config,
    active,
    otherActive: !!session && !active,
    preset: config?.tweaks.length ? matchingPreset(config.tweaks) : 'safe',
    locked: model.busy || !config || !!model.overview.error || !!model.overview.value?.loadError
  }
}

/** "Running · Safe": the state and the boost preset, as the list row and the game page show it. */
function GameStatusLine({ facts }: { facts: GameFacts }): ReactNode {
  const t = useT()
  return (
    <span className="small muted">
      {facts.active ? t('games.rows.active') : facts.running ? t('games.rows.running') : t('games.notRunning')}
      <span aria-hidden="true"> · </span>
      {facts.preset ? t(`tune.preset.${facts.preset}.title`) : t('tune.ui.customMix')}
    </span>
  )
}

/** The hint to add the program that really plays (a launcher's child) to the library, while the game runs. */
function LibraryHintLine({ game, running }: { game: GameProfile; running: RunningGame | undefined }): ReactNode {
  return running?.children?.filter((c) => !c.inLibrary).slice(0, 1).map((c) => <p className="small muted" key={c.pid}>{libraryHint(game.exe, c.name)}</p>)
}

/** Play, then Boost or Restore with its reason: one place for the list row and the game page. `children` sit after Boost. */
function GameActions({ game, facts, model, play, children }: { game: GameProfile; facts: GameFacts; model: BoostModel; play: PlayModel; children?: ReactNode }): ReactNode {
  const { status } = useApp()
  const t = useT()
  const { config, active, otherActive, running, locked } = facts
  const reason = otherActive ? t('games.rows.otherActive') : !running ? t('games.rows.startFirst') : null
  return (
    <div className="game-row-action">
      <PlayButton game={game} model={play} running={!!running} /> {/* launch */}
      <Button icon={active ? Undo2 : Rocket} variant={active ? 'default' : 'primary'} busy={model.busy} disabled={locked || (!active && (!!reason || !!status.boost.active))} aria-describedby={reason ? `game-reason-${game.id}` : undefined} onClick={() => void model.perform(active ? t('games.rows.restore') : t('games.rows.boost'), async () => {
        if (active) {
          const result = await invoke('boost2:restore')
          if (result.errors.length) throw new Error(result.errors.join('\n'))
        } else {
          if (!config?.tweaks.length) await invoke('boost2:setConfig', game.id, { preset: 'safe' })
          const result = await invoke('boost2:apply', game.id)
          if (result.session?.errors.length) throw new Error(result.session.errors.join('\n'))
        }
      })}>{active ? t('games.rows.restore') : t('games.rows.boost')}</Button>
      {children}
      {reason && !active && <span className="game-row-reason" id={`game-reason-${game.id}`}>{reason}</span>}
      {status.boost.active && !active && <span className="game-row-reason">{t('games.rows.legacyActive')}</span>}
    </div>
  )
}

/** "Fine-tune the boost" in the profile's fold: its button shows the preset's switches in place, and the Advanced boost link. */
function FineTuneRow({ game, config, locked, change }: { game: GameProfile; config: GameAdvancedConfig; locked: boolean; change: (patch: ConfigPatch) => Promise<void> }): ReactNode {
  const { go } = useApp()
  const t = useT()
  const [open, setOpen] = useState(false)
  const effectiveTweaks = config.tweaks.length ? config.tweaks : (PRESETS.find((p) => p.id === 'safe')?.tweaks ?? [])
  return (
    <SettingRow
      icon={Settings2}
      tint="performance"
      title={t('games.rows.fineTune')}
      extra={
        open && (
          <div className="game-tweaks">
            {/* SwitchRow, not SettingRow: these are inside one fold row and must not count as rows of their own */}
            <Rows>
              {TWEAKS.filter((tw) => PRESETS.find((p) => p.id === 'competitive')?.tweaks.includes(tw.id)).map((tw) => (
                <SwitchRow key={tw.id} title={t(`tune.tweak.${tw.id}.title`)} desc={`${t(`tune.tweak.${tw.id}.summary`)} ${tw.persistent ? t('games.rows.persistent') : ''}`.trim()} checked={effectiveTweaks.includes(tw.id)} disabled={locked || (effectiveTweaks.length === 1 && effectiveTweaks.includes(tw.id))} onChange={(on) => void change({ tweaks: on ? [...effectiveTweaks, tw.id] : effectiveTweaks.filter((id) => id !== tw.id) })} />
              ))}
            </Rows>
            <div className="btn-row"><Button size="small" variant="ghost" onClick={() => go('boost', game.id)}>{t('games.rows.advancedBoost')}</Button></div>
          </div>
        )
      }
    >
      <Button size="small" aria-expanded={open} onClick={() => setOpen((o) => !o)}>{open ? t('pplay.games.opt.tweaksHide') : t('pplay.games.opt.tweaksShow')}</Button>
    </SettingRow>
  )
}

/** The Advanced blocks of "This game": what could go wrong, the run sheet, the refresh rate and the scene. */
function GameAdvancedDetails({ game }: { game: GameProfile }): ReactNode {
  const t = useT()
  const forecast = useForecast(game.id)
  return <>
    {/* forecast: begin */}
    <details className="xh-gamerow" data-testid={`forecast-${game.id}`}>
      <summary>
        <span className="xh-gamerow-name">{t('games.beforeYouPlay')}</span>
        <ForecastSummary state={forecast} />
      </summary>
      <ForecastView gameId={game.id} state={forecast} showHead={false} />
    </details>
    {/* forecast: end */}
    {/* conductor: begin */}
    <details className="xh-gamerow">
      <summary>
        <span className="xh-gamerow-name">{t('games.runSheet')}</span>
        <span className="small muted">{t('games.runSheetSub')}</span>
      </summary>
      <GameRunSheet game={game} />
    </details>
    {/* conductor: end */}
    {/* extras: begin */}
    <details className="xh-gamerow">
      <summary>
        <span className="xh-gamerow-name">{t('games.refreshRate')}</span>
      </summary>
      <GameDisplayChoice game={game} />
    </details>
    {/* extras: end */}
    {/* scenes: begin */}
    <details className="xh-gamerow">
      <summary>
        <span className="xh-gamerow-name">{t('games.scene')}</span>
      </summary>
      <GameSceneChoice gameId={game.id} />
    </details>
    {/* scenes: end */}
  </>
}

/**
 * planc step 3: one game's own page, `games/<id>`: the crumbs back to the list, a hero with Play and Boost, then
 * Boost, When it starts, When I play this game (with its fold), NVIDIA driver settings and This game.
 */
function GamePage({ game, model, play, notices, onBack }: { game: GameProfile; model: BoostModel; play: PlayModel; notices: ReactNode; onBack: () => void }): ReactNode {
  const { data, status, run, go } = useApp()
  const t = useT()
  const facts = gameFacts(game, model, status.runningGames)
  const { config, active, otherActive, running } = facts
  const locked = facts.locked || active || otherActive
  const selected = config ? matchingPreset(config.tweaks) : null
  const save = (patch: Partial<GameProfile>): void => {
    void run(t('games.save'), () => invoke('games:save', { ...game, ...patch }))
  }
  const change = (patch: ConfigPatch): Promise<void> => model.perform(t('games.save'), () => invoke('boost2:setConfig', game.id, patch))
  const [sharing, setSharing] = useState(false) // setupshare
  return (
    <>
      <PageHeader title={game.name} crumbs={[{ label: t('games.title'), onClick: onBack }, { label: game.name }]} />
      <PageHero
        className="game-hero"
        label={game.name}
        searchId="games.profiles"
        icon={Gamepad2}
        tone={running ? 'ok' : 'accent'}
        title={game.name}
        status={<StatusChip tone={active ? 'on' : running ? 'ok' : 'off'}>{active ? t('games.rows.active') : running ? t('games.rows.running') : t('games.notRunning')}</StatusChip>}
        actions={<div data-search-id="games.play" /* launch */><GameActions game={game} facts={facts} model={model} play={play}><Button icon={Share2} onClick={() => setSharing(true)}>{t('games.share.button')}</Button>{/* setupshare */}</GameActions></div>}
      >
        <p>{t('games.rows.preset')}<span aria-hidden="true"> · </span>{facts.preset ? t(`tune.preset.${facts.preset}.title`) : t('tune.ui.customMix')}</p>
        <Level min="debug"><p className="mono small">{game.exe}</p></Level>
        <PlayNotices game={game} model={play} /> {/* launch */}
        <LibraryHintLine game={game} running={running} />
      </PageHero>
      {sharing && <ShareSetupModal game={game} onClose={() => setSharing(false)} />}
      {notices}
      {!config ? <Spinner /> : <>
        {/* pplay: the boost presets */}
        <Section title={t('pplay.games.opt.boost')} sub={t('pplay.games.opt.boostSub')} searchId="games.boostPreset" actions={config.tweaks.length > 0 && !selected ? <Badge>{t('tune.ui.customMix')}</Badge> : undefined}>
          <PresetCards
            label={t('games.rows.preset')}
            options={PRESETS.filter((p) => p.id !== 'everything').map((p) => ({ id: p.id, title: t(`tune.preset.${p.id}.title`), desc: t(`tune.preset.${p.id}.desc`) }))}
            value={selected ?? (config.tweaks.length ? null : 'safe')}
            disabled={locked}
            onChange={(preset) => void change({ preset })}
          />
          {!config.tweaks.length && <p className="small muted game-note">{t('games.rows.defaultSafe')}</p>}
        </Section>
        {/* pplay: when the game starts */}
        <Section title={t('pplay.games.opt.start')} sub={t('pplay.games.opt.startSub')}>
          <Card>
            <Rows>
              <SettingRow searchId="p.play.games.games.bypassWhenStarts" icon={ShieldCheck} tint="performance" title={t('games.rows.bypass')}>
                <select id={`gb-${game.id}`} className="input" aria-label={t('games.rows.bypass')} value={game.bypassProfileId ?? ''} onChange={(e) => save({ bypassProfileId: e.target.value || null })}>
                  <option value="">{t('games.none')}</option>
                  {data.bypassProfiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </SettingRow>
              <SettingRow icon={Gauge} tint="display" title={t('games.rows.overlay')}>
                <Switch label={t('games.overlayFor', { name: game.name })} checked={game.overlay} onChange={(v) => save({ overlay: v })} />
              </SettingRow>
            </Rows>
            <div className="game-card-help"><HelpLine text={t('games.rows.startChoices')} title={t('pplay.games.opt.start')} /></div>
          </Card>
        </Section>
        {/* profiles: "When I play this game"; its fold also holds the boost's automatic start and fine-tuning */}
        <GameProfilePanel
          game={game}
          running={!!running}
          foldRows={
            <>
              <SettingRow icon={Zap} tint="performance" title={t('games.rows.auto')}>
                <Switch label={t('games.rows.auto')} checked={config.auto} disabled={locked} onChange={(auto) => void change({ auto, ...(!config.tweaks.length ? { preset: 'safe' as const } : {}) })} />
              </SettingRow>
              <FineTuneRow game={game} config={config} locked={locked} change={change} />
            </>
          }
        />
        <NvProfileCard game={game} /> {/* nvprofile: NVIDIA driver settings (nothing without an NVIDIA card) */}
        <GameSavesSection game={game} running={!!running} /> {/* saves: this game's save backup */}
        <GameStayInGame game={game} /> {/* stayingame: mouse on this monitor, Windows key, Sticky Keys */}
        {/* planc: this game's other choices, and Remove */}
        <Section title={t('pplay.games.opt.this')} sub={t('pplay.games.opt.thisSub')}>
          <Card>
            <div className="stack game-this">
              {/* acgate: begin */}
              <details className="xh-gamerow" data-testid={`ac-${game.id}`}>
                <summary>
                  <span className="xh-gamerow-name">{t('games.antiCheat')}</span>
                  <span className="small muted">{gateModeLabel(resolveGateMode(game), t)}</span>
                </summary>
                <GameAntiCheat game={game} />
              </details>
              {/* acgate: end */}
              <details className="xh-gamerow"><summary>{t('games.crosshair')}</summary><CrosshairGameChoice game={game} /></details>
              <Level min="advanced"><GameAdvancedDetails game={game} /></Level>
            </div>
            <Rows>
              <SettingRow min="advanced" searchId="p.play.games.games.gammaWhilePlaying" icon={SunMedium} tint="display" title={t('games.gammaWhilePlaying')}>
                <select id={`gg-${game.id}`} className="input" aria-label={t('games.gammaWhilePlaying')} value={game.gammaPreset} onChange={(e) => save({ gammaPreset: e.target.value as GammaPresetId })}>
                  {(['off', 'light', 'strong', 'custom'] as const).map((preset) => <option value={preset} key={preset}>{t(`games.gamma.${preset}`)}</option>)}
                </select>
              </SettingRow>
              {game.presetId && (
                <SettingRow icon={Library} tint="play" title={t('games.fromLibrary')}>
                  <Button onClick={() => go('library', game.presetId ?? undefined)}>{t('layout.dash.game.open')}</Button>
                </SettingRow>
              )}
              <SettingRow icon={Trash} tint="settings" title={t('games.deleteRun')}>
                <AsyncButton variant="ghost" icon={Trash} onRun={async () => {
                  const r = await run(t('games.deleteRun'), () => invoke('games:delete', game.id))
                  if (r) onBack()
                }}>{t('games.deleteAria', { name: game.name })}</AsyncButton>
              </SettingRow>
            </Rows>
          </Card>
        </Section>
      </>}
    </>
  )
}

/** planc step 3: the game whose page was open last, so the page opens the same way when you come back. */
let lastOpenId: string | null = null

export function GamesPage(): ReactNode {
  const { data, status, run, focusGameId } = useApp()
  const t = useT()
  const [adding, setAdding] = useState(false)
  const [importing, setImporting] = useState(false) // setupshare
  const [openId, setOpenId] = useState<string | null>(focusGameId ?? lastOpenId)
  const [view, setView] = useSearchTab<GamesView>('games', GAMES_VIEWS, focusGameId ? GAME_PAGE : 'list')
  const [filter, setFilter] = useState('')
  const [busy, setBusy] = useState(false)
  const overview = useSnapshot<GamesBoostOverview>(() => invoke('boost2:overview'), 2500, 'games')
  const play = usePlay() // launch: one launch state for every row
  useEffect(() => {
    if (focusGameId) { setOpenId(focusGameId); setFilter(''); requestSearchTab('games', GAME_PAGE) }
  }, [focusGameId])
  useEffect(() => { if (view === GAME_PAGE) setFilter('') }, [view])
  // planc: the game page (`games/<id>`): the game asked for, else the first one; the list when there is none
  const gameId = openGamePage(view, openId, data.games)
  const game = data.games.find((g) => g.id === gameId)
  useEffect(() => { if (gameId) lastOpenId = gameId }, [gameId])
  // the other view starts at the top; a layout effect, so it runs before a search hit scrolls to its row
  useLayoutEffect(() => { document.getElementById('main')?.scrollTo(0, 0) }, [gameId])
  const perform = async (label: string, action: () => Promise<unknown>): Promise<void> => {
    setBusy(true)
    try { await run(label, action) } finally { await overview.reload(); setBusy(false) }
  }
  const model: BoostModel = { overview, busy, perform }
  const filtered = data.games.filter((g) => g.name.toLocaleLowerCase().includes(filter.toLocaleLowerCase()))
  // pplay: the hero shows the game that runs now (the first one), and whether a boost is on
  const nowRunning = status.runningGames[0]
  const boosted = !!overview.value?.session || !!status.boost.active
  const notices = (overview.error || overview.value?.loadError || (overview.value?.session?.errors.length ?? 0) > 0) && <div className="lyt-stack">
    {overview.error && <Notice tone="warn">{overview.error}</Notice>}
    {overview.value?.loadError && <Notice tone="warn">{overview.value.loadError}</Notice>}
    {overview.value?.session?.errors.map((error, index) => <Notice key={index} tone="warn">{error}</Notice>)}
  </div>
  return (
    <Page className="games-page">
      {game ? <GamePage game={game} model={model} play={play} notices={notices} onBack={() => setView('list')} /> : <>
      <PageHeader title={t('games.title')} description={t('games.sub')} />
      <PageHero
        label={t('pplay.games.hero.label')}
        icon={Gamepad2}
        tone={nowRunning ? 'ok' : 'accent'}
        eyebrow={t('pplay.games.hero.eyebrow')}
        title={nowRunning ? t('pplay.games.hero.running', { name: nowRunning.name }) : t('pplay.games.hero.none')}
        status={boosted ? <StatusChip tone="on">{t('pplay.games.hero.boosted')}</StatusChip> : undefined}
        actions={<><Button variant="primary" icon={Plus} onClick={() => setAdding(true)}>{t('games.add')}</Button><Button icon={Download} onClick={() => setImporting(true)}>{t('games.share.import')}</Button></>}
      >
        <p>{nowRunning ? t('pplay.games.hero.runningText') : t('pplay.games.hero.noneText')}</p>
      </PageHero>
      {notices}
      {!data.games.length ? <EmptyState icon={Gamepad2} title={t('games.emptyTitle')} action={<Button icon={Plus} onClick={() => setAdding(true)}>{t('games.addAGame')}</Button>}>{t('games.emptyBody')}</EmptyState> : <Section
        title={`${t('pplay.games.sec.list')} · ${data.games.length}`}
        sub={t('pplay.games.sec.listSub')}
        actions={<input className="input games-filter" aria-label={t('games.rows.filter')} placeholder={t('games.rows.filter')} value={filter} onChange={(e) => setFilter(e.target.value)} />}
      >
        {/* planc: every game is a compact row; Open shows its own page */}
        <Card>
          <Rows>
            {filtered.map((g) => {
              const facts = gameFacts(g, model, status.runningGames)
              return <section key={g.id} className="game-row" aria-label={g.name}>
                <div className="game-row-main">
                  <span className="lyt-row-icon" data-tint="play" aria-hidden="true"><Gamepad2 size={18} /></span>
                  <span className="game-row-name"><strong>{g.name}</strong><GameStatusLine facts={facts} /></span>
                  <GameActions game={g} facts={facts} model={model} play={play}>
                    <Button className="game-row-open" aria-label={t('pplay.games.openAria', { name: g.name })} onClick={() => { setOpenId(g.id); setView(GAME_PAGE) }}>{t('layout.dash.game.open')}</Button>
                  </GameActions>
                </div>
                <PlayNotices game={g} model={play} /> {/* launch */}
                <LibraryHintLine game={g} running={facts.running} />
              </section>
            })}
            {!filtered.length && <p className="muted">{t('games.rows.noMatches')}</p>}
          </Rows>
        </Card>
      </Section>}
      </>}
      {adding && <AddGameModal onClose={() => setAdding(false)} />}
      {importing && <ImportSetupModal onClose={() => setImporting(false)} />}
    </Page>
  )
}
