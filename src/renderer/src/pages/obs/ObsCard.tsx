/**
 * obs: Settings › OBS Studio. Basic: the three steps in OBS, the password and Connect. Advanced: the
 * address, the clip key ("Save the last N seconds") and the overlay switch. Debug: versions, the raw
 * problem and OBS's frame counters. Vizor talks to the person's own OBS; nothing here changes OBS.
 */
import { useEffect, useId, useState, type ReactNode } from 'react'
import { Clapperboard, Eye, EyeOff } from 'lucide-react'
import { OBS_DEFAULT_PORT, type ObsState } from '../../../../shared/obs'
import { invoke } from '../../api'
import { HelpLine, SettingRow, StatusChip, type ChipTone } from '../../components/ds' // layout: HelpLine
import { AsyncButton, Button, Card, Field, HotkeyInput, Notice, Switch } from '../../components/ui'
import { useI18n } from '../../i18n'
import { Level } from '../../levels'
import { useApp } from '../../state'
import { useObs } from './use-obs'
import './obs.css'

function chipOf(s: ObsState): { tone: ChipTone; key: 'obs.conn.off' | 'obs.conn.connecting' | 'obs.conn.connected' | 'obs.conn.error' } {
  switch (s.conn) {
    case 'connected':
      return { tone: 'ok', key: 'obs.conn.connected' }
    case 'connecting':
      return { tone: 'info', key: 'obs.conn.connecting' }
    case 'error':
      return { tone: 'warn', key: 'obs.conn.error' }
    case 'off':
      return { tone: 'off', key: 'obs.conn.off' }
  }
}

export function ObsCard(): ReactNode {
  const { run } = useApp()
  const { t, fmt } = useI18n()
  const { state: s, error, set } = useObs()
  const [password, setPassword] = useState('')
  const [reveal, setReveal] = useState(false)
  const [host, setHost] = useState('')
  const [port, setPort] = useState('')
  const pwId = useId()
  const hostId = useId()
  const portId = useId()
  const fileHost = s?.file.host
  const filePort = s?.file.port
  useEffect(() => {
    if (fileHost !== undefined) setHost(fileHost)
    if (filePort !== undefined) setPort(String(filePort))
  }, [fileHost, filePort])

  const apply = async (label: string, fn: () => Promise<ObsState>, ok?: string): Promise<void> => {
    const r = await run(label, fn, ok)
    if (r) set(r)
  }
  const chip = s ? chipOf(s) : null
  const connected = s?.conn === 'connected'
  const portNum = Number(port)
  const placeValid = host.trim() !== '' && Number.isInteger(portNum) && portNum >= 1 && portNum <= 65535
  const placeChanged = s !== null && (host.trim() !== s.file.host || portNum !== s.file.port)

  return (
    <Card title={t('obs.title')} icon={Clapperboard} className="span-all obs-card" searchId="obs.card" actions={chip && <StatusChip tone={chip.tone}>{t(chip.key)}</StatusChip>}>
      <div className="stack">
        <div className="muted small obs-p"><HelpLine text={t('obs.intro')} /></div> {/* layout: the text diet */}
        {error && <Notice tone="danger">{error}</Notice>}
        {s?.loadError && (
          <Notice tone="danger" title={t('obs.brokenTitle')}>
            <p className="obs-p mono small">{s.loadError}</p>
            <div className="btn-row">
              <AsyncButton onRun={() => apply(t('obs.resetRun'), () => invoke('obs:resetBroken'))}>{t('obs.reset')}</AsyncButton>
            </div>
          </Notice>
        )}
        {s?.fake && <Notice tone="info">{t('obs.safeMode')}</Notice>}
        {s && s.problem && s.conn !== 'connected' && s.conn !== 'connecting' && (
          <Notice tone="warn" title={t('obs.problemTitle')}>
            {t(`obs.err.${s.problem.code}`, { host: s.file.host, port: s.file.port, detail: s.problem.detail })}
          </Notice>
        )}

        <div className="obs-grid">
          {!connected && (
            <section className="obs-steps" aria-labelledby={`${pwId}-steps`}>
              <h3 id={`${pwId}-steps`} className="obs-h">
                {t('obs.steps.title')}
              </h3>
              <ol className="obs-ol">
                <li>{t('obs.steps.1')}</li>
                <li>{t('obs.steps.2')}</li>
                <li>{t('obs.steps.3')}</li>
              </ol>
              <p className="faint small obs-p">{t('obs.steps.need')}</p>
            </section>
          )}

          <div className="stack">
            <Field label={t('obs.password')} htmlFor={pwId} searchId="obs.password" hint={s ? (s.encryptionAvailable ? (s.passwordSaved ? t('obs.passwordSaved') : t('obs.passwordNone')) : t('obs.passwordNoEncryption')) : undefined}>
              <div className="row obs-pw">
                <input
                  id={pwId}
                  className="input mono"
                  type={reveal ? 'text' : 'password'}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder={t('obs.passwordPlaceholder')}
                  value={password}
                  maxLength={256}
                  disabled={!s || !s.encryptionAvailable}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <Button iconOnly icon={reveal ? EyeOff : Eye} aria-label={reveal ? t('obs.hidePassword') : t('obs.showPassword')} onClick={() => setReveal((r) => !r)} />
              </div>
            </Field>
            <div className="btn-row">
              <AsyncButton
                disabled={password === '' || !s?.encryptionAvailable}
                onRun={async () => {
                  await apply(t('obs.savePasswordRun'), () => invoke('obs:setPassword', password), t('obs.savePasswordDone'))
                  setPassword('')
                }}
              >
                {t('obs.savePassword')}
              </AsyncButton>
              {s?.passwordSaved && (
                <AsyncButton variant="ghost" onRun={() => apply(t('obs.removePasswordRun'), () => invoke('obs:setPassword', null))}>
                  {t('obs.removePassword')}
                </AsyncButton>
              )}
            </div>
            <div className="btn-row">
              {s?.file.autoConnect ? (
                <AsyncButton onRun={() => apply(t('obs.disconnectRun'), () => invoke('obs:disconnect'))}>{t('obs.disconnect')}</AsyncButton>
              ) : null}
              {!connected && (
                <AsyncButton variant="primary" disabled={!s || s.loadError !== null} onRun={() => apply(t('obs.connectRun'), () => invoke('obs:connect'), t('obs.connectDone'))}>
                  {t('obs.connect')}
                </AsyncButton>
              )}
            </div>
            {connected && s && (
              <div className="obs-now" role="status">
                <p className="obs-p">{t('obs.connectedTo', { version: s.obsVersion ?? '?' })}</p>
                <div className="row obs-chips">
                  <StatusChip tone={s.recording ? 'danger' : 'off'}>{s.recording ? t('obs.out.recording') : t('obs.out.notRecording')}</StatusChip>
                  <StatusChip tone={s.replayBuffer === null ? 'warn' : s.replayBuffer ? 'on' : 'off'}>{s.replayBuffer === null ? t('obs.out.replayNone') : s.replayBuffer ? t('obs.out.replayOn') : t('obs.out.replayOff')}</StatusChip>
                  {s.currentScene !== null && <StatusChip tone="info">{t('obs.scene', { scene: s.currentScene })}</StatusChip>}
                </div>
                <p className="faint small obs-p">{t('obs.reconnectNote')}</p>
              </div>
            )}
          </div>
        </div>

        <Level min="advanced">
          <div className="obs-adv">
            <div className="obs-place">
              <Field label={t('obs.host')} htmlFor={hostId} searchId="obs.host">
                <input id={hostId} className="input mono" value={host} maxLength={253} spellCheck={false} onChange={(e) => setHost(e.target.value)} />
              </Field>
              <Field label={t('obs.port')} htmlFor={portId}>
                <input id={portId} className="input mono obs-port" inputMode="numeric" value={port} placeholder={String(OBS_DEFAULT_PORT)} onChange={(e) => setPort(e.target.value.replace(/[^0-9]/g, '').slice(0, 5))} />
              </Field>
              <AsyncButton disabled={!placeValid || !placeChanged} onRun={() => apply(t('obs.savePlaceRun'), () => invoke('obs:update', { host: host.trim(), port: portNum }))}>
                {t('obs.savePlace')}
              </AsyncButton>
            </div>
            <p className="faint small obs-p">{t('obs.hostHint')}</p>

            <SettingRow searchId="obs.clip" title={t('obs.clip.title')} desc={s?.replaySeconds ? t('obs.clip.desc', { seconds: fmt.number(s.replaySeconds) }) : t('obs.clip.descNoSeconds')}>
              <div className="row obs-key">
                <HotkeyInput label={t('obs.clip.keyInput')} value={s?.file.clipHotkey ?? ''} emptyText={t('obs.clip.none')} onChange={(k) => void apply(t('obs.clip.saveRun'), () => invoke('obs:setHotkey', k))} />
                {s?.file.clipHotkey && (
                  <Button size="small" variant="ghost" onClick={() => void apply(t('obs.clip.saveRun'), () => invoke('obs:setHotkey', null))}>
                    {t('obs.clip.clear')}
                  </Button>
                )}
              </div>
            </SettingRow>
            {s?.hotkeyProblem && <Notice tone="warn">{s.hotkeyProblem}</Notice>}
            {connected && s?.replayBuffer !== true && <p className="small muted obs-p">{t('obs.clip.replayNeeded')}</p>}
            <div className="btn-row">
              <AsyncButton disabled={!connected || s?.replayBuffer !== true} onRun={() => apply(t('obs.clip.nowRun'), () => invoke('obs:saveClip'), t('obs.clip.nowDone'))}>
                {t('obs.clip.now')}
              </AsyncButton>
            </div>
            {s?.lastClip && <p className="small muted obs-p obs-path">{t('obs.clip.last', { path: s.lastClip })}</p>}

            <SettingRow searchId="obs.overlay" title={t('obs.overlay.title')} desc={t('obs.overlay.desc')}>
              <Switch checked={s?.file.overlay ?? false} disabled={!s || s.loadError !== null} label={t('obs.overlay.title')} onChange={(v) => void apply(t('obs.overlay.run'), () => invoke('obs:update', { overlay: v }))} />
            </SettingRow>
          </div>
        </Level>

        <Level min="debug">
          {s && (
            <section aria-label={t('obs.debug.title')}>
              <h3 className="obs-h">{t('obs.debug.title')}</h3>
              <dl className="kv small mono">
                <dt>obs</dt>
                <dd>{t('obs.debug.versions', { obs: s.obsVersion ?? '-', ws: s.websocketVersion ?? '-' })}</dd>
                <dt>{t('obs.debug.problem')}</dt>
                <dd>{s.problem ? `${s.problem.code}: ${s.problem.detail}` : '-'}</dd>
                <dt>GetStats</dt>
                <dd>
                  {s.stats
                    ? t('obs.debug.stats', { rs: s.stats.renderSkippedFrames, rt: s.stats.renderTotalFrames, os: s.stats.outputSkippedFrames, ot: s.stats.outputTotalFrames, fps: fmt.number(s.stats.activeFps, { maximumFractionDigits: 1 }) })
                    : '-'}
                </dd>
                <dt>scenes</dt>
                <dd>{s.scenes.join(', ') || '-'}</dd>
              </dl>
            </section>
          )}
        </Level>
      </div>
    </Card>
  )
}
