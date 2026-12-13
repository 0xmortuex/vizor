/**
 * Settings › Vex link: "Tell Vex what I'm playing" (bridge). Basic: the switch, what Vex is told now,
 * a failure to write. Advanced: the scene and OBS lines. Debug: the paths and the last file.
 */
import { useEffect, useState, type ReactNode } from 'react'
import { Link2 } from 'lucide-react'
import type { VexLinkState } from '../../../../shared/vexlink'
import { invoke, on } from '../../api'
import { SettingRow, StatusChip } from '../../components/ds' // layout: SettingRow
import { AsyncButton, Card, Notice, Switch } from '../../components/ui'
import { useI18n } from '../../i18n'
import { Level } from '../../levels'
import { useApp } from '../../state'

export function VexLinkCard(): ReactNode {
  const { run } = useApp()
  const { t, fmt } = useI18n()
  const [s, setS] = useState<VexLinkState | null>(null)

  useEffect(() => {
    let live = true
    void run(t('vexlink.title'), async () => {
      const got = await invoke('vexlink:get')
      if (live) setS(got)
    })
    const off = on('vexlink:state', setS)
    return () => {
      live = false
      off()
    }
  }, [run, t])

  const w = s?.written ?? null
  const time = w ? fmt.time(new Date(w.updatedAt), { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : null
  const told = !s?.enabled ? t('vexlink.off') : w === null ? t('vexlink.starting') : w.game?.running ? t('vexlink.game', { game: w.game.name }) : t('vexlink.nothing')

  return (
    <Card title={t('vexlink.title')} icon={Link2} searchId="vexlink.card" actions={s && <StatusChip tone={s.enabled ? 'on' : 'off'}>{s.enabled ? t('vexlink.files.on') : t('vexlink.files.off')}</StatusChip>}>
      <div className="stack">
        {s?.loadError && (
          <Notice tone="warn" title={t('vexlink.loadError')}>
            <span className="mono small">{s.loadError}</span>
            <div className="btn-row">
              <AsyncButton onRun={() => run(t('vexlink.resetRun'), async () => setS(await invoke('vexlink:resetBroken')), t('vexlink.resetDone'))}>{t('vexlink.reset')}</AsyncButton>
            </div>
          </Notice>
        )}
        {/* layout: the text diet: the first sentence, the rest under "More" */}
        <SettingRow searchId="vexlink.toggle" title={t('vexlink.toggle')} help={t('vexlink.desc')}>
          <Switch
            label={t('vexlink.toggle')}
            checked={s?.enabled === true}
            disabled={s === null || s.loadError !== null}
            onChange={(v) =>
              void run(t('vexlink.save'), async () => {
                setS(await invoke('vexlink:setEnabled', v))
              })
            }
          />
        </SettingRow>
        {s?.safeMode && <Notice>{t('vexlink.safeMode')}</Notice>}
        {s && !s.safeMode && !s.vexSees && s.enabled && <Notice tone="warn">{t('vexlink.notSeen', { path: s.vexPath })}</Notice>}
        {s?.lastError && (
          <Notice tone="danger" title={t('vexlink.errorTitle')}>
            <span className="mono small">{s.lastError}</span>
          </Notice>
        )}
        <div className="stack" style={{ gap: 4 }} aria-live="polite">
          <p className="small" style={{ margin: 0 }}>
            {told}
          </p>
          {s?.enabled && w && (
            <Level min="advanced">
              {w.streamer && <p className="small muted" style={{ margin: 0 }}>{t('vexlink.streaming')}</p>}
              {w.capture && <p className="small muted" style={{ margin: 0 }}>{t('vexlink.recording')}</p>}
              {w.profile && <p className="small muted" style={{ margin: 0 }}>{t('vexlink.scene', { name: w.profile })}</p>}
              <p className="small faint" style={{ margin: 0 }}>{s.safeMode ? t('vexlink.wouldWriteAt', { time: time ?? '' }) : t('vexlink.writtenAt', { time: time ?? '' })}</p>
            </Level>
          )}
        </div>
        {s && (
          <Level min="debug">
            <dl className="small mono" style={{ margin: 0, display: 'grid', gridTemplateColumns: 'max-content 1fr', gap: '2px 12px', overflowWrap: 'anywhere' }}>
              <dt className="muted">{t('vexlink.debug.file')}</dt>
              <dd style={{ margin: 0 }}>{s.filePath}</dd>
              <dt className="muted">{t('vexlink.debug.vexReads')}</dt>
              <dd style={{ margin: 0 }}>{s.vexPath}</dd>
              {w && (
                <>
                  <dt className="muted">{t('vexlink.debug.content')}</dt>
                  <dd style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{JSON.stringify(w, null, 2)}</dd>
                </>
              )}
            </dl>
          </Level>
        )}
      </div>
    </Card>
  )
}
