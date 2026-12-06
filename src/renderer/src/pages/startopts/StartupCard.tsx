/**
 * Settings › Startup: start with Windows, how Vizor opens at sign-in, the wait before starting, and
 * whether a start by hand opens minimised (the older data.json `startMinimized`, kept under its
 * old search anchors). Everything here is Basic.
 */
import { useEffect, useState, type ReactNode } from 'react'
import { Power } from 'lucide-react'
import { START_DELAYS, type LoginWindowMode, type StartDelay, type StartOptsState } from '../../../../shared/startopts'
import { invoke } from '../../api'
import { SettingRow } from '../../components/ds'
import { AsyncButton, Card, Notice, Segmented, SwitchRow } from '../../components/ui'
import { useI18n } from '../../i18n'
import { useApp } from '../../state'

export function StartupCard(): ReactNode {
  const { data, info, run } = useApp()
  const { t } = useI18n()
  const [withWindows, setWithWindows] = useState<boolean | null>(null)
  const [opts, setOpts] = useState<StartOptsState | null>(null)

  useEffect(() => {
    let live = true
    void run(t('startopts.withWindows'), async () => {
      const on = await invoke('app:startWithWindows')
      if (live) setWithWindows(on)
    })
    void run(t('startopts.title'), async () => {
      const s = await invoke('startopts:get')
      if (live) setOpts(s)
    })
    return () => {
      live = false
    }
  }, [run, t])

  const save = (patch: { loginWindow?: LoginWindowMode; delaySec?: StartDelay }): void =>
    void run(t('startopts.save'), async () => {
      setOpts(await invoke('startopts:update', patch))
    })

  return (
    <Card title={t('startopts.title')} icon={Power} searchId="startopts.card">
      <div className="stack">
        {opts?.loadError && (
          <Notice tone="warn" title={t('startopts.loadError')}>
            <span className="mono small">{opts.loadError}</span>
            <div className="btn-row">
              <AsyncButton onRun={() => run(t('startopts.resetRun'), async () => setOpts(await invoke('startopts:resetBroken')), t('startopts.resetDone'))}>{t('startopts.reset')}</AsyncButton>
            </div>
          </Notice>
        )}
        <SwitchRow
          searchId="startopts.withWindows"
          title={t('startopts.withWindows')}
          desc={info.safeMode ? t('startopts.safeMode') : t('startopts.withWindowsDesc')}
          checked={withWindows === true}
          disabled={withWindows === null || info.safeMode}
          onChange={(v) =>
            void run(t('startopts.withWindows'), async () => {
              setWithWindows(await invoke('app:setStartWithWindows', v))
            })
          }
        />
        <SettingRow title={t('startopts.loginWindow')} desc={t('startopts.loginWindowDesc')} searchId="startopts.loginWindow">
          <Segmented<LoginWindowMode>
            label={t('startopts.loginWindow')}
            value={opts?.file.loginWindow ?? 'tray'}
            onChange={(loginWindow) => save({ loginWindow })}
            options={[
              { value: 'tray', label: t('startopts.loginWindow.tray') },
              { value: 'window', label: t('startopts.loginWindow.window') }
            ]}
          />
        </SettingRow>
        <SettingRow title={t('startopts.delay')} desc={t('startopts.delayDesc')} searchId="startopts.delay">
          <Segmented<`${StartDelay}`>
            label={t('startopts.delay')}
            value={`${opts?.file.delaySec ?? 0}`}
            onChange={(v) => save({ delaySec: Number(v) as StartDelay })}
            options={START_DELAYS.map((s) => ({ value: `${s}` as const, label: s === 0 ? t('startopts.delay.off') : t('startopts.delay.seconds', { seconds: s }) }))}
          />
        </SettingRow>
        {/* The older "start minimised" setting; its search entries keep both anchors. */}
        <div data-search-id="settings.startMinimized">
          <SwitchRow
            searchId="p.settings.settings.settings.appearance.startMinimized"
            title={t('startopts.manualMinimised')}
            desc={t('startopts.manualMinimisedDesc')}
            checked={data.settings.startMinimized}
            onChange={(v) => void run(t('common.save'), () => invoke('settings:update', { startMinimized: v }))}
          />
        </div>
      </div>
    </Card>
  )
}
