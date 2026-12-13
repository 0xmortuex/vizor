/**
 * Clean up teammates (Audio page, Voice changer tab, under the voice changer's own noise suppression):
 * noise suppression on what you HEAR from Discord or another voice app, done by vizor-voice-engine 1.5.0
 * in its own process.
 *  - Basic: the switch and the setup state: which cable to install (with VB-Audio's page), or what to
 *    choose in Discord, or, while it runs, the cable, the output, the added delay and whether sound arrives.
 *  - Advanced: the suppressor (Off / Standard / Strong (AI)) and the cable and output pickers.
 *  - Debug: the engine's processing numbers.
 * Vizor never changes a Discord or Windows setting; the user does the Discord step by hand.
 */
import { useEffect, useId, useState, type ReactNode } from 'react'
import { ExternalLink, Headphones, RefreshCw } from 'lucide-react'
import type { TeammatesPatch, TeammatesSnapshot, TeammatesSuppressor } from '../../../../shared/teammates'
import { errorMessage, invoke, on } from '../../api'
import { HelpLine, SettingRow } from '../../components/ds' // psound: HelpLine
import { AsyncButton, Badge, Button, Card, Field, Notice, Segmented, Spinner, SwitchRow } from '../../components/ui'
import { useI18n } from '../../i18n'
import { Level } from '../../levels'

type Run = <T>(label: string, action: () => Promise<T>, okText?: string) => Promise<T | undefined>

function useTeammates(): { snap: TeammatesSnapshot | null; setSnap: (s: TeammatesSnapshot) => void; loadError: string | null } {
  const [snap, setSnap] = useState<TeammatesSnapshot | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  useEffect(() => {
    let active = true
    const off = on('teammates:state', (s) => {
      if (active) setSnap(s)
    })
    invoke('teammates:subscribe', true).then(
      (s) => {
        if (active) setSnap((cur) => cur ?? s)
      },
      (err: unknown) => setLoadError(errorMessage(err))
    )
    return () => {
      active = false
      off()
      void invoke('teammates:subscribe', false)
    }
  }, [])
  return { snap, setSnap, loadError }
}

export function TeammatesCard({ run }: { run: Run }): ReactNode {
  const { t } = useI18n()
  const { snap, setSnap, loadError } = useTeammates()
  return (
    <Card searchId="audio.mate" title={t('audio.mate.title')} icon={Headphones} actions={snap ? <Badge tone={snap.running ? 'ok' : 'default'} live>{snap.running ? t('audio.mate.on') : t('audio.mate.off')}</Badge> : undefined}>
      {loadError ? <Notice tone="danger">{loadError}</Notice> : snap ? <TeammatesBody snap={snap} setSnap={setSnap} run={run} /> : <Spinner label={t('audio.page.loading')} />}
    </Card>
  )
}

function TeammatesBody({ snap, setSnap, run }: { snap: TeammatesSnapshot; setSnap: (s: TeammatesSnapshot) => void; run: Run }): ReactNode {
  const { t, fmt } = useI18n()
  const take = async (label: string, action: () => Promise<TeammatesSnapshot>): Promise<boolean> => {
    const s = await run(label, action)
    if (s) setSnap(s)
    return s !== undefined
  }
  const save = (patch: TeammatesPatch): Promise<boolean> => take(t('audio.mate.run.save'), () => invoke('teammates:set', patch))
  const f = snap.file
  const setup = snap.setup
  const busy = snap.phase === 'starting' || snap.phase === 'restarting' || snap.phase === 'stopping'
  const unsupported = snap.supported === false
  const ms = (v: number): string => t('audio.mate.ms', { value: fmt.number(Math.round(v)) })
  const e = snap.engine
  const level = snap.running && e ? e.level : 0
  const silent = snap.running && e !== null && e.level < 0.002
  const cableName = setup.cable?.playback ?? setup.cable?.recording ?? null

  return (
    <div className="stack">
      <div className="small muted stack tight">
        <HelpLine text={t('audio.mate.desc')} /> {/* psound: text diet */}
      </div>
      {snap.loadError && (
        <Notice tone="danger" title={t('audio.mate.loadErrorTitle')}>
          {snap.loadError}
          <div style={{ marginTop: 8 }}>
            <Button size="small" variant="danger" onClick={() => void take(t('audio.mate.run.fresh'), () => invoke('teammates:resetBroken'))}>
              {t('audio.mate.startFresh')}
            </Button>
          </div>
        </Notice>
      )}
      <SwitchRow
        searchId="audio.mate.toggle"
        title={t('audio.mate.switch')}
        desc={snap.running && setup.output ? t('audio.mate.hearOn', { output: setup.output }) : t('audio.mate.switchDesc')}
        checked={f.enabled}
        disabled={busy || unsupported || (!f.enabled && setup.state !== 'ready')}
        onChange={(v) => void take(v ? t('audio.mate.run.start') : t('audio.mate.run.stop'), () => invoke('teammates:setEnabled', v))}
      />
      {snap.error && (
        <Notice tone={snap.phase === 'restarting' ? 'warn' : 'danger'} title={t('audio.mate.problemTitle')}>
          {snap.error}
        </Notice>
      )}
      {unsupported && <Notice tone="warn">{t('audio.mate.error.oldEngine', { version: snap.engineVersion ?? '?' })}</Notice>}

      {/* the setup state */}
      {snap.phase === 'starting' && setup.state === 'unknown' && <Spinner label={t('audio.mate.looking')} />}
      {setup.state === 'noCable' && (
        <Notice tone="warn" title={t('audio.mate.noCableTitle')}>
          {t('audio.mate.noCable')}
          <div className="btn-row" style={{ marginTop: 8 }}>
            <AsyncButton size="small" icon={ExternalLink} onRun={() => run(t('audio.mate.run.open'), () => invoke('teammates:openCablePage'))}>
              {t('audio.mate.openCablePage')}
            </AsyncButton>
            <AsyncButton size="small" variant="ghost" icon={RefreshCw} onRun={() => take(t('audio.mate.run.look'), () => invoke('teammates:refreshDevices'))}>
              {t('audio.mate.lookAgain')}
            </AsyncButton>
          </div>
        </Notice>
      )}
      {setup.state === 'cableMissing' && <Notice tone="warn">{t('audio.mate.error.cableMissing', { name: setup.missing ?? '?' })}</Notice>}
      {setup.state === 'outputMissing' && <Notice tone="warn">{t('audio.mate.error.outputMissing', { name: setup.missing ?? '?' })}</Notice>}
      {setup.state === 'noOutput' && <Notice tone="warn">{t('audio.mate.error.noOutput')}</Notice>}
      {setup.state === 'ready' && !snap.running && cableName && setup.output && (
        <div className="small" data-search-id="audio.mate.steps">
          <strong>{t('audio.mate.stepsTitle')}</strong>
          <ol style={{ margin: '6px 0 0', paddingInlineStart: 20 }}>
            <li>{t('audio.mate.step1')}</li>
            <li>{t('audio.mate.step2', { cable: cableName })}</li>
            <li>{t('audio.mate.step3', { output: setup.output })}</li>
          </ol>
          <p className="muted" style={{ margin: '6px 0 0' }}>
            {t('audio.mate.undo')}
          </p>
        </div>
      )}
      {snap.running && e && (
        <div className="stack" style={{ gap: 6 }}>
          <p className="small" style={{ margin: 0 }}>
            {e.stats.addedMs === null ? t('audio.mate.runningNoDelay', { cable: cableName ?? '?' }) : t('audio.mate.running', { cable: cableName ?? '?', delay: ms(e.stats.addedMs) })}
          </p>
          <div className="mic-bar" role="meter" aria-label={t('audio.mate.meter')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(level * 100)}>
            <div className="mic-bar-fill" style={{ width: `${Math.min(1, level) * 100}%` }} />
          </div>
          {silent && <p className="small muted" style={{ margin: 0 }}>{t('audio.mate.silent', { cable: cableName ?? '?' })}</p>}
        </div>
      )}

      <Level min="advanced">
        <SettingRow searchId="audio.mate.level" title={t('audio.mate.levelTitle')} desc={t(`audio.mate.levelDesc.${f.suppressor}`)}>
          <Segmented<TeammatesSuppressor>
            label={t('audio.mate.levelTitle')}
            value={f.suppressor}
            onChange={(v) => void save({ suppressor: v })}
            options={[
              { value: 'off', label: t('audio.mate.level.off') },
              { value: 'rnnoise', label: t('audio.mate.level.rnnoise') },
              { value: 'deepfilter', label: t('audio.mate.level.deepfilter') }
            ]}
          />
        </SettingRow>
        {f.suppressor === 'deepfilter' && !snap.canStrong && snap.phase === 'ready' && <Notice tone="warn">{t('audio.mate.noStrong')}</Notice>}
        <div className="grid cols-2" data-search-id="audio.mate.devices">
          <AutoPicker
            label={t('audio.mate.cable')}
            hint={t('audio.mate.cableHint')}
            auto={t('audio.mate.cableAuto', { name: setup.candidates[0]?.recording ?? t('audio.mate.none') })}
            value={f.inputName}
            options={setup.candidates.map((c) => c.recording)}
            onChange={(v) => void save({ inputName: v })}
          />
          <AutoPicker
            label={t('audio.mate.output')}
            hint={t('audio.mate.outputHint')}
            auto={t('audio.mate.outputAuto')}
            value={f.outputName}
            options={setup.outputs}
            onChange={(v) => void save({ outputName: v })}
          />
        </div>
        {snap.running && e && (
          <p className="small muted" style={{ margin: 0 }}>
            {t('audio.mate.delayParts', { suppressor: ms(e.stats.delayMs), buffers: e.stats.measuredMs === null ? t('audio.mate.notYet') : ms(e.stats.measuredMs), load: fmt.number(e.stats.loadPercent, { maximumFractionDigits: 1 }) })}
          </p>
        )}
      </Level>
      <Level min="debug">
        {e && (
          <dl className="small muted" style={{ margin: 0 }} data-search-id="audio.mate.debug">
            <dt>{t('audio.mate.debugTitle')}</dt>
            <dd>
              {t('audio.mate.debugLine', {
                version: snap.engineVersion ?? '?',
                avg: fmt.number(e.stats.procMsAvg, { maximumFractionDigits: 2 }),
                max: fmt.number(e.stats.procMsMax, { maximumFractionDigits: 2 }),
                underruns: fmt.number(e.stats.underruns),
                overflows: fmt.number(e.stats.inputOverflows + e.stats.outputUnderflows)
              })}
            </dd>
          </dl>
        )}
      </Level>
    </div>
  )
}

/** A device list with "Automatic" first (saved as null). A saved device that is gone stays shown as missing. */
function AutoPicker({ label, hint, auto, value, options, onChange }: { label: string; hint: string; auto: string; value: string | null; options: string[]; onChange: (v: string | null) => void }): ReactNode {
  const { t } = useI18n()
  const id = useId()
  const missing = value !== null && !options.includes(value)
  return (
    <Field label={label} htmlFor={id} hint={hint}>
      <select id={id} className="input" value={value ?? ''} onChange={(e) => onChange(e.target.value === '' ? null : e.target.value)}>
        <option value="">{auto}</option>
        {missing && <option value={value}>{t('audio.mate.missingOption', { name: value })}</option>}
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    </Field>
  )
}
