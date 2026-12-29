/**
 * dlpause: "Pause downloads while I play" on the Network page (Basic and Advanced).
 * Basic: the switch, a plain state line, the three sources with ticks, Steam and Epic advice.
 * Advanced: what exactly is changed, the value now, the edition caveat and why other methods are not used.
 * Debug: the log and the raw snapshot. The main process does every change (src/main/dlpause/).
 */
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Download, ExternalLink, History, Wrench } from 'lucide-react'
import { editionMayIgnore, type DlPauseSettingsPatch, type DlPauseSnapshot } from '../../../../shared/dlpause'
import type { Translate } from '../../../../shared/i18n'
import { errorMessage, invoke } from '../../api'
import { AsyncButton, Button, Card, CheckRow, Notice, Spinner, Switch } from '../../components/ui'
import { Rows, SettingRow, StatusChip } from '../../components/ds' // pplay: Rows, SettingRow
import { Level } from '../../levels'
import { useI18n } from '../../i18n'
import { useApp } from '../../state'
import { revealAnchor } from '../../search/highlight'
import { requestDoctorHistory } from '../../restore-nav'
import './dlpause.css'

function valueText(t: Translate, s: DlPauseSnapshot['state']): string {
  if (!s) return '?'
  if (s.kind === 'absent') return t('dlpause.value.absent')
  if (s.kind === 'other') return t('dlpause.value.other')
  return s.value === 0 ? t('dlpause.value.zero') : t('dlpause.value.kbps', { n: s.value ?? 0 })
}

/** The one line that says what is happening now. */
function stateLine(t: Translate, snap: DlPauseSnapshot): { tone: 'on' | 'off' | 'warn' | 'info'; text: string } {
  const s = snap.settings
  if (snap.active) {
    return snap.active.phase === 'applying'
      ? { tone: 'info', text: t('dlpause.state.applying', { game: snap.active.gameName }) }
      : { tone: 'on', text: t('dlpause.state.active', { n: snap.active.cap, game: snap.active.gameName }) }
  }
  if (!s.enabled) return { tone: 'off', text: t('dlpause.state.off') }
  if (!s.windows) return { tone: 'info', text: t('dlpause.state.windowsOff') }
  if (snap.state?.kind === 'other') return { tone: 'warn', text: t('dlpause.state.unknownType') }
  if (snap.state?.kind === 'dword' && snap.state.value !== 0) return { tone: 'info', text: t('dlpause.state.alreadyLimited', { value: valueText(t, snap.state) }) }
  return { tone: 'on', text: t('dlpause.state.waiting') }
}

/** Loads the snapshot, and again when the running games change (the limit is set on the main side then). */
export function useDlPause(): { snap: DlPauseSnapshot | null; error: string | null; reload: () => void; save: (patch: DlPauseSettingsPatch) => Promise<void> } {
  const { status, run } = useApp()
  const { t } = useI18n()
  const [snap, setSnap] = useState<DlPauseSnapshot | null>(null)
  const [error, setError] = useState<string | null>(null)
  const gamesKey = status.runningGames.map((g) => g.gameId).join(',')
  const reload = useCallback(() => {
    invoke('dlpause:get').then(
      (s) => {
        setSnap(s)
        setError(null)
      },
      (e: unknown) => setError(errorMessage(e))
    )
  }, [])
  useEffect(() => {
    reload()
    // The helper takes a moment after a game starts or ends; read once more when it should be done.
    const later = setTimeout(reload, 4000)
    return () => clearTimeout(later)
  }, [reload, gamesKey])
  const save = async (patch: DlPauseSettingsPatch): Promise<void> => {
    const s = await run(t('dlpause.card.run'), () => invoke('dlpause:set', patch))
    if (s) setSnap(s)
  }
  return { snap, error, reload, save }
}

export function DlPauseCard(): ReactNode {
  const { t, lang } = useI18n()
  const { status, run, go, info } = useApp()
  const { snap, error, reload, save } = useDlPause()
  const helperMissing = status.helper.state === 'not-installed'

  return (
    <Card title={t('dlpause.card.title')} icon={Download} searchId="dlpause.card" className="dlpause-card">
      <div className="stack">
        {error && <Notice tone="danger">{error}</Notice>}
        {!snap && !error && <Spinner label={t('dlpause.card.loading')} />}
        {snap?.loadError && (
          <Notice tone="danger" title={t('dlpause.broken.title', { error: snap.loadError })}>
            <AsyncButton size="small" onRun={() => run(t('dlpause.broken.resetRun'), () => invoke('dlpause:resetBroken')).then(reload)}>
              {t('dlpause.broken.reset')}
            </AsyncButton>
          </Notice>
        )}
        {snap && (
          <>
            {/* pplay: the long explanation behind More, the switch in the right-hand column */}
            <Rows>
              <SettingRow searchId="dlpause.switch" title={t('dlpause.card.switch')} help={t('dlpause.card.desc', { n: snap.cap })}>
                <Switch label={t('dlpause.card.switch')} checked={snap.settings.enabled} onChange={(v) => void save({ enabled: v })} />
              </SettingRow>
            </Rows>
            <div className="dlpause-state" role="status">
              <StatusChip tone={stateLine(t, snap).tone}>{snap.active ? t('ui.ds.on') : snap.settings.enabled ? t('ui.ds.on') : t('ui.ds.off')}</StatusChip>
              <span className="small">{stateLine(t, snap).text}</span>
            </div>
            {snap.settings.enabled && snap.settings.windows && helperMissing && !snap.safeMode && (
              <Notice tone="warn" title={t('dlpause.helper.title')}>
                <p className="dlpause-p">{t('dlpause.helper.text')}</p>
                <Button
                  size="small"
                  icon={Wrench}
                  onClick={() =>
                    void run(t('dlpause.helper.setUp'), async () => {
                      go('settings')
                      await revealAnchor('settings.helper', t('ui.search.anchorMissing', { title: t('dlpause.helper.setUp'), page: t('shell.nav.settings') }))
                    })
                  }
                >
                  {t('dlpause.helper.setUp')}
                </Button>
              </Notice>
            )}

            <fieldset className="dlpause-sources" disabled={!snap.settings.enabled} data-search-id="dlpause.sources">
              <legend className="small">{t('dlpause.src.heading')}</legend>
              <CheckRow label={t('dlpause.src.windows')} desc={t('dlpause.src.windowsDesc')} checked={snap.settings.windows} onChange={(v) => void save({ windows: v })} />
              <CheckRow label={t('dlpause.src.steam')} desc={t('dlpause.src.steamDesc')} checked={snap.settings.steam} onChange={(v) => void save({ steam: v })} />
              <CheckRow label={t('dlpause.src.epic')} desc={t('dlpause.src.epicDesc')} checked={snap.settings.epic} onChange={(v) => void save({ epic: v })} />
            </fieldset>

            {snap.settings.enabled && snap.settings.steam && (
              <div className="dlpause-advice">
                <h4>{t('dlpause.src.steam')}</h4>
                {!snap.steam.installed ? (
                  <p className="small muted">{t('dlpause.steam.notInstalled')}</p>
                ) : snap.steam.problem ? (
                  <Notice tone="warn">{t('dlpause.steam.unknown', { error: snap.steam.problem })}</Notice>
                ) : snap.steam.allowsDuringGameplay ? (
                  <Notice tone="warn">{t('dlpause.steam.allows')}</Notice>
                ) : (
                  <p className="small muted">{t('dlpause.steam.pauses')}</p>
                )}
                {snap.steam.installed && (
                  <div className="btn-row">
                    {snap.steam.running && <span className="small faint">{t('dlpause.steam.running')}</span>}
                    <AsyncButton size="small" variant="ghost" icon={ExternalLink} disabled={info.safeMode} onRun={() => run(t('dlpause.steam.openRun'), () => invoke('dlpause:openSteamDownloads'))}>
                      {t('dlpause.steam.open')}
                    </AsyncButton>
                  </div>
                )}
              </div>
            )}
            {snap.settings.enabled && snap.settings.epic && (
              <div className="dlpause-advice">
                <h4>{t('dlpause.src.epic')}</h4>
                <p className="small muted">{snap.epic.installed ? t('dlpause.epic.advice') : t('dlpause.epic.notInstalled')}</p>
                {snap.epic.running && <p className="small faint">{t('dlpause.epic.running')}</p>}
              </div>
            )}

            <Level min="advanced">
              <details className="dlpause-adv" data-search-id="dlpause.adv">
                <summary className="small">{t('dlpause.adv.heading')}</summary>
                <div className="stack">
                  <p className="small">{t('dlpause.adv.what')}</p>
                  <p className="small mono">{snap.stateError ? t('dlpause.adv.unreadable', { error: snap.stateError }) : t('dlpause.adv.now', { value: valueText(t, snap.state) })}</p>
                  {editionMayIgnore(snap.edition) && <Notice tone="warn">{t('dlpause.adv.home')}</Notice>}
                  <p className="small muted">{t('dlpause.adv.foreground')}</p>
                  <p className="small muted">{t('dlpause.adv.crash')}</p>
                  <p className="small muted">{t('dlpause.adv.notPause')}</p>
                  <div className="btn-row">
                    <Button
                      size="small"
                      variant="ghost"
                      icon={History}
                      onClick={() => {
                        requestDoctorHistory()
                        go('doctor')
                      }}
                    >
                      {t('dlpause.adv.history')}
                    </Button>
                  </div>
                </div>
              </details>
            </Level>
            <Level min="debug">
              <details className="dlpause-adv">
                <summary className="small">{t('dlpause.debug.log')}</summary>
                {snap.log.length === 0 ? (
                  <p className="small muted">{t('dlpause.debug.empty')}</p>
                ) : (
                  <ul className="dlpause-log small">
                    {snap.log.map((l) => (
                      <li key={`${l.at}-${l.event}`}>
                        <span className="mono">{new Date(l.at).toLocaleString(lang)}</span> {t(`dlpause.event.${l.event}`)}
                        {l.gameName ? ` (${l.gameName})` : ''}
                        {l.detail ? `: ${l.detail}` : ''}
                      </li>
                    ))}
                  </ul>
                )}
              </details>
              <details className="dlpause-adv">
                <summary className="small">{t('dlpause.debug.raw')}</summary>
                <pre className="mono small dlpause-raw">{JSON.stringify({ ...snap, log: undefined }, null, 2)}</pre>
              </details>
            </Level>
          </>
        )}
      </div>
    </Card>
  )
}
