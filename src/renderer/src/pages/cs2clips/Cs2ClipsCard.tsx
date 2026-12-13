/**
 * cs2clips: Settings › CS2 kill clips. Basic: the switch, what is needed (CS2's file, OBS, CS2 talking)
 * and Install / Remove. Advanced: the wait after a kill, "only multi-kills" and the latest clips.
 * Debug: the file's path, the port and the last post.
 */
import { useId, type ReactNode } from 'react'
import { Target } from 'lucide-react'
import { CS2CLIPS_DELAY_MAX_MS, CS2CLIPS_DELAY_MIN_MS, GSI_CFG_NAME, type Cs2ClipsState } from '../../../../shared/cs2clips'
import { invoke } from '../../api'
import { HelpLine, SettingRow, StatusChip, type ChipTone } from '../../components/ds' // layout: HelpLine
import { AsyncButton, Card, Notice, Switch, SwitchRow } from '../../components/ui'
import { useI18n } from '../../i18n'
import { Level } from '../../levels'
import { useApp } from '../../state'
import { useCs2Clips } from './use-cs2clips'
import { useObs } from '../obs/use-obs'
import './cs2clips.css'

/** The waits offered (seconds). */
const DELAYS = [1, 2, 3, 4, 5, 7, 10].filter((s) => s * 1000 >= CS2CLIPS_DELAY_MIN_MS && s * 1000 <= CS2CLIPS_DELAY_MAX_MS)

function StatusLine({ tone, chip, children }: { tone: ChipTone; chip: string; children: ReactNode }): ReactNode {
  return (
    <li className="cs2-line">
      <StatusChip tone={tone}>{chip}</StatusChip>
      <span>{children}</span>
    </li>
  )
}

export function Cs2ClipsCard(): ReactNode {
  const { run } = useApp()
  const { t, fmt } = useI18n()
  const { state: s, error, set } = useCs2Clips()
  const { state: obs } = useObs() // the OBS line follows OBS live
  const delayId = useId()
  const statusId = useId()

  const apply = async (label: string, fn: () => Promise<Cs2ClipsState>, ok?: string): Promise<void> => {
    const r = await run(label, fn, ok)
    if (r) set(r)
  }
  const time = (iso: string): string => fmt.date(new Date(iso), { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  const when = (iso: string): string => fmt.date(new Date(iso), { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
  const broken = s?.loadError != null

  const cfgLine = (x: Cs2ClipsState): ReactNode => {
    if (x.findError !== null) return <StatusLine tone="danger" chip="CS2">{t('cs2clips.status.findError', { error: x.findError })}</StatusLine>
    if (x.cfgDir === null) return <StatusLine tone="warn" chip="CS2">{t('cs2clips.status.noCs2')}</StatusLine>
    if (x.cfg === 'present') return <StatusLine tone="ok" chip="CS2">{t('cs2clips.status.cfgPresent')}</StatusLine>
    if (x.cfg === 'changed') return <StatusLine tone="warn" chip="CS2">{t('cs2clips.status.cfgChanged', { name: GSI_CFG_NAME })}</StatusLine>
    return <StatusLine tone="off" chip="CS2">{t('cs2clips.status.cfgAbsent')}</StatusLine>
  }
  const obsLine = (x: Cs2ClipsState): ReactNode => {
    const connected = obs ? obs.conn === 'connected' : x.obsConnected
    const replayBuffer = obs ? obs.replayBuffer : x.replayBuffer
    if (!connected) return <StatusLine tone="warn" chip="OBS">{t('cs2clips.status.obsNotConnected')}</StatusLine>
    if (replayBuffer === true) return <StatusLine tone="ok" chip="OBS">{t('cs2clips.status.obsConnected')}</StatusLine>
    return <StatusLine tone="warn" chip="OBS">{t(replayBuffer === null ? 'cs2clips.status.obsReplayNone' : 'cs2clips.status.obsReplayOff')}</StatusLine>
  }

  return (
    <Card title={t('cs2clips.title')} icon={Target} className="span-all cs2-card" searchId="cs2clips.card" actions={s && <StatusChip tone={s.enabled ? 'on' : 'off'}>{t(s.enabled ? 'cs2clips.chip.on' : 'cs2clips.chip.off')}</StatusChip>}>
      <div className="stack">
        <div className="muted small cs2-p"><HelpLine text={t('cs2clips.intro')} /></div> {/* layout: the text diet */}
        {error && <Notice tone="danger">{error}</Notice>}
        {s?.loadError && (
          <Notice tone="danger" title={t('cs2clips.brokenTitle')}>
            <p className="cs2-p mono small">{s.loadError}</p>
            <div className="btn-row">
              <AsyncButton onRun={() => apply(t('cs2clips.resetRun'), () => invoke('cs2clips:resetBroken'))}>{t('cs2clips.reset')}</AsyncButton>
            </div>
          </Notice>
        )}
        {s?.safeMode && <Notice tone="info">{t('cs2clips.safeMode')}</Notice>}

        <SwitchRow
          title={t('cs2clips.enable.title')}
          desc={t('cs2clips.enable.desc')}
          checked={s?.enabled ?? false}
          disabled={!s || broken}
          onChange={(v) => void apply(t('cs2clips.enable.run'), () => invoke('cs2clips:update', { enabled: v }))}
        />

        {s && (
          <section aria-labelledby={statusId}>
            <h3 id={statusId} className="cs2-h">
              {t('cs2clips.status.title')}
            </h3>
            <ul className="cs2-lines" role="list">
              {cfgLine(s)}
              {obsLine(s)}
              {s.cfg === 'present' && (s.lastSeenAt ? <StatusLine tone="ok" chip="GSI">{t('cs2clips.status.seen', { time: time(s.lastSeenAt) })}</StatusLine> : <StatusLine tone="info" chip="GSI">{t('cs2clips.status.notSeen')}</StatusLine>)}
            </ul>
            {s.listenError && <Notice tone="danger">{s.listenError}</Notice>}
            {s.pendingKills > 0 && (
              <p className="small cs2-p" role="status">
                {t('cs2clips.status.pending', { count: s.pendingKills })}
              </p>
            )}
          </section>
        )}

        <div className="btn-row">
          <AsyncButton variant={s?.cfg === 'present' ? 'default' : 'primary'} disabled={!s || broken || s.cfgDir === null} onRun={() => apply(t('cs2clips.installRun'), () => invoke('cs2clips:install'), t('cs2clips.installDone'))}>
            {s?.cfg === 'present' ? t('cs2clips.reinstall') : t('cs2clips.install')}
          </AsyncButton>
          {s && s.cfg !== 'absent' && (
            <AsyncButton variant="ghost" disabled={broken} onRun={() => apply(t('cs2clips.removeRun'), () => invoke('cs2clips:remove'), t('cs2clips.removeDone'))}>
              {t('cs2clips.remove')}
            </AsyncButton>
          )}
          <AsyncButton variant="ghost" disabled={!s} onRun={() => apply(t('cs2clips.refreshRun'), () => invoke('cs2clips:refresh'))}>
            {t('cs2clips.refresh')}
          </AsyncButton>
        </div>
        <p className="faint small cs2-p">{t('cs2clips.restartNote')}</p>

        {s?.safeMode && (
          <div className="btn-row">
            <AsyncButton size="small" disabled={!s.listening} onRun={() => apply(t('cs2clips.test.run'), () => invoke('cs2clips:simulate', 1))}>
              {t('cs2clips.test.one')}
            </AsyncButton>
            <AsyncButton size="small" disabled={!s.listening} onRun={() => apply(t('cs2clips.test.run'), () => invoke('cs2clips:simulate', 2))}>
              {t('cs2clips.test.two')}
            </AsyncButton>
          </div>
        )}

        <Level min="advanced">
          <div className="cs2-adv">
            <SettingRow searchId="cs2clips.delay" title={t('cs2clips.delay.title')} desc={t('cs2clips.delay.desc')}>
              <select
                id={delayId}
                className="input cs2-delay"
                aria-label={t('cs2clips.delay.label')}
                value={String(s?.delayMs ?? 3000)}
                disabled={!s || broken}
                onChange={(e) => void apply(t('cs2clips.delay.run'), () => invoke('cs2clips:update', { delayMs: Number(e.target.value) }))}
              >
                {DELAYS.map((sec) => (
                  <option key={sec} value={String(sec * 1000)}>
                    {t('cs2clips.delay.seconds', { count: sec })}
                  </option>
                ))}
              </select>
            </SettingRow>
            <SettingRow searchId="cs2clips.multi" title={t('cs2clips.multi.title')} desc={t('cs2clips.multi.desc')}>
              <Switch checked={s?.onlyMulti ?? false} disabled={!s || broken} label={t('cs2clips.multi.title')} onChange={(v) => void apply(t('cs2clips.multi.run'), () => invoke('cs2clips:update', { onlyMulti: v }))} />
            </SettingRow>

            <section aria-label={t('cs2clips.recent.title')}>
              <h3 className="cs2-h">{t('cs2clips.recent.title')}</h3>
              {s && s.recent.length === 0 && <p className="small muted cs2-p">{t('cs2clips.recent.none')}</p>}
              {s && s.recent.length > 0 && (
                <ul className="cs2-clips" role="list">
                  {s.recent.map((c) => (
                    <li key={c.id} className="cs2-clip">
                      <strong>{t('cs2clips.recent.kills', { count: c.kills })}</strong>
                      <span className="muted">{[c.map, when(c.at)].filter((x) => x !== null).join(' · ')}</span>
                      {c.path !== null ? (
                        <AsyncButton size="small" variant="ghost" aria-label={t('cs2clips.showAria', { when: when(c.at) })} onRun={() => run(t('cs2clips.showRun'), () => invoke('cs2clips:show', c.id))}>
                          {t('cs2clips.show')}
                        </AsyncButton>
                      ) : (
                        <span className="faint small">{t('cs2clips.recent.noFile')}</span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </Level>

        <Level min="debug">
          {s && (
            <section aria-label={t('cs2clips.debug.title')}>
              <h3 className="cs2-h">{t('cs2clips.debug.title')}</h3>
              <dl className="kv small mono">
                <dt>{t('cs2clips.debug.cfgPath')}</dt>
                <dd className="cs2-path">{s.cfgPath ?? '-'}</dd>
                <dt>{t('cs2clips.debug.port')}</dt>
                <dd>{s.port === null ? '-' : s.listening ? t('cs2clips.status.listening', { port: s.port }) : `127.0.0.1:${s.port}`}</dd>
                <dt>{t('cs2clips.debug.lastSeen')}</dt>
                <dd>{s.lastSeenAt ?? '-'}</dd>
              </dl>
            </section>
          )}
        </Level>
      </div>
    </Card>
  )
}
