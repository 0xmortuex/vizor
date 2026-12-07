/**
 * schedab: "Foreground scheduling" on the Game boost page, with the other tuning cards (Advanced level).
 * Shown: the value now in plain words, the presets (Default / Responsive / Steady / Steady with boost, plus two
 * extras), Undo to the exact original, and the guided A/B test of two presets in the running game.
 * Advanced (the card's level) also shows each preset's hex value and what its bits mean; Debug adds the raw
 * registry state and the journal line. The main process does every change (src/main/schedab/).
 */
import { useCallback, useEffect, useId, useState, type ReactNode } from 'react'
import { Cpu, FlaskConical, History, Square, Undo2, Wrench } from 'lucide-react'
import {
  SCHED_PRESETS,
  SCHED_TARGET,
  decodeBits,
  hex,
  presetState,
  stateWords,
  type AbArm,
  type AbOutcome,
  type AbSnapshot,
  type SchedPreset,
  type SchedPresetId,
  type SchedSnapshot,
  type SchedState
} from '../../../../shared/schedab'
import type { Translate } from '../../../../shared/i18n'
import { errorMessage, invoke } from '../../api'
import { AsyncButton, Badge, Button, Card, Notice, Spinner } from '../../components/ui'
import { SettingRow, StatusChip } from '../../components/ds'
import { Level } from '../../levels'
import { useI18n } from '../../i18n'
import { useApp } from '../../state'
import { revealAnchor } from '../../search/highlight'
import { requestDoctorHistory } from '../../restore-nav'
import './schedab.css'

/** "0x26" or the words for no value / another type. */
export function valueText(t: Translate, s: SchedState | null): string {
  const w = stateWords(s)
  if (w.absent) return t('schedab.value.absent')
  if (w.other) return t('schedab.value.other')
  return w.hex ?? '?'
}

/** "Intervals: short, variable. Foreground boost: 3x." for a number. */
export function bitsText(t: Translate, value: number): string {
  const b = decodeBits(value)
  return t('schedab.bits.line', {
    length: t(`schedab.bits.length.${b.length}`),
    kind: t(`schedab.bits.kind.${b.kind}`),
    boost: t(`schedab.bits.boost.${b.boost}`),
    note: b.boostActs || b.boost === 'none' ? '' : ` ${t('schedab.bits.boostIdle')}`
  })
}

const AB_BADGE: Record<AbOutcome, { tone: 'ok' | 'warn' | 'default'; key: 'smoother' | 'same' | 'notEnough' | 'ended' }> = {
  'b-smoother': { tone: 'ok', key: 'smoother' },
  'a-smoother': { tone: 'ok', key: 'smoother' },
  same: { tone: 'default', key: 'same' },
  'not-enough': { tone: 'warn', key: 'notEnough' },
  ended: { tone: 'warn', key: 'ended' }
}

function fmtSeconds(s: number, t: Translate): string {
  const m = Math.floor(s / 60)
  const r = s % 60
  return m > 0 ? t('schedab.ab.minSec', { m: String(m), s: String(r) }) : t('schedab.ab.sec', { s: String(r) })
}

function PresetRow({ p, snap, busy, onUse }: { p: SchedPreset; snap: SchedSnapshot; busy: boolean; onUse: (id: SchedPresetId) => Promise<void> }): ReactNode {
  const { t } = useI18n()
  const inUse = snap.preset === p.id
  const state = snap.original ? presetState(p.id, snap.original) : null
  const value = state?.kind === 'dword' ? (state.value ?? 0) : null
  return (
    <SettingRow
      title={t(`schedab.preset.${p.id}.name`)}
      desc={
        <>
          <span>{t(`schedab.preset.${p.id}.desc`)}</span>
          <span className="schedab-bits small mono">
            {p.id === 'original' ? t('schedab.card.originalIs', { value: valueText(t, snap.original) }) : hex(value ?? 0)}
            {value !== null ? ` · ${bitsText(t, value)}` : ''}
          </span>
        </>
      }
    >
      {inUse ? (
        <StatusChip tone="on">{t('schedab.card.inUse')}</StatusChip>
      ) : (
        <AsyncButton size="small" disabled={busy || snap.state === null || snap.state.kind === 'other'} onRun={() => onUse(p.id)} aria-label={t('schedab.card.useAria', { name: t(`schedab.preset.${p.id}.name`) })}>
          {t('schedab.card.use')}
        </AsyncButton>
      )}
    </SettingRow>
  )
}

function AbPanel({ gameId, gameName, gameRunning, onDone }: { gameId: string; gameName: string; gameRunning: boolean; onDone: () => void }): ReactNode {
  const { t } = useI18n()
  const { run } = useApp()
  const aId = useId()
  const bId = useId()
  const [a, setA] = useState<SchedPresetId>('original')
  const [b, setB] = useState<SchedPresetId>('responsive')
  const [ab, setAb] = useState<AbSnapshot | null>(null)
  const [error, setError] = useState<string | null>(null)
  const load = useCallback(async () => {
    try {
      setAb(await invoke('schedab:ab', gameId))
      setError(null)
    } catch (err) {
      setError(errorMessage(err))
    }
  }, [gameId])
  useEffect(() => {
    void load()
    const timer = setInterval(() => void load(), 1000)
    return () => clearInterval(timer)
  }, [load])
  const testing = ab?.progress !== null && ab?.progress !== undefined
  useEffect(() => {
    if (!testing) onDone()
  }, [testing, onDone])

  const act = async (label: string, fn: () => Promise<SchedSnapshot>): Promise<void> => {
    const r = await run(label, fn)
    if (r?.ab) setAb(r.ab)
    onDone()
  }
  const name = (id: SchedPresetId): string => t(`schedab.preset.${id}.name`)
  const p = ab?.progress ?? null
  const res = ab?.result ?? null
  const options = SCHED_PRESETS.map((x) => (
    <option key={x.id} value={x.id}>
      {name(x.id)}
      {x.value !== null ? ` (${hex(x.value)})` : ''}
    </option>
  ))

  return (
    <div className="schedab-ab stack" data-search-id="schedab.ab">
      <h4>{t('schedab.ab.title')}</h4>
      <p className="small muted schedab-p">{t('schedab.ab.intro')}</p>
      {error && <Notice tone="danger">{error}</Notice>}
      {!p && (
        <div className="schedab-pick">
          <label htmlFor={aId} className="small">
            {t('schedab.ab.a')}
          </label>
          <select id={aId} className="input" value={a} onChange={(e) => setA(e.target.value as SchedPresetId)}>
            {options}
          </select>
          <label htmlFor={bId} className="small">
            {t('schedab.ab.b')}
          </label>
          <select id={bId} className="input" value={b} onChange={(e) => setB(e.target.value as SchedPresetId)}>
            {options}
          </select>
        </div>
      )}
      {!p && a === b && <p className="small faint schedab-p">{t('schedab.ab.err.samePreset')}</p>}
      {p && ab?.running && (
        <Notice tone="info" title={t('schedab.ab.part', { part: String(p.part), parts: String(p.parts), name: name(p.arm === 'a' ? ab.running.a : ab.running.b), arm: p.arm.toUpperCase() })}>
          {p.phase === 'switching' ? t('schedab.ab.phase.switching') : p.phase === 'settling' ? t('schedab.ab.phase.settling') : t('schedab.ab.phase.measuring')}{' '}
          {t('schedab.ab.left', { part: fmtSeconds(p.secondsLeftInPart, t), total: fmtSeconds(p.secondsLeftTotal, t), blocks: String(p.blocks) })}
        </Notice>
      )}
      <div className="row wrap">
        {p ? (
          <AsyncButton icon={Square} onRun={() => act(t('schedab.ab.stopRun'), () => invoke('schedab:abStop', gameId))}>
            {t('schedab.ab.stop')}
          </AsyncButton>
        ) : (
          <AsyncButton variant="primary" icon={FlaskConical} disabled={!ab?.canStart || a === b} onRun={() => act(t('schedab.ab.startRun'), () => invoke('schedab:abStart', gameId, a, b))}>
            {t('schedab.ab.start')}
          </AsyncButton>
        )}
        {!p && ab?.blocked && <span className="faint small">{ab.blocked}</span>}
        {!p && !ab?.blocked && !gameRunning && <span className="faint small">{t('schedab.ab.why.notRunning', { game: gameName })}</span>}
      </div>
      {res && !p && (
        <div className="stack tight" role="status">
          <p className="schedab-p">
            <Badge tone={AB_BADGE[res.outcome].tone}>{t(`schedab.ab.badge.${AB_BADGE[res.outcome].key}`)}</Badge> {res.sentence}
          </p>
          {res.problems.length > 0 && (
            <Notice tone="danger" title={t('schedab.ab.problems')}>
              {res.problems.join(' ')}
            </Notice>
          )}
          {res.outcome !== 'ended' && (
            <>
              <p className="small schedab-p">{res.kept ? t('schedab.ab.kept', { name: name(res.kept === 'a' ? res.a : res.b) }) : t('schedab.ab.choose')}</p>
              <div className="row wrap">
                {(['a', 'b'] as AbArm[]).map((arm) => (
                  <AsyncButton
                    key={arm}
                    variant={res.kept === arm ? 'default' : 'primary'}
                    disabled={res.kept === arm}
                    onRun={() => act(t('schedab.ab.keepRun'), () => invoke('schedab:abKeep', gameId, arm))}
                  >
                    {t('schedab.ab.keep', { arm: arm.toUpperCase(), name: name(arm === 'a' ? res.a : res.b) })}
                  </AsyncButton>
                ))}
              </div>
              <Notice tone="info">{t('schedab.ab.caveat', { pairs: String(res.usablePairs) })}</Notice>
            </>
          )}
        </div>
      )}
    </div>
  )
}

export function SchedCard({ gameId, gameName }: { gameId: string; gameName: string }): ReactNode {
  const { t } = useI18n()
  const { status, run, go } = useApp()
  const gameRunning = status.runningGames.some((g) => g.gameId === gameId)
  const [snap, setSnap] = useState<SchedSnapshot | null>(null)
  const [error, setError] = useState<string | null>(null)
  const reload = useCallback(() => {
    invoke('schedab:get', null).then(
      (s) => {
        setSnap(s)
        setError(null)
      },
      (e: unknown) => setError(errorMessage(e))
    )
  }, [])
  useEffect(() => reload(), [reload])
  const helperMissing = status.helper.state === 'not-installed'
  const [busy, setBusy] = useState(false)
  const use = async (id: SchedPresetId): Promise<void> => {
    setBusy(true)
    try {
      const s = await run(t('schedab.card.applyRun', { name: t(`schedab.preset.${id}.name`) }), () => invoke('schedab:apply', id, null))
      if (s) setSnap(s)
    } finally {
      setBusy(false)
    }
  }
  const nowName = snap?.preset ? t(`schedab.preset.${snap.preset}.name`) : t('schedab.card.custom')

  return (
    <Card title={t('schedab.card.title')} icon={Cpu} searchId="schedab.card" className="schedab-card" min="advanced">
      <div className="stack">
        <p className="small muted schedab-p">{t('schedab.card.intro')}</p>
        {error && <Notice tone="danger">{error}</Notice>}
        {!snap && !error && <Spinner label={t('schedab.card.loading')} />}
        {snap && (
          <>
            <div className="schedab-state" role="status">
              <StatusChip tone={snap.changed ? 'on' : 'off'}>{snap.changed ? t('schedab.card.changed') : t('schedab.card.unchanged')}</StatusChip>
              <span className="small">
                {snap.readError ? t('schedab.card.unreadable', { error: snap.readError }) : t('schedab.card.now', { name: nowName, value: valueText(t, snap.state) })}
              </span>
            </div>
            {snap.state?.kind === 'other' && <Notice tone="warn">{t('schedab.card.otherType')}</Notice>}
            {helperMissing && !snap.safeMode && (
              <Notice tone="warn" title={t('schedab.helper.title')}>
                <p className="schedab-p">{t('schedab.helper.text')}</p>
                <Button
                  size="small"
                  icon={Wrench}
                  onClick={() =>
                    void run(t('schedab.helper.setUp'), async () => {
                      go('settings')
                      await revealAnchor('settings.helper', t('ui.search.anchorMissing', { title: t('schedab.helper.setUp'), page: t('shell.nav.settings') }))
                    })
                  }
                >
                  {t('schedab.helper.setUp')}
                </Button>
              </Notice>
            )}
            <div className="schedab-presets" data-search-id="schedab.presets">
              {SCHED_PRESETS.filter((p) => !p.extra).map((p) => (
                <PresetRow key={p.id} p={p} snap={snap} busy={busy} onUse={use} />
              ))}
              <details className="schedab-more">
                <summary className="small">{t('schedab.card.more')}</summary>
                {SCHED_PRESETS.filter((p) => p.extra).map((p) => (
                  <PresetRow key={p.id} p={p} snap={snap} busy={busy} onUse={use} />
                ))}
              </details>
            </div>
            <p className="small faint schedab-p">{t('schedab.card.instant')}</p>
            <div className="row wrap">
              {snap.changed && snap.original && (
                <AsyncButton
                  icon={Undo2}
                  onRun={async () => {
                    const s = await run(t('schedab.card.undoRun'), () => invoke('schedab:undo', null))
                    if (s) setSnap(s)
                  }}
                >
                  {t('schedab.card.undo', { value: valueText(t, snap.original) })}
                </AsyncButton>
              )}
              <Button
                size="small"
                variant="ghost"
                icon={History}
                onClick={() => {
                  requestDoctorHistory()
                  go('doctor')
                }}
              >
                {t('schedab.card.history')}
              </Button>
            </div>

            <AbPanel gameId={gameId} gameName={gameName} gameRunning={gameRunning} onDone={reload} />

            <Level min="debug">
              <details className="schedab-more">
                <summary className="small">{t('schedab.debug.title')}</summary>
                <ul className="small mono schedab-debug">
                  <li>{t('schedab.debug.path', { path: SCHED_TARGET })}</li>
                  <li>{t('schedab.debug.raw', { now: JSON.stringify(snap.state), original: JSON.stringify(snap.original) })}</li>
                  <li>{t('schedab.debug.journal', { id: snap.journalId ?? '-' })}</li>
                  {snap.state?.kind === 'dword' && <li>{t('schedab.debug.bits', { bin: (snap.state.value ?? 0).toString(2).padStart(6, '0'), dec: String(snap.state.value ?? 0) })}</li>}
                </ul>
              </details>
            </Level>
          </>
        )}
      </div>
    </Card>
  )
}
