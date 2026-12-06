/**
 * Play from Vizor (Games and Library): the button with a short status, and below it the notices
 * (still waiting with "Undo the preparation", Vizor doesn't know how to start the game, Play did not
 * work) plus, in Debug, the launch command, timings and step log.
 */
import { useState, type ReactNode } from 'react'
import { FolderOpen, Play, Undo2 } from 'lucide-react'
import { isWaiting, launchFor, type LaunchRun, type LaunchState } from '../../../shared/launch'
import { invoke } from '../api'
import { useI18n, useT } from '../i18n'
import { Level } from '../levels'
import { useApp } from '../state'
import { Button, Notice } from './ui'
import { useSnapshot, type SnapshotHandle } from '../pages/Boost2'
import './play.css'

export interface PlayModel {
  snap: SnapshotHandle<LaunchState>
  /** The game Play could not start (Vizor doesn't know how). */
  unknownFor: string | null
  busyId: string | null
  play(gameId: string, name: string): Promise<void>
  undo(): Promise<void>
  pick(gameId: string, name: string): Promise<void>
  forget(gameId: string): Promise<void>
  dismissUnknown(): void
}

/** One per page: the launch state is read once (every second while a launch waits) and shared by the rows. */
export function usePlay(): PlayModel {
  const { run } = useApp()
  const t = useT()
  const [unknownFor, setUnknownFor] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [fast, setFast] = useState(false)
  const snap = useSnapshot<LaunchState>(
    async () => {
      const s = await invoke('launch:get')
      setFast(s.runs.some((r) => isWaiting(r.phase)))
      return s
    },
    fast ? 1000 : 4000,
    fast ? 'launch-fast' : 'launch'
  )
  const play = async (gameId: string, name: string): Promise<void> => {
    setBusyId(gameId)
    setUnknownFor(null)
    try {
      const r = await run(t('launch.ui.playAria', { game: name }), () => invoke('launch:play', gameId))
      if (r) {
        snap.set(r.state)
        setFast(r.state.runs.some((x) => isWaiting(x.phase)))
        if (r.kind === 'unknown') setUnknownFor(gameId)
      } else {
        await snap.reload()
      }
    } finally {
      setBusyId(null)
    }
  }
  return {
    snap,
    unknownFor,
    busyId,
    play,
    undo: async () => {
      const s = await run(t('launch.ui.undo'), () => invoke('launch:undo'), t('launch.ui.undone'))
      if (s) snap.set(s)
      else await snap.reload()
    },
    pick: async (gameId, name) => {
      const s = await run(t('launch.ui.pickExe'), () => invoke('launch:pickExe', gameId))
      if (!s) return
      snap.set(s)
      setUnknownFor(null)
      await play(gameId, name)
    },
    forget: async (gameId) => {
      const s = await run(t('launch.ui.forgetPicked'), () => invoke('launch:clearExe', gameId))
      if (s) snap.set(s)
    },
    dismissUnknown: () => setUnknownFor(null)
  }
}

function statusText(run: LaunchRun, t: ReturnType<typeof useT>): string {
  switch (run.phase) {
    case 'preparing':
      return t('launch.ui.preparing')
    case 'starting':
    case 'slow':
      return t(`launch.status.starting.${run.command.method}`, { game: run.gameName })
    case 'playing':
      return t('launch.ui.playing')
    default:
      return ''
  }
}

/** The Play button and its one-line status. `running` = detection already sees the game. */
export function PlayButton({ game, model, running, small }: { game: { id: string; name: string }; model: PlayModel; running: boolean; small?: boolean }): ReactNode {
  const t = useT()
  const state = model.snap.value
  const mine = launchFor(state, game.id)
  const waiting = state?.runs.find((r) => isWaiting(r.phase)) ?? null
  const other = waiting !== null && waiting.gameId !== game.id
  const active = mine !== null && (isWaiting(mine.phase) || mine.phase === 'playing')
  const status = mine && active ? statusText(mine, t) : other ? t('launch.ui.otherWaiting') : ''
  return (
    <span className="play-btn">
      <Button
        variant="primary"
        size={small ? 'small' : 'normal'}
        icon={Play}
        busy={model.busyId === game.id}
        disabled={running || active || other || model.busyId !== null || state === null}
        aria-label={t('launch.ui.playAria', { game: game.name })}
        onClick={() => void model.play(game.id, game.name)}
      >
        {t('launch.ui.play')}
      </Button>
      {status !== '' && (
        <span className="play-status" role="status" aria-live="polite">
          {status}
        </span>
      )}
    </span>
  )
}

/** The notices under a game: still waiting (Undo), unknown (pick the program), failed; Debug details. */
export function PlayNotices({ game, model }: { game: { id: string; name: string }; model: PlayModel }): ReactNode {
  const t = useT()
  const state = model.snap.value
  const mine = launchFor(state, game.id)
  const picked = state?.exePaths[game.id] ?? null
  const unknown = model.unknownFor === game.id
  if (!mine && !unknown && !picked && !model.snap.error) return null
  return (
    <div className="play-notices">
      {model.snap.error && <Notice tone="warn">{model.snap.error}</Notice>}
      {state?.loadError && <Notice tone="warn">{state.loadError}</Notice>}
      {unknown && (
        <Notice tone="warn" title={t('launch.ui.unknownTitle')}>
          <p>{t('launch.ui.unknownBody')}</p>
          <div className="btn-row">
            <Button size="small" icon={FolderOpen} onClick={() => void model.pick(game.id, game.name)}>
              {t('launch.ui.pickExe')}
            </Button>
            <Button size="small" variant="ghost" onClick={model.dismissUnknown}>
              {t('launch.ui.cancel')}
            </Button>
          </div>
        </Notice>
      )}
      {mine?.phase === 'slow' && (
        <Notice tone="warn" title={t('launch.ui.slowTitle', { game: mine.gameName })}>
          <p>{t('launch.ui.slowBody')}</p>
          <div className="btn-row">
            <Button size="small" icon={Undo2} onClick={() => void model.undo()}>
              {t('launch.ui.undo')}
            </Button>
          </div>
        </Notice>
      )}
      {mine?.phase === 'failed' && mine.error && (
        <Notice tone="danger" title={t('launch.ui.failedTitle')}>
          {mine.error}
        </Notice>
      )}
      {state?.safeMode && mine && <p className="small muted">{t('launch.ui.safeMode')}</p>}
      <Level min="advanced">
        {picked && (
          <div className="play-picked small muted">
            <span className="mono">{t('launch.ui.picked', { path: picked })}</span>
            <Button size="small" variant="ghost" onClick={() => void model.forget(game.id)}>
              {t('launch.ui.forgetPicked')}
            </Button>
          </div>
        )}
      </Level>
      <Level min="debug">{mine && <PlayDetails run={mine} />}</Level>
    </div>
  )
}

function PlayDetails({ run }: { run: LaunchRun }): ReactNode {
  const { t, fmt } = useI18n()
  const ms = (v: number | null): string => (v === null ? t('launch.ui.none') : t('launch.ui.ms', { ms: v }))
  return (
    <details className="play-details">
      <summary>{t('launch.ui.details')}</summary>
      <dl className="play-facts">
        <dt>{t('launch.ui.command')}</dt>
        <dd className="mono">{run.commandText}</dd>
        <dt>{t('launch.ui.state')}</dt>
        <dd>{t(`launch.phase.${run.phase}`)}</dd>
        <dt>{t('launch.ui.prepareTime')}</dt>
        <dd>{ms(run.prepareMs)}</dd>
        <dt>{t('launch.ui.appearTime')}</dt>
        <dd>{ms(run.appearedAfterMs)}</dd>
      </dl>
      <table className="play-log">
        <caption>{t('launch.ui.stepLog')}</caption>
        <thead>
          <tr>
            <th scope="col">{t('launch.ui.logWhen')}</th>
            <th scope="col">{t('launch.ui.logWhat')}</th>
          </tr>
        </thead>
        <tbody>
          {run.log.map((l, i) => (
            <tr key={i}>
              <td className="mono">{fmt.time(new Date(l.at), { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</td>
              <td>{l.text}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  )
}
