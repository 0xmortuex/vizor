import { Level, useLevel } from '../levels'
import { useEffect, useState, type ReactNode } from 'react'
import { FolderCog, History, KeyRound, Lock, Palette, Sparkles, Wrench } from 'lucide-react'
import { APP_NAME } from '../../../shared/app'
import { LANGUAGE_NAMES, LANGUAGES } from '../../../shared/i18n'
import { useI18n } from '../i18n'
import { errorMessage, invoke } from '../api'
import { useGuide } from '../hooks' // guide: the help file (setup wizard)
import { showWizard } from '../components/wizard-events'
import { SettingRow } from '../components/ds'
import { useApp } from '../state'
import { AsyncButton, Button, Card, Field, HotkeyInput, Notice, PageHead, Segmented, Switch } from '../components/ui'
import { QuickHotkeys } from '../components/QuickHotkeys' // quick: hotkeys
import { HotkeysCard } from './HotkeysCard' // hotkeys
import { ValorantPauseCard } from './pivottools/ValorantPauseCard' // pivottools
import { VoicePanel } from '../components/VoicePanel' // voice
import { HelperBadge } from '../components/status'
import { BlackBoxSettingsCard } from '../components/BlackBoxSettings' // blackbox
import { requestDoctorHistory } from '../restore-nav' // restore: link to the History tab
// netq: begin
import { NetqSettingsCard } from './netq/SettingsCard'
// netq: end
import { LookCard } from './LookCard'
import { UpdatesCard } from './updates/UpdatesCard' // whatsnew
import { OldAppCard } from './oldapp/OldAppCard' // oldapp
import { BackupCard } from './backup/BackupCard' // backup
import { NotificationsCard } from './NotificationsCard' // notifprefs
import { NeverTouchCard } from './NeverTouchCard' // nevertouch
import { StartupCard } from './startopts/StartupCard' // startopts
import { ObsCard } from './obs/ObsCard' // obs
import { Cs2ClipsCard } from './cs2clips/Cs2ClipsCard' // cs2clips
import { SelfUsageLine } from './SelfUsageLine' // light
import { VexLinkCard } from './vexlink/VexLinkCard' // bridge
import { AboutCard } from './pivotlook/AboutCard' // pivotlook
import { helperBasicActions, helperSummaryKey, hotkeyConflict, normalizeZapretDir, zapretDirProblem, type HotkeyOwner } from './settings-logic'

export function SettingsPage(): ReactNode {
  const { data, status, info, run, go } = useApp()
  const { t, lang } = useI18n()
  const s = data.settings
  const [zapretDir, setZapretDir] = useState(s.zapretDir)
  const guide = useGuide() // guide: the help file (setup wizard)
  const lv = useLevel()
  useEffect(() => setZapretDir(s.zapretDir), [s.zapretDir])
  const h = status.helper
  const dirProblem = zapretDirProblem(zapretDir, t)
  const dirChanged = normalizeZapretDir(zapretDir) !== s.zapretDir
  // corekeys: why the last key was refused, shown under its field until the next save
  const [refused, setRefused] = useState<{ owner: HotkeyOwner; text: string } | null>(null)
  /** Save a hotkey unless another Vizor key already uses it (said in words under the field, nothing is saved). */
  const saveHotkey = (owner: HotkeyOwner, hotkey: string): void => {
    const conflict = hotkeyConflict(s, owner, hotkey, t)
    setRefused(null) // corekeys
    void run(t('settings.hotkeys.save'), async () => {
      try {
        if (conflict) throw new Error(conflict)
        return await invoke('settings:update', { [owner]: { ...s[owner], hotkey } })
      } catch (err) {
        setRefused({ owner, text: errorMessage(err) }) // corekeys: the main process refuses a key another Vizor action uses
        throw err
      }
    })
  }
  const refusedNotice = (owner: HotkeyOwner): ReactNode => (refused?.owner === owner ? <Notice tone="danger">{refused.text}</Notice> : null) // corekeys

  return (
    <div className="page">
      <PageHead title={t('settings.title')} sub={lv.allows('debug') ? t('settings.sub', { app: APP_NAME, version: info.version, dev: info.isDev ? t('settings.subDev') : '' }) : `${APP_NAME} ${info.version}`} />
      <Level min="debug"><p className="small muted">{t('settings.data.folder')}: {info.dataDir}</p></Level>
      <Level min="debug"><SelfUsageLine /></Level> {/* light */}
      <OldAppCard searchId="oldapp.card" /> {/* oldapp */}
      <div className="grid cols-2">
<Card searchId="p.settings.settings.settings.appearance.title" title={t('settings.appearance.title')} icon={Palette}>
          <div className="stack">
            <div className="switch-row" data-search-id="settings.language">
              <div className="text">
                <span>{t('settings.appearance.language')}</span>
                <span className="desc">{t('settings.appearance.languageDesc')}</span>
              </div>
              <Segmented
                label={t('settings.appearance.language')}
                value={lang}
                onChange={(language) => void run(t('settings.appearance.language'), () => invoke('settings:update', { language }))}
                options={LANGUAGES.map((value) => ({ value, label: LANGUAGE_NAMES[value] }))}
              />
            </div>
            <SettingRow title={t('ui.level.label')} desc={t('ui.level.desc')} searchId="settings.level">
              <Segmented
                label={t('ui.level.label')}
                value={lv.uiLevel}
                onChange={(l) => void lv.setUiLevel(l)}
                options={[
                  { value: 'basic', label: t('ui.level.basic') },
                  { value: 'advanced', label: t('ui.level.advanced') }
                ]}
              />
            </SettingRow>
            <SettingRow title={t('ui.level.debugToggle')} desc={t('ui.level.debugDesc')} searchId="settings.debug" min="advanced">
              <Switch checked={lv.debugOn} label={t('ui.level.debugToggle')} onChange={(v) => void lv.setDebug(v)} />
            </SettingRow>
            {/* startopts: "Start minimized to the tray" moved to the Startup card below */}
            <p className="faint small" style={{ margin: 0 }}>
              {t('settings.appearance.closeNote')}
            </p>
          </div>
        </Card>
        <StartupCard /> {/* startopts */}
<Card title={t('ui.wizard.settings.title')} icon={Sparkles} searchId="settings.wizard">
          <div className="stack">
            <p className="muted small" style={{ margin: 0 }}>
              {t('ui.wizard.settings.text')}
            </p>
            {guide.state?.loadError && (
              <Notice tone="warn" title={t('ui.wizard.settings.loadError')}>
                {guide.state.loadError}
              </Notice>
            )}
            {guide.error && <Notice tone="warn">{guide.error}</Notice>}
            <div className="btn-row">
              <Button icon={Sparkles} onClick={showWizard}>
                {t('ui.wizard.settings.open')}
              </Button>
              {guide.state?.loadError && (
                <AsyncButton onRun={() => run(t('ui.wizard.settings.resetRun'), () => guide.resetBroken(), t('ui.wizard.settings.resetDone'))}>{t('ui.wizard.settings.reset')}</AsyncButton>
              )}
            </div>
          </div>
        </Card>
<LookCard />
        <UpdatesCard /> {/* whatsnew */}
        <BackupCard where="settings" /> {/* backup */}
        <NotificationsCard /> {/* notifprefs */}
<Card title={t('settings.helper.title')} icon={Wrench} className="span-all" actions={<HelperBadge h={h} />} searchId="settings.helper">
          <div className="grid cols-2">
            <div className="stack">
              <p style={{ margin: 0 }}>{t(helperSummaryKey(h.state))}</p>
              <Level min="advanced"><p>{t('settings.helper.why')}</p></Level>
              <Level min="advanced"><p className="muted small">{t('settings.helper.safety')}</p></Level>
              {h.message && <Notice tone={h.state === 'error' ? 'danger' : 'info'}>{h.message}</Notice>}
              {lv.allows('debug') && h.state === 'connected' && <Notice tone="ok">{t('settings.helper.connected', { presentMon: h.presentMon ?? t('settings.helper.noPresentMon') })}</Notice>}
            </div>
            <div className="stack">
              <Notice tone="warn" title={t('settings.helper.promptTitle')}>
                {t('settings.helper.prompt', { task: `${APP_NAME} Helper` })}
              </Notice>
              <div className="btn-row">
                <AsyncButton
                  variant="primary"
                  icon={Lock}
                  disabled={info.safeMode}
                  hidden={!lv.allows('advanced') && !helperBasicActions(h.state).includes('install')}
                  onRun={() => run(t('settings.helper.setUpRun'), () => invoke('helper:install'), t('settings.helper.setUpDone'))}
                >
                  {h.state === 'installed' || h.state === 'connected' || h.state === 'starting' ? t('settings.helper.setUpAgain') : t('settings.helper.setUp')}
                </AsyncButton>
                <AsyncButton hidden={!lv.allows('advanced') && !helperBasicActions(h.state).includes('connect')} disabled={info.safeMode || h.state === 'not-installed'} onRun={() => run(t('settings.helper.testRun'), () => invoke('helper:connect'), t('settings.helper.testDone'))}>
                  {t('settings.helper.test')}
                </AsyncButton>
                <AsyncButton variant="ghost" hidden={!lv.allows('debug')} disabled={info.safeMode} onRun={() => run(t('settings.helper.openLog'), () => invoke('helper:openLog'), t('settings.helper.openLogDone'))}>
                  {t('settings.helper.openLog')}
                </AsyncButton>
                <AsyncButton variant="ghost" hidden={!lv.allows('advanced')} disabled={info.safeMode || h.state === 'not-installed'} onRun={() => run(t('settings.helper.removeRun'), () => invoke('helper:uninstall'), t('settings.helper.removeDone'))}>
                  {t('settings.helper.remove')}
                </AsyncButton>
              </div>
              {info.safeMode && <p className="faint small">{t('common.disabledInSafeMode')}</p>}
            </div>
          </div>
        </Card>






        {/* guide: begin (the setup wizard) */}

        {/* guide: end */}

        <Card title={t('settings.hotkeys.title')} icon={KeyRound} searchId="settings.hotkeys">
          <div className="stack">
            <Field searchId="p.settings.settings.settings.hotkeys.overlay" label={t('settings.hotkeys.overlay')}>
              <HotkeyInput label={t('settings.hotkeys.overlayInput')} value={s.overlay.hotkey} onChange={(hotkey) => saveHotkey('overlay', hotkey)} />
            </Field>
            {refusedNotice('overlay')} {/* corekeys */}
            {status.hotkeys.overlay && <Notice tone="warn">{status.hotkeys.overlay}</Notice>}
            <Field searchId="p.settings.settings.settings.hotkeys.gamma" label={t('settings.hotkeys.gamma')}>
              <HotkeyInput label={t('settings.hotkeys.gammaInput')} value={s.gamma.hotkey} onChange={(hotkey) => saveHotkey('gamma', hotkey)} />
            </Field>
            {refusedNotice('gamma')} {/* corekeys */}
            {status.hotkeys.gamma && <Notice tone="warn">{status.hotkeys.gamma}</Notice>}
            <Field searchId="p.settings.settings.settings.hotkeys.crosshair" label={t('settings.hotkeys.crosshair')}>
              <HotkeyInput label={t('settings.hotkeys.crosshairInput')} value={s.crosshair.hotkey} onChange={(hotkey) => saveHotkey('crosshair', hotkey)} />
            </Field>
            {refusedNotice('crosshair')} {/* corekeys */}
            {status.hotkeys.crosshair && <Notice tone="warn">{status.hotkeys.crosshair}</Notice>}
            <QuickHotkeys /> {/* quick: the new quick-action hotkeys */}
          </div>
        </Card>

        <HotkeysCard /> {/* hotkeys: every Vizor hotkey in one list, with its conflicts */}
        <ValorantPauseCard /> {/* pivottools: hotkeys released while VALORANT runs */}

        <ObsCard /> {/* obs: Settings › OBS Studio (Basic: connect; Advanced: clip key, overlay, address) */}

        <Cs2ClipsCard /> {/* cs2clips: Settings › CS2 kill clips (GSI + OBS replay buffer) */}

        <VexLinkCard /> {/* bridge: Settings › Vex link ("Tell Vex what I'm playing") */}

        {/* voice: begin */}
        <Level min="advanced"><div className="span-all" data-search-id="hotkeys.voice.key"><VoicePanel /></div></Level> {/* hotkeys: anchor for the push-to-listen key */}
        {/* voice: end */}

        {/* netq: begin */}
        <Level min="advanced"><NetqSettingsCard /></Level>
        {/* netq: end */}

        {/* restore: begin */}
        <Card searchId="p.settings.settings.settings.history.title" min="advanced" title={t('settings.history.title')} icon={History}>
          <div className="stack">
            <p className="muted small" style={{ margin: 0 }}>
              {t('settings.history.text')}
            </p>
            <div className="btn-row">
              <Button
                icon={History}
                onClick={() => {
                  requestDoctorHistory()
                  go('doctor')
                }}
              >
                {t('settings.history.open')}
              </Button>
            </div>
          </div>
        </Card>
        {/* restore: end */}

        {/* blackbox: begin */}
        <Level min="advanced"><BlackBoxSettingsCard /></Level>
        <NeverTouchCard /> {/* nevertouch */}
        {/* blackbox: end */}

        <Card min="advanced" title={t('settings.zapret.title')} icon={FolderCog} className="span-all" searchId="settings.zapret">
          <div className="stack">
            <Field searchId="p.settings.settings.settings.zapret.folder" label={t('settings.zapret.folder')} htmlFor="zapret-dir" hint={t('settings.zapret.folderHint')}>
              <div className="row">
                <input
                  id="zapret-dir"
                  className="input mono"
                  style={{ flex: 1 }}
                  value={zapretDir}
                  aria-invalid={dirProblem && zapretDir !== s.zapretDir ? true : undefined}
                  aria-describedby={dirProblem && zapretDir !== s.zapretDir ? 'zapret-dir-problem' : undefined}
                  onChange={(e) => setZapretDir(e.target.value)}
                />
                <AsyncButton
                  disabled={!dirChanged || dirProblem !== null}
                  onRun={() => run(t('settings.zapret.saveRun'), () => invoke('settings:update', { zapretDir: normalizeZapretDir(zapretDir) }), t('settings.zapret.saveDone'))}
                >
                  {t('common.save')}
                </AsyncButton>
              </div>
            </Field>
            {dirProblem && zapretDir !== s.zapretDir && (
              <p className="small" id="zapret-dir-problem" role="status" style={{ margin: 0 }}>
                {dirProblem}
              </p>
            )}
          </div>
        </Card>
        <AboutCard /> {/* pivotlook */}
      </div>
    </div>
  )
}
