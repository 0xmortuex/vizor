/**
 * boostui: the top of the Game boost page: the engine-start button with the picked game and its state
 * beside it, "Auto boost when a game opens" (default off) with the per-game opt-out, and the Recommended
 * setup. The button reuses the page's calls (engine-logic.ts); the switch is the `autoBoost` setting that
 * the controller reads when a game starts (src/shared/autoboost.ts).
 */
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Gamepad2 } from 'lucide-react'
import type { BoostConfig, GameProfile } from '../../../../shared/schemas'
import { autoBoostOf, withAutoBoost, withGameSkipped } from '../../../../shared/autoboost'
import { errorMessage, invoke, restoreBoost } from '../../api'
import { useApp } from '../../state'
import { useT } from '../../i18n'
import { AsyncButton, Button, CheckRow, Notice, SwitchRow } from '../../components/ui'
import { StatusChip } from '../../components/ds'
import type { AdvancedModel } from '../Boost2'
import { RecommendedSetup } from '../BoostGuide'
import { EngineButton } from './EngineButton'
import { engineIsOn, engineStatusLine, FADE_MS, IDLE_PULSE_MS, restingPhase, startEngine, stopEngine, SWEEP_MS, type EngineCalls, type EngineFacts, type EnginePhase } from './engine-logic'
import './boostui.css'

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, Math.max(0, ms)))

export function BoostHero({ game, model, saveBoost }: { game: GameProfile; model: AdvancedModel; saveBoost: (boost: BoostConfig) => Promise<void> }): ReactNode {
  const { data, status, run } = useApp()
  const t = useT()
  const statusId = useId()
  const snap = model.snap.value && model.snap.value.gameId === game.id ? model.snap.value : null
  const sess = snap?.session ?? null
  const live = sess !== null && sess.active && !sess.persistentOnly
  const facts: EngineFacts = {
    gameName: game.name,
    classicEnabled: game.boost.enabled,
    tweaks: snap?.config.tweaks.length ?? 0,
    gameRunning: snap?.gameRunning ?? status.runningGames.some((g) => g.gameId === game.id),
    classicActive: status.boost.active?.gameId === game.id,
    advancedActive: live && sess.gameName === game.name
  }
  const otherActive = status.boost.active && status.boost.active.gameId !== game.id ? status.boost.active.gameName : live && sess.gameName !== game.name ? sess.gameName : null
  const pending = status.boost.pendingGameId === game.id

  // The phase in progress (null: none) and the last failure, shown until the next press.
  const [busy, setBusy] = useState<'starting' | 'igniting' | 'stopping' | null>(null)
  const [error, setError] = useState<string | null>(null)
  // After a press the status push can come a moment later: until it agrees, the button keeps what was done.
  const [assume, setAssume] = useState<boolean | null>(null)
  const mounted = useRef(true)
  useEffect(() => () => void (mounted.current = false), [])
  useEffect(() => {
    setError(null)
    setAssume(null)
  }, [game.id])
  const factOn = engineIsOn(facts)
  useEffect(() => {
    if (assume !== null && assume === factOn) setAssume(null)
  }, [assume, factOn])
  useEffect(() => {
    if (assume === null) return
    const timer = setTimeout(() => setAssume(null), 4000)
    return () => clearTimeout(timer)
  }, [assume])
  const on = assume ?? factOn
  const phase: EnginePhase = busy ?? restingPhase(on, error)

  const calls: EngineCalls = {
    classicPreviewEmpty: async () => {
      const p = await invoke('boost:preview', game.id)
      return p.close.length === 0 && p.suspend.length === 0 && p.priority === null && p.powerPlan === null
    },
    classicApply: () => invoke('boost:apply', game.id),
    advancedPreviewSteps: async () => (await invoke('boost2:preview', game.id)).steps.length,
    advancedApply: async () => {
      model.snap.set(await invoke('boost2:apply', game.id))
      model.setPlan(null)
    },
    classicRestore: () => invoke('boost:restore'),
    advancedRestore: async () => {
      const r = await invoke('boost2:restore')
      await model.snap.reload()
      return r
    }
  }

  const fail = (err: unknown): void => {
    const text = errorMessage(err)
    console.error('boostui: the engine button failed:', text)
    if (mounted.current) setError(text)
  }

  const press = async (): Promise<void> => {
    if (busy !== null) return
    setError(null)
    const t0 = Date.now()
    if (on) {
      setBusy('stopping')
      try {
        await stopEngine(facts, calls, t)
        setAssume(false)
      } catch (err) {
        fail(err)
      }
      await wait(FADE_MS - (Date.now() - t0))
      if (mounted.current) setBusy(null)
      return
    }
    setBusy('starting')
    try {
      await startEngine(facts, calls, t)
      await wait(SWEEP_MS - (Date.now() - t0))
      if (!mounted.current) return
      setAssume(true)
      setBusy('igniting')
      await wait(IDLE_PULSE_MS)
    } catch (err) {
      await wait(400 - (Date.now() - t0))
      fail(err)
    }
    if (mounted.current) setBusy(null)
  }

  const line = engineStatusLine({ ...facts, on, otherActive, pending }, t)
  const chip = phase === 'error' ? 'danger' : phase === 'starting' || phase === 'stopping' ? 'info' : on ? 'on' : line.tone === 'warn' ? 'warn' : 'off'
  const chipText =
    phase === 'error' ? t('boostui.chip.error') : phase === 'starting' ? t('boostui.chip.starting') : phase === 'stopping' ? t('boostui.chip.stopping') : on ? t('boostui.chip.on') : t('boostui.chip.off')

  const auto = autoBoostOf(data.settings)
  const autoHere = auto.on && !auto.skip.includes(game.id)
  const ownAuto = (game.boost.enabled && game.boost.auto) || (snap !== null && snap.config.auto && snap.config.tweaks.length > 0)
  const saveAuto = (next: ReturnType<typeof autoBoostOf>): void => {
    void run(t('boostui.auto.saveRun'), () => invoke('settings:update', { autoBoost: next }))
  }

  return (
    <section className="boost-hero" data-search-id="boost.game" aria-label={t('boostui.hero.aria', { game: game.name })}>
      <div className="boost-hero-engine" data-search-id="boostui.engine">
        <EngineButton phase={phase} onPress={() => void press()} describedBy={statusId} />
        <span className="boost-hero-hint faint small">{on ? t('boostui.btn.hintOff') : t('boostui.btn.hintOn')}</span>
      </div>

      <div className="boost-hero-main">
        <div className="boost-hero-eyebrow">
          <Gamepad2 size={15} aria-hidden="true" />
          <span>{facts.gameRunning ? t('boostui.hero.running') : t('boostui.hero.notRunning')}</span>
        </div>
        <h2 className="boost-hero-game">{game.name}</h2>
        <div className="row wrap boost-hero-state" id={statusId} role="status">
          <StatusChip tone={chip}>{chipText}</StatusChip>
          {phase !== 'error' && <span className="small">{line.text}</span>}
        </div>

        {phase === 'error' && error && (
          <div role="alert">
            <Notice tone="danger" title={t('boostui.err.title')}>
              {error}
            </Notice>
          </div>
        )}
        {pending && !on && (
          <div className="row wrap">
            <span className="small muted">{t('boostui.pendingText')}</span>
            <Button size="small" variant="ghost" onClick={() => void run(t('boost.preview.dismissRun'), () => invoke('boost:dismiss'))}>
              {t('boost.preview.notThisTime')}
            </Button>
          </div>
        )}
        {status.boost.active && status.boost.active.gameId === game.id && status.boost.active.errors.length > 0 && (
          <Notice tone="warn" title={t('boost.page.activeTitle', { game: status.boost.active.gameName })}>
            {t('boost.page.activeFailed', { errors: status.boost.active.errors.join('; ') })}
          </Notice>
        )}
        {status.boost.last && !status.boost.active && (status.boost.last.errors.length > 0 || status.boost.last.notes.length > 0) && (
          <Notice tone={status.boost.last.errors.length > 0 ? 'danger' : 'info'} title={t('boost.page.lastRestore', { game: status.boost.last.gameName })}>
            {[...status.boost.last.errors, ...status.boost.last.notes].join(' ')}
            {status.boost.last.retry && (
              <div className="btn-row" style={{ marginTop: 8 }}>
                <AsyncButton size="small" onRun={() => run(t('boost.preview.restoreRun'), restoreBoost, t('boost.preview.restoreDone'))}>
                  {t('boost.preview.tryAgain')}
                </AsyncButton>
              </div>
            )}
          </Notice>
        )}

        <div className="boost-hero-auto">
          <SwitchRow searchId="boostui.auto" title={t('boostui.auto.title')} desc={t('boostui.auto.desc')} checked={auto.on} onChange={(v) => saveAuto(withAutoBoost(auto, v))} />
          {auto.on && (
            <div data-search-id="boostui.autoGame" className="boost-hero-optout">
              <CheckRow label={t('boostui.auto.thisGame', { game: game.name })} desc={autoHere ? t('boostui.auto.thisGameOn') : t('boostui.auto.thisGameOff')} checked={autoHere} onChange={(v) => saveAuto(withGameSkipped(auto, game.id, !v))} />
            </div>
          )}
          {ownAuto && !autoHere && <p className="small muted boost-hero-note">{t('boostui.auto.ownSwitch', { game: game.name })}</p>}
          {autoHere && !game.boost.enabled && facts.tweaks === 0 && <p className="small boost-hero-note">{t('boostui.auto.nothingYet', { game: game.name })}</p>}
        </div>

        <RecommendedSetup game={game} model={model} saveBoost={saveBoost} />
      </div>
    </section>
  )
}
