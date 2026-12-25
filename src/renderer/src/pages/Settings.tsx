import { Level, useLevel } from '../levels'
import { useEffect, useState, type ReactNode } from 'react'
import { Archive, Bell, Download, FolderCog, History, Info, KeyRound, Lock, Palette, Plug, Power, SlidersHorizontal, Sparkles, Wrench } from 'lucide-react'
import { APP_NAME } from '../../../shared/app'
import { LANGUAGE_NAMES, LANGUAGES } from '../../../shared/i18n'
import { useI18n } from '../i18n'
import { errorMessage, invoke } from '../api'
import { useGuide } from '../hooks' // guide: the help file (setup wizard)
import { showWizard } from '../components/wizard-events'
import { Fold, Page, PageHeader, Rows, Section, SettingRow, SubNavViews, type SubView } from '../components/ds' // layout; planc step 6c: Fold
import { useApp } from '../state'
import { AsyncButton, Button, Card, HotkeyInput, Notice, Segmented, Switch } from '../components/ui'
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
import { LookViews } from './LookCard'
import { UpdatesCard } from './updates/UpdatesCard' // whatsnew
import { OldAppCard } from './oldapp/OldAppCard' // oldapp
import { BackupCard } from './backup/BackupCard' // backup
import { UninstallCard } from './uninstall/UninstallCard' // uninstall
import { NotificationsCard } from './NotificationsCard' // notifprefs
import { NeverTouchCard } from './NeverTouchCard' // nevertouch
import { StartupCard } from './startopts/StartupCard' // startopts
import { ObsCard } from './obs/ObsCard' // obs
import { Cs2ClipsCard } from './cs2clips/Cs2ClipsCard' // cs2clips
import { SelfUsageLine } from './SelfUsageLine' // light
import { VexLinkCard } from './vexlink/VexLinkCard' // bridge
import { AboutCard } from './pivotlook/AboutCard' // pivotlook
import { SavesSettingsCard } from './saves/SavesUi' // saves
import { helperBasicActions, helperSummaryKey, hotkeyConflict, normalizeZapretDir, zapretDirProblem, type HotkeyOwner } from './settings-logic'

/*
 * layout: Settings is one group at a time with a sub-navigation on the left (components/layout.tsx
 * SubNavViews). Every group stays mounted, so the search reaches a setting in any group: it opens the group
 * first. Group ids: general, appearance, notifications, startup, hotkeys, connections, data, updates,
 * advanced (Advanced level), about.
 */

/** layout: Settings › General: language, detail level, the setup wizard and the admin helper. */
function GeneralView(): ReactNode {
  const { status, info, run } = useApp()
  const { t, lang } = useI18n()
  const guide = useGuide() // guide: the help file (setup wizard)
  const lv = useLevel()
  const h = status.helper
  return (
    <>
      <OldAppCard searchId="oldapp.card" /> {/* oldapp */}
      <Section title={t('layout.general.sec.language')} sub={t('layout.general.sec.languageSub')}>
        <Card searchId="p.settings.settings.settings.appearance.title">
          <Rows>
            <SettingRow title={t('settings.appearance.language')} desc={t('layout.general.languageDesc')} searchId="settings.language">
              <Segmented
                label={t('settings.appearance.language')}
                value={lang}
                onChange={(language) => void run(t('settings.appearance.language'), () => invoke('settings:update', { language }))}
                options={LANGUAGES.map((value) => ({ value, label: LANGUAGE_NAMES[value] }))}
              />
            </SettingRow>
            <SettingRow title={t('ui.level.label')} desc={t('layout.general.levelDesc')} more={t('ui.level.desc')} searchId="settings.level">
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
            <SettingRow title={t('ui.level.debugToggle')} desc={t('layout.general.debugDesc')} searchId="settings.debug" min="advanced">
              <Switch checked={lv.debugOn} label={t('ui.level.debugToggle')} onChange={(v) => void lv.setDebug(v)} />
            </SettingRow>
          </Rows>
        </Card>
      </Section>

      <Section title={t('layout.general.sec.setup')} sub={t('layout.general.sec.setupSub')}>
        <Card>
          <Rows>
          <SettingRow
            title={t('ui.wizard.settings.title')}
            desc={t('layout.general.wizardDesc')}
            searchId="settings.wizard"
            extra={
              (guide.state?.loadError || guide.error) && (
                <div className="stack">
                  {guide.state?.loadError && (
                    <Notice tone="warn" title={t('ui.wizard.settings.loadError')}>
                      {guide.state.loadError}
                    </Notice>
                  )}
                  {guide.error && <Notice tone="warn">{guide.error}</Notice>}
                  {guide.state?.loadError && (
                    <div className="btn-row">
                      <AsyncButton onRun={() => run(t('ui.wizard.settings.resetRun'), () => guide.resetBroken(), t('ui.wizard.settings.resetDone'))}>{t('ui.wizard.settings.reset')}</AsyncButton>
                    </div>
                  )}
                </div>
              )
            }
          >
            <Button icon={Sparkles} onClick={showWizard}>
              {t('ui.wizard.settings.open')}
            </Button>
          </SettingRow>
          {/* planc step 6c: the admin helper as a row (status, Set up, Test); Open log and Remove in the fold below */}
          <SettingRow
            title={t('settings.helper.title')}
            icon={Wrench}
            searchId="settings.helper"
            desc={t(helperSummaryKey(h.state))}
            more={
              <div className="stack tight">
                <span>{t('settings.helper.prompt', { task: `${APP_NAME} Helper` })}</span>
                <Level min="advanced"><span>{t('settings.helper.why')}</span></Level>
                <Level min="advanced"><span>{t('settings.helper.safety')}</span></Level>
              </div>
            }
            extra={
              <>
                {/* layout: in safe mode the summary line already says it; the same words are not repeated below */}
                {h.message && h.state !== 'safe-mode' && <Notice tone={h.state === 'error' ? 'danger' : 'info'}>{h.message}</Notice>}
                {lv.allows('debug') && h.state === 'connected' && <Notice tone="ok">{t('settings.helper.connected', { presentMon: h.presentMon ?? t('settings.helper.noPresentMon') })}</Notice>}
                {info.safeMode && h.state !== 'safe-mode' && <p className="faint small" style={{ margin: 0 }}>{t('common.disabledInSafeMode')}</p>}
              </>
            }
          >
            <HelperBadge h={h} />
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
          </SettingRow>
          </Rows>
        </Card>
        <Fold id="settings.helper">
          <SettingRow title={t('settings.helper.removeTitle')} min="advanced">
            <AsyncButton variant="ghost" disabled={info.safeMode || h.state === 'not-installed'} onRun={() => run(t('settings.helper.removeRun'), () => invoke('helper:uninstall'), t('settings.helper.removeDone'))}>
              {t('settings.helper.remove')}
            </AsyncButton>
          </SettingRow>
          <SettingRow title={t('settings.helper.logTitle')} min="debug">
            <AsyncButton variant="ghost" disabled={info.safeMode} onRun={() => run(t('settings.helper.openLog'), () => invoke('helper:openLog'), t('settings.helper.openLogDone'))}>
              {t('settings.helper.openLog')}
            </AsyncButton>
          </SettingRow>
        </Fold>
      </Section>
    </>
  )
}

/** layout: Settings › Hotkeys: the overlay, gamma and crosshair keys, the quick-action keys, every shortcut, voice. */
function HotkeysView(): ReactNode {
  const { data, status, run } = useApp()
  const { t } = useI18n()
  const s = data.settings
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
  // layout: the same note on all three keys (safe mode: "Hotkeys are off") is said once, above them
  const notes = [status.hotkeys.overlay, status.hotkeys.gamma, status.hotkeys.crosshair]
  const shared = notes[0] && notes.every((n) => n === notes[0]) ? notes[0] : null
  const extra = (owner: HotkeyOwner): ReactNode => {
    const own = shared ? null : status.hotkeys[owner]
    if (refused?.owner !== owner && !own) return null
    return (
      <div className="stack tight">
        {refused?.owner === owner && <Notice tone="danger">{refused.text}</Notice>} {/* corekeys */}
        {own && <Notice tone="warn">{own}</Notice>}
      </div>
    )
  }
  return (
    <>
      <Section title={t('layout.hotkeys.sec.quick')} sub={t('layout.hotkeys.sec.quickSub')}>
        <Card searchId="settings.hotkeys">
          <div className="stack">
            {shared && <Notice tone="warn">{shared}</Notice>}
            <Rows>
              <SettingRow searchId="p.settings.settings.settings.hotkeys.overlay" title={t('settings.hotkeys.overlay')} extra={extra('overlay')}>
                <HotkeyInput label={t('settings.hotkeys.overlayInput')} value={s.overlay.hotkey} onChange={(hotkey) => saveHotkey('overlay', hotkey)} />
              </SettingRow>
              <SettingRow searchId="p.settings.settings.settings.hotkeys.gamma" title={t('settings.hotkeys.gamma')} extra={extra('gamma')}>
                <HotkeyInput label={t('settings.hotkeys.gammaInput')} value={s.gamma.hotkey} onChange={(hotkey) => saveHotkey('gamma', hotkey)} />
              </SettingRow>
              <SettingRow searchId="p.settings.settings.settings.hotkeys.crosshair" title={t('settings.hotkeys.crosshair')} extra={extra('crosshair')}>
                <HotkeyInput label={t('settings.hotkeys.crosshairInput')} value={s.crosshair.hotkey} onChange={(hotkey) => saveHotkey('crosshair', hotkey)} />
              </SettingRow>
              <QuickHotkeys /> {/* quick: the new quick-action hotkeys */}
            </Rows>
          </div>
        </Card>
      </Section>
      <Section title={t('layout.hotkeys.sec.all')} sub={t('layout.hotkeys.sec.allSub')}>
        <HotkeysCard /> {/* hotkeys: every Vizor hotkey in one list, with its conflicts */}
        <ValorantPauseCard /> {/* pivottools: hotkeys released while VALORANT runs */}
      </Section>
      {/* voice: begin */}
      <Section min="advanced" title={t('layout.hotkeys.sec.voice')} sub={t('layout.hotkeys.sec.voiceSub')}>
        <div data-search-id="hotkeys.voice.key"><VoicePanel /></div> {/* hotkeys: anchor for the push-to-listen key */}
      </Section>
      {/* voice: end */}
    </>
  )
}

/** layout: Settings › Advanced: network monitoring, protected apps, the Zapret folder, diagnostics. */
function AdvancedView(): ReactNode {
  const { data, info, run } = useApp()
  const { t } = useI18n()
  const s = data.settings
  const [zapretDir, setZapretDir] = useState(s.zapretDir)
  useEffect(() => setZapretDir(s.zapretDir), [s.zapretDir])
  const dirProblem = zapretDirProblem(zapretDir, t)
  const dirChanged = normalizeZapretDir(zapretDir) !== s.zapretDir
  return (
    <>
      {/* netq: begin */}
      <Section title={t('layout.advanced.sec.network')} sub={t('layout.advanced.sec.networkSub')}>
        <NetqSettingsCard />
      </Section>
      {/* netq: end */}
      <Section title={t('layout.advanced.sec.safety')} sub={t('layout.advanced.sec.safetySub')}>
        <NeverTouchCard /> {/* nevertouch */}
      </Section>
      <Section title={t('layout.advanced.sec.folders')} sub={t('layout.advanced.sec.foldersSub')}>
        {/* planc step 6c: the Zapret folder as a row (path box and Save on the right, a problem under it) */}
        <Card title={t('settings.zapret.title')} icon={FolderCog} searchId="settings.zapret">
          <Rows>
            <SettingRow
              searchId="p.settings.settings.settings.zapret.folder"
              title={t('settings.zapret.folder')}
              desc={t('settings.zapret.folderHint')}
              extra={
                dirProblem && zapretDir !== s.zapretDir && (
                  <p className="small" id="zapret-dir-problem" role="status" style={{ margin: 0 }}>
                    {dirProblem}
                  </p>
                )
              }
            >
              <input
                id="zapret-dir"
                className="input mono"
                style={{ minWidth: 260 }}
                aria-label={t('settings.zapret.folder')}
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
            </SettingRow>
          </Rows>
        </Card>
      </Section>
      <Section min="debug" title={t('layout.advanced.sec.debug')} sub={t('layout.advanced.sec.debugSub')}>
        <Card>
          <div className="stack tight">
            <p className="small muted" style={{ margin: 0 }}>{t('settings.sub', { app: APP_NAME, version: info.version, dev: info.isDev ? t('settings.subDev') : '' })}</p>
            <p className="small muted" style={{ margin: 0 }}>{t('settings.data.folder')}: <span className="mono">{info.dataDir}</span></p>
            <SelfUsageLine /> {/* light */}
          </div>
        </Card>
      </Section>
    </>
  )
}

/** layout: Settings › Data & backup: the backup file, (Advanced) the change history and the black box, and what to undo before an uninstall. */
function DataView(): ReactNode {
  const { go } = useApp()
  const { t } = useI18n()
  return (
    <>
      <Section title={t('layout.data.sec.backup')} sub={t('layout.data.sec.backupSub')}>
        <BackupCard where="settings" /> {/* backup */}
      </Section>
      <SavesSettingsCard /> {/* saves: game save backups */}
      <Section min="advanced" title={t('layout.data.sec.records')} sub={t('layout.data.sec.recordsSub')}>
        {/* restore: begin */}
        <Card searchId="p.settings.settings.settings.history.title" title={t('settings.history.title')} icon={History}>
          <SettingRow title={t('settings.history.open')} help={t('settings.history.text')}>
            <Button
              icon={History}
              onClick={() => {
                requestDoctorHistory()
                go('doctor')
              }}
            >
              {t('settings.history.open')}
            </Button>
          </SettingRow>
        </Card>
        {/* restore: end */}
        <BlackBoxSettingsCard /> {/* blackbox */}
      </Section>
      <UninstallCard /> {/* uninstall */}
    </>
  )
}

export function SettingsPage(): ReactNode {
  const { t } = useI18n()
  const views: SubView[] = [
    { id: 'general', label: t('layout.view.general'), sub: t('layout.view.general.sub'), icon: SlidersHorizontal, content: <GeneralView /> },
    { id: 'appearance', label: t('layout.view.appearance'), sub: t('layout.view.appearance.sub'), icon: Palette, content: <LookViews /> },
    { id: 'notifications', label: t('layout.view.notifications'), sub: t('layout.view.notifications.sub'), icon: Bell, content: <NotificationsCard /> }, // notifprefs
    { id: 'startup', label: t('layout.view.startup'), sub: t('layout.view.startup.sub'), icon: Power, content: <StartupCard /> }, // startopts
    { id: 'hotkeys', label: t('layout.view.hotkeys'), sub: t('layout.view.hotkeys.sub'), icon: KeyRound, content: <HotkeysView /> },
    {
      id: 'connections',
      label: t('layout.view.connections'),
      sub: t('layout.view.connections.sub'),
      icon: Plug,
      content: (
        <>
          <ObsCard /> {/* obs: Settings › OBS Studio (Basic: connect; Advanced: clip key, overlay, address) */}
          <Cs2ClipsCard /> {/* cs2clips: Settings › CS2 kill clips (GSI + OBS replay buffer) */}
          <VexLinkCard /> {/* bridge: Settings › Vex link ("Tell Vex what I'm playing") */}
        </>
      )
    },
    { id: 'data', label: t('layout.view.data'), sub: t('layout.view.data.sub'), icon: Archive, content: <DataView /> },
    { id: 'updates', label: t('layout.view.updates'), sub: t('layout.view.updates.sub'), icon: Download, content: <UpdatesCard /> }, // whatsnew
    { id: 'advanced', label: t('layout.view.advanced'), sub: t('layout.view.advanced.sub'), icon: Wrench, min: 'advanced', content: <AdvancedView /> },
    { id: 'about', label: t('layout.view.about'), sub: t('layout.view.about.sub'), icon: Info, content: <AboutCard /> } // pivotlook
  ]
  return (
    <Page>
      <PageHeader title={t('settings.title')} description={t('layout.settings.sub')} />
      <SubNavViews page="settings" label={t('layout.settings.nav')} views={views} initial="general" />
    </Page>
  )
}
