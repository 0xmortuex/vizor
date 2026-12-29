import { copyDue, dataDirCheck, dataDirLogLine, movedZapretDir, prepareDataDir, type DataDirChoice } from './data-location' // rename
/**
 * Normal (non-elevated) app: windows, tray, hotkeys, IPC, and the controller.
 *
 * Environment switches:
 *   VIZOR_SAFE_MODE=1  every system change is replaced by a log line (gamma,
 *                    boost, helper, hotkeys). Used for screenshots/demos.
 *   VIZOR_DATA_DIR=..  use another data folder instead of %APPDATA%\vizor.
 *   VIZOR_LIBRARY_FIXTURE=<folder>  (only together with VIZOR_SAFE_MODE=1) installed-game detection
 *                    reads that folder instead of this PC; see src/main/library/fixture.ts.
 */
import fs from 'node:fs'
import { winwsExePath } from './bypass/winws-args'
import path from 'node:path'
import { app, BrowserWindow, clipboard, dialog, net, Notification, powerMonitor, safeStorage, screen, session, shell, type Tray } from 'electron' // obs: safeStorage
import { ToastKeeper } from './toast-keeper' // uxfix
import { noticeTarget, type NoticeAbout } from '../shared/notice-targets' // uxfix
import { noticeAllowed, withNoticeKind } from '../shared/notice-prefs' // notifprefs; clips: withNoticeKind
import { createNotifprefsHandlers } from './notice-example' // notifprefs
import { QuietPlay } from './quiet-play' // dnd
import { APP_MODEL_ID, APP_NAME, DATA_FILE, GAMMA_RESTORE_FILE, HELPER_LOG_FILE, HELPER_SESSION_FILE } from '../shared/app'
import type { EventChannel, EventMap } from '../shared/ipc'
import { APP_DATA_VERSION, type AppData } from '../shared/schemas'
import { dominantPresentMode, latencyBadgesOn } from '../shared/present-mode' // latbadge
import { effectiveLevel, levelAllows } from '../shared/levels' // latbadge
// bound: begin
import { boundBadgeOn, syntheticBoundFrames } from '../shared/bound'
import { BoundTracker } from './overlay/bound-tracker'
import { BoundCollector, framesWithBound } from './recap/bound-collector'
// bound: end
import { themeWindowBackground } from '../shared/themes'
import { overlayLookOf } from '../shared/overlay-look' // ovtheme
import { identityRamp } from '../shared/gamma-curve'
import { crosshairToFileText, encodeShareCode, parseCrosshairFileText, parseCrosshairText } from '../shared/crosshair-codes'
import type { Rect } from '../shared/crosshair-geometry'
import { listCrosshairs } from '../shared/crosshair-library' // xhaircode: import
import type { CrosshairSpec, DisplayInfo, GameProfile } from '../shared/schemas' // verify: GameProfile
import { BypassManager } from './bypass/manager'
import { parseBatPreset, validateWinwsArgs } from './bypass/winws-args'
import { createRealBoostOps, createSafeModeBoostOps } from './boost/real-ops'
// boost2: begin
import { AdvancedBoostService } from './boost2/service'
import { createRealAdvancedOps, createRealReader, createSafeModeAdvancedOps } from './boost2/real-ops'
// boost2: end
// tune: begin
import { AutoTuneService } from './boost2/tune-service'
// tune: end
import { QuickTestService } from './boost2/quick-service' // quick
import { AppController } from './controller'
import { CrosshairService, type CrosshairDriver, type DisplayProvider } from './crosshair/service'
import { ADS_VK, AdsHideWatcher, FakeAdsButtonSource } from './crosshair/ads-hide' // adshide
import { runEditCommand } from './edit'
import { GammaController, gammaRestoreSchema, type GammaDevice } from './gamma/controller'
import { listenForHelper } from './helper/host'
import { HelperLog } from './helper/log'
import { helperLogFile } from '../helper/admin-folder'
import { HelperConnection } from './helper/connection'
import { installFolderProblem, installHelper, uninstallHelper, zapretPinOf, type InstallContext } from './helper/install'
import { writeSession } from './helper/session'
import { dataDirFromArguments, isHelperTaskInstalled, readHelperTaskArguments, readHelperTaskState, runHelperTask } from './helper/setup' // rename: dataDirFromArguments, readHelperTaskArguments
import { readDiskIndex } from './tools/mft/client'
import { registerHotkeys } from './hotkeys'
import { appReports, coreReports, HotkeyRegistry, obsReports, parseSimulatedTaken, quickReports, sboReports, screenReports, shortcuts, soundsReports, voiceFxReports, voiceReports } from './hotkey-registry' // hotkeys; obs: obsReports
import { registerIpc, type IpcHandlers } from './ipc'
import { installUnhandledRejectionReporter } from './unhandled'
import { InvalidDataFileError, readJsonFile, removeFile, writeJsonFile } from './json-file'
import { realDetectFs, steamLibraryFolders } from './library/detect'
import { fixtureDetectContext } from './library/fixture'
import { LibraryService } from './library/service'
import { readSteamPathFromRegistry } from './library/steam-registry'
import { pidsWithVisibleWindow, processCreationTime, readForegroundWindow, readGammaRamp, readMouseParams, snapshotProcesses, writeGammaRamp, writeMouseParams } from './native/win32' // mouseaccel: readMouseParams, writeMouseParams
import { OverlayKeeper, type KeeperDisplay } from './overlay/overlay-keeper'
import { readUserNotificationState } from './native/notification-state'
import type { TargetProbe } from './overlay/fps-target'
import { DNS_PRESETS, readDns } from './network/dns'
import { PingMonitor } from './network/monitor'
import { pingOnce } from './network/ping'
import { realSensorDeps, SensorReader } from './overlay/sensors'
import { throttleFixtureReading } from './overlay/throttle-fixture' // throttle
import { localCounterPath } from './native/pdh'
import type { OverlayMetrics } from '../shared/types'
import { listPowerPlans } from './power/powercfg'
import { getProcessPaths, groupByName, listProcesses } from './processes/list'
import { realScheduler } from './processes/watcher'
import { addRobloxPreset, applySettingsPatch, createDefaultData, DataStore, removeBypassProfile, removeCrosshair, removeGame, upsertBypassProfile, upsertCrosshair, upsertGame } from './store'
import { createCrosshairWindow, createMainWindow, createOverlayWindow, createTaskbarBarWindow, overlayBounds, pageUrl, type RendererLocation } from './windows'
import { createTray, updateTray } from './tray'
import { fmt, mainLanguage, setMainLanguage, t, t as mainT, t as tMain } from './i18n'

import { i18nFor } from '../shared/i18n'
import { languageFromLocales, type Language } from '../shared/i18n'
import { desiredShortcut, ensureStartShortcut } from './start-shortcut'
import { cleanEngineTemp } from './engine-temp'
// mic: begin
import os from 'node:os'
import { MIC_FILE, micFileSchema } from '../shared/mic'
import { MicService } from './mic/service'
import { defaultSpawn } from './mic/engine-manager'
import { forkScriptEngine } from './mic/utility-engine'
// mic: end
// zapret: begin
import { BYPASS_EXTRA_FILE, liveProfileId, ZAPRET_DIR_NAME } from '../shared/zapret'
import { runFile } from './exec'
import { powershellFileVersion } from './zapret/bundle'
import { ExtraStore } from './zapret/extra-store'
import { fixtureProbe, fixtureRunner, loadZapretFixture } from './zapret/fixture'
import { realLegacyProbe } from './zapret/legacy'
import { ZapretService } from './zapret/service'
import { randomNonce } from './helper/setup'
// zapret: end
// tools: begin (imports)
import { spawn } from 'node:child_process'
import { createToolsHandlers } from './tools/handlers'
import { ToolsService } from './tools/service'
import { emptyWorkingSet, readMemoryInfo, readPrivateBytes, readProcesses } from './tools/win32-tools' // leak: readPrivateBytes
import { readUninstallEntries } from './tools/uninstall'
// tools: end (imports)
// sounds: begin
import { startSounds, type SoundsRuntime } from './sounds'
// sounds: end
import { AudioHub } from './audio/hub' // audio: the microphone and the soundboard together
// mixer: begin
import { FileMixerBackend, PowerShellMixerBackend, type MixerBackend } from './mixer/backend'
import { MixerService } from './mixer/service'
import { MixerStore } from './mixer/store'
import { MIXER_FILE } from '../shared/mixer'
// mixer: end
// appout: begin (imports)
import { FileAppOutBackend, MemoryAppOutBackend, PowerShellAppOutBackend } from './appout/backend'
import { APPOUT_SPEC, AppOutService } from './appout/service'
import { createAppOutHandlers } from './appout/handlers'
import { appOutOwner } from './appout/owner'
import { APPOUT_FILE } from '../shared/appout'
import { VersionedStore } from './versioned-store'
// appout: end (imports)
// pivottools: begin (imports)
import { PivotToolsService } from './pivottools/service'
import { FAKE_HARDWARE, HardwareService } from './pivottools/hardware'
import { createPivotToolsHandlers } from './pivottools/handlers'
import { translate } from '../shared/i18n'
import { listActiveDisplays } from './setup/displays-real'
import { maxHzAtCurrent } from './setup/checks'
import { PIVOT_FILE } from '../shared/pivottools'
// pivottools: end (imports)
// doctor: begin (imports)
import { REQUIRED_BUNDLE_FILES } from '../shared/zapret'
import { winwsBinDir } from './bypass/winws-args'
import { applyStagedRestore, STAGED_DIR } from './doctor/backup'
import { parseActiveScheme, parseGameMode } from './doctor/checks'
import { createDoctorHandlers } from './doctor/handlers'
import { HealthService } from './health/service' // health
import { fixtureReaders, realReaders } from './health/readers' // health
import { DoctorService } from './doctor/service'
import { findInOneDrive, oneDriveCheck, oneDriveRoots } from './doctor/onedrive' // onedrive
import { DOCTOR_HISTORY_FILE, DoctorHistoryStore } from './doctor/history-store'
// runcard: begin
import { createRedactor } from './doctor/redact'
import { PRESETS, TWEAKS, matchingPreset } from '../shared/boost2'
import { RUNCARDS_FILE } from '../shared/runcard'
import { RunCardService } from './runcard/service'
// runcard: end
// setupshare: begin
import { buildSharedSetup, type SharedSetup } from '../shared/setup-share'
import { decodeSetup, encodeSetup } from './setup-share/codec'
// setupshare: end
// diary: begin
import { DIARY_FILE, type DiaryFacts } from '../shared/diary'
import { DiaryService } from './diary/service'
// diary: end
// whatsnew: begin (imports)
import { RECHECK_TICK_MS, releasesUrl, UPDATES_FILE } from '../shared/updates'
import { createElectronUpdaterPort } from './updates/port'
import { UpdatesService } from './updates/service'
import { readTextFile, readUpdateSigning } from './updates/signing' // signing
// whatsnew: end (imports)
// coach: begin
import { COACH_FILE } from '../shared/coach'
import { CoachService } from './coach/service'
// coach: end
// storagechat: begin
import { STORAGE_HISTORY_FILE } from '../shared/storage-chat'
import { StorageChatService } from './storage/service'
// storagechat: end
// scenes: begin
import { SCENES_FILE } from '../shared/scenes'
import { createSceneBackend } from './scenes/backend'
import { SceneEngine } from './scenes/engine'
// profiles: begin (imports)
import { ProfileEngine } from './profiles/engine'
import { createProfileBackend, voiceLikeOf } from './profiles/backend' // profaudio: voiceLikeOf
import { createProfilesHandlers } from './profiles/handlers'
import { profileOwner, profilesHooks } from './profiles/hooks'
// launch: begin (imports)
import { LaunchService } from './launch/service'
import { fakeLauncher as fakeGameLauncher, realLauncher as realGameLauncher, resolveLaunch } from './launch/launcher'
import { createLaunchHandlers } from './launch/handlers'
import { verifyAction } from './launch/command' // verify
import { LAUNCH_FILE, type VerifyAction } from '../shared/launch' // verify: VerifyAction
// launch: end (imports)
import { emptyProfile, PROFILES_FILE } from '../shared/profiles' // setupshare: emptyProfile
import { MemoryOutputDeviceBackend, outputDevicesState, PowerShellOutputDeviceBackend } from './audio/output-device' // profaudio
// profiles: end (imports)
// optimize: begin (imports)
import { OptimizeService, memoryGameSettings, optimizeOwner, type GameSettings } from './optimize/service'
import { createOptimizeHandlers } from './optimize/handlers'
import { SAFE_MODE_POWER_PLANS } from './optimize/plan'
import { OPTIMIZE_FILE } from '../shared/optimize'
import { neverTouchOf } from '../shared/never-touch' // nevertouch
// optimize: end (imports)
import { globalAutoFor } from '../shared/autoboost' // boostui
// backup: begin (imports)
import { SettingsBackupService } from './settings-backup/service'
import { createBackupHandlers } from './settings-backup/handlers'
import { BACKUP_FILE_SUFFIX } from '../shared/settings-backup'
import { AutoBackupService } from './settings-backup/auto' // autobackup
import { createAutoBackupHandlers } from './settings-backup/auto-ipc' // autobackup
// backup: end (imports)
// scenes: end
import { ExecError, runPowerShell } from './exec'
import { hashFileSha256 } from './mic/discovery'
import { PRESENTMON_SHIPPED_NAME, signatureNote } from './overlay/presentmon-gate'
import { readAuthenticodeSignature } from './overlay/signature-read'
// doctor: end (imports)
// netq: begin (imports)
import dns from 'node:dns'
import { realBenchDeps } from './netq/dns-bench'
import { DOCTOR_HTTPS_URL, DOCTOR_INTERNET_HOST, httpsHead, readDefaultGateway } from './netq/doctor' // netfix: DOCTOR_INTERNET_HOST
import { fixtureRouteRunner, loadNetqFixture } from './netq/fixture'
import { createNetqHandlers } from './netq/handlers'
import { PingHoursService } from './netq/ping-hours' // pinghours
import { PINGHOURS_FILE } from '../shared/pinghours' // pinghours
import { icmpProbe, probeTarget, tcpProbe } from './netq/probes'
import { NetqService } from './netq/service'
import { fixturePastPings, fixtureWifiReaders, readLocationOn, readWlanInterfaces, readWlanNetworks, readWlanPowerSaving } from './netq/wifi-read' // wifi; wifiscan: location, past pings
import { WifiScanPause } from './netq/wifi-scan-pause' // wifiscan
import { MemoryWlan, RealWlan } from './netq/wlan-win' // wifiscan
import { WIFISCAN_FILE } from '../shared/wifi' // wifiscan
import { WifiShield } from './netq/wifi-service' // wifi
// netq: end (imports)
// netfix: begin (imports)
import { fakeNetfixDeps, netfixScenario } from './netfix/fake'
import { createNetfixHandlers } from './netfix/handlers'
import { NETFIX_TCP_TIMEOUT_MS, type NetfixProbeDeps } from './netfix/probe'
// netfix: end (imports)
// isp: begin (imports)
import { createIspHandlers } from './netq/isp-handlers'
import { IspService } from './netq/isp-service'
import { realRouteRunner } from './netq/route'
// isp: end (imports)
// sessions: begin (play-session history and the quick actions)
import { collectBindings, ownerLabel, type AppHotkey } from '../shared/sound-hotkeys' // corekeys: AppHotkey
import { coreHotkeyRefusal } from '../shared/core-hotkeys' // corekeys
import { SESSIONS_FILE, type SessionRecord } from '../shared/sessions' // gameupdate: SessionRecord
import { QUICK_FILE } from '../shared/quick-actions'
import { QuickService } from './quick/service'
import { GUIDE_FILE } from '../shared/guide' // guide: import
// voice: begin
import { otherHotkeys } from '../shared/quick-actions'
import { VOICE_FILE } from '../shared/voice'
import { VoiceService } from './voice/service'
import { FakeRecogniser } from './voice/fake'
import { WindowsRecogniser } from './voice/recogniser'
// voice: end
// sboverlay: begin
import { SBO_FILE } from '../shared/sboverlay'
import { SbOverlayService } from './sboverlay/service'
import { createSboHandlers } from './sboverlay/handlers'
import { frontDisplayBounds, frontProcessId, SboWindow } from './sboverlay/window'
import { isKeyDown } from './sboverlay/keystate'
// sboverlay: end
// quickpanel: begin
import { QP_FILE } from '../shared/quickpanel'
import { QuickPanelService } from './quickpanel/service'
import { QpWindow } from './quickpanel/window'
import { createQpHandlers, createQpPadHandlers } from './quickpanel/handlers' // pad: createQpPadHandlers
import { executeQpAction, readQpInput, type QpWireDeps } from './quickpanel/wire'
import { quickPanelReports } from './quickpanel/hotkeys'
// quickpanel: end
// pad: begin
import { QP_PAD_FILE } from '../shared/qp-pad'
import { FakePadSource, idlePad, QpPadService } from './quickpanel/pad-service'
import { XInputPadSource } from './quickpanel/pad-xinput'
// pad: end
// voicefx: begin
import { VOICEFX_FILE } from '../shared/voicefx'
import { VoiceFxService } from './voicefx/service'
import { createVoiceFxHandlers } from './voicefx/handlers'
// recap: begin (imports)
import { RECAP_FILE } from '../shared/recap'
import { RecapService } from './recap/service'
import { sessionHooksWithRecap } from './recap/hooks'
import { createRecapHandlers } from './recap/handlers'
// obs: begin
import { OBS_FILE, OBS_SECRET_FILE } from '../shared/obs'
import { ObsService, dpapiSecretStore, memorySecretStore } from './obs/service'
import { ObsSessionTracker } from './obs/session-tracker'
import { FakeObs, fakeSocketFactory } from './obs/fake'
import { webSocketFactory } from './obs/client'
import { createObsHandlers } from './obs/handlers'
// obs: end
// cs2clips: begin
import { CS2CLIPS_FILE } from '../shared/cs2clips'
import { Cs2ClipsService } from './cs2clips/service'
import { findCs2CfgDir, memoryCfgFs, realCfgFs } from './cs2clips/cfg'
import { GsiListener } from './cs2clips/listener'
import { createCs2ClipsHandlers } from './cs2clips/handlers'
// cs2clips: end
// recap: end (imports)
// voicefx: end
// dlpause: begin (imports)
import { DlPauseService } from './dlpause/service'
import { MemoryDoPolicy, realDoPolicyBackend } from './dlpause/policy'
import { fixtureLauncherReader, launcherReader, readSteamPath, realLauncherDeps } from './dlpause/launchers'
import { sessionHooksWithDlPause } from './dlpause/hooks'
import { createDlPauseHandlers } from './dlpause/handlers'
import { DLPAUSE_FILE, STEAM_DOWNLOADS_URL } from '../shared/dlpause'
// dlpause: end (imports)
// saves: begin (imports)
import { SavesService } from './saves/service'
import { sessionHooksWithSaves } from './saves/hooks'
import { createSavesHandlers } from './saves/handlers'
import { savesOf } from '../shared/saves'
// saves: end (imports)
// msimode: begin (imports)
import { MsiModeService } from './msimode/service'
import { realMsiBackend } from './msimode/registry'
import { fixtureMsiBackend } from './msimode/fixture'
import { createMsiModeHandlers } from './msimode/handlers'
import { MSIMODE_FILE, MSIMODE_REG_FILE } from '../shared/msimode'
// msimode: end (imports)
// ptt: begin (imports)
import { PttService } from './ptt/service'
import { MemoryCaptureBackend, PowerShellCaptureBackend } from './ptt/endpoints'
import { playCue } from './ptt/cue'
import { createPttHandlers } from './ptt/handlers'
import { engineOutputOf, PTT_FILE } from '../shared/ptt'
// ptt: end (imports)
// schedab: begin (imports)
import { SchedService } from './schedab/service'
import { SchedAbService } from './schedab/ab-service'
import { MemorySchedBackend, realSchedBackend } from './schedab/registry'
import { createSchedabHandlers } from './schedab/handlers'
// schedab: end (imports)
// dpcdoc: begin (imports)
import { DpcDocService, FakeDpcRecorder, helperRecorder } from './dpcdoc/service'
import { createDpcDocHandlers } from './dpcdoc/handlers'
// dpcdoc: end (imports)
// corepark: begin (imports)
import { CoreParkService } from './corepark/service'
import { MemoryCoreParkOps, realCoreParkOps } from './corepark/ops'
import { createCoreParkHandlers } from './corepark/handlers'
import { COREPARK_FILE } from '../shared/corepark'
// corepark: end (imports)
// cpulimit: begin (imports)
import { CpuLimitService } from './cpulimit/service'
import { JobPool, MemoryJobOps } from './cpulimit/jobs'
import { nativeJobOps } from './cpulimit/real'
import { MemoryGuard, PowerShellGuard } from './cpulimit/guard'
import { sessionHooksWithCpuLimit } from './cpulimit/hooks'
import { createCpuLimitHandlers } from './cpulimit/handlers'
import { CPULIMIT_FILE, CPULIMIT_GUARD_LOG } from '../shared/cpulimit'
import { DEMO_GAME, DEMO_PROCESSES, demoJobOps } from './cpulimit/demo'
// cpulimit: end (imports)
// limiter: begin (imports)
import { LimiterService } from './limiter/service'
import { PowerShellLimiterBackend, sampleLimiterBackend } from './limiter/backend'
import { createLimiterHandlers } from './limiter/handlers'
import { LIMITER_FILE } from '../shared/limiter'
// limiter: end (imports)
// footeq: begin (imports)
import { FootEqService } from './footeq/service'
import { fakeEapoFinder, realEapoFinder } from './footeq/eapo'
import { createFootEqHandlers } from './footeq/handlers'
import { EAPO_DOWNLOAD_URL, FOOTEQ_FILE } from '../shared/footeq'
// footeq: end (imports)
// hpeq: begin (imports)
import { HpEqService } from './hpeq/service'
import { fakeAutoEqSource, realAutoEqSource } from './hpeq/source'
import { createHpEqHandlers } from './hpeq/handlers'
import { AUTOEQ_CACHE_DIR, AUTOEQ_REPO_URL, HPEQ_FILE } from '../shared/hpeq'
// hpeq: end (imports)
// mate: begin (imports)
import { TeammatesService } from './teammates/service'
import { createTeammatesHandlers } from './teammates/handlers'
import { TEAMMATES_FILE, VB_AUDIO_CABLES_URL } from '../shared/teammates'
// mate: end (imports)
// micdoc: begin (imports)
import { MicDocService, FIXTURE_REPORT, fakeRestartServices } from './micdoc/service'
import { createMicDocHandlers } from './micdoc/handlers'
import { ENDPOINT_SCAN_SCRIPT, fixtureScan, parseEndpointScan } from './micdoc/endpoint'
// micdoc: end (imports)
// mousecheck: begin (imports)
import { MouseCheckService } from './mousecheck/service'
import { createMouseCheckHandlers } from './mousecheck/handlers'
import { MOUSECHECK_FILE } from '../shared/mousecheck'
import { TEMPTREND_FILE, TEMPTREND_SAMPLE_MS } from '../shared/temptrend' // temptrend
import { TempTrendService } from './temptrend/service' // temptrend
import { guardChecks, guardFixture, readGuardFacts } from './guard/read' // guard
import { GUARD_URIS } from '../shared/guard' // guard
import { MemoryMouseParams, MouseAccelService } from './mouseaccel/service' // mouseaccel
// stayingame: begin
import { MemoryStayBackend, STAY_TICK_MS, StayInGameService } from './stayingame/service'
import { WinKeyHook } from './stayingame/winkey'
import { clipCursor, postQuitToThread, readAccessFlags, readClipCursor, readForegroundMonitor, writeAccessFlags } from './native/win32'
import { STAY_FILE, stayFileSchema } from '../shared/stayingame'
// stayingame: end
// mousecheck: end (imports)
// shaderdriver: begin (imports)
import { ShaderDriverService } from './shaderdriver/service'
import { createShaderDriverHandlers } from './shaderdriver/handlers'
import { SHADERDRIVER_FILE } from '../shared/shaderdriver'
// driverswap: begin
import { DRIVERSWAP_FILE } from '../shared/driverswap'
import { readDriverDevices, readInstalledUpdates } from './driverswap/read'
import { DriverSwapService } from './driverswap/service'
// driverswap: end
import { isShaderCategory } from '../shared/tools'
import { driverVerdict, driverVerdictCheck } from '../shared/driver-verdict' // driververdict
// shaderdriver: end (imports)
// dashwarn: begin (imports)
import { BypassAutoService } from './bypass-auto/service'
import { createBypassAutoHandlers } from './bypass-auto/handlers'
import { BYPASS_AUTO_FILE } from '../shared/bypass-auto'
// dashwarn: end (imports)
import { GuideService } from './guide/service' // guide: import
import { HEARTBEAT_MS, SessionsService } from './sessions/service'
import { readSessionContext } from './sessions/context' // regress
import { crashFinder } from './sessions/crash-reader' // crash
import { causeText, crashCause, suggestVerify } from '../shared/crash' // crash; verify: suggestVerify
import { gameUpdateNote } from '../shared/gameupdate' // gameupdate
import { startFailFinder } from './sessions/startfail-reader' // startfail
import { errorFixFor } from '../shared/friendly'
import { missingText, runtimesOf, runtimeUrl, unknownDlls, type Bits, type Runtime } from '../shared/startfail' // startfail
import { buildRegression } from './sessions/regression' // regress
import { ForecastService } from './forecast/service' // forecast
import { blackBoxFacts } from '../shared/regression-facts' // forecast
// lag: begin (imports)
import { LagCounterSource } from './lag/counters'
import { FixtureLagInputs } from './lag/fixture'
import { RealLagInputs } from './lag/inputs'
import { LagRecorder, OverheadMeter, type LagInputs } from './lag/recorder'
import { PADDROP_INTERVAL_MS, PadDropWatcher } from './paddrop/watcher' // paddrop
import { FixtureVramSource, fixturePrivateBytes, RealVramSource, VRAM_INTERVAL_SEC, VramWatcher } from './vram/watcher' // vram; leak: fixturePrivateBytes
// clips: begin
import { ClipsWatcher, cpuTimesOf, findClips, fixtureClips } from './clips/watcher'
import { ClipsStore } from './clips/store'
import { CLIPS_FILE } from '../shared/clips'
import { processCpuMs } from './native/win32'
// clips: end
// flight: begin (imports)
import { exportFileName, incidentMarkdown, sessionIncidentsMarkdown } from '../shared/lag-export'
import { buildLeaderboard, leaderboardMarkdown } from '../shared/culprits' // leaderboard
import { NEIGHBOURHOOD_SECONDS, type LagIncident, type LagNeighbourLine } from '../shared/lag'
import { tabCulpritFor } from '../shared/lag-engine' // culprit
import { eventsAround } from '../shared/pcbb'
import { maskText } from '../shared/pcbb/registry'
import { describeEvent as describeBlackBoxEvent } from '../shared/blackbox-logic'
// flight: end (imports)
// lag: end (imports)
// extras: begin (imports)
import { DISPLAY_FILE, NOTIFICATIONS_FILE, STARTUP_FILE, type NoticeKind } from '../shared/extras'
import { DisplayService, MemoryDisplayBackend } from './extras/display'
import { createRealDisplayBackend } from './extras/display-real'
import { FRAMES_FIXTURE_EXE, FrameCollector, syntheticFrames } from './extras/frames'
import { readGameReadyFacts } from './extras/game-ready'
// acgate: begin (imports)
import { gameGateRow } from '../shared/acgate'
import { createAcgateHandlers } from './acgate/handlers'
import { readDriverFacts } from './acgate/driver-scan'
import { AcGateService, loadAcTable } from './acgate/service'
// acgate: end
// setup: begin (imports)
import { createSetupHandlers } from './setup/handlers'
import { realSetupReaders } from './setup/readers'
import { SetupChecksService } from './setup/service'
import { hvciFixtureFrom, hvciFixtureReaders } from './setup/hvci-fixture' // hvci
import { hvciNeeds, type HvciNeed } from '../shared/hvci-advice' // hvci
// setup: end
// conductor: begin (imports)
import { createConductorHandlers } from './conductor/handlers'
import { ConductorService } from './conductor/service'
import { CONDUCTOR_FILE } from '../shared/conductor'
// conductor: end
import { createExtrasHandlers } from './extras/handlers'
import { NotificationsService } from './extras/notifications'
import { StartupService } from './extras/startup'
import { createRealStartupRegistry, sampleStartupRegistry } from './extras/startup-real'
// extras: end
// restore: begin (restore points)
import { JOURNAL_FILE } from '../shared/restore'
import { ChangeJournal } from './restore/journal'
// nlcontrol: begin (imports)
import { buildQuickActions } from '../shared/quick-actions'
import { NL_FILE } from '../shared/nlcontrol'
import { isUndoable } from '../shared/restore'
import { isEmptyPlan as isEmptyBoostPlan } from './boost/plan'
import { createRealActions } from './nlcontrol/actions'
import { createFakePc } from './nlcontrol/fake'
import { createNlHandlers } from './nlcontrol/handlers'
import { createOllamaAssist } from './nlcontrol/ollama'
import { NlControlService } from './nlcontrol/service'
import type { GateDecision, GateFeature } from '../shared/acgate'
// nlcontrol: end
import { createRestoreHandlers } from './restore/handlers'
// drift: begin (imports)
import { DriftService } from './drift/service'
import { driftAppliers } from './drift/appliers'
import { FAKE_BUILD, FakeDriftPc, seedDriftFixture } from './drift/fake'
import { readOsInfo } from './drift/os-info'
import { createDriftHandlers } from './drift/ipc'
import { DRIFT_FILE } from '../shared/drift'
// drift: end (imports)
import { fixtureJournalFile, fixtureOwners } from './restore/fixture'
import { boost2Owner, boostOwner, displayOwner, dnsOwner, gammaOwner, micOwner, mixerOwner, startupOwner } from './restore/owners'
import { RestoreService } from './restore/service'
// restore: end
// battery: begin (the wireless headset's and mouse's battery: read-only HID queries, history in battery.json)
import { BATTERY_FILE, taskbarItems, trayLines } from '../shared/battery'
import { TaskbarBar } from './battery/taskbar-bar'
import { createTaskbarNative } from './battery/taskbar-win'
import { createBatteryDrivers, presenceMark, readAllDevices } from './battery/drivers'
import { fixtureBatteryReader } from './battery/fixture'
import { createBatteryHandlers } from './battery/handlers'
import { createScreenHandlers } from './screen/handlers' // screen
import { MemoryResolutionBackend, ResolutionService } from './screen/resolution' // screen
import { createRealResolutionBackend } from './screen/resolution-real' // screen
import { SCREEN_FILE } from '../shared/screen' // screen
import { SCREEN_COLOR_FILE } from '../shared/screen-color' // screen
import { ScreenColorService } from './screen/color' // screen
import { ColorMatrixOwner, MemoryMagnificationBackend } from './screen/color-matrix' // screen
import { createRealMagnificationBackend } from './screen/magnification-real' // screen
import { FilterEngineClient, locateFilterEngine } from './screen/filter-engine' // screen
import { createWinHidBus } from './battery/hid-win'
import { BatteryService } from './battery/service'
// battery: end
// deps: begin (getting what a feature needs: pinned + verified downloads, official pages)
import { DepsService } from './deps/service'
import { createDepsHandlers } from './deps/handlers'
import { extractWithTar, runInstallerElevated, windowsBootTime } from './deps/platform'
import { analyseCable } from './doctor/checks'
// deps: end
// sessions: end
// blackbox: begin (PC Black Box: one local event timeline in the shared PCBlackBox folder)
import { BLACKBOX_FILE } from '../shared/blackbox'
import { queryEvents, resolveDir } from '../shared/pcbb'
import { benchVerdictEvent, doctorVerdictEvent, journalObserver, noticeEvent, sessionHooksWithBlackBox } from './blackbox/adapter'
import { blackBoxDiagnosticsLines } from './blackbox/doctor'
import { createBlackboxHandlers } from './blackbox/handlers'
import { BlackBoxService } from './blackbox/service'
// blackbox: end
// devwatch: begin (audio device watcher: USB disconnects from the Windows device log, and the USB power-saving fix)
import { DEVWATCH_FILE } from '../shared/devwatch'
import { realRemovalSource } from './devwatch/events'
import { fixturePowerBackend, fixtureRemovalSource, FIXTURE_MEDIA } from './devwatch/fixture'
import { createDevwatchHandlers } from './devwatch/handlers'
import { readMediaDevices } from './devwatch/media'
import { DevWatchService } from './devwatch/service'
import { realUsbPowerBackend } from './devwatch/usb-power'
// devwatch: end
// oldapp: begin (the old "Game Control Center" install left next to Vizor: found read-only at start, removed only from its button)
import { LEGACY_APP_ID } from '../shared/app'
import { OLDAPP_FILE } from '../shared/oldapp'
import { fixtureOldAppBackend, realOldAppBackend } from './oldapp/backends'
import { createOldappHandlers } from './oldapp/handlers'
import { OldAppService } from './oldapp/service'
// oldapp: end
// driver: begin (imports: graphics driver check)
import { DRIVER_FILE, shownDriverVersion } from '../shared/driver'
import { detectGpus } from './driver/detect'
import { driverScenario, fixtureDetect, fixtureFetch } from './driver/fixture'
import { createDriverHandlers } from './driver/handlers'
import { DRIVER_FETCH_TIMEOUT_MS, DRIVER_MAX_RESPONSE_BYTES } from './driver/nvidia'
import { DriverService } from './driver/service'
// driver: end
// nvprofile: begin (imports: NVIDIA driver profile settings per game)
import { NvProfileService } from './nvprofile/service'
import { MemoryDrs, realDrsBackend } from './nvprofile/backend'
import { readDrs } from './nvprofile/nvapi'
import { createNvProfileHandlers } from './nvprofile/handlers'
// nvprofile: end
// saferun: begin
import { SAFERUN_DIR, SAFERUN_FILE } from '../shared/saferun'
import { createSaferunHandlers } from './saferun/handlers'
import { fakeLauncher, realFeatureReader, realLauncher, type FakeMode } from './saferun/platform'
import { SafeRunService } from './saferun/service'
// saferun: end
// bridge: begin (imports: "Tell Vex what I'm playing", vex-bridge.json for the Vex browser)
import { BRIDGE_FILE, VEX_READS_FOLDER, VEXLINK_FILE } from '../shared/vexlink'
import { VexLinkService } from './vexbridge/service'
import { createVexLinkHandlers } from './vexbridge/handlers'
// bridge: end
// startopts: begin (start with Windows: open mode, the wait after sign-in, manual starts minimised)
import { asksBeforeUninstall, asksToQuit, launchedAfterUpdate, launchedAtLogin, showWindowAtStart, startDelayMs, STARTOPTS_FILE, waitLanguage } from '../shared/startopts'
import { waitBeforeStart } from './startopts/gate'
import { createStartOptsHandlers } from './startopts/handlers'
import { loginItemOn, setLoginItem } from './startopts/login-item'
import { StartOptsService } from './startopts/service'
import { createWaitTray } from './startopts/wait-tray'
import { SelfUsageMeter } from './self-usage' // light
// startopts: end

function openStore(dataDir: string, language: Language, onMigrated: (from: number, backup: string) => void): DataStore | null {
  const file = path.join(dataDir, DATA_FILE)
  // A new install points the Zapret folder at the app's own copy (filled by a Zapret import).
  const defaults = (): ReturnType<typeof createDefaultData> => createDefaultData(path.join(dataDir, ZAPRET_DIR_NAME), language)
  try {
    return DataStore.open(file, defaults, onMigrated)
  } catch (err) {
    if (!(err instanceof InvalidDataFileError)) throw err
    const choice = dialog.showMessageBoxSync({
      type: 'error',
      title: APP_NAME,
      message: t('main.settingsUnreadable.message'),
      detail: t('main.settingsUnreadable.detail', { error: err.message }),
      buttons: [t('main.settingsUnreadable.quit'), t('main.settingsUnreadable.keepCopy')],
      defaultId: 0,
      cancelId: 0
    })
    if (choice !== 1) return null
    fs.renameSync(file, `${file}.broken-${Date.now()}`)
    return DataStore.open(file, defaults, onMigrated)
  }
}

/** In safe mode the "screen" is an in-memory ramp: nothing touches the real display. */
function memoryGammaDevice(): GammaDevice {
  let ramp = identityRamp()
  return { read: () => Uint16Array.from(ramp), write: (r) => void (ramp = Uint16Array.from(r)) }
}

export async function startApp(): Promise<void> {
  const safeMode = process.env['VIZOR_SAFE_MODE'] === '1'
  // rename: begin (the data folder; the first start after the rename copies %APPDATA%\game-control-center to %APPDATA%\vizor, see data-location.ts)
  const dataDirOverride = process.env['VIZOR_DATA_DIR'] ?? null
  let dataChoice: DataDirChoice | null = null // null: VIZOR_DATA_DIR names the folder
  let dataDir: string
  if (dataDirOverride !== null) {
    dataDir = dataDirOverride
  } else {
    const appData = app.getPath('appData')
    if (copyDue(appData)) {
      // Hold the old folder's instance lock while it is copied, as the old app and a Vizor that still uses that folder do,
      // so nothing writes to it meanwhile. A second start finds it held and quits, as before the copy existed.
      app.setPath('userData', path.join(appData, LEGACY_APP_ID, 'electron'))
      if (!app.requestSingleInstanceLock() || asksToQuit(process.argv)) {
        app.quit()
        return
      }
      dataChoice = prepareDataDir(appData)
      // Copied: from now on the instance lock is the Vizor folder's. Failed: the old folder (and its lock) stay in use.
      if (dataChoice.kind !== 'copy-failed') app.releaseSingleInstanceLock()
    } else {
      dataChoice = prepareDataDir(appData)
    }
    dataDir = dataChoice.dir
  }
  const dataMove: DataDirChoice | null = dataChoice
  // rename: end
  fs.mkdirSync(dataDir, { recursive: true })
  app.setPath('userData', path.join(dataDir, 'electron'))
  app.setAppUserModelId(APP_MODEL_ID)
  // A running Vizor got the arguments with the refused lock. With the lock, none runs: a start that only asks for the quit ends here.
  if ((!app.hasSingleInstanceLock() && !app.requestSingleInstanceLock()) || asksToQuit(process.argv)) { // rename: hasSingleInstanceLock
    app.quit()
    return
  }
  let beforeUninstall = asksBeforeUninstall(process.argv)
  await app.whenReady()
  session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false))
  session.defaultSession.setPermissionCheckHandler(() => false)

  // startopts: begin (the wait after sign-in: nothing below runs until it ends; only a tray icon shows the time left)
  const atLogin = launchedAtLogin(process.argv)
  const startWait = await waitBeforeStart(atLogin ? startDelayMs(process.argv, StartOptsService.peek(path.join(dataDir, STARTOPTS_FILE))) : 0, {
    makeView: (actions) => {
      let dataJson: unknown = null
      try {
        dataJson = JSON.parse(fs.readFileSync(path.join(dataDir, DATA_FILE), 'utf8'))
      } catch (err) {
        // Only the language of the waiting icon depends on this; data.json itself is opened (and any problem shown) after the wait.
        console.error(`data.json could not be read for the waiting tray icon's language: ${(err as Error).message}`)
      }
      setMainLanguage(waitLanguage(dataJson, languageFromLocales([...app.getPreferredSystemLanguages(), app.getLocale()])))
      return createWaitTray(path.join(app.getAppPath(), 'resources', 'tray.png'), actions)
    },
    listenSecondInstance: (onAgain, onQuit) => {
      const onSecond = (_e: Electron.Event, argv: string[]): void => {
        if (asksToQuit(argv)) return onQuit()
        beforeUninstall ||= asksBeforeUninstall(argv)
        onAgain()
      }
      app.on('second-instance', onSecond)
      return () => app.off('second-instance', onSecond)
    },
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>)
  })
  if (startWait === 'quit') {
    app.quit()
    return
  }
  // startopts: end

  // doctor: begin (a staged restore is applied here, before any data file is opened)
  let restoreNote: string | null = null
  try {
    const applied = applyStagedRestore(dataDir)
    if (applied) {
      restoreNote = `restore: replaced ${applied.replaced.map((r) => (r.backup ? `${r.name} (old file kept as ${path.basename(r.backup)})` : `${r.name} (new)`)).join(', ')} from a backup made ${applied.backupCreatedAt} by app ${applied.backupAppVersion}`
    }
  } catch (err) {
    // Nothing was restored. The staged folder is kept under another name so the next start is normal and the files can be looked at.
    const kept = path.join(dataDir, `${STAGED_DIR}.failed-${Date.now()}`)
    fs.renameSync(path.join(dataDir, STAGED_DIR), kept)
    dialog.showErrorBox(t('main.restoreFailed.title', { app: APP_NAME }), t('main.restoreFailed.body', { error: (err as Error).message, kept }))
  }
  // doctor: end

  let migrated: { from: number; backup: string } | null = null
  // The first entry is the Windows display language; a settings file without a language follows it at each start.
  const systemLanguage = languageFromLocales([...app.getPreferredSystemLanguages(), app.getLocale()])
  const existingInstall = fs.existsSync(path.join(dataDir, DATA_FILE)) // whatsnew: an install that ran before gets the "What's new" card
  const store = openStore(dataDir, systemLanguage, (from, backup) => {
    migrated = { from, backup }
  })
  if (!store) {
    app.exit(0)
    return
  }
  setMainLanguage(store.get().settings.language ?? systemLanguage)
  // rename: begin (a data.json copied from the old folder names the old folder's own Zapret copy; point it at this folder's)
  let zapretMovedNote: string | null = null
  if (dataChoice !== null && dataChoice.kind !== 'copy-failed') {
    const oldZapret = store.get().settings.zapretDir
    const movedZapret = movedZapretDir(oldZapret, path.join(app.getPath('appData'), LEGACY_APP_ID), dataDir)
    if (movedZapret !== null) {
      store.update((d) => applySettingsPatch(d, { zapretDir: movedZapret }))
      zapretMovedNote = `data folder: the Zapret folder setting now names ${movedZapret} (was ${oldZapret}, the old folder's copy)`
    }
  }
  // rename: end

  // restore: begin (the change journal; every feature below writes to it BEFORE it changes anything)
  // VIZOR_RESTORE_FIXTURE=1 (safe mode only) starts from a made-up history so the page can be shown without changing anything.
  const restoreFixture = safeMode && process.env['VIZOR_RESTORE_FIXTURE'] === '1'
  const journalFile = path.join(dataDir, JOURNAL_FILE)
  if (restoreFixture) writeJsonFile(journalFile, fixtureJournalFile(new Date()))
  const restoreProblems: string[] = []
  let restoreLog: (line: string) => void = (line) => void restoreProblems.push(line)
  // blackbox: begin (the folder is PCBB_DIR, else %LOCALAPPDATA%\PCBlackBox; safe mode NEVER touches the real one)
  const blackboxDir = safeMode && !process.env['PCBB_DIR'] ? path.join(dataDir, 'pcbb-safe') : resolveDir()
  const blackbox = new BlackBoxService({
    settingsFile: path.join(dataDir, BLACKBOX_FILE),
    dir: blackboxDir,
    safeMode,
    onProblem: (m) => restoreLog(m),
    openFolder: (dir) => shell.openPath(dir)
  })
  let blackboxSessions: SessionsService | null = null // set below, once the history exists
  let flightGpuClockPct: number | null = null // flight: the card clock as a percent of its maximum, set by the overlay's own reading each second
  const blackboxJournalObserver = journalObserver(
    blackbox,
    (gameName) => blackboxSessions?.activeSessions().find((s) => s.gameName === gameName)?.id ?? null,
    (m) => restoreLog(m)
  )
  // blackbox: end
  let journalSeq = 0
  const journal = new ChangeJournal({
    filePath: journalFile,
    now: () => new Date(),
    newId: () => `j-${Date.now().toString(36)}-${(journalSeq++).toString(36)}`,
    context: () => restoreService.context(),
    onProblem: (line) => restoreLog(line),
    observe: blackboxJournalObserver // blackbox
  })
  const restoreService: RestoreService = new RestoreService({ journal, now: () => new Date(), safeMode, log: (line) => restoreLog(line) })
  // restore: end

  // ---- system pieces (real or safe-mode) -----------------------------------
  const gammaFile = path.join(dataDir, GAMMA_RESTORE_FILE)
  const gamma = new GammaController(safeMode ? memoryGammaDevice() : { read: readGammaRamp, write: writeGammaRamp }, {
    load: () => readJsonFile(gammaFile, gammaRestoreSchema),
    save: (d) => writeJsonFile(gammaFile, d),
    clear: () => removeFile(gammaFile)
  }, undefined, journal) // restore: the change journal

  let screenColor: ScreenColorService | null = null // screen: set below; the crash handler puts its colour matrix back
  let stayInGame: StayInGameService | null = null // stayingame: set below; the crash handler frees the mouse and puts the shortcuts back
  // Last line of defence: put the screen back even if the app crashes.
  process.on('uncaughtException', (err) => {
    const problems: string[] = []
    try {
      gamma.restore()
    } catch (restoreErr) {
      problems.push(t('main.crashed.gammaFailed', { error: (restoreErr as Error).message }))
    }
    // screen: begin
    try {
      screenColor?.crashReset()
    } catch (resetErr) {
      problems.push(t('screen.color.resetFailed', { error: (resetErr as Error).message }))
    }
    // screen: end
    problems.push(...(stayInGame?.shutdown() ?? [])) // stayingame
    dialog.showErrorBox(t('main.crashed.title', { app: APP_NAME }), [t('main.crashed.todo', { app: APP_NAME, url: releasesUrl }), err.stack ?? String(err), ...problems].join('\n\n'))
    app.exit(1)
  })

  const helperLog = new HelperLog(path.join(dataDir, HELPER_LOG_FILE), 'app')
  /** What the elevated helper writes (only it can: an admin-only folder under Program Files); the app reads it. */
  const elevatedHelperLog = helperLogFile()
  // restore: begin (what the journal could not write before the log existed, then everything after)
  restoreLog = (line) => helperLog.error(line)
  for (const line of restoreProblems.splice(0)) helperLog.error(line)
  // restore: end
  // rename: begin (what the data folder choice did at this start)
  const dataDirLine = dataChoice ? dataDirLogLine(dataChoice) : null
  if (dataDirLine && dataChoice?.kind === 'copy-failed') helperLog.error(dataDirLine)
  else if (dataDirLine) helperLog.info(dataDirLine)
  if (zapretMovedNote) helperLog.info(zapretMovedNote)
  // rename: end
  cleanEngineTemp((line) => helperLog.info(line)).catch((err: Error) => helperLog.error(`engine temp: ${err.message}`)) // before anything starts an engine
  // The packaged app keeps one Start menu shortcut with its app identity, so a taskbar pin is this app and not "Electron".
  if (app.isPackaged && !safeMode && process.platform === 'win32') {
    try {
      const programs = path.join('Microsoft', 'Windows', 'Start Menu', 'Programs', `${APP_NAME}.lnk`)
      const lnk = path.join(app.getPath('appData'), programs)
      const installed = path.join(process.env['ProgramData'] ?? 'C:\\ProgramData', programs)
      const outcome = ensureStartShortcut(shell, fs.existsSync, lnk, desiredShortcut(process.execPath, APP_MODEL_ID, APP_NAME), installed)
      if (outcome !== 'unchanged') helperLog.info(`Start menu shortcut ${outcome}: ${lnk}`)
    } catch (err) {
      helperLog.error(`Start menu shortcut: ${(err as Error).message}`)
    }
  }
  if (restoreNote) helperLog.info(restoreNote) // doctor: restore result
  if (migrated) {
    const m: { from: number; backup: string } = migrated
    helperLog.info(`data.json was upgraded from version ${m.from} to ${APP_DATA_VERSION}; the old file is kept as ${m.backup}`)
  }
  const helper = new HelperConnection({
    safeMode,
    isInstalled: isHelperTaskInstalled,
    listen: (pipe, token) => listenForHelper({ pipePath: pipe, token, log: (line) => helperLog.info(line) }),
    writeSession: (s) => writeSession(dataDir, s),
    removeSession: () => removeFile(path.join(dataDir, HELPER_SESSION_FILE)),
    runTask: runHelperTask,
    taskState: readHelperTaskState,
    logPath: elevatedHelperLog,
    log: (line) => helperLog.info(line),
    taskDataDir: async () => dataDirFromArguments(await readHelperTaskArguments()), // rename
    dataDir, // rename
    installProblem: () => installFolderProblem(process.execPath, app.isPackaged ? null : app.getAppPath())
  })
  const bypass = new BypassManager({
    request: (cmd) => helper.request(cmd),
    profiles: () => ({ profiles: store.get().bypassProfiles, zapretDir: store.get().settings.zapretDir }),
    // protected games: no start/stop of the bypass (WinDivert) while an anti-cheat game that did not ask for it runs
    blockedBy: (action) => controller.protectedBypassBlock(action)
  })
  const boostOps = safeMode
    ? createSafeModeBoostOps((line) => console.log(line))
    : createRealBoostOps({
        setPriority: async (pid, level) => {
          await helper.request({ type: 'process.setPriority', pid, level })
        },
        setPowerPlan: async (guid) => {
          await helper.request({ type: 'power.setActive', guid })
        }
      })
  const ping = new PingMonitor({ ping: (host) => pingOnce(host), scheduler: realScheduler })

  // ---- windows -------------------------------------------------------------
  const devServerUrl = !app.isPackaged ? (process.env['ELECTRON_RENDERER_URL'] ?? null) : null
  const loc: RendererLocation = { devServerUrl, rendererDir: path.join(__dirname, '../renderer') }
  const preload = path.join(__dirname, '../preload/index.js')
  const iconPath = path.join(app.getAppPath(), 'resources', 'icon.png')
  const trayIconPath = path.join(app.getAppPath(), 'resources', 'tray.png')
  const settings = store.get().settings
  // mic: begin (the page's own "start minimised"; the global option above still works)
  let micStartMinimised = false
  try {
    micStartMinimised = readJsonFile(path.join(dataDir, MIC_FILE), micFileSchema)?.app.startMinimised ?? false
  } catch (err) {
    // A broken mic.json is dealt with (kept as a copy, logged) when the service opens it below.
    console.error(`mic.json could not be read at startup: ${(err as Error).message}`)
  }
  // mic: end
  // startopts: begin (opened after the staged restore above, which may have replaced the file)
  const startOpts = new StartOptsService(path.join(dataDir, STARTOPTS_FILE))
  if (startOpts.state().loadError) helperLog.error(`start options: ${startOpts.state().loadError ?? ''}`)
  // After an update the window always opens: the person clicked "Restart to install" and waits for it to come back.
  const openMinimised = !launchedAfterUpdate(process.argv) && !beforeUninstall && (settings.startMinimized || micStartMinimised)
  const showAtStart = showWindowAtStart({ atLogin, loginWindow: startOpts.state().file.loginWindow, openMinimised, openedDuringWait: startWait === 'open' })
  // startopts: end
  let mainWindow: BrowserWindow | null = createMainWindow({ preload, loc, icon: iconPath, show: showAtStart /* startopts */, background: themeWindowBackground(settings.theme, settings.themeContrast) })
  let overlayWindow: BrowserWindow | null = null
  let overlayKeeper: OverlayKeeper | null = null // keeps the overlay window on top and on the game's display
  let quitting = false
  let cleanedUp = false
  const QUIT_LIMIT_MS = 60_000

  const send = <E extends EventChannel>(win: BrowserWindow | null, channel: E, payload: EventMap[E]): void => {
    if (win && !win.isDestroyed()) win.webContents.send(channel, payload)
  }
  const showMain = (): void => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      mainWindow = createMainWindow({ preload, loc, icon: iconPath, show: true, background: themeWindowBackground(store.get().settings.theme, store.get().settings.themeContrast) })
      hookMainWindow(mainWindow)
      return
    }
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.show()
    mainWindow.focus()
  }
  // uxfix: begin (Windows notifications are kept until clicked, so a click is never lost; each opens what it is about)
  // dnd: begin ("Quiet while I play": toasts are held while a game runs; the summary opens the bell)
  let gameRunsNow = (): boolean => false // set once the controller exists
  let weeklyTick = (): void => undefined // weekly: set once the drift service exists
  let shaderDriverTick = (): void => undefined // shaderdriver: set once its service exists
  const quietPlay = new QuietPlay({
    enabled: () => store.get().settings.quietPlay === true,
    playing: () => gameRunsNow(),
    summary: (count) => {
      const title = t('dnd.summary.title', { count })
      const body = t('dnd.summary.body')
      if (safeMode) {
        // Safe mode shows nothing outside the app window.
        console.log(`[safe mode] notification: ${title} - ${body}`)
        return
      }
      toasts.showSummary(store.get().settings.notices?.all ?? true, title, body, () => {
        showMain()
        send(mainWindow, 'notifications:open', null)
      })
    }
  })
  // dnd: end
  const toasts = new ToastKeeper({
    make: (title, body, buttons) => new Notification({ title, body, icon: iconPath, ...(buttons ? { actions: buttons.map((text) => ({ type: 'button' as const, text })) } : {}) }), // startfail: buttons
    failed: (title, error) => helperLog.error(`Notification "${title}" could not be shown: ${error}`),
    allowed: (about) => noticeAllowed(store.get().settings.notices, about), // notifprefs: the per-kind switches
    hold: (about) => quietPlay.hold(about) // dnd
  })
  const openNotice = (about: NoticeAbout, gameId?: string, sessionId?: string): void => {
    const to = noticeTarget(about, gameId)
    showMain()
    send(mainWindow, 'navigate', { page: to.page, ...(to.gameId ? { gameId: to.gameId } : {}), ...(to.anchor ? { anchor: to.anchor } : {}), ...(sessionId ? { sessionId } : {}) }) // crash: sessionId
  }
  // uxfix: end
  const hookMainWindow = (win: BrowserWindow): void => {
    win.on('close', (e) => {
      if (!quitting) {
        e.preventDefault()
        win.hide()
      }
    })
    // Windows logoff or shutdown: close the running games' sessions as an ordinary quit (the next start does the restore).
    win.on('session-end', () => controller.endSessionsForWindowsExit())
    // The overlay is raised again when the app's own window takes or gives up the focus (it may have gone behind the game).
    win.on('focus', () => overlayKeeper?.nudge('app window focus'))
    win.on('blur', () => overlayKeeper?.nudge('app window blur'))
    win.on('show', () => overlayKeeper?.nudge('app window show'))
    win.on('hide', () => overlayKeeper?.nudge('app window hide'))
    win.on('restore', () => overlayKeeper?.nudge('app window restore'))
    win.on('minimize', () => overlayKeeper?.nudge('app window minimize'))
    // pivotlook: begin (the window's snow stops while it is minimized or in the tray)
    const shown = (): void => send(win, 'pivotlook:shown', win.isVisible() && !win.isMinimized())
    win.on('show', shown)
    win.on('hide', shown)
    win.on('minimize', shown)
    win.on('restore', shown)
    win.webContents.on('did-finish-load', shown)
    // pivotlook: end
  }
  hookMainWindow(mainWindow)

  // ---- overlay -------------------------------------------------------------
  const sensors = new SensorReader(
    realSensorDeps(localCounterPath, (message) => controller.reportError(t('main.err.overlay', { error: message })), () => powerMonitor.isOnBatteryPower()) // throttle: AC/battery
  )
  let metricsTimer: NodeJS.Timeout | null = null
  let reading = false
  let overlaySensors: Awaited<ReturnType<SensorReader['read']>> | null = null // temptrend
  const pushMetrics = async (): Promise<void> => {
    if (quitting || reading || !overlayWindow) return
    reading = true
    try {
      let sensorsNow = await sensors.read()
      if (throttleFixture) sensorsNow = throttleFixtureReading(throttleTick++, sensorsNow) // throttle: safe-mode demo only
      overlaySensors = sensorsNow // temptrend: the monthly temperatures use this reading while the overlay is shown
      const first = ping.data()[0]
      const fps = controller.currentFps()
      // extras: begin (the frame-time graph and the session summary's load averages)
      const runningExes = controller.runningGames().map((g) => g.exe)
      if (framesFixture) frames.onFrames(FRAMES_FIXTURE_EXE, [{ pid: 1, swapChain: 'fixture', frametimesMs: syntheticFrames(fixtureTick++) }])
      frames.onSensors(runningExes, sensorsNow.cpuLoad.value, sensorsNow.gpuLoad.value)
      const recentFrames = frames.drainRecent(framesFixture ? [FRAMES_FIXTURE_EXE] : runningExes)
      // bottleneck: begin (one second of system readings for the Bottleneck coach; unread values stay null)
      {
        let ramFreePct: number | null = null
        let commitPct: number | null = null
        try {
          const mem = readMemoryInfo()
          ramFreePct = mem.totalBytes > 0 ? (mem.availableBytes / mem.totalBytes) * 100 : null
          commitPct = mem.commitLimitBytes > 0 ? (mem.committedBytes / mem.commitLimitBytes) * 100 : null
        } catch {
          // memory not readable this second: the sample says so with nulls, the verdict lists "ram" as missing
        }
        const m = sensorsNow
        // flight: begin (the same reading the Bottleneck coach gets; no extra read)
        {
          const clk = m.gpuClock?.value ?? null
          const clkMax = m.gpuClockMax?.value ?? null
          flightGpuClockPct = clk !== null && clkMax !== null && clkMax > 0 ? Math.min(100, (clk / clkMax) * 100) : null
        }
        // flight: end
        frames.onSystem(framesFixture ? [FRAMES_FIXTURE_EXE] : runningExes, {
          at: Date.now(), // lagwhy: the throttle view's worst stretch gets a wall time for the recap
          cpu: m.cpuLoad.value,
          maxCore: m.cpuMaxCore?.value ?? null,
          gpu: m.gpuLoad.value,
          ramFreePct,
          commitPct,
          disk: m.diskBusy?.value ?? null,
          gpuTemp: m.gpuTemp.value,
          cpuTemp: m.cpuTemp.value,
          clockMhz: m.gpuClock?.value ?? null,
          clockMaxMhz: m.gpuClockMax?.value ?? null,
          ping: first?.stats.last ?? null,
          thr: m.throttle?.reading ?? null // throttle
        }, recentFrames)
      }
      // bottleneck: end
      // extras: end
      const metrics: OverlayMetrics = {
        at: Date.now(),
        fps: fps.fps,
        fpsLow1: fps.low1,
        fpsLow01: fps.low01,
        fpsSource: fps.source,
        ping: first ? { label: first.label, ms: first.stats.last } : null,
        sensors: sensorsNow,
        ...(recentFrames.length > 0 ? { frametimesMs: recentFrames } : {}), // extras
        ...(boundBadgeOn(store.get().settings.overlay.showBoundBadge, levelAllows(effectiveLevel(store.get().settings), 'advanced')) ? { bound: boundFixture !== null ? boundFixtureLive() : controller.currentBound() } : {}), // bound
        ...(latencyBadgesOn(store.get().settings.overlay.showLatencyBadges, levelAllows(effectiveLevel(store.get().settings), 'advanced')) ? { presentMode: latbadgeFixture !== null ? dominantPresentMode([{ ms: 16, mode: latbadgeFixture }]) : controller.currentPresentMode() } : {}) // latbadge
      }
      send(overlayWindow, 'overlay:metrics', metrics)
      send(mainWindow, 'overlay:metrics', metrics) // the Overlay page shows the same numbers and reasons
      advanced.onMetrics(metrics) // boost2: the A/B measurement reads the same readings the overlay shows
      tune.onMetrics(metrics) // tune: Auto-tune's steady-state blocks read the same readings
      quickTest.onMetrics(metrics) // quick: the Quick test's parts read them too (after the compare recorder above)
      schedAb.onMetrics(metrics) // schedab: the scheduling A/B test's parts read them too
    } catch (err) {
      controller.reportError(t('main.err.overlaySensors', { error: (err as Error).message }))
    } finally {
      reading = false
    }
  }
  // temptrend: begin (one reading every 30 s while a tracked game runs. With the overlay shown its last reading is
  // used, never a second read; otherwise the overlay's reader is read, and stopped again once no game runs.
  // Safe mode reads nothing: a temp-trend.json placed in the data folder stands in.)
  const tempTrend = new TempTrendService({
    filePath: path.join(dataDir, TEMPTREND_FILE),
    read: async () => {
      let r = metricsTimer ? overlaySensors : null
      if (!metricsTimer && !reading) {
        reading = true // the overlay's read waits a second instead of running alongside
        try {
          r = await sensors.read()
        } finally {
          reading = false
        }
      }
      return { gpuLoad: r?.gpuLoad.value ?? null, gpuTemp: r?.gpuTemp.value ?? null, cpuLoad: r?.cpuLoad.value ?? null, cpuTemp: r?.cpuTemp.value ?? null }
    },
    now: () => new Date(),
    report: (message) => controller.reportError(message)
  })
  if (!safeMode) {
    let sampling = false
    setInterval(() => {
      if (quitting) return // a reading now would start the counter processes again
      if (controller.runningGames().some((g) => g.pids.length > 0)) {
        sampling = true
        void tempTrend.tick()
      } else if (sampling) {
        sampling = false
        if (!metricsTimer) sensors.stop() // the counter processes end with the game, as when the overlay is hidden
      }
    }, TEMPTREND_SAMPLE_MS).unref()
  }
  // temptrend: end
  const displayLabel = (d: Electron.Display): string => {
    const all = screen.getAllDisplays()
    const primary = screen.getPrimaryDisplay().id
    return `Display ${all.findIndex((x) => x.id === d.id) + 1}${d.id === primary ? ' (main)' : ''}, ${d.size.width}x${d.size.height} DIP at ${d.bounds.x},${d.bounds.y}`
  }
  const keeperDisplay = (d: Electron.Display): KeeperDisplay => ({ label: displayLabel(d), workArea: d.workArea })
  overlayKeeper = new OverlayKeeper({
    window: () => (overlayWindow && !overlayWindow.isDestroyed() ? overlayWindow : null),
    wanted: () => controller.isOverlayVisible(),
    scheduler: realScheduler,
    foreground: () => readForegroundWindow(),
    isGameProcess: (pid) => controller.isGameProcess(pid),
    notificationState: () => readUserNotificationState(),
    programName: (pid) => snapshotProcesses().find((p) => p.pid === pid)?.name ?? null,
    displayFor: (r) => keeperDisplay(screen.getDisplayMatching(screen.screenToDipRect(null, { x: r.left, y: r.top, width: r.right - r.left, height: r.bottom - r.top }))),
    displays: () => screen.getAllDisplays().map(keeperDisplay),
    place: (wa) => overlayBounds(store.get().settings.overlay.position, wa),
    ownPid: process.pid,
    now: () => Date.now(),
    log: (line) => controller.noteOverlay(line),
    problem: (m) => controller.reportError(m)
  })
  screen.on('display-metrics-changed', () => overlayKeeper?.nudge('display change'))
  screen.on('display-added', () => overlayKeeper?.nudge('display added'))
  screen.on('display-removed', () => overlayKeeper?.nudge('display removed'))
  const setOverlayVisible = (visible: boolean): void => {
    const o = store.get().settings.overlay
    if (visible) {
      if (!overlayWindow || overlayWindow.isDestroyed()) {
        const placedOn = overlayKeeper?.workArea() ?? null
        overlayWindow = createOverlayWindow({ preload, loc, position: o.position, opacity: o.opacity, ...(placedOn ? { workArea: placedOn } : {}) })
        const w = overlayWindow
        w.webContents.once('did-finish-load', () => {
          send(w, 'i18n:language', mainLanguage())
          send(w, 'overlay:settings', store.get().settings.overlay)
          send(w, 'overlay:look', overlayLookOf(store.get().settings)) // ovtheme
          send(w, 'overlay:obs', obs?.overlayPayload() ?? null) // obs
        })
      }
      overlayWindow.showInactive()
      overlayKeeper?.start()
      overlayKeeper?.nudge('overlay shown')
      if (!metricsTimer) {
        metricsTimer = setInterval(() => void pushMetrics(), 1000)
        ping.subscribe() // light: the overlay's Ping row has its own watch (it no longer rides on a shown Dashboard)
      }
      void pushMetrics()
    } else {
      if (metricsTimer) {
        clearInterval(metricsTimer)
        ping.unsubscribe() // light
      }
      metricsTimer = null
      sensors.stop() // ends the typeperf processes; they start again when the overlay is shown
      overlayKeeper?.stop()
      overlayWindow?.hide()
    }
  }

  // ---- crosshair -----------------------------------------------------------
  // A separate transparent, click-through, non-focusable window (not the stats overlay). It is
  // only a window on the desktop: nothing is injected into a game, and it ends with the process.
  let crosshairWindow: BrowserWindow | null = null
  let crosshairSpec: CrosshairSpec | null = null
  const setCrosshairBounds = (win: BrowserWindow, bounds: Rect): void => {
    win.setBounds(bounds)
    // Moving to a display with another scale factor can resize a window once; applying it again settles it.
    const got = win.getBounds()
    if (got.x !== bounds.x || got.y !== bounds.y || got.width !== bounds.width || got.height !== bounds.height) win.setBounds(bounds)
  }
  const crosshairDriver: CrosshairDriver = {
    show(spec, bounds) {
      crosshairSpec = spec
      if (!crosshairWindow || crosshairWindow.isDestroyed()) {
        const win = createCrosshairWindow({ preload, loc, bounds })
        crosshairWindow = win
        win.webContents.on('did-finish-load', () => send(win, 'crosshair:spec', { spec: crosshairSpec }))
        win.on('closed', () => {
          if (crosshairWindow === win) {
            crosshairWindow = null
            crosshairService.windowLost()
          }
        })
      } else {
        setCrosshairBounds(crosshairWindow, bounds)
        send(crosshairWindow, 'crosshair:spec', { spec })
      }
      if (!crosshairWindow.isVisible()) crosshairWindow.showInactive()
    },
    hide() {
      crosshairWindow?.hide()
    },
    destroy() {
      const win = crosshairWindow
      crosshairWindow = null
      if (win && !win.isDestroyed()) win.destroy()
    }
  }
  let lastForegroundProblem: string | null = null
  const displayProvider: DisplayProvider = {
    list: (): DisplayInfo[] => {
      const primary = screen.getPrimaryDisplay().id
      return screen.getAllDisplays().map((d, i) => ({
        id: d.id,
        label: t(d.id === primary ? 'main.display.labelMain' : 'main.display.label', { n: i + 1, width: Math.round(d.size.width * d.scaleFactor), height: Math.round(d.size.height * d.scaleFactor), scale: fmt().percent(Math.round(d.scaleFactor * 100)) }),
        primary: d.id === primary,
        bounds: d.bounds,
        scaleFactor: d.scaleFactor
      }))
    },
    gameWindowDip: (pids): Rect | null => {
      try {
        const fg = readForegroundWindow()
        lastForegroundProblem = null
        if (!fg || fg.pid === process.pid) return null
        if (pids.length > 0 && !pids.includes(fg.pid)) return null
        const r = fg.rect
        if (r.right <= r.left || r.bottom <= r.top) return null
        return screen.screenToDipRect(null, { x: r.left, y: r.top, width: r.right - r.left, height: r.bottom - r.top })
      } catch (err) {
        // Reading the window in front is optional (the main display is used without it), but the reason is not hidden.
        const text = t('main.err.foreground', { error: (err as Error).message })
        if (lastForegroundProblem !== text) {
          lastForegroundProblem = text
          controller.reportError(text)
        }
        return null
      }
    }
  }
  const crosshairService: CrosshairService = new CrosshairService({
    data: () => store.get(),
    driver: crosshairDriver,
    displays: displayProvider,
    scheduler: realScheduler,
    reportError: (m) => controller.reportError(m),
    changed: () => {
      controller.notifyChanged()
      syncAdsHide() // adshide
    },
    runningPids: () => controller.runningGames().flatMap((g) => g.pids)
  })
  // adshide: begin (hide the crosshair while a mouse button is held; read-only polling, safe mode reads nothing)
  const adsHide = new AdsHideWatcher({
    source: safeMode ? new FakeAdsButtonSource() : { isDown: (b) => isKeyDown(ADS_VK[b]) },
    scheduler: realScheduler,
    now: () => performance.now(),
    setHidden: (hidden) => {
      if (crosshairWindow && !crosshairWindow.isDestroyed()) crosshairWindow.setOpacity(hidden ? 0 : 1)
    },
    reportError: (m) => controller.reportError(m)
  })
  const syncAdsHide = (): void => adsHide.sync(store.get().settings.crosshair.adsHide, crosshairService.status().visible)
  // adshide: end

  // sessions: begin (play-session history: own file sessions.json; nothing leaves this PC)
  let lagRecorder: LagRecorder | null = null // lag: set below, once the controller exists
  let vramWatcher: VramWatcher | null = null // vram: set below, once the controller exists
  let clipsWatcher: ClipsWatcher | null = null // clips: set below, once the controller exists
  let padDropWatcher: PadDropWatcher | null = null // paddrop: set below, once the controller exists
  let sessionSeq = 0
  let knownGpuDriver: string | null = null // regress: set by the Black Box start-up read below; the session context reuses it
  // warmup: set once the shader driver service exists (below); a game start before that is reported, never guessed
  let shaderWarmupStart = (gameId: string, gameName: string): boolean => {
    throw new Error(`shader warm-up: not set up yet (${gameName}, ${gameId})`)
  }
  // regress / startfail: the running game's program path (null in safe mode, or when Windows does not tell)
  const runningExePath = async (gameId: string): Promise<string | null> => {
    if (safeMode) return null
    const pids = controller.runningGames().find((g) => g.gameId === gameId)?.pids ?? []
    if (pids.length === 0) return null
    for (const p of (await getProcessPaths(pids)).values()) if (p) return p
    return null
  }
  // startfail: Microsoft's download page for a package; Vizor never downloads or runs the installer itself
  const openRuntimePages = (runtimes: readonly Runtime[], bits: Bits): void => {
    for (const url of new Set(runtimes.map((r) => runtimeUrl(r, bits)))) {
      shell.openExternal(url).catch((err: unknown) => controller.reportError(t('sessions.startfail.openFailed', { detail: err instanceof Error ? err.message : String(err) })))
    }
  }
  // gameupdate: one toast for the first crash or slow session after a game update (same kind, switch and hold as the crash toast)
  const showGameUpdate = (rec: SessionRecord, kind: 'crash' | 'slow'): void => {
    const title = t(kind === 'crash' ? 'sessions.gameupdate.notice.crashTitle' : 'sessions.gameupdate.notice.slowTitle', { game: rec.gameName })
    const body = t('sessions.gameupdate.notice.body')
    recordNotice('problem', title, body)
    if (safeMode) {
      // Safe mode shows nothing outside the app window.
      console.log(`[safe mode] notification: ${title} - ${body}`)
      return
    }
    toasts.show('crash', title, body, () => openNotice('crash', undefined, rec.id))
  }
  const sessionsService = new SessionsService({
    filePath: path.join(dataDir, SESSIONS_FILE),
    safeMode,
    now: () => Date.now(),
    newId: () => `s-${Date.now().toString(36)}-${(sessionSeq++).toString(36)}`,
    emit: (snapshot) => send(mainWindow, 'sessions:snapshot', snapshot),
    incidentsFor: (gameId) => lagRecorder?.incidentsFor(gameId) ?? [], // lag: the lag events of this run
    vramFor: (gameId) => vramWatcher?.noteFor(gameId) ?? null, // vram: whether graphics memory was full in this run
    leakFor: (gameId) => vramWatcher?.leakFor(gameId) ?? null, // leak: whether the game's memory climbed steadily in this run
    clipsFor: (gameId) => clipsWatcher?.noteFor(gameId) ?? null, // clips: whether Discord Clips ran busy in this run
    padDropsFor: (gameId) => padDropWatcher?.noteFor(gameId) ?? null, // paddrop: the controllers that dropped out and came back in this run
    // regress: begin (one read of the PC's facts when a game starts; a failed field is reported, then left out)
    reportProblem: (m) => controller.reportError(m),
    exePathAtStart: (game) => runningExePath(game.id), // startfail
    readContext: (game) =>
      readSessionContext(
        {
          osBuild: () => os.release(),
          gpuDriver: () => knownGpuDriver,
          refreshHz: () => display.state().current.refreshHz,
          // Safe mode never reads this PC's power plans or processes.
          powerPlan: async () => (safeMode ? null : ((await listPowerPlans()).find((p) => p.active)?.name ?? null)),
          exePath: () => runningExePath(game.id),
          statFile: (p) => fs.statSync(p)
        },
        (m) => controller.reportError(m)
      ),
    // regress: end
    // crash: begin (Windows' crash record of a game that exited; safe mode never reads the event log, VIZOR_CRASH_FIXTURE=<module> stands in)
    findCrash: crashFinder(safeMode, process.env['VIZOR_CRASH_FIXTURE'], () => Date.now()),
    onCrash: (rec, firstSinceDriver) => {
      if (!rec.crash) return
      // gameupdate: a crash right after a game update gets that toast instead; a new graphics driver's toast wins over it
      const update = firstSinceDriver ? null : gameUpdateNote(sessionsService.snapshot().sessions, rec)
      if (update?.notify) {
        showGameUpdate(rec, 'crash')
        return
      }
      const cause = crashCause(rec.crash.module, rec.exe)
      const title = t('sessions.crash.notice.title', { game: rec.gameName })
      const failed = cause.kind === 'other' ? t('sessions.crash.notice.bodyModule', { module: rec.crash.module }) : t('sessions.crash.notice.body', { module: rec.crash.module, cause: causeText(t, cause) })
      const withDriver = firstSinceDriver ? `${failed} ${t('sessions.crash.notice.firstSince', { version: shownDriverVersion(firstSinceDriver) })}` : failed
      // verify: a repeat in its own files; the click opens the session, where the button is
      const body = suggestVerify(sessionsService.snapshot().sessions, rec, Date.now()) ? `${withDriver} ${t('sessions.verify.notice')}` : withDriver
      recordNotice('problem', title, body)
      if (safeMode) {
        // Safe mode shows nothing outside the app window.
        console.log(`[safe mode] notification: ${title} - ${body}`)
        return
      }
      toasts.show('crash', title, body, () => openNotice('crash', undefined, rec.id))
    },
    // crash: end
    onNoCrash: (rec) => {
      const update = gameUpdateNote(sessionsService.snapshot().sessions, rec) // gameupdate
      if (update?.kind === 'slow' && update.notify) showGameUpdate(rec, 'slow')
    },
    // startfail: begin (a game that closed right after starting: the DLLs it needs that are missing; VIZOR_STARTFAIL_FIXTURE stands in, safe mode only)
    findStartFail: startFailFinder(safeMode, process.env['VIZOR_STARTFAIL_FIXTURE'], (line) => helperLog.info(line)),
    onStartFail: (rec) => {
      const sf = rec.startFail
      if (!sf) return
      const runtimes = runtimesOf(sf)
      const unknown = unknownDlls(sf)
      const title = t('sessions.startfail.notice.title', { game: rec.gameName })
      const known = runtimes.length > 0 ? t('sessions.startfail.notice.body', { what: missingText(t, sf) }) : t('sessions.startfail.notice.bodyUnknown', { files: unknown.join(', ') })
      const body = runtimes.length > 0 && unknown.length > 0 ? `${known} ${t('sessions.startfail.unknown', { files: unknown.join(', ') })}` : known
      recordNotice('problem', title, body)
      if (safeMode) {
        // Safe mode shows nothing outside the app window.
        console.log(`[safe mode] notification: ${title} - ${body}`)
        return
      }
      const buttons = runtimes.length > 0 ? [{ text: t('sessions.startfail.notice.install'), run: () => openRuntimePages(runtimes, sf.bits) }, { text: t('sessions.startfail.notice.notNow'), run: () => undefined }] : []
      toasts.show('start-fail', title, body, () => openNotice('start-fail', undefined, rec.id), buttons)
    },
    // startfail: end
    warmupStart: (game) => shaderWarmupStart(game.id, game.name), // warmup
    chooseExportPath: async (defaultName) => {
      // Safe mode shows no dialog; a probe may name the file with VIZOR_SESSIONS_EXPORT_FILE.
      if (safeMode) {
        const forced = process.env['VIZOR_SESSIONS_EXPORT_FILE']
        if (forced) return forced
        throw new Error(t('main.safe.fileDialogs'))
      }
      const options = { title: t('main.pick.exportSessions'), defaultPath: defaultName, filters: [{ name: t('main.pick.csvFile'), extensions: ['csv'] }] }
      const r = mainWindow && !mainWindow.isDestroyed() ? await dialog.showSaveDialog(mainWindow, options) : await dialog.showSaveDialog(options)
      return r.canceled || !r.filePath ? null : r.filePath
    }
  })
  // sessions: end
  blackboxSessions = sessionsService // blackbox
  // blackbox: begin (OS build, GPU driver and app version are compared once with the last start; one read, no timer)
  let diaryGpuDriver: string | null = null // diary: the driver read once at start (the Black Box read), reused as a session's start fact
  // shaderdriver: the one read is shared with the shader cache note (src/main/shaderdriver), which does not need the Black Box on
  const gpuDriverRead = (async (): Promise<string | null> => {
    if (safeMode) return null
    try {
      const { stdout } = await runFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '(Get-CimInstance Win32_VideoController | Select-Object -First 1).DriverVersion'], 8000)
      return stdout.trim() === '' ? null : stdout.trim().slice(0, 40)
    } catch (err) {
      restoreLog(`PC Black Box: the GPU driver version could not be read: ${(err as Error).message}`)
      return null
    }
  })()
  void (async () => {
    const gpuDriver = await gpuDriverRead
    knownGpuDriver = gpuDriver // regress
    diaryGpuDriver = gpuDriver // diary
    blackbox.startup({ osBuild: os.release(), gpuDriver, appVersion: app.getVersion() })
  })()
  // blackbox: end

  // extras: begin (notification centre, frame summary, per-game refresh rate, startup manager; each has its own file)
  let noticeSeq = 0
  const notifications = new NotificationsService({
    filePath: path.join(dataDir, NOTIFICATIONS_FILE),
    now: () => Date.now(),
    newId: () => `n-${Date.now().toString(36)}-${(noticeSeq++).toString(36)}`,
    emit: (snapshot) => send(mainWindow, 'notifications:snapshot', snapshot),
    onAdded: (n) => blackbox.emit(noticeEvent(n.id, n.kind, n.title)) // blackbox
  })
  const recordNotice = (kind: NoticeKind, title: string, body: string): void => {
    const problem = notifications.add(kind, title, body)
    // Logged, not reported again: a report would itself become a notice.
    if (problem) helperLog.error(`Notification centre: ${problem}`)
  }
  // rename: begin (the data folder copy is told once in the notification centre; the Doctor row stays)
  if (dataChoice?.kind === 'copied') {
    recordNotice('info', t('datamove.notice.copiedTitle'), t('datamove.notice.copiedBody', { legacy: dataChoice.legacyDir, dir: dataChoice.dir }))
  } else if (dataChoice?.kind === 'copy-failed') {
    recordNotice('problem', t('datamove.notice.failedTitle'), t('datamove.notice.failedBody', { legacy: dataChoice.dir, dir: dataChoice.target, error: dataChoice.error }))
  }
  // rename: end
  const frames = new FrameCollector(os.cpus().length) // bottleneck: logical processors
  // VIZOR_FRAMES_FIXTURE=1 (safe mode only): synthetic frames so the Overlay page's graph can be shown without a game.
  const framesFixture = safeMode && process.env['VIZOR_FRAMES_FIXTURE'] === '1'
  // latbadge: VIZOR_LATBADGE_FIXTURE=<PresentMode value> (safe mode only): a fixed present mode so the badge can be shown without a game.
  const latbadgeFixture = safeMode ? (process.env['VIZOR_LATBADGE_FIXTURE'] ?? null) : null
  // bound: begin (VIZOR_BOUND_FIXTURE=1, safe mode only: made-up frames with GPU/CPU busy times for the CPU-/GPU-limited badge)
  const boundFixture = safeMode && process.env['VIZOR_BOUND_FIXTURE'] === '1' ? new BoundTracker() : null
  let boundTick = 0
  const boundFixtureLive = (): ReturnType<BoundTracker['live']> => {
    if (boundFixture === null) throw new Error('bound: the fixture is off')
    const fake = syntheticBoundFrames(boundTick++)
    const now = Date.now()
    boundFixture.add([{ pid: 1, swapChain: 'fixture', frametimesMs: fake.map((f) => f.ms), gpuBusyMs: fake.map((f) => f.gpuBusyMs), cpuBusyMs: fake.map((f) => f.cpuBusyMs ?? null) }], now)
    return boundFixture.live(1, now)
  }
  const boundRuns = new BoundCollector() // the recap's CPU/GPU states and stutter counts per game run
  // bound: end
  let fixtureTick = 0
  // throttle: begin (VIZOR_THROTTLE_FIXTURE=1, safe mode only: made-up throttle readings for screenshots)
  const throttleFixture = safeMode && process.env['VIZOR_THROTTLE_FIXTURE'] === '1'
  let throttleTick = 0
  // throttle: end
  // Safe mode never asks Windows to change the display: the mode lives in memory.
  const display = new DisplayService({
    filePath: path.join(dataDir, DISPLAY_FILE),
    safeMode,
    backend: safeMode ? new MemoryDisplayBackend() : createRealDisplayBackend(),
    recorder: journal, // restore
    log: (line) => helperLog.info(line)
  })
  let startupSeq = 0
  const startup = new StartupService({
    filePath: path.join(dataDir, STARTUP_FILE),
    safeMode,
    // Safe mode lists a made-up set and keeps every change in memory; it does not read or write this PC's registry.
    registry: safeMode
      ? sampleStartupRegistry()
      : createRealStartupRegistry({
          env: process.env,
          readShortcut: (lnk) => {
            try {
              return shell.readShortcutLink(lnk).target || null
            } catch (err) {
              helperLog.info(`startup: could not read the shortcut ${lnk}: ${(err as Error).message}`)
              return null
            }
          }
        }),
    now: () => new Date(),
    newId: () => `c-${Date.now().toString(36)}-${(startupSeq++).toString(36)}`,
    self: { names: [APP_NAME, 'Game Control Center', 'GameControlCenter', 'game-control-center'], exePath: process.execPath },
    recorder: journal, // restore
    log: (line) => helperLog.info(line)
  })
  // extras: end
  // boost2: begin (advanced boost: its own files boost2.json, boost2-session.json and boost-compare.json)
  const advancedOps = safeMode
    ? createSafeModeAdvancedOps((line) => console.log(line))
    : createRealAdvancedOps({
        setThrottle: async (pid, controlMask, stateMask) => {
          await helper.request({ type: 'process.setThrottling', pid, controlMask, stateMask })
        },
        setCpuSets: async (pid, ids) => {
          await helper.request({ type: 'process.setCpuSets', pid, ids })
        },
        setPowerSetting: async (scheme, setting, value) => {
          await helper.request({ type: 'power.setSetting', scheme, setting, value })
        },
        setPriority: async (pid, level) => {
          await helper.request({ type: 'process.setPriority', pid, level })
        }
      })
  const advanced = new AdvancedBoostService({
    dataDir,
    ops: advancedOps,
    reader: createRealReader(() => libraryHvciNeeds()), // hvci (acgate is created just below; this runs only when the page reads)
    games: () => store.get().games,
    ownPids: new Set([process.pid]),
    runningPids: (gameId) => controller.runningGames().find((g) => g.gameId === gameId)?.pids ?? [],
    gameChildren: (gameId) => controller.gameChildren(gameId),
    helperConnected: () => helper.isConnected(),
    changed: () => controller.notifyChanged(),
    recorder: journal, // restore
    globalAuto: (gameId) => globalAutoFor(store.get().settings, gameId) // boostui
  })
  // boost2: end

  // acgate: begin (the bundled anti-cheat table and the gate; the table must load or the app says so at start)
  const acgate = new AcGateService({
    table: loadAcTable(path.join(app.getAppPath(), 'resources')),
    // `library` is created further down; the gate only asks for presets when a game starts or a page opens.
    presets: () => library.snapshot().presets,
    // uxfix: VIZOR_ACGATE_FIXTURE=blocklist-off (safe mode only): a clean PC whose block list is off, for screenshots
    readFacts: () =>
      safeMode && process.env['VIZOR_ACGATE_FIXTURE'] === 'blocklist-off'
        ? Promise.resolve({ drivers: [], processes: [], testSigning: 'off', testSigningWhy: null, secureBoot: 'on', secureBootWhy: null, blocklist: 'off', blocklistWhy: null })
        : readDriverFacts()
  })
  // acgate: end
  // hvci: begin (the library games whose anti-cheat needs Memory integrity on; the advice never suggests turning it off for them)
  const libraryHvciNeeds = (): HvciNeed[] => hvciNeeds(acgate.table, store.get().games.map((g) => ({ name: g.name, productId: acgate.profileForGame(g).productId })))
  // hvci: end
  // tune: begin (Auto-tune: its own file autotune.json; every change still goes through the advanced boost above)
  const tune = new AutoTuneService({
    dataDir,
    advanced,
    games: () => store.get().games,
    runningPids: (gameId) => controller.runningGames().find((g) => g.gameId === gameId)?.pids ?? [],
    helperConnected: () => helper.isConnected(),
    overlayOn: () => overlayWindow !== null && !overlayWindow.isDestroyed(),
    changed: () => controller.notifyChanged(),
    reportError: (m) => controller.reportError(m)
  })
  // tune: end
  // quick: begin (Quick test: switches the boost through the advanced boost above; no file of its own)
  const quickTest = new QuickTestService({
    advanced,
    games: () => store.get().games,
    runningPids: (gameId) => controller.runningGames().find((g) => g.gameId === gameId)?.pids ?? [],
    trialRunning: (gameId) => tune.trialRunning(gameId),
    changed: () => controller.notifyChanged(),
    reportError: (m) => controller.reportError(m),
    every: (ms, fn) => {
      const timer = setInterval(fn, ms)
      return () => clearInterval(timer)
    }
  })
  // quick: end
  // schedab: begin (foreground scheduling presets: one registry value through the admin helper, journal first; safe mode: in memory. The A/B test switches it through the same service)
  const sched = new SchedService({
    backend: safeMode ? new MemorySchedBackend() : realSchedBackend((value) => helper.request({ type: 'sched.set', value }, 60_000)),
    recorder: journal,
    journalEntries: () => journal.entries(),
    safeMode,
    log: (line) => helperLog.info(line),
    changed: () => controller.notifyChanged()
  })
  const schedAb = new SchedAbService({
    sched,
    games: () => store.get().games,
    runningPids: (gameId) => controller.runningGames().find((g) => g.gameId === gameId)?.pids ?? [],
    otherTest: (gameId) => (quickTest.snapshot(gameId).progress ? t('schedab.ab.why.quick') : tune.trialRunning(gameId) ? t('schedab.ab.why.trial') : advanced.compareActive() ? t('schedab.ab.why.compare') : null),
    changed: () => controller.notifyChanged(),
    reportError: (m) => controller.reportError(m),
    every: (ms, fn) => {
      const timer = setInterval(fn, ms)
      return () => clearInterval(timer)
    }
  })
  sched.setGuard(() => schedAb.guardReason())
  // schedab: end
  // dpcdoc: begin (stutter driver finder / crackle doctor: a short kernel trace through the admin helper; safe mode: sample data, nothing recorded)
  const dpcDoc = new DpcDocService({
    recorder: safeMode
      ? new FakeDpcRecorder()
      : helperRecorder({
          start: (seconds) => helper.request({ type: 'dpcdoc.start', seconds }, 120_000),
          stop: () => helper.request({ type: 'dpcdoc.stop' }, 360_000),
          cancel: () => helper.request({ type: 'dpcdoc.cancel' }, 90_000)
        }),
    safeMode,
    log: (line) => helperLog.info(line),
    changed: () => controller.notifyChanged(),
    words: {
      busy: t('dpcdoc.err.busy'),
      startFailed: (error) => t('dpcdoc.err.start', { error }),
      readFailed: (error) => t('dpcdoc.err.read', { error })
    }
  })
  // dpcdoc: end

  // diary: begin (Play Diary: own file diary.json; one cheap read per session start; nothing leaves this PC)
  const diaryRedactor = createRedactor({ userName: os.userInfo().username, homeDir: os.homedir(), computerName: os.hostname() })
  const diary = new DiaryService({
    filePath: path.join(dataDir, DIARY_FILE),
    now: () => Date.now(),
    sessions: () => sessionsService.snapshot().sessions,
    activeIds: () => sessionsService.activeSessions().map((s) => s.id),
    redact: diaryRedactor,
    chooseExportPath: async (defaultName) => {
      // Safe mode shows no dialog; a probe may name the file with VIZOR_DIARY_EXPORT_FILE.
      if (safeMode) {
        const forced = process.env['VIZOR_DIARY_EXPORT_FILE']
        if (forced) return forced
        throw new Error(t('main.safe.fileDialogs'))
      }
      const options = { title: t('main.pick.saveDiary'), defaultPath: defaultName, filters: [{ name: t('main.pick.markdownFile'), extensions: ['md'] }] }
      const r = mainWindow && !mainWindow.isDestroyed() ? await dialog.showSaveDialog(mainWindow, options) : await dialog.showSaveDialog(options)
      return r.canceled || !r.filePath ? null : r.filePath
    }
  })
  /** The facts of a session start: the display mode and boost config are in memory; the power plan is one small powercfg call. Each is null when it cannot be read. */
  const readDiaryFacts = async (gameId: string): Promise<DiaryFacts> => {
    let refreshHz: number | null = null
    const hz = display.state().current.refreshHz
    if (hz > 0) refreshHz = Math.round(hz)
    let powerPlan: string | null = null
    if (!safeMode) {
      try {
        const { stdout } = await runFile('powercfg.exe', ['/getactivescheme'])
        powerPlan = parseActiveScheme(stdout)?.name.slice(0, 60) ?? null
      } catch (err) {
        restoreLog(`Play Diary: the power plan could not be read: ${(err as Error).message}`)
      }
    }
    let boostPreset: string | null = null
    let tweaks: string[] = []
    if (store.get().games.some((g) => g.id === gameId)) {
      const cfg = advanced.config(gameId)
      const matched = matchingPreset(cfg.tweaks)
      boostPreset = matched ? (PRESETS.find((p) => p.id === matched)?.title ?? null) : null
      tweaks = cfg.tweaks.map((id) => (TWEAKS.find((t) => t.id === id)?.title ?? id).slice(0, 80)).slice(0, 40)
    }
    return { driver: diaryGpuDriver, refreshHz, powerPlan, boostPreset, tweaks }
  }
  const sessionHooks = sessionHooksWithBlackBox(sessionsService, blackbox, (m) => restoreLog(m))
  const diarySessionHooks: typeof sessionHooks = {
    ...sessionHooks,
    gameStarted(game, applied) {
      sessionHooks.gameStarted(game, applied)
      // Errors are logged in the app log, not shown as a game problem: the diary is an extra.
      void (async () => {
        const s = sessionsService.activeSessions().find((a) => a.gameId === game.id)
        if (!s) return
        if (diary.snapshot().entries.some((e) => e.sessionId === s.id && e.facts !== null)) return
        const started = sessionsService.snapshot().active.find((a) => a.id === s.id)
        if (!started) return
        diary.recordFacts({ sessionId: s.id, gameId: s.gameId, gameName: s.gameName, startedAt: started.startedAt }, await readDiaryFacts(game.id))
      })().catch((err: unknown) => restoreLog(`Play Diary: could not record the start facts: ${(err as Error).message}`))
    }
  }
  // diary: end
  // whatsnew: begin (updates from the GitHub releases and the "What's new" card; never in safe mode)
  const updates = new UpdatesService({
    filePath: path.join(dataDir, UPDATES_FILE),
    currentVersion: app.getVersion(),
    safeMode,
    isPackaged: app.isPackaged,
    existingInstall,
    gameRunning: () => controller.runningGames().length > 0,
    createUpdater: () => createElectronUpdaterPort({ info: (line) => helperLog.info(line), error: (line) => helperLog.error(line) }),
    now: () => new Date(),
    emit: (s) => send(mainWindow, 'updates:state', s),
    notInstalled: (version) => recordNotice('problem', t('updates.notInstalled.title', { version }), t('updates.notInstalled.text')),
    log: { info: (line) => helperLog.info(line), error: (line) => helperLog.error(line) },
    quit: () => app.quit(),
    // signing: begin (Debug: is this build signed, does the updater verify the publisher; read-only)
    readSigning: () =>
      readUpdateSigning({
        exePath: process.execPath,
        appUpdateYml: path.join(process.resourcesPath, 'app-update.yml'),
        readSignature: (file) => readAuthenticodeSignature(file),
        readFile: readTextFile
      }),
    // signing: end
  })
  app.on('quit', () => updates.onQuit())
  // whatsnew: end
  // obs: begin (OBS through obs-websocket: connection, clip key, per-game start/stop; safe mode talks to a fake OBS)
  let obs: ObsService | null = null // the other features' key checks read it
  // Safe mode only: VIZOR_OBS_FAKE=recording makes the fake OBS record (with a few dropped frames) for screenshots.
  const obsFake = safeMode ? new FakeObs(process.env['VIZOR_OBS_FAKE'] === 'recording' ? { encodeLag: 0.02 } : {}) : null
  if (obsFake && process.env['VIZOR_OBS_FAKE'] === 'recording') obsFake.recording = true
  const obsTracker = new ObsSessionTracker() // cs2clips
  const obsService = new ObsService({
    filePath: path.join(dataDir, OBS_FILE),
    safeMode,
    fake: obsFake !== null,
    secrets: safeMode ? memorySecretStore() : dpapiSecretStore(path.join(dataDir, OBS_SECRET_FILE), safeStorage),
    factory: obsFake ? fakeSocketFactory(obsFake) : webSocketFactory,
    isObsRunning: async () => (obsFake ? obsFake.running : (await listProcesses()).some((p) => p.name.toLowerCase() === 'obs64.exe' || p.name.toLowerCase() === 'obs32.exe')),
    registrar: {
      register: (accelerator, callback) => shortcuts.register(accelerator, callback), // hotkeys: recorded
      unregister: (accelerator) => shortcuts.unregister(accelerator)
    },
    hotkeysOff: safeMode ? t('main.safe.hotkeys') : null,
    others: () => [
      { name: t('main.hotkeyName.overlay'), accelerator: store.get().settings.overlay.hotkey },
      { name: t('main.hotkeyName.gamma'), accelerator: store.get().settings.gamma.hotkey },
      { name: t('main.hotkeyName.crosshair'), accelerator: store.get().settings.crosshair.hotkey },
      ...collectBindings(soundsRuntime.service.snapshot().file).map((b) => ({ name: ownerLabel(soundsRuntime.service.snapshot().file, b.owner, t), accelerator: b.accelerator })),
      ...(quick?.ownHotkeysNamed() ?? []),
      ...(voice?.ownHotkeysNamed() ?? []),
      ...(screenColor?.ownHotkeysNamed() ?? []),
      ...(voiceFx?.ownHotkeysNamed() ?? []),
      ...(sbOverlay?.ownHotkeysNamed() ?? []),
      ...(quickPanel?.ownHotkeysNamed() ?? []) // quickpanel
    ],
    tracker: obsTracker, // cs2clips: named, so the CS2 clips learn each clip's file
    push: (s) => send(mainWindow, 'obs:state', s),
    overlay: (o) => send(overlayWindow, 'overlay:obs', o),
    reportError: (message) => controller.reportError(message),
    log: (line) => helperLog.info(line)
  })
  obs = obsService
  app.once('will-quit', () => obsService.shutdown())
  // obs: end
  // cs2clips: begin (CS2 kill clips through Valve's Game State Integration; saves OBS's replay buffer. Safe mode: the cfg file in memory, no port, a fake feed)
  const cs2Clips = new Cs2ClipsService({
    filePath: path.join(dataDir, CS2CLIPS_FILE),
    safeMode,
    cfgFs: safeMode ? memoryCfgFs() : realCfgFs,
    findCfgDir: async () => {
      if (!safeMode) return findCs2CfgDir({ fs: realDetectFs, env: process.env, steamPathFromRegistry: await readSteamPathFromRegistry() })
      const fixture = process.env['VIZOR_LIBRARY_FIXTURE']
      return fixture ? findCs2CfgDir(fixtureDetectContext(fixture)) : path.win32.join('C:/', 'Program Files (x86)', 'Steam', 'steamapps', 'common', 'Counter-Strike Global Offensive', 'game', 'csgo', 'cfg')
    },
    listener: (token, frame, refused) => (safeMode ? { listen: (port) => Promise.resolve(port), close: () => undefined } : new GsiListener({ token, frame, refused })),
    obs: {
      saveClip: () => obsService.saveClip(),
      status: () => {
        const s = obsService.state()
        return { connected: s.conn === 'connected', replayBuffer: s.replayBuffer }
      }
    },
    onObsClip: (fn) => obsTracker.onClip(fn),
    push: (s) => send(mainWindow, 'cs2clips:state', s),
    notify: (title, body) => {
      recordNotice('info', title, body)
      if (safeMode) {
        // Safe mode shows nothing outside the app window.
        console.log(`[safe mode] notification: ${title} - ${body}`)
        return
      }
      toasts.show('kill-clip', title, body, () => openNotice('kill-clip'))
    },
    reportError: (message) => controller.reportError(message),
    log: (line) => helperLog.info(line)
  })
  cs2Clips.start().catch((err: unknown) => {
    helperLog.error(`cs2clips: start failed: ${(err as Error).message}`)
    controller.reportError((err as Error).message)
  })
  app.once('will-quit', () => cs2Clips.shutdown())
  // cs2clips: end
  // recap: begin (game recap after each game: own file recap.json; reads the session history and the ping monitor, measures nothing itself)
  let driftFixedAt: (() => readonly string[]) | null = null // weekly: set once the drift service exists
  const recapService = new RecapService({
    fixedAt: () => {
      if (!driftFixedAt) throw new Error('weekly recap: the drift service is not set up yet')
      return driftFixedAt()
    },
    obs: obsService, // obs: clips and skipped frames per session
    bound: boundRuns, // bound: what limited the FPS, stutter score
    filePath: path.join(dataDir, RECAP_FILE),
    now: () => Date.now(),
    history: () => sessionsService.snapshot().sessions,
    emit: (snapshot) => send(mainWindow, 'recap:snapshot', snapshot),
    log: (line) => helperLog.error(line), // recapsafe
    notify: (title, body, about) => {
      recordNotice('info', title, body)
      if (safeMode) {
        // Safe mode shows nothing outside the app window.
        console.log(`[safe mode] notification: ${title} - ${body}`)
        return
      }
      toasts.show(about, title, body, () => openNotice(about)) // uxfix; notifprefs: kind; weekly: recap or weekly
    },
    // lagwhy: begin (what was recording, and the Black Box tab reading the incident's own neighbourhood view uses)
    slowdowns: () => {
      const blackBoxOn = blackbox.snapshot().settings.enabled
      return {
        lagDetective: sessionsService.snapshot().lag.enabled,
        blackBox: blackBoxOn,
        tabCause: (inc) => (blackBoxOn ? tabCulpritFor(i18nFor(mainLanguage()), eventsAround(blackbox.dir, inc.at, NEIGHBOURHOOD_SECONDS * 1000, { kinds: ['perf.tabcost'], limit: 10 }), inc) : null)
      }
    }
    // lagwhy: end
  })
  const recapSessionHooks = sessionHooksWithRecap(diarySessionHooks, sessionsService, recapService, (m) => controller.reportError(m))
  // dlpause: begin ("Pause downloads while I play": one Windows policy value through the admin helper, journal first; Steam/Epic read only. Safe mode: in memory)
  const dlPause = new DlPauseService({
    filePath: path.join(dataDir, DLPAUSE_FILE),
    safeMode,
    policy: safeMode ? new MemoryDoPolicy() : realDoPolicyBackend((value, removeEmptyKey) => helper.request({ type: 'dlpause.doSet', value, removeEmptyKey }, 60_000)),
    launchers: safeMode
      ? fixtureLauncherReader()
      : launcherReader(realLauncherDeps(readSteamPath, async () => new Set((await listProcesses()).map((p) => p.name.toLowerCase())))),
    recorder: journal,
    now: () => new Date(),
    log: (line) => helperLog.info(line),
    changed: () => controller.notifyChanged()
  })
  // dlpause: end
  // wifiscan: begin ("Pause scanning while I play": Windows' WLAN background scan, journal first; no admin needed. Safe mode: in memory)
  const wifiScan = new WifiScanPause({
    filePath: path.join(dataDir, WIFISCAN_FILE),
    wlan: safeMode ? new MemoryWlan() : new RealWlan(),
    recorder: journal,
    now: () => new Date(),
    log: (line) => helperLog.info(line)
  })
  // wifiscan: end
  // saves: begin (game save backups after each session; the save list is downloaded only when asked for. Safe mode: VIZOR_SAVES_MANIFEST_FIXTURE=<file.yaml> and folders next to it, copies inside the data folder)
  const saves = new SavesService({
    dataDir,
    safeMode,
    fixtureManifest: safeMode ? (process.env['VIZOR_SAVES_MANIFEST_FIXTURE'] ?? null) : null,
    fetch: (url, init) => net.fetch(url, { headers: init.headers, credentials: 'omit', cache: 'no-store' }),
    now: () => Date.now(),
    folders: {
      home: os.homedir(),
      osUserName: os.userInfo().username,
      appData: app.getPath('appData'),
      localAppData: process.env['LOCALAPPDATA'] ?? '',
      documents: app.getPath('documents'),
      public: process.env['PUBLIC'] ?? '',
      programData: process.env['ProgramData'] ?? '',
      winDir: process.env['windir'] ?? ''
    },
    settings: () => savesOf(store.get().settings),
    games: () => store.get().games,
    steamAppIdFor: (game) => (game.presetId ? (library.snapshot().presets.find((p) => p.id === game.presetId)?.steamAppId ?? null) : null),
    installDirsFor: (game) => (game.presetId ? library.installDirsFor(game.presetId) : Promise.resolve([])),
    storeRoots: async () => (await library.detectionNow()).steam.libraries,
    isRunning: (game) => controller.runningGames().some((g) => g.gameId === game.id),
    report: (m) => controller.reportError(m),
    notice: (title, body) => recordNotice('info', title, body)
  })
  // saves: end
  // msimode: begin (the MSI mode card in Doctor: reads PCI devices; a switch only on a click, after a restore point, through the admin helper, journal first. Safe mode: made-up devices in memory)
  let msimodeSeq = 0
  const msiMode = new MsiModeService({
    filePath: path.join(dataDir, MSIMODE_FILE),
    regFilePath: path.join(dataDir, MSIMODE_REG_FILE),
    safeMode,
    backend: safeMode
      ? fixtureMsiBackend()
      : realMsiBackend({
          set: (instanceId, value) => helper.request({ type: 'msimode.set', instanceId, value }, 90_000),
          restorePoint: () => helper.request({ type: 'msimode.restorePoint' }, 330_000)
        }),
    recorder: journal,
    now: () => new Date(),
    bootAt: () => new Date(Date.now() - os.uptime() * 1000),
    newId: () => `msi-${Date.now().toString(36)}-${(msimodeSeq++).toString(36)}`,
    log: (line) => helperLog.info(line),
    changed: () => controller.notifyChanged()
  })
  // msimode: end
  // cpulimit: begin ("Keep background apps light while playing": job object CPU caps with a guard process; elevated programs through the admin helper when it is connected. Safe mode: jobs in memory, nothing on the PC changes)
  const cpuLimitDemo = safeMode && process.env['VIZOR_CPULIMIT_DEMO'] === '1' // a made-up running game, for screenshots
  const cpuLimitGuard = safeMode ? new MemoryGuard<never>() : new PowerShellGuard({ logPath: path.join(dataDir, CPULIMIT_GUARD_LOG), nameOf: (pid) => snapshotProcesses().find((p) => p.pid === pid)?.name.toLowerCase() ?? null, log: (line) => helperLog.info(line) })
  const cpuLimit = new CpuLimitService({
    filePath: path.join(dataDir, CPULIMIT_FILE),
    safeMode,
    pool: safeMode ? new JobPool(cpuLimitDemo ? demoJobOps() : new MemoryJobOps(), cpuLimitGuard as MemoryGuard<never>) : new JobPool(nativeJobOps, cpuLimitGuard as PowerShellGuard),
    guard: cpuLimitGuard,
    helper: safeMode
      ? null
      : {
          available: () => helper.isConnected(),
          assign: (exe, percent, pid) => helper.request({ type: 'cpulimit.assign', exe, percent, pid }, 15_000),
          release: async (exe) => (await helper.request({ type: 'cpulimit.release', exe }, 15_000)).problems
        },
    processes: () => (cpuLimitDemo ? DEMO_PROCESSES : snapshotProcesses()),
    createdAt: (pid) => (cpuLimitDemo ? pid : processCreationTime(pid)),
    libraryExes: () => [...store.get().games.map((g) => g.exe), ...(cpuLimitDemo ? [DEMO_GAME.exe] : [])],
    neverTouch: () => neverTouchOf(store.get().settings),
    ownPids: () => new Set([process.pid]),
    readGuardLog: () => {
      const file = path.join(dataDir, CPULIMIT_GUARD_LOG)
      return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null
    },
    now: () => new Date(),
    log: (line) => helperLog.info(line),
    report: (m) => controller.reportError(m),
    changed: () => controller.notifyChanged()
  })
  // cpulimit: end
  // recap: end
  // conductor: begin (what a person switched off or moved per game, and the last run)
  const conductorService = new ConductorService(path.join(dataDir, CONDUCTOR_FILE), () => new Set(store.get().games.map((g) => g.id)))
  // conductor: end

  // ---- controller ----------------------------------------------------------
  let tray: Tray | null = null
  let statusTimer: NodeJS.Timeout | null = null
  // Read only: which window is in front, parent PIDs and which PIDs own a visible window. A failed read is
  // reported once per distinct message and the choice falls back to the list order; it is never silent.
  let lastTargetProblem: string | null = null
  const targetRead = <T,>(what: 'foreground' | 'tree' | 'windows', read: () => T): T | undefined => {
    try {
      lastTargetProblem = null
      return read()
    } catch (err) {
      const text = t(`main.err.target.${what}`, { error: (err as Error).message })
      if (lastTargetProblem !== text) {
        lastTargetProblem = text
        controller.reportError(text)
      }
      return undefined
    }
  }
  const fpsTargetProbe: TargetProbe = {
    foregroundPid: () => targetRead('foreground', () => readForegroundWindow()?.pid ?? null) ?? null,
    parentMap: () => targetRead('tree', () => new Map(snapshotProcesses().map((p) => [p.pid, p.ppid] as const))),
    visibleWindowPids: () => targetRead('windows', () => pidsWithVisibleWindow()),
    processes: () => targetRead('tree', () => snapshotProcesses()),
    createdAt: (pid) => processCreationTime(pid)
  }
  let bypassAuto: BypassAutoService | null = null // dashwarn: set below, after the Zapret service it reads the sign-in task from
  let pivotTools: PivotToolsService | null = null // pivottools: set below, after the hotkeys
  const controller: AppController = new AppController({
    store,
    dataDir,
    safeMode,
    helper,
    bypass,
    gamma,
    boostOps,
    ping,
    listProcesses,
    listPowerPlans,
    readDns,
    fpsTarget: fpsTargetProbe,
    crosshair: crosshairService,
    sessions: sessionHooksWithSaves(sessionHooksWithCpuLimit(sessionHooksWithDlPause(sessionHooksWithDlPause(recapSessionHooks, dlPause, (m) => controller.reportError(m)), wifiScan, (m) => controller.reportError(m)), cpuLimit, (m) => controller.reportError(m)), saves, (m) => controller.reportError(m)), // cpulimit: background caps // sessions: history (blackbox: listening; diary: start facts; recap: the recap after each game; dlpause: the download limit; saves: the save backup)
    advanced: quickTest.wrapHooks(tune.wrapHooks(advanced, () => store.get().games)), // boost2: advanced boost (tune: Auto-tune decides the start of the games it tunes; quick: a game exit ends a Quick test first)
    frames: framesWithBound(frames, boundRuns), // extras: frame summary; bound: the recap's CPU/GPU states listen too
    display, // extras: display refresh rate
    restore: { recorder: journal, gameStarted: (g) => restoreService.gameStarted(g), gameExited: (g) => restoreService.gameExited(g) }, // restore: restore points
    notices: recordNotice, // extras: notification centre
    onSnapshot: (p) => {
      void bypassAuto?.onSnapshot(p).catch((err: unknown) => controller.reportError(`Bypass auto start: ${(err as Error).message}`)) // dashwarn
      pivotTools?.onProcesses(p.map((x) => x.name)) // pivottools: VALORANT pauses the hotkeys
      // clips: Discord Clips' CPU while a game runs (read every 30 s from this same list)
      try {
        clipsWatcher?.onSnapshot(p)
      } catch (err) {
        controller.reportError(t('sessions.clips.err.failed', { detail: err instanceof Error ? err.message : String(err) }))
      }
    },
    acgate, // acgate: anti-cheat gate
    conductor: conductorService, // conductor: run sheet choice and last run
    // audio: begin (a microphone preset per game; the hub exists once the microphone and the sounds are up)
    audio: {
      hasPreset: (game) => audioHub?.hasPreset(game.id) ?? false, // acgate
      gameStarted: async (game) => {
        await audioHub?.gameStarted(game.id, game.name) // mixer: the name goes on the history line
      },
      gameExited: async (game) => (await audioHub?.gameExited(game.id)) ?? [],
      // Part of the controller's init, before the watcher can see a game that is still running.
      recoverOnStartup: async () => (await audioHub?.recoverOnStartup()) ?? null
    },
    // audio: end
    // scenes: begin (offered or applied when a bound game starts; left when it exits)
    scenes: {
      gameStarted: async (game) => {
        const engine = sceneEngine
        const b = engine?.bindingFor(game.id)
        if (!engine || !b) return null
        if (!b.auto) return { title: t('main.scene.ready.title', { game: game.name }), body: t('main.scene.ready.body', { scene: b.scene.name }) }
        const on = engine.state().active
        if (on) return { title: t('main.scene.ready.title', { game: game.name }), body: t('main.scene.busy.body', { scene: b.scene.name, other: on.sceneName }) }
        const r = await engine.apply(b.scene.id, { forGameId: game.id })
        if (!r.ok) {
          const why = r.failedStep ? t('main.scene.failed.step', { step: r.failedStep.label, error: r.failedStep.error }) : ''
          const body = r.stuck.length > 0 ? t('main.scene.failed.bodyStuck', { why, stuck: r.stuck.join(', ') }) : t('main.scene.failed.body', { why })
          return { title: t('main.scene.failed.title', { scene: b.scene.name }), body }
        }
        const done = r.outcomes.filter((o) => o.result === 'applied').length
        const left = r.outcomes.filter((o) => o.result === 'skipped').length
        const body = left > 0 ? t('main.scene.on.bodyLeft', { count: done, left, game: game.name }) : t('main.scene.on.body', { count: done, game: game.name })
        return { title: t('main.scene.on.title', { scene: b.scene.name }), body }
      },
      gameExited: async (game) => {
        const engine = sceneEngine
        if (!engine || !engine.activeFor(game.id)) return []
        const r = await engine.leave()
        return r.ok ? [] : r.outcomes.filter((o) => o.result === 'rollback-failed').map((o) => t('main.scene.rollbackFailed', { scene: r.sceneName, label: o.label, reason: o.reason ?? t('main.scene.unknownReason') }))
      },
      shutdown: async () => {
        const engine = sceneEngine
        if (!engine || !engine.state().active) return []
        const r = await engine.leave()
        return r.ok ? [] : r.outcomes.filter((o) => o.result === 'rollback-failed').map((o) => t('main.scene.rollbackFailed', { scene: r.sceneName, label: o.label, reason: o.reason ?? t('main.scene.unknownReason') }))
      }
    },
    // scenes: end
    profiles: profilesHooks(() => profileEngine), // profiles: per-game resolution, picture, crosshair, microphone and boost
    launch: { gameAppeared: (id) => launchService?.gameAppeared(id), gameClosed: (id) => launchService?.gameClosed(id) }, // launch: Play hands over to detection
    weakGuard: {
      weakReason: (game) => library.weakReasonFor(game),
      insideOwnFolder: (game, pids) => library.runsInsideOwnFolder(game, pids)
    },
    scheduler: realScheduler,
    ownPids: new Set([process.pid]),
    ui: {
      notify: (title, body, onClick, about) => {
        recordNotice('info', title, body) // extras: every toast is also kept in the notification centre (notifprefs: also when its kind is off)
        if (safeMode) {
          // Safe mode shows nothing outside the app window.
          console.log(`[safe mode] notification: ${title} - ${body}`)
          return
        }
        toasts.show(about, title, body, onClick) // uxfix; notifprefs: shown only if its kind is on
      },
      setOverlayVisible,
      statusChanged: () => {
        if (statusTimer) return
        statusTimer = setTimeout(() => {
          statusTimer = null
          const status = controller.getStatus()
          quietPlay.check() // dnd: the last game closed -> the summary of what was held
          weeklyTick() // weekly: last week's recap, told once no game runs
          shaderDriverTick() // shaderdriver: the new-driver notification, told once no game runs
          send(mainWindow, 'status', status)
          if (tray) updateTray(tray, status, store.get(), trayActions, mic.trayItems()) // mic: arg
        }, 80)
      },
      navigate: (page, gameId, anchor) => {
        showMain()
        send(mainWindow, 'navigate', { page, ...(gameId ? { gameId } : {}), ...(anchor ? { anchor } : {}) }) // uxfix: anchor
      }
    }
  })
  gameRunsNow = () => controller.runningGames().length > 0 // dnd
  bypass.on('log', (line) => send(mainWindow, 'bypass:log', line))

  /** A failed tray or hotkey action: the key's text is "<what>: {error}". */
  const showError = (key: 'main.err.startBypass' | 'main.err.stopBypass' | 'main.err.gamma' | 'main.err.restoreBoost' | 'main.err.soundHotkeys' | 'main.err.stopSounds' | 'main.err.crosshair', err: unknown): void => {
    controller.reportError(t(key, { error: (err as Error).message }))
  }
  // A promise nobody awaited that rejects is shown as the dashboard's last problem (and kept in the log), not lost.
  installUnhandledRejectionReporter(process, (message) => {
    helperLog.error(message)
    controller.reportError(message)
  })
  // sounds: begin
  let sounds: SoundsRuntime | null = null // set below; the tray and hotkey code runs before and after it
  // sounds: end
  let audioHub: AudioHub | null = null // audio: set once the microphone and the sounds exist
  let sceneEngine: SceneEngine | null = null // scenes: set once the microphone exists (its steps need it)
  let profileEngine: ProfileEngine | null = null // profiles: set once the screen services exist (its steps need them)
  let mixerService: MixerService | null = null // mixer: set with the audio hub
  // sessions: begin
  let quick: QuickService | null = null // set below, like `sounds`
  let voice: VoiceService | null = null // voice: set below; its push key must not clash with a sound or quick key
  let voiceFx: VoiceFxService | null = null // voicefx: set below; its start/stop key is checked like the others
  let micDoc: MicDocService | null = null // micdoc: set below; the mic engine and the voice changer report a mic Windows will not open
  let sbOverlay: SbOverlayService | null = null // sboverlay: set below; its hold key is checked like the others
  let quickPanel: QuickPanelService | null = null // quickpanel: set below; its key is checked like the others
  /** The strip also shows Sounds and Microphone state, which change on their own. */
  const pushQuick = (): void => {
    if (quick) send(mainWindow, 'quick:state', quick.state())
  }
  // sessions: end
  let battery: BatteryService | null = null // battery: set below, like `quick`
  const trayActions = {
    show: showMain,
    batteryLines: () => battery?.trayLines() ?? [], // battery
    // audio: the tray opens the Audio page (and a tab of it) through the same navigate event the page ids use
    openPage: (page: string) => {
      showMain()
      send(mainWindow, 'navigate', { page })
    },
    startBypass: (id: string) => void bypass.start(id).catch((e: unknown) => showError('main.err.startBypass', e)),
    stopBypass: () => void bypass.stop().catch((e: unknown) => showError('main.err.stopBypass', e)),
    toggleOverlay: () => controller.toggleOverlay(),
    toggleCrosshair: () => toggleCrosshair(),
    toggleGamma: () => {
      try {
        controller.toggleGamma()
      } catch (e) {
        showError('main.err.gamma', e)
      }
    },
    restoreBoost: () => void controller.restoreBoostNow().catch((e: unknown) => showError('main.err.restoreBoost', e)),
    // sounds: begin
    get sounds() {
      const s = sounds
      if (!s) return undefined
      return {
        hotkeysEnabled: s.service.snapshot().file.settings.hotkeysEnabled,
        toggleHotkeys: () => {
          try {
            s.service.updateSettings({ hotkeysEnabled: !s.service.snapshot().file.settings.hotkeysEnabled })
          } catch (e) {
            showError('main.err.soundHotkeys', e)
          }
        },
        stopAll: () => void s.service.stop(null).catch((e: unknown) => showError('main.err.stopSounds', e))
      }
    },
    // sounds: end
    // quick: begin (the keys are shown beside the items; the app registers them, not the menu)
    get hotkeys() {
      const s = store.get().settings
      const q = quick?.state().file.hotkeys
      return {
        overlay: s.overlay.hotkey,
        crosshair: s.crosshair.hotkey,
        gamma: s.gamma.hotkey,
        bypass: q?.bypass ?? null,
        restoreBoost: q?.['boost-restore'] ?? null,
        stopSounds: sounds?.service.snapshot().file.settings.stopAllHotkey ?? null
      }
    },
    // quick: end
    quit: () => app.quit()
  }
  const toggleCrosshair = (): void => {
    try {
      crosshairService.toggle()
    } catch (e) {
      showError('main.err.crosshair', e)
      if (!safeMode) toasts.show('crosshair-failed', t('main.crosshairNotShown'), (e as Error).message, () => openNotice('crosshair-failed')) // uxfix; notifprefs: kind (the bell got it through reportError)
    }
  }
  tray = createTray(trayIconPath, showMain)

  const applyHotkeys = (): void => {
    const s = store.get().settings
    controller.hotkeyProblems = registerHotkeys(
      { overlay: s.overlay.hotkey, gamma: s.gamma.hotkey, crosshair: s.crosshair.hotkey },
      { overlay: () => controller.toggleOverlay(), gamma: trayActions.toggleGamma, crosshair: toggleCrosshair },
      safeMode ? t('main.safe.hotkeys') : null,
      shortcuts // hotkeys: recorded
    )
    // sounds: begin
    sounds?.service.applyHotkeys() // registerHotkeys clears every global shortcut; put the sound hotkeys back
    // sounds: end
    // quick: begin
    quick?.applyHotkeys() // ... and the quick-action hotkeys
    // quick: end
    voice?.applyKey() // voice: ... and the voice push-to-listen key
    screenColor?.applyKey() // screen: ... and the picture filter's on/off key
    voiceFx?.applyHotkey() // voicefx: ... and the voice changer's start/stop key
    sbOverlay?.applyHotkey() // sboverlay: ... and the soundboard overlay's hold key
    quickPanel?.applyHotkey() // quickpanel: ... and the quick panel's key
    obs?.applyHotkey() // obs: ... and the OBS clip key
    pivotTools?.applyHotkey() // pivottools: ... and the eye protection key
  }
  // corekeys: begin (every other Vizor key, for the overlay/gamma/crosshair keys' check in settings:update)
  const coreHotkeyOthers = (): AppHotkey[] => {
    const soundsFile = sounds?.service.snapshot().file
    return [
      ...(soundsFile ? collectBindings(soundsFile).map((b) => ({ name: ownerLabel(soundsFile, b.owner, t), accelerator: b.accelerator })) : []),
      ...(quick?.ownHotkeysNamed() ?? []),
      ...(voice?.ownHotkeysNamed() ?? []),
      ...(screenColor?.ownHotkeysNamed() ?? []),
      ...(voiceFx?.ownHotkeysNamed() ?? []),
      ...(sbOverlay?.ownHotkeysNamed() ?? []),
      ...(sbOverlay?.digitKeysNamed() ?? []),
      ...(quickPanel?.ownHotkeysNamed() ?? []),
      ...(quickPanel?.navKeysNamed() ?? []),
      ...(obs?.ownHotkeysNamed() ?? []),
    ]
  }
  // corekeys: end

  const commit = (next: AppData): AppData => {
    controller.dataChanged()
    send(mainWindow, 'data', next)
    send(overlayWindow, 'overlay:settings', next.settings.overlay)
    send(overlayWindow, 'overlay:look', overlayLookOf(next.settings)) // ovtheme
    crosshairService.refresh()
    syncAdsHide() // adshide
    return next
  }

  // ---- IPC -----------------------------------------------------------------
  let networkSubscribed = false
  ping.on('samples', (data) => {
    if (networkSubscribed) send(mainWindow, 'network:samples', data)
  })

  // ---- game library --------------------------------------------------------
  const libraryFixture = safeMode ? (process.env['VIZOR_LIBRARY_FIXTURE'] ?? null) : null
  const library = new LibraryService({
    presetsDir: path.join(app.getAppPath(), 'resources', 'game-presets'),
    log: (line) => helperLog.info(line),
    detectContext: async () =>
      libraryFixture ? fixtureDetectContext(libraryFixture) : { fs: realDetectFs, env: process.env, steamPathFromRegistry: await readSteamPathFromRegistry() },
    listProcesses,
    processPaths: getProcessPaths,
    data: () => store.get(),
    update: (change) => store.update(change)
  })
  library.snapshot() // validate the shipped presets now; a bad file is skipped and logged, never fatal

  // launch: begin (Play: the start steps first through the controller, then the game; safe mode uses a launcher that only logs)
  const resolveGameLaunch = (game: GameProfile, picked: string | null): ReturnType<typeof resolveLaunch> =>
    resolveLaunch(
      {
        preset: (id) => library.snapshot().presets.find((p) => p.id === id) ?? null,
        detection: () => library.detectionNow(),
        exePathInFolder: (presetId, exe) => library.exePathInFolder(presetId, exe),
        readText: (file) => realDetectFs.readText(file),
        isFile: (p) => realDetectFs.isFile(p),
        env: libraryFixture ? fixtureDetectContext(libraryFixture).env : process.env
      },
      game,
      picked
    )
  // verify: begin (the launcher's repair for a session whose game keeps crashing in its own files; built without a picked program)
  const verifyFor = async (sessionId: string): Promise<VerifyAction | null> => {
    const list = sessionsService.snapshot().sessions
    const s = list.find((x) => x.id === sessionId)
    if (!s || !suggestVerify(list, s, Date.now())) return null
    const game = store.get().games.find((g) => g.id === s.gameId)
    return game ? verifyAction((await resolveGameLaunch(game, null)).command) : null
  }
  // verify: end
  const launchService = new LaunchService({
    filePath: path.join(dataDir, LAUNCH_FILE),
    game: (id) => store.get().games.find((g) => g.id === id) ?? null,
    resolve: (game, picked) => resolveGameLaunch(game, picked),
    prepare: (id) => controller.prepareLaunch(id),
    undo: (id) => controller.undoPreparation(id),
    launcher: safeMode ? fakeGameLauncher((line) => helperLog.info(line)) : realGameLauncher((url) => shell.openExternal(url)),
    now: () => Date.now(),
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
    changed: () => undefined, // the Games and Library pages read launch:get
    log: (line) => helperLog.info(line),
    safeMode,
    ...(safeMode && process.env['VIZOR_LAUNCH_TIMEOUT_MS'] ? { timeoutMs: Number(process.env['VIZOR_LAUNCH_TIMEOUT_MS']) } : {})
  })
  app.once('will-quit', () => launchService.stop())
  const pickLaunchExe = async (gameId: string): Promise<string | null> => {
    const game = store.get().games.find((g) => g.id === gameId)
    if (!game) throw new Error(t('launch.err.noGame', { id: gameId }))
    const opts: Electron.OpenDialogOptions = { title: t('launch.pick.title', { game: game.name }), properties: ['openFile'], filters: [{ name: t('launch.pick.filter'), extensions: ['exe'] }] }
    const r = mainWindow && !mainWindow.isDestroyed() ? await dialog.showOpenDialog(mainWindow, opts) : await dialog.showOpenDialog(opts)
    return r.canceled ? null : (r.filePaths[0] ?? null)
  }
  // launch: end

  // mic: begin
  const micFile = path.join(dataDir, MIC_FILE)
  const makeMic = (): MicService =>
    new MicService({
      dataDir,
      safeMode,
      resourcesDir: app.isPackaged ? process.resourcesPath : path.join(app.getAppPath(), 'resources'),
      homeDir: os.homedir(),
      execPath: process.execPath,
      ownPids: new Set([process.pid]),
      spawn: (spec) => (spec.script ? forkScriptEngine(spec) : defaultSpawn(spec)), // never run Vizor.exe as Node (RunAsNode fuse is off)
      log: (line) => helperLog.info(line),
      listProcesses,
      processPaths: getProcessPaths,
      pushState: (s) => {
        send(mainWindow, 'mic:state', s)
        pushQuick() // sessions: the quick strip shows the microphone state too
      },
      pushMeters: (m) => send(mainWindow, 'mic:meters', m),
      cableBusy: () => (voiceFx?.isRunning() ? t('audio.vfx.error.changerUsesCable') : null), // voicefx: one writer on the cable
      inputTrouble: (p) => (p === null ? micDoc?.resolved('mic') : micDoc?.report({ source: 'mic', ...p })), // micdoc
      trayChanged: () => {
        if (tray) updateTray(tray, controller.getStatus(), store.get(), trayActions, mic.trayItems())
      },
      browse: async (kind) => {
        if (safeMode) throw new Error(t('main.safe.typePath'))
        const opts: Electron.OpenDialogOptions = {
          title: kind === 'import' ? t('main.pick.micSettings') : t('main.pick.micEngine'),
          properties: ['openFile'],
          filters: kind === 'import' ? [{ name: 'JSON', extensions: ['json'] }] : [{ name: t('main.pick.program'), extensions: ['exe'] }]
        }
        const r = mainWindow && !mainWindow.isDestroyed() ? await dialog.showOpenDialog(mainWindow, opts) : await dialog.showOpenDialog(opts)
        return r.canceled ? null : (r.filePaths[0] ?? null)
      }
    })
  let mic: MicService
  try {
    mic = makeMic()
  } catch (err) {
    if (!(err instanceof InvalidDataFileError)) throw err
    // Keep the broken file as a copy and start the page fresh; the owner's other data is untouched.
    const copy = `${micFile}.broken-${Date.now()}`
    fs.renameSync(micFile, copy)
    helperLog.error(`mic.json was not valid (${err.message}); it is kept as ${copy}`)
    mic = makeMic()
  }
  // mic: end
  // zapret: begin
  // The app's own Zapret copy, hostlist editor, logon autostart and the read-only "other starters" scan.
  // Own data file (bypass-extra.json); VIZOR_ZAPRET_FIXTURE (safe mode only) replaces this PC's tasks/startup items for screenshots.
  const zapretFixtureFile = safeMode ? (process.env['VIZOR_ZAPRET_FIXTURE'] ?? null) : null
  const zapretFixture = zapretFixtureFile ? loadZapretFixture(zapretFixtureFile) : null
  const zapretExtra = new ExtraStore(path.join(dataDir, BYPASS_EXTRA_FILE)) // deps: also read by the download card
  const bypassBusy = (): boolean => ['running', 'starting', 'stopping'].includes(bypass.status.state)
  const setUpHelper = async (): Promise<void> => {
    if (safeMode) throw new Error(t('main.safe.helperSetup'))
    if (bypassBusy()) throw new Error(t('main.helper.stopBypass'))
    await installHelper(helperInstallContext())
    await helper.reloadAfterSetup(bypassBusy)
  }
  const zapret = new ZapretService({
    dataDir,
    extra: zapretExtra,
    settingsZapretDir: () => store.get().settings.zapretDir,
    setSettingsZapretDir: (dir) => void commit(store.update((d) => applySettingsPatch(d, { zapretDir: dir }))),
    profiles: () => store.get().bypassProfiles,
    bypassBusy,
    defaultSourceDir: '',
    run: zapretFixture ? fixtureRunner(zapretFixture) : (file, args) => runFile(file, args),
    probe: zapretFixture ? fixtureProbe(zapretFixture) : realLegacyProbe(),
    helperRequest: (cmd) => helper.request(cmd),
    currentPin: () => zapretPinOf(store.get().settings.zapretDir),
    helperTask: {
      installed: async () => !safeMode && (await isHelperTaskInstalled()),
      repin: setUpHelper
    },
    goodbyeDpiPids: async () =>
      zapretFixture
        ? zapretFixture.goodbyeDpiPids
        : (await listProcesses()).filter((p) => p.name.toLowerCase() === 'goodbyedpi.exe').map((p) => p.pid),
    clipboard: { readText: () => clipboard.readText(), writeText: (t) => clipboard.writeText(t) },
    browse: async () => {
      const win = mainWindow
      const options = { title: t('main.pick.zapretFolder'), properties: ['openDirectory' as const] }
      const r = win && !win.isDestroyed() ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
      return r.canceled || r.filePaths.length === 0 ? null : (r.filePaths[0] as string)
    },
    bundle: { fileVersion: powershellFileVersion, now: () => new Date(), nonce: randomNonce },
    now: () => new Date(),
    id: randomNonce,
    log: (line) => helperLog.info(line)
  })
  // zapret: end
  // dashwarn: begin (the bypass starts while Roblox runs, or Discord when switched on; fed by the controller's process watcher.
  // Safe mode: the control below refuses to start or stop anything, and the service does not try.)
  const bypassAutoService = new BypassAutoService({
    filePath: path.join(dataDir, BYPASS_AUTO_FILE),
    safeMode,
    bypass: safeMode
      ? {
          status: () => bypass.status,
          start: () => Promise.reject(new Error('safe mode: the bypass is not started')),
          stop: () => Promise.reject(new Error('safe mode: the bypass is not stopped'))
        }
      : { status: () => bypass.status, start: (profileId, startedFor) => bypass.start(profileId, startedFor), stop: () => bypass.stop() },
    profileIds: () => store.get().bypassProfiles.map((p) => p.id),
    helperState: () => helper.status.state,
    processPaths: getProcessPaths,
    zapretReady: () => fs.existsSync(winwsExePath(store.get().settings.zapretDir)),
    atSignIn: async () => {
      const s = await zapret.autostartStatus()
      return s.blocked ? 'blocked' : s.registered
    },
    notify: (kind, title, body) => {
      const about = kind === 'failed' ? 'bypass-failed' : 'bypass-auto'
      recordNotice(kind === 'failed' ? 'problem' : 'info', title, body)
      if (safeMode) {
        console.log(`[safe mode] notification: ${title} - ${body}`)
        return
      }
      toasts.show(about, title, body, () => openNotice(about)) // notifprefs: kind
    },
    log: (line) => helperLog.info(line),
    changed: (s) => send(mainWindow, 'bypassauto:state', s)
  })
  bypassAuto = bypassAutoService
  bypass.on('status', () => send(mainWindow, 'bypassauto:state', bypassAutoService.state()))
  // dashwarn: end
  // deps: begin
  // Windows' own list of audio endpoints; read only (the Doctor's cable check and the VB-Cable card).
  const audioEndpointNames = async (): Promise<string[]> =>
    // Filtered here, not with -Class: a PC without any sound device makes that an error instead of an empty list.
    (await runPowerShell("Get-PnpDevice -PresentOnly | Where-Object Class -eq 'AudioEndpoint' | ForEach-Object FriendlyName"))
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter((s) => s !== '')
  const depsService = new DepsService({
    safeMode,
    rootDir: path.join(dataDir, 'downloads'),
    fetch: (url, init) => net.fetch(url, { signal: init.signal }),
    extract: extractWithTar,
    runElevated: runInstallerElevated,
    detectCable: async () => {
      const c = analyseCable(await audioEndpointNames())
      return c.input !== null && c.output !== null
    },
    openExternal: (url) => shell.openExternal(url),
    zapretImportedFrom: () => zapretExtra.get().bundle?.sourceDir ?? null,
    bootTime: windowsBootTime,
    now: () => new Date(),
    nonce: randomNonce,
    emit: (s) => send(mainWindow, 'deps:state', s),
    log: (line) => helperLog.info(line)
  })
  // deps: end
  /** What the helper task pins: the Zapret folder from Settings and, for the app's own copy, the winws hash confirmed at import. */
  const helperInstallContext = (): InstallContext => ({
    isPackaged: app.isPackaged,
    execPath: process.execPath,
    appPath: app.getAppPath(),
    dataDir,
    zapretDir: store.get().settings.zapretDir,
    importedWinwsSha256: zapret.importedWinwsSha256()
  })
  // tools: begin (service)
  const tools = new ToolsService({
    safeMode,
    dataDir,
    fixtureDir: process.env['VIZOR_TOOLS_FIXTURE'] ?? null,
    env: process.env,
    tempDir: os.tmpdir(),
    ownFolders: [dataDir],
    ownPids: () => [process.pid],
    ownExePath: process.execPath,
    gameExes: () => store.get().games.map((g) => g.exe),
    gamePids: () => controller.getStatus().runningGames.flatMap((g) => g.pids),
    send: (progress) => send(mainWindow, 'tools:progress', progress),
    trashItem: (p) => shell.trashItem(p),
    showInFolder: (p) => shell.showItemInFolder(p),
    pickFolder: async () => {
      const win = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined
      const opts = { title: t('main.pick.scanFolder'), properties: ['openDirectory' as const] }
      const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
      return r.canceled || r.filePaths.length === 0 ? null : (r.filePaths[0] ?? null)
    },
    spawn,
    readShortcut: (lnk) => {
      try {
        return shell.readShortcutLink(lnk).target || null
      } catch (err) {
        // A shortcut Windows cannot read is not a candidate; it is logged and the other detection sources still run.
        helperLog.info(`tools: could not read the shortcut ${lnk}: ${(err as Error).message}`)
        return null
      }
    },
    detect: { readUninstallEntries },
    memory: { readProcesses, readMemoryInfo, emptyWorkingSet },
    // The space viewer reads a whole NTFS drive from its file table through the admin helper when it can (tools/mft/client.ts).
    diskIndex: (drive, opts) => readDiskIndex(helper, drive, opts),
    // shadercache: begin (Steam's shadercache folders; NV_Cache through the admin helper, which re-checks every path)
    steamLibraries: async () => steamLibraryFolders({ fs: realDetectFs, env: process.env, steamPathFromRegistry: await readSteamPathFromRegistry() }),
    cleanHelper: safeMode
      ? undefined
      : { available: () => helper.isConnected(), delete: async (paths) => (await helper.request({ type: 'cleaner.nvCacheDelete', paths }, 60_000)).rows },
    // shadercache: end
    log: (line) => helperLog.info(line)
  })
  // tools: end (service)
  // sounds: begin
  const soundsRuntime = startSounds({
    dataDir,
    safeMode,
    preloadDir: path.join(__dirname, '../preload'),
    loc,
    session: session.defaultSession,
    mainWindow: () => mainWindow,
    sendSnapshot: (snapshot) => {
      send(mainWindow, 'sounds:snapshot', snapshot)
      pushQuick() // sessions: the quick strip shows what plays
      sbOverlay?.soundsChanged() // sboverlay: a shown overlay marks what plays
      if (tray) updateTray(tray, controller.getStatus(), store.get(), trayActions, mic.trayItems())
    },
    sendError: (message) => send(mainWindow, 'sounds:error', { message }),
    reportError: (message) => controller.reportError(message),
    appHotkeys: () => [
      { name: t('main.hotkeyName.overlay'), accelerator: store.get().settings.overlay.hotkey },
      { name: t('main.hotkeyName.gamma'), accelerator: store.get().settings.gamma.hotkey },
      // sessions: begin (a sound must not take a key the crosshair or a quick action holds)
      { name: t('main.hotkeyName.crosshair'), accelerator: store.get().settings.crosshair.hotkey },
      ...(quick?.ownHotkeysNamed() ?? []),
      ...(voice?.ownHotkeysNamed() ?? []), // voice
      ...(screenColor?.ownHotkeysNamed() ?? []), // screen
      ...(voiceFx?.ownHotkeysNamed() ?? []), // voicefx
      ...(sbOverlay?.ownHotkeysNamed() ?? []), // sboverlay
      ...(quickPanel?.ownHotkeysNamed() ?? []), // quickpanel
      ...(obs?.ownHotkeysNamed() ?? []) // obs
      // sessions: end
    ],
    isGameActive: () => controller.runningGames().length > 0,
    isProcessRunning: async (exe) => (await listProcesses()).some((p) => p.name.toLowerCase() === exe.toLowerCase())
  })
  sounds = soundsRuntime
  // "Only while a configured game runs" follows the process watcher, which has no hook for this.
  setInterval(() => soundsRuntime.service.syncGate(), 2000).unref()
  app.once('will-quit', () => soundsRuntime.shutdown())
  // sounds: end
  // audio: begin
  // "Duck the microphone while a sound plays", a microphone preset per game and "Test my mic".
  // mixer: begin (per-app volumes: rules per game, put back exactly; VIZOR_MIXER_FAKE=<json file> in safe mode replaces Windows for probes)
  const mixerFake = safeMode ? (process.env['VIZOR_MIXER_FAKE'] ?? null) : null
  const mixerBackend: MixerBackend = mixerFake
    ? new FileMixerBackend(mixerFake)
    : safeMode
      ? (() => {
          // Safe mode with Windows itself: the list is a read, a change is refused.
          const real = new PowerShellMixerBackend()
          return {
            check: () => real.check(),
            list: () => real.list(),
            set: () => Promise.reject(new Error(t('main.safe.mixer')))
          }
        })()
      : new PowerShellMixerBackend()
  // limiter: begin (the loudness limiter turns app volumes down for a moment; the mixer's rules and profiles set the level it comes back to. Safe mode: sample apps in memory)
  const limiter = new LimiterService({
    filePath: path.join(dataDir, LIMITER_FILE),
    backend: safeMode ? sampleLimiterBackend() : new PowerShellLimiterBackend({ log: (line) => helperLog.info(line) }),
    ownExe: path.basename(process.execPath).toLowerCase(),
    safeMode,
    log: (line) => helperLog.info(line),
    reportError: (message) => controller.reportError(message)
  })
  // limiter: end
  // appout: begin (each app's own output/input device, Windows' per-app choice; a game's rule line can set one. Safe mode: sample apps in memory, or VIZOR_APPOUT_FAKE=<json file>)
  const appOutFake = safeMode ? (process.env['VIZOR_APPOUT_FAKE'] ?? null) : null
  const appOutService = new AppOutService({
    backend: appOutFake ? new FileAppOutBackend(appOutFake) : safeMode ? new MemoryAppOutBackend() : new PowerShellAppOutBackend(),
    store: VersionedStore.open(path.join(dataDir, APPOUT_FILE), APPOUT_SPEC),
    recorder: journal,
    ownExe: path.basename(process.execPath).toLowerCase(),
    safeMode,
    log: (line) => helperLog.info(line),
    reportError: (message) => controller.reportError(message)
  })
  // appout: end
  mixerService = new MixerService({
    routes: appOutService, // appout: a rule line's output device
    backend: limiter.wrapMixer(mixerBackend), // limiter: reads and sets the person's own level
    store: MixerStore.open(path.join(dataDir, MIXER_FILE)),
    recorder: journal, // restore
    ownExe: path.basename(process.execPath).toLowerCase(),
    safeMode,
    log: (line) => helperLog.info(line),
    reportError: (message) => controller.reportError(message),
    ...(safeMode && process.env['VIZOR_MIXER_POLL_MS'] ? { pollMs: Number(process.env['VIZOR_MIXER_POLL_MS']) } : {})
  })
  // mixer: end
  audioHub = new AudioHub({
    mic,
    sounds: soundsRuntime.service,
    mixer: mixerService, // mixer
    reportError: (message) => controller.reportError(message),
    log: (line) => helperLog.info(line),
    recorder: journal // restore
  })
  audioHub.start()
  // audio: end
  // scenes: begin (own file scenes.json; every step goes through the feature that owns the setting)
  let sceneSeq = 0
  sceneEngine = new SceneEngine({
    filePath: path.join(dataDir, SCENES_FILE),
    backend: createSceneBackend({
      safeMode,
      display: {
        current: () => display.state().current,
        supportedHz: () => display.state().supportedHz,
        held: () => display.state().active?.gameName ?? null,
        switchForScene: (who, hz) => display.switchForScene(who, hz),
        restoreNow: () => display.restoreNow()
      },
      power: {
        list: () => listPowerPlans(),
        setActive: async (guid) => {
          await helper.request({ type: 'power.setActive', guid })
        }
      },
      gamma: { active: () => gamma.getStatus().active, apply: (p) => controller.applyGamma(p) },
      bypass: {
        status: () => bypass.status,
        // liveProfileId: a scene step may still name the removed built-in Discord profile
        hasProfile: (id) => {
          const ids = store.get().bypassProfiles.map((p) => p.id)
          return ids.includes(liveProfileId(id, ids))
        },
        start: (id) => bypass.start(liveProfileId(id, store.get().bypassProfiles.map((p) => p.id))),
        stop: () => bypass.stop()
      },
      overlay: { visible: () => controller.isOverlayVisible(), set: (v) => controller.setOverlay(v) },
      mic: {
        settings: () => mic.store.get().settings,
        engineFound: () => mic.status().engine.path !== null,
        setPreset: (name) => mic.setPreset(name),
        restoreSettings: (saved) => mic.restoreSettings(saved)
      }
    }),
    recorder: journal,
    now: () => new Date(),
    newId: () => `sc-${Date.now().toString(36)}-${(sceneSeq++).toString(36)}`,
    safeMode,
    log: (line) => helperLog.info(line),
    runningGames: () => controller.runningGames().map((g) => ({ gameId: g.gameId, name: g.name })),
    gameName: (gameId) => store.get().games.find((g) => g.id === gameId)?.name ?? null,
    blockedFor: (gameId, features) => {
      const game = store.get().games.find((g) => g.id === gameId)
      if (!game) return []
      const wanted = new Set(features)
      return acgate.decide(game, features).decision.risky.filter((f) => wanted.has(f))
    }
  })
  // scenes: end
  // bridge: begin (Settings › Vex link: while on, vex-bridge.json says which game runs, the scene, OBS streaming / recording; docs/vex-bridge.md)
  const scenesForBridge = sceneEngine
  const vexLink = new VexLinkService({
    settingsPath: path.join(dataDir, VEXLINK_FILE),
    bridgePath: path.join(dataDir, BRIDGE_FILE),
    vexPath: path.join(app.getPath('appData'), VEX_READS_FOLDER, BRIDGE_FILE),
    safeMode,
    now: () => Date.now(),
    source: () => {
      const o = obsService.outputsNow()
      return { running: controller.runningGames(), profile: scenesForBridge.state().active?.sceneName ?? null, streaming: o.streaming, recording: o.recording }
    },
    log: (line) => helperLog.error(line),
    push: (s) => send(mainWindow, 'vexlink:state', s)
  })
  vexLink.start()
  app.once('will-quit', () => vexLink.shutdown()) // the last write says nothing is running
  // bridge: end
  // devwatch: begin (read-only once a minute; the power-saving fix only on a click, through the admin helper, journal first)
  // Safe mode: a made-up headset and an in-memory setting; the real log, WMI and the helper are never touched.
  let devwatchSeq = 0
  const devWatch = new DevWatchService({
    filePath: path.join(dataDir, DEVWATCH_FILE),
    safeMode,
    now: () => new Date(),
    removals: safeMode ? fixtureRemovalSource(() => new Date()) : realRemovalSource(),
    media: safeMode ? () => Promise.resolve(FIXTURE_MEDIA) : readMediaDevices,
    power: safeMode
      ? fixturePowerBackend()
      : realUsbPowerBackend((instanceId, allowPowerOff) => helper.request({ type: 'usbpower.set', instanceId, allowPowerOff }, 60_000)),
    recorder: journal,
    newId: () => `dw-${Date.now().toString(36)}-${(devwatchSeq++).toString(36)}`,
    log: (line) => helperLog.info(line),
    audioRemoved: () => mic.audioDeviceRemoved()
  })
  devWatch.start()
  // devwatch: end
  // oldapp: begin (read-only check at start; VIZOR_OLDAPP_FIXTURE=1|running in safe mode shows a made-up old install)
  const oldAppFixture = safeMode ? (process.env['VIZOR_OLDAPP_FIXTURE'] ?? null) : null
  const oldApp = new OldAppService({
    filePath: path.join(dataDir, OLDAPP_FILE),
    currentVersion: app.getVersion(),
    legacyDataDir: safeMode ? path.join(dataDir, LEGACY_APP_ID) : path.join(app.getPath('appData'), LEGACY_APP_ID),
    ...(safeMode
      ? fixtureOldAppBackend(oldAppFixture, (line) => helperLog.info(line))
      : realOldAppBackend(() => helper.request({ type: 'legacy.helperTask.delete' }, 60_000))),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    now: () => new Date(),
    log: (line) => helperLog.info(line)
  })
  void oldApp.refresh()
  // oldapp: end
  // driver: begin (graphics driver check: read-only; NVIDIA lookup at most once a day; safe mode uses made-up data unless VIZOR_DRIVER_LIVE=1)
  const driverFake = driverScenario(process.env, safeMode)
  const driverService = new DriverService({
    filePath: path.join(dataDir, DRIVER_FILE),
    detect: driverFake !== null ? fixtureDetect(driverFake) : detectGpus,
    fetchText:
      driverFake !== null
        ? fixtureFetch(driverFake)
        : async (url) => {
            // Plain GET: no cookies, no cache; see src/main/driver/nvidia.ts for exactly what is sent.
            const res = await net.fetch(url, { credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(DRIVER_FETCH_TIMEOUT_MS) })
            const text = await res.text()
            if (text.length > DRIVER_MAX_RESPONSE_BYTES) throw new Error(`the answer was larger than ${DRIVER_MAX_RESPONSE_BYTES} bytes`)
            return { status: res.status, text }
          },
    osRelease: os.release(),
    now: () => new Date(),
    fake: driverFake !== null,
    safeMode,
    openExternal: (url) => shell.openExternal(url),
    log: { info: (line) => helperLog.info(line), error: (line) => helperLog.error(line) },
    safeRefusal: () => t('main.safe.nothingOpened')
  })
  // driver: end
  // nvprofile: begin (per-game NVIDIA driver settings: read in the app, written by the admin helper, journal first; safe mode: a made-up driver in memory)
  const nvProfile = new NvProfileService({
    safeMode,
    gpuVendors: () => driverService.gpuVendors(),
    games: () => store.get().games,
    backend: safeMode ? new MemoryDrs({ seedEveryGame: true }) : realDrsBackend(readDrs, (exe, scope, ops) => helper.request({ type: 'nvprofile.apply', exe, scope, ops }, 60_000)),
    recorder: journal,
    journalEntries: () => journal.entries(),
    undoEntry: (entryId) => restoreService.undoOne(entryId),
    log: (line) => helperLog.info(line)
  })
  restoreService.register(nvProfile.owner())
  // nvprofile: end
  // drift: begin (tweaks Windows undid: read through the restore owners, re-applied through each feature; safe mode: a made-up PC in memory)
  const driftFake = safeMode ? new FakeDriftPc() : null
  if (driftFake && restoreFixture && process.env['VIZOR_DRIFT_FIXTURE'] === '1') writeJsonFile(path.join(dataDir, DRIFT_FILE), seedDriftFixture(driftFake, journal))
  const driftService = new DriftService({
    dataDir,
    journal,
    read: driftFake
      ? (e) => driftFake.read(e)
      : async (e) => {
          const w = await restoreService.inspect(e.id)
          return { now: w.now, problem: w.readProblem ?? null }
        },
    appliers: driftFake
      ? driftFake.appliers()
      : driftAppliers({
          startup,
          dns: controller,
          usbpower: devWatch,
          msimode: msiMode,
          schedab: sched,
          nvprofile: nvProfile,
          boost2: advanced
        }),
    osInfo: driftFake ? async () => ({ build: FAKE_BUILD, bootAt: new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString() }) : readOsInfo,
    now: () => new Date(),
    lang: () => mainLanguage(),
    safeMode,
    dayText: (iso) => fmt().date(new Date(iso), { day: 'numeric', month: 'short' }),
    notify: (title, body) => {
      recordNotice('problem', title, body)
      if (safeMode) {
        // Safe mode shows nothing outside the app window.
        console.log(`[safe mode] notification: ${title} - ${body}`)
        return
      }
      toasts.show('drift', title, body, () => openNotice('drift')) // notifprefs: kind
    },
    log: (line) => helperLog.info(line)
  })
  // weekly: begin (the toast waits while a game runs: asked again on every status change and every hour)
  driftFixedAt = () => driftService.fixedAt()
  weeklyTick = () => {
    try {
      recapService.weeklyCheck(gameRunsNow())
    } catch (err) {
      controller.reportError(t('recap.err.report', { error: err instanceof Error ? err.message : String(err) }))
    }
  }
  const weeklyTimer = setInterval(() => weeklyTick(), 60 * 60 * 1000)
  weeklyTimer.unref()
  // weekly: end
  // drift: end
  // driverswap: begin (sound and network drivers compared with the last start; read once at the end of the start)
  const driverSwap = new DriverSwapService({
    filePath: path.join(dataDir, DRIVERSWAP_FILE),
    now: () => new Date(),
    devices: readDriverDevices,
    updates: readInstalledUpdates,
    report: (m) => controller.reportError(m)
  })
  // driverswap: end
  // shaderdriver: begin (after a graphics driver update: one notification, never while a game runs, then a note in Tools › Cleaner)
  const shaderDriver = new ShaderDriverService({
    filePath: path.join(dataDir, SHADERDRIVER_FILE),
    playing: () => gameRunsNow(),
    notify: (version) => {
      const title = t('tools.driverNote.toastTitle', { version: shownDriverVersion(version) })
      const body = t('tools.driverNote.toastBody')
      recordNotice('info', title, body)
      if (safeMode) {
        // Safe mode shows nothing outside the app window.
        console.log(`[safe mode] notification: ${title} - ${body}`)
        return
      }
      toasts.show('shader-driver', title, body, () => openNotice('shader-driver'))
    },
    log: (line) => helperLog.info(line)
  })
  const reportShaderDriver = (err: unknown): void => controller.reportError(t('tools.driverNote.err', { error: err instanceof Error ? err.message : String(err) }))
  shaderDriverTick = () => {
    try {
      shaderDriver.tick()
    } catch (err) {
      reportShaderDriver(err)
    }
  }
  // warmup: begin (the first session of each game after a shader clean or a driver change; one toast as it starts)
  shaderWarmupStart = (gameId, gameName) => {
    const reason = shaderDriver.warmupStart(gameId)
    if (reason === null) return false
    const title = t('sessions.warmup.toastTitle')
    const body = t(reason === 'clean' ? 'sessions.warmup.toastBody.clean' : 'sessions.warmup.toastBody.driver', { game: gameName })
    recordNotice('info', title, body)
    if (safeMode) {
      // Safe mode shows nothing outside the app window.
      console.log(`[safe mode] notification: ${title} - ${body}`)
    } else {
      toasts.show('shader-warmup', title, body, () => openNotice('shader-warmup'))
    }
    return true
  }
  // warmup: end
  // Safe mode never reads the PC: VIZOR_SHADERDRIVER_FIXTURE=<version> stands in for the driver read.
  gpuDriverRead.then((v) => shaderDriver.seen(safeMode ? (process.env['VIZOR_SHADERDRIVER_FIXTURE'] ?? null) : v)).catch(reportShaderDriver)
  // shaderdriver: end
  // mousecheck: begin (the last mouse test, measured in the renderer; controllers read through XInput, read only. Safe mode: no controller, or a resting one with VIZOR_PAD_FAKE=connected)
  const mouseCheckPadFake = new FakePadSource()
  if (process.env['VIZOR_PAD_FAKE'] === 'connected') mouseCheckPadFake.slots[0] = idlePad()
  const mouseCheck = new MouseCheckService({
    filePath: path.join(dataDir, MOUSECHECK_FILE),
    pads: safeMode ? mouseCheckPadFake : new XInputPadSource(),
    now: () => new Date(),
    log: (line) => helperLog.info(line)
  })
  // mouseaccel: Windows' "Enhance pointer precision" for this user, journal first; safe mode: in memory (starts on, like Windows)
  const mouseAccel = new MouseAccelService({
    backend: safeMode ? new MemoryMouseParams() : { read: readMouseParams, write: writeMouseParams },
    recorder: journal,
    log: (line) => helperLog.info(line),
    changed: () => controller.notifyChanged()
  })
  // mousecheck: end
  // stayingame: begin (a game's "While this game is in front" switches; safe mode: an in-memory PC, nothing is touched)
  const stayFile = path.join(dataDir, STAY_FILE)
  const winKeyHook = new WinKeyHook({
    // The worker requires koffi by path; an installed build keeps koffi outside the asar archive (asarUnpack).
    koffiPath: require.resolve('koffi').replace(/app\.asar([\\/])/, 'app.asar.unpacked$1'),
    postQuit: postQuitToThread,
    problem: (m) => controller.reportError(m),
    log: (line) => helperLog.info(line)
  })
  stayInGame = new StayInGameService({
    backend: safeMode
      ? new MemoryStayBackend()
      : { front: readForegroundMonitor, readClip: readClipCursor, clip: clipCursor, readKeys: readAccessFlags, writeKeys: writeAccessFlags, winKey: (pids) => winKeyHook.set(pids) },
    store: { load: () => readJsonFile(stayFile, stayFileSchema), save: (f) => writeJsonFile(stayFile, f), clear: () => removeFile(stayFile) },
    running: () => {
      const games = store.get().games
      // Games recognised only by a shared program name get nothing automatically (as everywhere else).
      return controller.runningGames().filter((r) => r.weak !== true).flatMap((r) => {
        const game = games.find((g) => g.id === r.gameId)
        return game ? [{ game, pids: r.pids }] : []
      })
    },
    kernelAc: (g) => acgate.profileForGame(g).kernel === true,
    now: () => new Date(),
    log: (line) => helperLog.info(line)
  })
  const stay = stayInGame
  // stayingame: end
  // doctor: begin
  // Read-only checks, backup/restore of the app's own data files and a masked diagnostics report.
  // VIZOR_DOCTOR_DIR (safe mode only) replaces the file dialogs: reports and backups are written to / read from that folder.
  const doctorDir = safeMode ? (process.env['VIZOR_DOCTOR_DIR'] ?? null) : null
  const saveDialog = async (o: { title: string; defaultName: string; filterName: string; extensions: string[] }): Promise<string | null> => {
    if (safeMode) {
      if (!doctorDir) throw new Error(t('main.safe.fileDialogs'))
      return path.join(doctorDir, o.defaultName)
    }
    const options = { title: o.title, defaultPath: o.defaultName, filters: [{ name: o.filterName, extensions: o.extensions }] }
    const r = mainWindow && !mainWindow.isDestroyed() ? await dialog.showSaveDialog(mainWindow, options) : await dialog.showSaveDialog(options)
    return r.canceled || !r.filePath ? null : r.filePath
  }
  const openDialog = async (o: { title: string; filterName: string; extensions: string[] }): Promise<string | null> => {
    if (safeMode) {
      if (!doctorDir) throw new Error(t('main.safe.fileDialogs'))
      return path.join(doctorDir, `restore${BACKUP_FILE_SUFFIX}`) // backup
    }
    const options = { title: o.title, properties: ['openFile' as const], filters: [{ name: o.filterName, extensions: o.extensions }] }
    const r = mainWindow && !mainWindow.isDestroyed() ? await dialog.showOpenDialog(mainWindow, options) : await dialog.showOpenDialog(options)
    return r.canceled || !r.filePaths[0] ? null : r.filePaths[0]
  }
  // Every finished scan (the Doctor page, its History tab, the Dashboard and the live bar read it); a broken file is kept as a copy and logged.
  const doctorHistory = new DoctorHistoryStore(path.join(dataDir, DOCTOR_HISTORY_FILE), (last) => send(mainWindow, 'doctor:last', last), (line) => helperLog.error(line))
  const doctor = new DoctorService({
    safeMode,
    dataDir,
    appVersion: app.getVersion(),
    now: () => new Date(),
    readers: {
      status: () => {
        const s = controller.getStatus()
        return { helper: s.helper, hotkeys: s.hotkeys }
      },
      // Windows' own list of audio endpoints; read only.
      cableDevices: audioEndpointNames,
      micEngine: async () => {
        const e = mic.status().engine
        return { path: e.path, source: e.source, tried: e.tried.map((t) => t.path), sha256: e.path ? await hashFileSha256(e.path) : null }
      },
      zapret: async () => {
        const o = await zapret.overview()
        const dir = o.bundle.settingsZapretDir
        const bin = winwsBinDir(dir)
        const imported = o.bundle.record !== null
        return {
          settingsDir: dir,
          pointsAtAppCopy: o.bundle.settingsPointsHere,
          imported,
          missingFiles: REQUIRED_BUNDLE_FILES.filter((f) => !fs.existsSync(path.join(bin, f))),
          verify: imported ? zapret.verify() : null,
          goodbyeDpiPids: o.goodbyeDpiPids
        }
      },
      legacy: () => zapret.legacyScan(),
      fpsDiag: () => {
        const state = controller.fpsDiagState()
        return overlayKeeper ? { ...state, overlayWindow: overlayKeeper.state() } : state
      },
      fpsTest: () => controller.testFpsCapture(),
      fpsCapture: async () => {
        const sourceFile = path.join(app.isPackaged ? process.resourcesPath : path.join(app.getAppPath(), 'resources'), 'presentmon', PRESENTMON_SHIPPED_NAME)
        if (!fs.existsSync(sourceFile)) return { sourceFile, exists: false, sha256: null, signatureProblem: null }
        const sha256 = await hashFileSha256(sourceFile)
        let signatureProblem: string | null = null
        let signatureNoteText: string | null = null
        try {
          // The hash was read above; a signature tool that cannot run is a note, a bad signature is a problem.
          signatureNoteText = await signatureNote(() => readAuthenticodeSignature(sourceFile))
        } catch (err) {
          signatureProblem = (err as Error).message
        }
        return { sourceFile, exists: true, sha256, signatureProblem, signatureNote: signatureNoteText }
      },
      powerPlan: async () => {
        const { stdout } = await runFile('powercfg.exe', ['/getactivescheme'])
        const plan = parseActiveScheme(stdout)
        if (!plan) throw new Error(t('main.err.powercfgUnreadable'))
        return plan
      },
      gameMode: async () => {
        try {
          const { stdout } = await runFile('reg.exe', ['query', 'HKCU\\Software\\Microsoft\\GameBar', '/v', 'AutoGameModeEnabled'])
          return parseGameMode(stdout)
        } catch (err) {
          // reg.exe exits 1 when the value is not set; Windows then uses its default.
          if (err instanceof ExecError && err.exitCode === 1) return null
          throw err
        }
      },
      // extras: begin (read-only game-readiness rows)
      gameReady: () =>
        readGameReadyFacts(() => {
          const real = createRealDisplayBackend()
          return { current: real.current(), supportedHz: real.supportedHz() }
        }),
      gameExes: () => store.get().games.map((g) => g.exe),
      // extras: end
      // acgate: begin (read-only risky-driver scan and the per-game anti-cheat summary)
      acDrivers: () => acgate.scan(),
      acGames: () =>
        store.get().games.map((g) => gameGateRow(g.name, acgate.profileForGame(g), g, controller.configuredFeatures(g), mainT)),
      // acgate: end
      blackbox: () => blackbox.facts(), // blackbox
      devwatch: () => devWatch.doctorCheck(), // devwatch
      micdoc: () => {
        if (micDoc === null) throw new Error('micdoc: not started yet')
        return micDoc.doctorCheck()
      }, // micdoc
      mouseCheck: () => mouseCheck.doctorCheck(), // mousecheck
      mouseAccel: () => mouseAccel.doctorCheck(), // mouseaccel: only while it is on
      driverVerdict: () => driverVerdictCheck(t, driverVerdict(sessionsService.snapshot().sessions)), // driververdict: only when a game got clearly slower or faster
      padCheck: () => mouseCheck.padDoctorCheck(), // mousecheck: the controller test
      tempTrend: () => tempTrend.doctorCheck(), // temptrend: only when a part runs 8 °C hotter than 3 months before
      // guard: Windows Security, read only; safe mode reads nothing (VIZOR_GUARD_FIXTURE=1 shows both rows)
      guard: async () => {
        const games = store.get().games
        if (safeMode) return process.env['VIZOR_GUARD_FIXTURE'] === '1' ? guardChecks(guardFixture(games, Date.now()), games) : []
        return guardChecks(await readGuardFacts(), games)
      },
      ...(dataMove ? { dataFolder: () => dataDirCheck(dataMove) } : {}), // rename
      autoBackup: () => autoBackup.doctorCheck(), // autobackup
      // onedrive: read only; safe mode reads nothing (its game and save folders are stand-ins)
      oneDrive: async () => {
        if (safeMode) return null
        const games = await Promise.all(
          store.get().games.map(async (g) => ({ name: g.name, folders: [...(g.presetId ? await library.installDirsFor(g.presetId) : []), ...(await saves.saveFolderPaths(g.id))] }))
        )
        const found = findInOneDrive(oneDriveRoots(process.env), games)
        const running = found.folders > 0 && (await listProcesses()).some((p) => p.name.toLowerCase() === 'onedrive.exe')
        return oneDriveCheck(found, running, saves.snapshot().list.state === 'ready')
      },
      driverSwaps: () => driverSwap.doctorChecks(), // driverswap: only for 14 days after a change
      freeSpace: () => {
        const drive = process.env['SystemDrive']
        if (!drive) throw new Error(t('main.err.noSystemDrive'))
        const s = fs.statfsSync(`${drive}\\`)
        return Promise.resolve({ drive, freeBytes: Number(s.bavail) * Number(s.bsize), totalBytes: Number(s.blocks) * Number(s.bsize) })
      }
    },
    env: { appName: APP_NAME, electron: process.versions.electron, node: process.versions.node, os: `${os.type()} ${os.release()}`, arch: process.arch },
    identity: { userName: os.userInfo().username, homeDir: os.homedir(), computerName: os.hostname() },
    logFiles: [helperLog.file, `${helperLog.file}.1`, elevatedHelperLog, `${elevatedHelperLog}.1`],
    restoreLines: () => restoreService.reportLines(), // restore
    // blackbox: begin (state and the latest kinds/times; never the event payloads)
    blackboxLines: () => blackBoxDiagnosticsLines(blackbox.facts(), queryEvents(blackbox.dir, { limit: 20, newestFirst: true }).events),
    // blackbox: end
    pickSavePath: saveDialog,
    showInFolder: (file) => {
      if (safeMode) throw new Error(t('main.safe.nothingOpened'))
      shell.showItemInFolder(file)
    },
    log: (line) => helperLog.info(line),
    // planc: a failed save of the live bar's copy is logged and shown, and does not throw away the finished report
    recordLast: (report) => {
      try {
        doctorHistory.record(report)
      } catch (err) {
        const why = err instanceof Error ? err.message : String(err)
        helperLog.error(`${DOCTOR_HISTORY_FILE} could not be saved: ${why}`)
        controller.reportError(t('main.err.doctorLast', { error: why }))
      }
    }
  })
  // doctor: end
  // backup: begin (back up and restore Vizor's own data; Settings and Doctor pages)
  const settingsBackup = new SettingsBackupService({
    dataDir,
    appVersion: app.getVersion(),
    safeMode,
    now: () => new Date(),
    pickSavePath: saveDialog,
    pickOpenPath: openDialog,
    restart: () => {
      app.relaunch()
      app.quit()
    },
    log: (line) => helperLog.info(line)
  })
  // backup: end
  // autobackup: begin (the same export, by itself once a day/week/month while no game runs; own file auto-backup.json)
  const autoBackup = new AutoBackupService({
    dataDir,
    backup: settingsBackup,
    now: () => new Date(),
    gameRunning: () => controller.runningGames().length > 0,
    notify: (title, body) => {
      recordNotice('problem', title, body)
      if (safeMode) {
        // Safe mode shows nothing outside the app window.
        console.log(`[safe mode] notification: ${title} - ${body}`)
        return
      }
      toasts.show('auto-backup', title, body, () => openNotice('auto-backup')) // autobackup; notifprefs: kind
    },
    pickFolder: async () => {
      // Safe mode opens no dialog; a probe names the folder with VIZOR_AUTOBACKUP_FOLDER.
      if (safeMode) {
        const forced = process.env['VIZOR_AUTOBACKUP_FOLDER']
        if (forced) return forced
        throw new Error(t('autobackup.err.safeDialog'))
      }
      const options = { title: t('autobackup.dialog.folderTitle'), properties: ['openDirectory' as const] }
      const r = mainWindow && !mainWindow.isDestroyed() ? await dialog.showOpenDialog(mainWindow, options) : await dialog.showOpenDialog(options)
      return r.canceled || !r.filePaths[0] ? null : r.filePaths[0]
    },
    log: (line) => helperLog.info(line)
  })
  // VIZOR_AUTOBACKUP_NO_AUTO=1 turns the timer off (probes and screenshots that must not write a backup by themselves).
  if (!process.env['VIZOR_AUTOBACKUP_NO_AUTO']) autoBackup.start()
  // autobackup: end

  // health: begin (hardware health watchdog: read-only, at most once a day, own file health.json)
  const healthFixture = safeMode ? (process.env['VIZOR_HEALTH_FIXTURE'] ?? null) : null
  const health = new HealthService({
    dataDir,
    now: () => new Date(),
    readers: healthFixture ? fixtureReaders(healthFixture) : realReaders(),
    gameFolders: () => library.allGameFolders(),
    systemDrive: process.env['SystemDrive'] ?? null,
    sink: blackbox,
    log: (line) => helperLog.info(line)
  })
  // A little after start, so the start is not slowed; only when the last read is a day old.
  if (!process.env['VIZOR_HEALTH_NO_AUTO']) setTimeout(() => void health.autoIfDue(), 45_000).unref()
  // health: end

  // setup: begin (Boost page setup checks: read-only, also in safe mode; the fix buttons only open a Settings page through library:openSettingsPage)
  const setupChecks = new SetupChecksService({
    readers: ((r) => {
      const fixture = hvciFixtureFrom(safeMode, process.env['VIZOR_HVCI_FIXTURE']) // hvci (safe mode only, for screenshots)
      return fixture ? hvciFixtureReaders(r, fixture) : r
    })(
      realSetupReaders(() =>
        Promise.all(store.get().games.map(async (g) => ({ id: g.id, name: g.name, folders: g.presetId ? await library.installDirsFor(g.presetId) : [] })))
      )
    ),
    now: () => new Date(),
    log: (line) => helperLog.info(line),
    hvciNeeds: () => libraryHvciNeeds() // hvci
  })
  // setup: end

  // runcard: begin (Run Card: own file runcards.json; a card leaves this PC only as a file or text the person copies)
  let runcardSeq = 0
  const runcardRedactor = createRedactor({ userName: os.userInfo().username, homeDir: os.homedir(), computerName: os.hostname() })
  const runcards = new RunCardService({
    filePath: path.join(dataDir, RUNCARDS_FILE),
    appVersion: app.getVersion(),
    now: () => new Date(),
    newId: () => `rc-${Date.now().toString(36)}-${(runcardSeq++).toString(36)}`,
    sessions: () => sessionsService.snapshot().sessions,
    gameLabel: (gameId) => {
      const presetId = store.get().games.find((g) => g.id === gameId)?.presetId
      return presetId ? (library.snapshot().presets.find((p) => p.id === presetId)?.name ?? null) : null
    },
    boostFor: (gameId) => {
      if (!store.get().games.some((g) => g.id === gameId)) return { preset: null, tweaks: [] }
      const cfg = advanced.config(gameId)
      const matched = matchingPreset(cfg.tweaks)
      return {
        preset: matched ? (PRESETS.find((p) => p.id === matched)?.title ?? null) : null,
        tweaks: cfg.tweaks.map((id) => TWEAKS.find((t) => t.id === id)?.title ?? id)
      }
    },
    hardware: async () => {
      const problems: string[] = []
      const cpus = os.cpus()
      let gpu: string | null = null
      try {
        // Read-only. The display reader is not needed here, so it is stubbed (the facts record that it was not read).
        const facts = await readGameReadyFacts(() => {
          throw new Error('display not needed for a Run Card')
        })
        const names = [...new Set(facts.gpus.map((g) => g.name).filter((n) => n !== '' && !/basic render|remote display|virtual/i.test(n)))]
        gpu = names.length > 0 ? names.join(' + ').slice(0, 120) : null
        if (gpu === null) problems.push(t('main.err.gpuUnknown'))
      } catch (err) {
        problems.push(t('main.err.gpuUnreadable', { error: (err as Error).message }))
      }
      return {
        hardware: {
          gpu,
          cpu: cpus[0]?.model.replace(/\s+/g, ' ').trim() || null,
          ramGb: Math.max(1, Math.round(os.totalmem() / 1024 ** 3)),
          osBuild: `Windows ${os.release()}`
        },
        problems
      }
    },
    redact: runcardRedactor,
    chooseSavePath: async (defaultName) => {
      // Safe mode shows no dialog; a probe names the file with VIZOR_RUNCARD_SAVE_FILE.
      if (safeMode) {
        const forced = process.env['VIZOR_RUNCARD_SAVE_FILE']
        if (forced) return forced
        throw new Error(t('main.safe.fileDialogs'))
      }
      const options = { title: t('main.pick.saveRunCard'), defaultPath: defaultName, filters: [{ name: t('main.pick.runCard'), extensions: ['json'] }] }
      const r = mainWindow && !mainWindow.isDestroyed() ? await dialog.showSaveDialog(mainWindow, options) : await dialog.showSaveDialog(options)
      return r.canceled || !r.filePath ? null : r.filePath
    },
    chooseOpenPath: async () => {
      if (safeMode) {
        const forced = process.env['VIZOR_RUNCARD_OPEN_FILE']
        if (forced) return forced
        throw new Error(t('main.safe.fileDialogs'))
      }
      const options = { title: t('main.pick.openRunCard'), properties: ['openFile' as const], filters: [{ name: t('main.pick.runCard'), extensions: ['json'] }] }
      const r = mainWindow && !mainWindow.isDestroyed() ? await dialog.showOpenDialog(mainWindow, options) : await dialog.showOpenDialog(options)
      return r.canceled || !r.filePaths[0] ? null : r.filePaths[0]
    },
    copyText: async (text) => {
      // Safe mode only: a probe names a file to receive the text, so the person's real clipboard is not touched.
      const sink = safeMode ? process.env['VIZOR_RUNCARD_CLIPBOARD_FILE'] : undefined
      if (sink) fs.writeFileSync(sink, text, 'utf8')
      else await clipboard.writeText(text)
    }
  })
  // runcard: end

  // coach: begin (local AI coach: its own file coach.json holds only the chosen model's name; talks only to Ollama on this PC)
  // VIZOR_COACH_OLLAMA_URL is read in safe mode only (probes); the service refuses anything but a loopback address.
  const coach = new CoachService({
    filePath: path.join(dataDir, COACH_FILE),
    ollamaUrl: safeMode ? process.env['VIZOR_COACH_OLLAMA_URL'] : undefined,
    redact: createRedactor({ userName: os.userInfo().username, homeDir: os.homedir(), computerName: os.hostname() })
  })
  // coach: end
  // storagechat: begin (storage chat: reads the Space viewer's scan and the cleaner's last scan; own file storage-history.json holds only compact totals)
  // In a safe-mode fixture run the folders it looks for are the fixture's, like the cleaner's; VIZOR_STORAGE_GAMES names extra game folders (probes only).
  const storageFx = safeMode ? (process.env['VIZOR_TOOLS_FIXTURE'] ?? null) : null
  const storageEnv = storageFx
    ? {
        userProfile: path.join(storageFx, 'User'),
        systemRoot: path.join(storageFx, 'Windows'),
        programFiles: path.join(storageFx, 'Program Files'),
        programFilesX86: path.join(storageFx, 'Program Files (x86)'),
        programData: path.join(storageFx, 'ProgramData'),
        localAppData: path.join(storageFx, 'Local'),
        appData: path.join(storageFx, 'Roaming')
      }
    : {
        userProfile: os.homedir(),
        systemRoot: process.env['SystemRoot'] ?? null,
        programFiles: process.env['ProgramFiles'] ?? null,
        programFilesX86: process.env['ProgramFiles(x86)'] ?? null,
        programData: process.env['ProgramData'] ?? null,
        localAppData: process.env['LOCALAPPDATA'] ?? null,
        appData: process.env['APPDATA'] ?? null
      }
  const storageChat = new StorageChatService({
    historyPath: path.join(dataDir, STORAGE_HISTORY_FILE),
    tree: () => tools.currentSpaceTree(),
    env: storageEnv,
    drives: () => tools.spaceDrives(),
    gameFolders: async () => {
      const extra = safeMode ? (process.env['VIZOR_STORAGE_GAMES'] ?? '').split(';').filter((x) => x !== '') : []
      return [...(await library.allGameFolders()), ...extra]
    },
    cleaner: () => tools.lastCleanScanResult(),
    coach,
    redact: createRedactor({ userName: os.userInfo().username, homeDir: os.homedir(), computerName: os.hostname() }),
    log: (line) => helperLog.info(line)
  })
  tools.onSpaceScanned = (tree) => {
    void storageChat.onScanned(tree)
  }
  // storagechat: end
  // saferun: begin (Safe Run: a file is tried inside Windows Sandbox; own file saferun.json; results under <data dir>\saferun\<id>)
  let saferunSeq = 0
  const saferunRedactor = createRedactor({ userName: os.userInfo().username, homeDir: os.homedir(), computerName: os.hostname() })
  const saferunFeature = realFeatureReader()
  const saferunFakeDir = safeMode ? process.env['VIZOR_SAFERUN_FAKE'] : undefined
  const saferunFeatureEnv = safeMode ? process.env['VIZOR_SAFERUN_FEATURE'] : undefined
  let saferunExe: string | null = null
  const saferun = new SafeRunService({
    rootDir: path.join(dataDir, SAFERUN_DIR),
    filePath: path.join(dataDir, SAFERUN_FILE),
    safeMode,
    now: () => new Date(),
    newId: () => `sr-${Date.now().toString(36)}-${(saferunSeq++).toString(36)}`,
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    bootGraceSec: safeMode && process.env['VIZOR_SAFERUN_GRACE_SEC'] ? Number(process.env['VIZOR_SAFERUN_GRACE_SEC']) : undefined,
    detect: async () => {
      const real = await saferunFeature()
      saferunExe = real.exePath
      // Safe mode may pretend the feature is on (with a stand-in launcher) or off, so the page can be shown both ways.
      if (saferunFeatureEnv === 'ready' && saferunFakeDir) return { ...real, state: 'ready' as const, message: t('main.safe.sandboxStandIn'), steps: [] }
      if (saferunFeatureEnv === 'not-enabled') return { ...real, state: 'not-enabled' as const, exePath: null }
      return real
    },
    choosePath: async () => {
      if (safeMode) {
        const forced = process.env['VIZOR_SAFERUN_FILE']
        if (forced) return forced
        throw new Error(t('main.safe.fileDialogs'))
      }
      const options = { title: t('main.pick.saferunFile'), properties: ['openFile' as const], filters: [{ name: t('main.pick.programsAndScripts'), extensions: ['exe', 'msi', 'bat', 'cmd', 'ps1', 'vbs', 'js', 'jar', 'scr'] }] }
      const r = mainWindow && !mainWindow.isDestroyed() ? await dialog.showOpenDialog(mainWindow, options) : await dialog.showOpenDialog(options)
      return r.canceled || !r.filePaths[0] ? null : r.filePaths[0]
    },
    hashFile: (file) => hashFileSha256(file),
    readSignature: (file) => readAuthenticodeSignature(file),
    launch: (wsbPath) => {
      if (saferunFakeDir) {
        const mode = (process.env['VIZOR_SAFERUN_FAKE_MODE'] ?? 'normal') as FakeMode
        return fakeLauncher(saferunFakeDir, mode)(wsbPath)
      }
      if (safeMode) throw new Error(t('main.safe.sandbox'))
      return realLauncher(() => saferunExe)(wsbPath)
    },
    redact: saferunRedactor,
    chooseSavePath: async (defaultName) => {
      if (safeMode) {
        const forced = process.env['VIZOR_SAFERUN_SAVE_FILE']
        if (forced) return forced
        throw new Error(t('main.safe.fileDialogs'))
      }
      const options = { title: t('main.pick.saveSaferun'), defaultPath: defaultName, filters: [{ name: t('main.pick.text'), extensions: ['txt'] }] }
      const r = mainWindow && !mainWindow.isDestroyed() ? await dialog.showSaveDialog(mainWindow, options) : await dialog.showSaveDialog(options)
      return r.canceled || !r.filePath ? null : r.filePath
    }
  })
  // saferun: end

  // netq: begin (service)
  // Nothing here measures until the Network page asks or "monitor while a game runs" is on and a game runs.
  const netqFixture = loadNetqFixture(process.env, safeMode)
  const netq = new NetqService({
    dataDir,
    scheduler: realScheduler,
    probe: (t) => probeTarget(t),
    games: () => store.get().games.map((g) => ({ id: g.id, name: g.name })),
    runningGames: () => controller.runningGames().map((g) => ({ gameId: g.gameId, name: g.name })),
    readAdapters: () => readDns(),
    bench: realBenchDeps(),
    systemDnsServers: () => netqFixture?.systemDns ?? dns.getServers(),
    readGateway: async () => (netqFixture && netqFixture.gateway !== undefined ? netqFixture.gateway : readDefaultGateway()),
    icmp: (host) => icmpProbe(host),
    tcp: (host, port) => tcpProbe(host, port),
    https: () => httpsHead(netqFixture?.httpsUrl ?? DOCTOR_HTTPS_URL),
    presetServers: netqFixture?.presetServers ?? {
      cloudflare: DNS_PRESETS.cloudflare.servers,
      google: DNS_PRESETS.google.servers,
      quad9: DNS_PRESETS.quad9.servers
    },
    ispServers: netqFixture?.ispServers,
    internetHost: netqFixture?.internet,
    dnsNames: netqFixture?.dnsNames,
    send: (snapshot) => send(mainWindow, 'netq:snapshot', snapshot),
    reportError: (message) => controller.reportError(message),
    onDoctor: (r) => blackbox.emit(doctorVerdictEvent(r)), // blackbox
    onBench: (r) => blackbox.emit(benchVerdictEvent(r)) // blackbox
  })
  // "Monitor while a game runs" follows the process watcher, which has no hook for this.
  setInterval(() => netq.syncGate(), 2000).unref()
  app.once('will-quit', () => netq.monitor.dispose())
  // netq: end (service)
  // isp: begin (evidence log, route doctor and the report; it listens to the monitor above, no second ping loop)
  const isp = new IspService({
    dataDir,
    targets: () => netq.monitor.data(),
    runChecks: () => netq.runDoctor(),
    runRoute: netqFixture?.route ? fixtureRouteRunner(netqFixture.route) : realRouteRunner,
    pickSavePath: saveDialog,
    identity: { userName: os.userInfo().username, homeDir: os.homedir(), computerName: os.hostname() },
    gameNames: () => store.get().games.map((g) => g.name),
    appName: APP_NAME,
    appVersion: app.getVersion(),
    reportError: (message) => controller.reportError(message),
    log: (line) => helperLog.info(line)
  })
  netq.monitor.on('update', () => isp.observe())
  // isp: end (evidence log)
  // pinghours: ping by time of day, from the same monitor loop, only for minutes while a game runs
  const pingHours = new PingHoursService({
    filePath: path.join(dataDir, PINGHOURS_FILE),
    targets: () => netq.monitor.data(),
    gameRunning: () => controller.runningGames().length > 0,
    reportError: (message) => controller.reportError(message)
  })
  netq.monitor.on('update', () => pingHours.observe())
  // wifi: begin (Wi-Fi shield; read-only, driven by the same monitor loop, no second poller)
  const wifiReaders = netqFixture?.wifi
    ? fixtureWifiReaders(netqFixture.wifi)
    : { readInterfaces: readWlanInterfaces, readNetworks: readWlanNetworks, readPowerSaving: readWlanPowerSaving }
  const wifiPast = netqFixture?.wifi?.pastPings ? fixturePastPings(netqFixture.wifi.pastPings, Date.now()) : null // wifiscan: fixture only
  const wifiShield = new WifiShield({
    readLocation: readLocationOn, // wifiscan (the fixture readers replace it)
    ...wifiReaders,
    targets: () => (wifiPast ? [wifiPast, ...netq.monitor.data()] : netq.monitor.data()),
    measuring: () => netq.monitor.isRunning(),
    scanPause: () => wifiScan.state(), // wifiscan
    reportError: (message) => controller.reportError(message)
  })
  if (wifiPast) await wifiShield.backfill(wifiPast.samples.length / 5) // wifiscan: fixture only
  netq.monitor.on('update', () => wifiShield.observe())
  // wifi: end
  // recap: begin (the recap reads the same monitor's samples while a game runs; no second ping loop)
  netq.monitor.on('update', () => recapService.observePing(netq.monitor.data()))
  // recap: end
  // netfix: begin ("Fix my connection": read-only probes built from the netq pieces; safe mode answers from a made-up scenario)
  const netfixFake = netfixScenario(process.env, safeMode)
  const netfixBase: Pick<NetfixProbeDeps, 'games' | 'gameServers'> = {
    games: () => store.get().games.map((g) => ({ id: g.id, name: g.name })),
    gameServers: (gameId) => netq.snapshot().file.gameServers[gameId] ?? []
  }
  const netfixBench = realBenchDeps()
  const netfixDeps: NetfixProbeDeps =
    netfixFake !== null
      ? fakeNetfixDeps(netfixFake, netfixBase)
      : {
          ...netfixBase,
          resolve: async (servers, name) => (await netfixBench.createResolver(servers).resolve4(name)) as string[],
          systemDnsServers: () => dns.getServers(),
          publicDnsServers: DNS_PRESETS.cloudflare.servers,
          tcp: (host, port) => tcpProbe(host, port, NETFIX_TCP_TIMEOUT_MS),
          icmp: (host) => icmpProbe(host),
          https: (url) => httpsHead(url),
          internetHost: DOCTOR_INTERNET_HOST,
          neutralHttps: () => httpsHead(DOCTOR_HTTPS_URL),
          now: () => performance.now()
        }
  // netfix: end
  // forecast: begin (pre-game forecast: composes results the app already keeps; read only, cached for a minute)
  interface ForecastFixture {
    runningPrograms?: string[] | null
    memory?: { freeBytes: number; totalBytes: number } | null
    currentDriver?: string | null
    currentOsBuild?: string | null
  }
  const forecastFixture: ForecastFixture | null =
    safeMode && process.env['VIZOR_FORECAST_FIXTURE'] ? (JSON.parse(fs.readFileSync(process.env['VIZOR_FORECAST_FIXTURE'], 'utf8')) as ForecastFixture) : null
  const driveOf = (dir: string): string | null => {
    const m = /^([A-Za-z]):[\\/]/.exec(dir.trim())
    return m && m[1] ? m[1].toUpperCase() : null
  }
  const forecastService = new ForecastService({
    now: () => new Date(),
    game: (gameId) => store.get().games.find((g) => g.id === gameId),
    stored: (gameId) => {
      const game = store.get().games.find((g) => g.id === gameId)
      if (!game) throw new Error(t('main.err.gameGone'))
      const dirs = game.presetId ? library.knownInstallDirsFor(game.presetId) : []
      const drives = [...new Set(dirs.map(driveOf).filter((d): d is string => d !== null))]
      const blackBoxOn = blackbox.snapshot().settings.enabled
      const events = blackBoxOn ? queryEvents(blackbox.dir, { kinds: ['system.update'], limit: 200 }).events : []
      const sessions = sessionsService.snapshot().sessions
      let regression: ReturnType<typeof buildRegression> | null = null
      try {
        regression = buildRegression({ sessions: () => sessions, blackBoxEvents: () => events, driverSwaps: () => driverSwap.changes(), journal: () => journal.entries(), autotune: () => tune.file() }, gameId)
      } catch (err) {
        helperLog.info(`forecast: the "What changed?" analysis failed: ${(err as Error).message}`)
      }
      return {
        sessions,
        currentDriver: forecastFixture ? (forecastFixture.currentDriver ?? null) : knownGpuDriver,
        currentOsBuild: forecastFixture ? (forecastFixture.currentOsBuild ?? null) : os.release(),
        health: health.latest(),
        gameDrive: drives.length === 1 ? (drives[0] as string) : null,
        gameDrives: [...new Set(library.knownGameFolders().map(driveOf).filter((d): d is string => d !== null))],
        journal: journal.entries(),
        gameRunning: controller.runningGames().some((g) => g.gameId === gameId),
        regression,
        changes: regression ? blackBoxFacts(events).filter((f) => f.kind === 'driver' || f.kind === 'windows') : [],
        wifi: wifiShield.snapshot(),
        anticheat: { row: gameGateRow(game.name, acgate.profileForGame(game), game, controller.configuredFeatures(game), mainT) }
      }
    },
    live: async () => {
      if (forecastFixture) return { runningPrograms: forecastFixture.runningPrograms ?? null, memory: forecastFixture.memory ?? null }
      // Safe mode never reads this PC's processes.
      let runningPrograms: string[] | null = null
      if (!safeMode) {
        try {
          runningPrograms = (await listProcesses()).map((p) => p.name)
        } catch (err) {
          helperLog.info(`forecast: the process list could not be read: ${(err as Error).message}`)
        }
      }
      return { runningPrograms, memory: { freeBytes: os.freemem(), totalBytes: os.totalmem() } }
    },
    scan: async () => (await acgate.scan()).rows,
    log: (line) => helperLog.info(line)
  })
  // forecast: end
  // sessions: begin
  // Quick actions: the strip's buttons and the hotkeys call what the app already had.
  const quickService = new QuickService({
    filePath: path.join(dataDir, QUICK_FILE),
    hotkeysOff: safeMode ? t('main.safe.hotkeys') : null,
    registrar: {
      register: (accelerator, callback) => shortcuts.register(accelerator, callback), // hotkeys: recorded
      unregister: (accelerator) => shortcuts.unregister(accelerator)
    },
    data: () => store.get(),
    status: () => controller.getStatus(),
    sounds: () => {
      const snap = soundsRuntime.service.snapshot()
      return { stopAllHotkey: snap.file.settings.stopAllHotkey, stopAllProblem: snap.hotkeyProblems['stop-all'] ?? null, playing: snap.playing.length }
    },
    soundHotkeys: () => {
      const file = soundsRuntime.service.snapshot().file
      return [...collectBindings(file).map((b) => ({ name: ownerLabel(file, b.owner, t), accelerator: b.accelerator })), ...(voice?.ownHotkeysNamed() ?? []), ...(screenColor?.ownHotkeysNamed() ?? []), ...(voiceFx?.ownHotkeysNamed() ?? []), ...(sbOverlay?.ownHotkeysNamed() ?? []), ...(quickPanel?.ownHotkeysNamed() ?? []), ...(obs?.ownHotkeysNamed() ?? [])] // voice, screen, voicefx, sboverlay, quickpanel, obs
    },
    mic: () => {
      const st = mic.status()
      return { phase: st.phase, running: st.running, engineFound: st.engine.path !== null, blocked: (st.conflict?.processes.length ?? 0) > 0 && !st.safeMode }
    },
    startBypass: (id) => bypass.start(id),
    stopBypass: () => bypass.stop(),
    restoreBoost: async () => (await controller.restoreBoostNow()).errors,
    toggleGamma: () => controller.toggleGamma(),
    toggleCrosshair: () => crosshairService.toggle(),
    toggleOverlay: () => controller.toggleOverlay(),
    stopSounds: () => soundsRuntime.service.stop(null),
    startMic: () => mic.start(),
    stopMic: () => mic.stop(),
    reportError: (message) => controller.reportError(message),
    changed: (state) => {
      send(mainWindow, 'quick:state', state)
      if (tray) updateTray(tray, controller.getStatus(), store.get(), trayActions, mic.trayItems())
    }
  })
  quick = quickService
  // voice: begin (opt-in voice commands; a closed grammar, the Windows recogniser, every action through an existing path)
  const voiceFake = safeMode && process.env['VIZOR_VOICE_FAKE'] === '1' ? new FakeRecogniser() : null
  const voiceService = new VoiceService({
    filePath: path.join(dataDir, VOICE_FILE),
    safeMode,
    hotkeysOff: safeMode ? t('main.safe.hotkeys') : null,
    recogniser: voiceFake ?? new WindowsRecogniser(),
    simulated: voiceFake !== null,
    simulate: voiceFake ? (text, confidence) => voiceFake.say(text, confidence) : undefined,
    registrar: {
      register: (accelerator, callback) => shortcuts.register(accelerator, callback), // hotkeys: recorded
      unregister: (accelerator) => shortcuts.unregister(accelerator)
    },
    sounds: () => soundsRuntime.service.snapshot().file.sounds.map((s) => ({ id: s.id, name: s.name })),
    others: () => [
      ...otherHotkeys(store.get(), collectBindings(soundsRuntime.service.snapshot().file).map((b) => ({ name: ownerLabel(soundsRuntime.service.snapshot().file, b.owner, t), accelerator: b.accelerator })), tMain),
      ...quickService.ownHotkeysNamed(),
      ...(screenColor?.ownHotkeysNamed() ?? []), // screen
      ...(voiceFx?.ownHotkeysNamed() ?? []), // voicefx
      ...(sbOverlay?.ownHotkeysNamed() ?? []), // sboverlay
      ...(quickPanel?.ownHotkeysNamed() ?? []), // quickpanel
      ...(obs?.ownHotkeysNamed() ?? []) // obs
    ],
    execute: async (action) => {
      switch (action.kind) {
        case 'mic-off':
          if (!mic.status().running) return t('main.voice.micAlreadyStopped')
          await quickService.run('mic') // the same validated path as the Dashboard button
          return t('main.voice.micStopped')
        case 'mic-on':
          if (mic.status().running) return t('main.voice.micAlreadyRunning')
          await quickService.run('mic')
          return t('main.voice.micStarting')
        case 'sound-play': {
          const r = await soundsRuntime.service.play(action.soundId)
          return r.warnings.length > 0 ? t('main.voice.playingWarnings', { warnings: r.warnings.join('; ') }) : t('main.voice.playing')
        }
        case 'sound-stop':
          await quickService.run('sounds-stop')
          return t('main.voice.soundsStopped')
        case 'boost-on': {
          // The boost itself runs the anti-cheat gate and writes the change journal, exactly like the Boost page.
          const games = controller.runningGames().filter((g) => g.weak !== true)
          if (games.length === 0) throw new Error(t('main.voice.noGame'))
          if (games.length > 1) throw new Error(t('main.voice.severalGames'))
          const game = games[0]
          if (!game) throw new Error(t('main.voice.noGame'))
          await controller.applyBoost(game.gameId)
          return t('main.voice.boostApplied', { game: game.name })
        }
        case 'boost-off': {
          const r = await controller.restoreBoostNow()
          if (r.errors.length > 0) throw new Error(t('main.voice.restoreProblems', { errors: r.errors.join('; ') }))
          return r.notes.length > 0 ? r.notes.join(' ') : t('main.voice.boostRestored')
        }
        case 'ping': {
          const targets = netq.monitor.data().filter((t) => t.stats.last !== null)
          const p = targets.find((x) => x.source === 'game') ?? targets[0]
          if (!p || p.stats.last === null) throw new Error(t('main.voice.noPing'))
          const ms = fmt().number(Math.round(p.stats.last))
          const loss = fmt().percent(p.stats.lossPercent)
          return p.stats.avg === null
            ? t('main.voice.ping', { target: p.label, ms, loss })
            : t('main.voice.pingAvg', { target: p.label, ms, avg: fmt().number(Math.round(p.stats.avg)), loss })
        }
      }
    },
    changed: (state) => send(mainWindow, 'voice:state', state)
  })
  voice = voiceService
  voiceService.start().catch((err: unknown) => controller.reportError(t('main.err.voice', { error: (err as Error).message })))
  app.once('will-quit', () => voiceService.shutdown())
  // voice: end
  // voicefx: begin (Vizor's voice changer and text-to-speech; the engine is a separate exe found by path)
  const voiceFxService = new VoiceFxService({
    filePath: path.join(dataDir, VOICEFX_FILE),
    safeMode,
    resourcesDir: app.isPackaged ? process.resourcesPath : path.join(app.getAppPath(), 'resources'),
    log: (line) => helperLog.info(line),
    hotkeysOff: safeMode ? t('main.safe.hotkeys') : null,
    registrar: {
      register: (accelerator, callback) => shortcuts.register(accelerator, callback), // hotkeys: recorded
      unregister: (accelerator) => shortcuts.unregister(accelerator)
    },
    others: () => [
      ...otherHotkeys(store.get(), collectBindings(soundsRuntime.service.snapshot().file).map((b) => ({ name: ownerLabel(soundsRuntime.service.snapshot().file, b.owner, t), accelerator: b.accelerator })), tMain),
      ...quickService.ownHotkeysNamed(),
      ...voiceService.ownHotkeysNamed(),
      ...(screenColor?.ownHotkeysNamed() ?? []), // screen
      ...(sbOverlay?.ownHotkeysNamed() ?? []), // sboverlay
      ...(quickPanel?.ownHotkeysNamed() ?? []), // quickpanel
      ...(obs?.ownHotkeysNamed() ?? []) // obs
    ],
    micRunning: () => mic.status().running,
    inputTrouble: (p) => (p === null ? micDoc?.resolved('voicefx') : micDoc?.report({ source: 'voicefx', ...p })), // micdoc
    push: (s) => send(mainWindow, 'voicefx:state', s),
    pushLevel: (level) => send(mainWindow, 'voicefx:level', { level })
  })
  voiceFx = voiceFxService
  voiceFxService.applyHotkey()
  // voicefx: end
  // mate: begin (Clean up teammates: its own voice engine process; carries on at start when it was on)
  const teammates = new TeammatesService({
    filePath: path.join(dataDir, TEAMMATES_FILE),
    safeMode,
    launch: () => voiceFxService.launchSpec(),
    log: (line) => helperLog.info(line),
    push: (s) => send(mainWindow, 'teammates:state', s),
    ...(safeMode && process.env['VIZOR_FAKE_TEAMMATE_CABLE'] ? { fakeCable: process.env['VIZOR_FAKE_TEAMMATE_CABLE'] as 'hifi' | 'ab' | 'none' } : {})
  })
  void teammates.init() // shows and logs its own failure
  // mate: end
  // micdoc: begin ("Windows audio is broken for this mic": read-only endpoint check; the restart goes through the admin helper. Safe mode: fixture and fake)
  const micDocService = new MicDocService({
    safeMode,
    scan: safeMode ? () => Promise.resolve(fixtureScan()) : async () => parseEndpointScan(await runPowerShell(ENDPOINT_SCAN_SCRIPT, 30_000)),
    restartServices: safeMode
      ? () => fakeRestartServices((line) => helperLog.info(line), (ms) => new Promise((resolve) => setTimeout(resolve, ms)))
      : () => helper.request({ type: 'audio.restartServices' }, 90_000),
    mic: { running: () => mic.status().running, stop: () => mic.stop(), start: () => mic.start() },
    voiceFx: { running: () => voiceFxService.isRunning(), stop: () => voiceFxService.stop(), start: () => voiceFxService.start() },
    chosenInputs: () => [mic.store.get().settings.input_name, voiceFxService.snapshot().file.inputName].filter((n): n is string => n !== null && n !== ''),
    push: (s) => send(mainWindow, 'micdoc:state', s),
    log: (line) => helperLog.info(line)
  })
  micDoc = micDocService
  if (safeMode && process.env['VIZOR_MICDOC_FIXTURE'] === '1') micDocService.report(FIXTURE_REPORT)
  // micdoc: end
  // nlcontrol: begin (plain sentences -> a plan to confirm; every step is an action the app already has)
  const nlFake = safeMode && process.env['VIZOR_NLCONTROL_FAKE'] === '1'
  const nlGate = (gameId: string, features: readonly GateFeature[]): { decision: GateDecision; name: string | null } => {
    const game = store.get().games.find((g) => g.id === gameId)
    if (!game) return { decision: { active: false, mode: 'off', risky: [], skip: [], unknown: [] }, name: null }
    const r = acgate.decide(game, features)
    return { decision: r.decision, name: r.profile.name }
  }
  const nlRedact = createRedactor({ userName: os.userInfo().username, homeDir: os.homedir(), computerName: os.hostname() })
  const nlFakePc = nlFake ? createFakePc({ journal, games: () => store.get().games.map((g) => ({ id: g.id, name: g.name, exe: g.exe })), gate: nlGate }) : null
  const nlActions = nlFakePc
    ? nlFakePc.actions
    : createRealActions({
        games: () => store.get().games,
        status: () => controller.getStatus(),
        quickViews: () => buildQuickActions({ status: controller.getStatus(), data: store.get(), state: quickService.state() }, tMain),
        quickRun: (id) => quickService.run(id),
        gate: nlGate,
        applyGamma: (preset) => controller.applyGamma(preset),
        previewBoost: (id) => controller.previewBoost(id),
        isEmptyBoostPlan,
        applyBoost: (id) => controller.applyBoost(id),
        restoreBoost: () => controller.restoreBoostNow(),
        applyAdvanced: (id) => advanced.apply(id),
        restoreAdvanced: () => advanced.restoreNow(),
        displayState: () => display.state(),
        setGameHz: (id, hz) => display.setGameHz(id, hz),
        startupList: () => startup.list(),
        setStartup: (id, on) => startup.setEnabled(id, on),
        runDoctor: () => doctor.run()
      })
  const nlControl = new NlControlService({
    filePath: path.join(dataDir, NL_FILE),
    actions: nlActions,
    journalIds: () => journal.entries().map((e) => e.id),
    undoable: (ids) => ids.filter((id) => {
      const e = journal.find(id)
      return e !== undefined && isUndoable(e)
    }),
    undoEntries: (ids) => restoreService.undoMany(ids),
    assist: nlFake ? null : createOllamaAssist(),
    mask: nlRedact,
    now: () => new Date(),
    newId: () => `nl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
  })
  // nlcontrol: end
  // guide: begin (what the getting-started help remembers)
  const selfUsage = new SelfUsageMeter({ metrics: () => app.getAppMetrics(), now: () => Date.now(), cores: os.cpus().length }) // light
  const guideService = new GuideService({ filePath: path.join(dataDir, GUIDE_FILE), safeMode, forceWizard: process.env['VIZOR_SHOW_WIZARD'] === '1' })
  // guide: end
  app.once('will-quit', () => quickService.shutdown())
  // The history's heartbeat: what a crash can cost is at most this much of the last session.
  setInterval(() => {
    try {
      sessionsService.tick()
    } catch (err) {
      controller.reportError(t('main.err.sessionHistory', { error: (err as Error).message }))
    }
  }, HEARTBEAT_MS).unref()
  // sessions: end

  // lag: begin (the lag detective: reads existing counters once a second while a game runs; its incidents go into the session record)
  {
    const lagFixture = safeMode && process.env['VIZOR_LAG_FIXTURE'] === '1'
    let lagIncidentSeq = 0
    const lagMeter = new OverheadMeter()
    const selfName = path.basename(process.execPath, '.exe').toLowerCase()
    const lagInputs: LagInputs = lagFixture
      ? new FixtureLagInputs()
      : new RealLagInputs({
          source: new LagCounterSource({
            localPath: localCounterPath,
            now: () => Date.now(),
            cores: Math.max(1, os.cpus().length),
            // The game itself and this app are never blamed; neither are the readers.
            exclude: () => {
              const games = new Set(controller.runningGames().map((g) => g.exe.toLowerCase().replace(/.exe$/, '')))
              for (const child of controller.gameChildNames()) games.add(child) // the program a launcher entry started is the game too
              return (name) => games.has(name) || name === selfName || name === 'typeperf' || name.startsWith('presentmon')
            },
            onProblem: (message) => controller.reportError(message),
            onCost: (ms) => lagMeter.add(ms)
          }),
          fps: () => controller.currentFps().fps.value,
          frames: (exe) => frames.lagTake(exe),
          ping: () => ping.data()[0]?.stats.last ?? null,
          pingSubscribe: () => ping.subscribe(),
          pingUnsubscribe: () => ping.unsubscribe(),
          gpuClockPct: () => flightGpuClockPct // flight
        })
    const recorder = new LagRecorder({
      now: () => Date.now(),
      perf: () => performance.now(),
      newId: () => `l-${Date.now().toString(36)}-${(lagIncidentSeq++).toString(36)}`,
      running: () => controller.runningGames().filter((g) => g.pids.length > 0).map((g) => ({ gameId: g.gameId, name: g.name, exe: g.exe })),
      settings: () => sessionsService.lagSettings(),
      inputs: lagInputs,
      meter: lagMeter,
      onLive: (live) => send(mainWindow, 'lag:live', live),
      report: (message) => controller.reportError(message)
    })
    lagRecorder = recorder
    setInterval(() => recorder.tick(), 1000).unref()
    // After the sessions were closed (shutdown runs before will-quit), so their incidents were taken first.
    app.once('will-quit', () => recorder.stop())
  }
  // lag: end

  // vram: begin (graphics memory full: one reader every few seconds while a game runs; safe mode reads nothing, VIZOR_VRAM_FIXTURE=1 feeds made-up readings)
  {
    const vramFixture = safeMode && process.env['VIZOR_VRAM_FIXTURE'] === '1'
    if (!safeMode || vramFixture) {
      const watcher = new VramWatcher({
        now: () => Date.now(),
        running: () => controller.runningGames().filter((g) => g.pids.length > 0).map((g) => ({ gameId: g.gameId, exe: g.exe, pids: g.pids })),
        source: vramFixture ? new FixtureVramSource() : new RealVramSource({ localPath: localCounterPath, now: () => Date.now(), report: (m) => controller.reportError(m) }),
        frames: (exe) => frames.frameTotals(exe),
        onLive: (live) => send(mainWindow, 'vram:live', live),
        privateBytes: vramFixture ? fixturePrivateBytes(() => Date.now()) : readPrivateBytes, // leak (safe mode never reads this PC's processes)
        report: (m) => controller.reportError(m)
      })
      vramWatcher = watcher
      setInterval(() => watcher.tick(), VRAM_INTERVAL_SEC * 1000).unref()
      // After the sessions were closed (shutdown runs before will-quit), so their notes were taken first.
      app.once('will-quit', () => watcher.stop())
    }
  }
  // vram: end

  // paddrop: begin (controllers that drop out and come back while a game runs; safe mode reads nothing, VIZOR_PADDROP_FIXTURE=1 drops a made-up one for 3 s of every 30)
  {
    const padFixture = safeMode && process.env['VIZOR_PADDROP_FIXTURE'] === '1'
    if (!safeMode || padFixture) {
      const pads = new XInputPadSource()
      const watcher = new PadDropWatcher({
        now: () => Date.now(),
        running: () => controller.runningGames().filter((g) => g.pids.length > 0).map((g) => ({ gameId: g.gameId })),
        connected: padFixture ? (slot) => slot === 0 && Date.now() % 30_000 >= 3000 : (slot) => pads.read(slot) !== null,
        report: (m) => controller.reportError(m)
      })
      padDropWatcher = watcher
      const timer = setInterval(() => watcher.tick(), PADDROP_INTERVAL_MS).unref()
      app.once('will-quit', () => clearInterval(timer))
    }
  }
  // paddrop: end

  // clips: begin (Discord's Clips recorder busy during a game: one notification per game, ever, and a line on the session.
  // Safe mode reads nothing; VIZOR_CLIPS_FIXTURE=<percent of a core>, safe mode only, feeds a made-up recorder.)
  {
    const clipsFixture = safeMode ? (process.env['VIZOR_CLIPS_FIXTURE'] ?? null) : null
    if (!safeMode || clipsFixture !== null) {
      const told = new ClipsStore(path.join(dataDir, CLIPS_FILE))
      const reader = clipsFixture !== null ? fixtureClips(Number(clipsFixture), () => Date.now()) : { find: findClips, cpuTimes: cpuTimesOf(processCpuMs) }
      clipsWatcher = new ClipsWatcher({
        now: () => Date.now(),
        running: () => controller.runningGames().filter((g) => g.pids.length > 0).map((g) => ({ gameId: g.gameId, name: g.name })),
        ...reader,
        report: (m) => controller.reportError(m),
        onOver: (game, note) => {
          let tell: boolean
          try {
            tell = told.tell(game.gameId)
          } catch (err) {
            controller.reportError(t('sessions.clips.err.save', { detail: err instanceof Error ? err.message : String(err) }))
            return
          }
          if (!tell) return
          const title = t('sessions.clips.notice.title', { game: game.name })
          const body = t('sessions.clips.notice.body', { pct: note.cpuPct })
          recordNotice('problem', title, body)
          if (safeMode) {
            // Safe mode shows nothing outside the app window.
            console.log(`[safe mode] notification: ${title} - ${body}`)
            return
          }
          // "Don't tell me again" turns this kind off (Settings › Notifications can turn it back on).
          const mute = {
            text: t('sessions.clips.notice.mute'),
            run: () => {
              try {
                commit(store.update((d) => applySettingsPatch(d, { notices: withNoticeKind(d.settings.notices, 'discord-clips', false) })))
              } catch (err) {
                controller.reportError(t('sessions.clips.err.failed', { detail: err instanceof Error ? err.message : String(err) }))
              }
            }
          }
          toasts.show('discord-clips', title, body, () => openNotice('discord-clips'), [mute])
        }
      })
    }
  }
  // clips: end

  // battery: begin (the headset's and the mouse's battery. Safe mode asks no device; VIZOR_BATTERY_FIXTURE=<json file>,
  // safe mode only, shows made-up devices for screenshots and probes.)
  const batteryFixture = safeMode ? (process.env['VIZOR_BATTERY_FIXTURE'] ?? null) : null
  const batteryBus = safeMode ? null : createWinHidBus()
  // The mouse is listened to all the time: a change it reports between two rounds starts a round at once.
  const batteryDrivers = createBatteryDrivers(() => battery?.poke())
  const batteryCtx = batteryBus ? { bus: batteryBus, now: () => Date.now(), sleep: (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)) } : null
  let batteryTray = ''
  // The levels on the Windows taskbar, left of the clock's icons: a small click-through window of the app's own.
  // Not in safe mode, which shows nothing outside the app window.
  const batteryBar = safeMode
    ? null
    : new TaskbarBar({
        native: createTaskbarNative(),
        createWindow: (onReady) => {
          const win = createTaskbarBarWindow({ preload, loc })
          win.webContents.once('did-finish-load', () => {
            send(win, 'i18n:language', mainLanguage())
            onReady()
          })
          return {
            isDestroyed: () => win.isDestroyed(),
            isVisible: () => win.isVisible(),
            getBounds: () => win.getBounds(),
            setBounds: (b) => win.setBounds(b),
            showInactive: () => win.showInactive(),
            hide: () => win.hide(),
            handle: () => win.getNativeWindowHandle().readBigUInt64LE(0),
            send: (payload) => send(win, 'battery:taskbar', payload),
            destroy: () => win.destroy()
          }
        },
        toDip: (r) => screen.screenToDipRect(null, { x: r.left, y: r.top, width: r.right - r.left, height: r.bottom - r.top }),
        scheduler: realScheduler,
        report: (message) => controller.reportError(message)
      })
  // screen: begin (the Screen page, from Vizor. Safe mode never changes the display: a made-up one lives in memory.)
  const resolution = new ResolutionService({
    filePath: path.join(dataDir, SCREEN_FILE),
    safeMode,
    backend: safeMode ? MemoryResolutionBackend.forSafeMode(process.env['VIZOR_SAFE_NV_REFUSE']) : createRealResolutionBackend(), // refresh
    log: (line) => helperLog.info(line)
  })
  // Eye protection and the picture filter. The filter's maths is in vizor-filter-engine.exe (found by path, like the
  // microphone engine); safe mode keeps the colour matrix in memory and never starts the full-mode overlay.
  const resourcesDir = app.isPackaged ? process.resourcesPath : path.join(app.getAppPath(), 'resources')
  const colorService: ScreenColorService = new ScreenColorService({
    filePath: path.join(dataDir, SCREEN_COLOR_FILE),
    safeMode,
    matrix: new ColorMatrixOwner(safeMode ? new MemoryMagnificationBackend() : createRealMagnificationBackend(), (line) => helperLog.info(line)),
    engine: (onOverlay) =>
      new FilterEngineClient({
        locate: () => locateFilterEngine({ setting: colorService.enginePathSetting(), resourcesDir, exists: fs.existsSync }),
        log: (line) => helperLog.info(line),
        onOverlay
      }),
    hotkeysOff: safeMode ? t('main.safe.hotkeys') : null,
    registrar: {
      register: (accelerator, callback) => shortcuts.register(accelerator, callback), // hotkeys: recorded
      unregister: (accelerator) => shortcuts.unregister(accelerator)
    },
    others: () => [
      ...otherHotkeys(store.get(), collectBindings(soundsRuntime.service.snapshot().file).map((b) => ({ name: ownerLabel(soundsRuntime.service.snapshot().file, b.owner, t), accelerator: b.accelerator })), tMain),
      ...quickService.ownHotkeysNamed(),
      ...voiceService.ownHotkeysNamed(),
      ...(voiceFx?.ownHotkeysNamed() ?? []), // voicefx
      ...(sbOverlay?.ownHotkeysNamed() ?? []), // sboverlay
      ...(quickPanel?.ownHotkeysNamed() ?? []), // quickpanel
      ...(obs?.ownHotkeysNamed() ?? []) // obs
    ],
    changed: (s) => send(mainWindow, 'screen:color', s),
    report: (message) => controller.reportError(message),
    log: (line) => helperLog.info(line)
  })
  screenColor = colorService
  // sboverlay: begin (hold a key in a game: a grid of soundboard pads on top, picked by click or number key)
  const sbOverlayWindow = new SboWindow({
    preload: path.join(__dirname, '../preload/sboverlay.js'),
    loc,
    language: () => mainLanguage(),
    settings: () => store.get().settings,
    onPick: (soundId) => {
      void sbOverlayService.pick(soundId, 'mouse').catch((err: unknown) => controller.reportError((err as Error).message))
    }
  })
  const sbOverlayService: SbOverlayService = new SbOverlayService({
    filePath: path.join(dataDir, SBO_FILE),
    safeMode,
    hotkeysOff: safeMode ? t('main.safe.hotkeys') : null,
    registrar: {
      register: (accelerator, callback) => shortcuts.register(accelerator, callback), // hotkeys: recorded
      unregister: (accelerator) => shortcuts.unregister(accelerator)
    },
    others: () => [
      ...otherHotkeys(store.get(), collectBindings(soundsRuntime.service.snapshot().file).map((b) => ({ name: ownerLabel(soundsRuntime.service.snapshot().file, b.owner, t), accelerator: b.accelerator })), tMain),
      ...quickService.ownHotkeysNamed(),
      ...voiceService.ownHotkeysNamed(),
      ...voiceFxService.ownHotkeysNamed(),
      ...colorService.ownHotkeysNamed(),
      ...(quickPanel?.ownHotkeysNamed() ?? []), // quickpanel
      ...(obs?.ownHotkeysNamed() ?? []) // obs
    ],
    sounds: () => {
      const snap = soundsRuntime.service.snapshot()
      return { sounds: snap.file.sounds, missing: snap.missing, playing: snap.playing }
    },
    play: (soundId) => soundsRuntime.service.play(soundId),
    window: sbOverlayWindow,
    displayArea: () => frontDisplayBounds(),
    keyDown: (vk) => isKeyDown(vk),
    foreground: () => frontProcessId(),
    push: (s) => send(mainWindow, 'sboverlay:state', s),
    reportError: (message) => controller.reportError(message)
  })
  sbOverlay = sbOverlayService
  sbOverlayService.applyHotkey()
  app.once('will-quit', () => {
    sbOverlayService.shutdown()
    sbOverlayWindow.destroy()
  })
  // sboverlay: end
  // ptt: begin (push to talk: the Windows mute of a recording device; the key is only read (GetAsyncKeyState / XInput, no hook). Safe mode: fakes)
  const ptt = new PttService({
    filePath: path.join(dataDir, PTT_FILE),
    safeMode,
    backend: safeMode ? new MemoryCaptureBackend() : new PowerShellCaptureBackend((line) => helperLog.info(line)),
    keyDown: safeMode ? () => false : (vk) => isKeyDown(vk),
    pads: safeMode ? new FakePadSource() : new XInputPadSource(),
    engineOutput: () => {
      const st = mic.manager.status()
      const fx = voiceFxService.snapshot()
      return engineOutputOf({ micRunning: st.running, micOutput: mic.store.get().settings.output_name, micOutputs: st.devices?.outputs ?? null, fxRunning: fx.running, fxOutput: fx.output })
    },
    cue: (kind) => playCue(kind),
    push: (s) => send(mainWindow, 'ptt:state', s),
    reportError: (message) => controller.reportError(message),
    log: (line) => helperLog.info(line)
  })
  // ptt: end
  // quickpanel: begin (press a key in a game: a panel of tiles on top, each calling a service the app already has)
  const qpWire: QpWireDeps = {
    status: () => controller.getStatus(),
    quickViews: () => buildQuickActions({ status: controller.getStatus(), data: store.get(), state: quickService.state() }, t),
    quickRun: (id) => quickService.run(id),
    savedCrosshairs: () => store.get().crosshairs.map((c) => ({ id: c.id, name: c.name })),
    crosshairShownId: () => crosshairService.shownPresetId(),
    showCrosshair: (id) => crosshairService.showPreset(id, 'manual'),
    applyBoost: (gameId) => controller.applyBoost(gameId),
    restoreBoost: () => controller.restoreBoostNow(),
    voicefx: () => voiceFxService.snapshot(),
    voicefxStart: () => voiceFxService.start(),
    voicefxStop: () => voiceFxService.stop(),
    voicefxPreset: (id) => voiceFxService.setPreset(id),
    color: () => colorService.state(),
    setEye: (on) => colorService.setEye({ on }),
    setVision: (on) => colorService.setVision({ on }),
    setFilter: (on) => colorService.setFilterOn(on)
  }
  const quickPanelWindow = new QpWindow({
    preload: path.join(__dirname, '../preload/quickpanel.js'),
    loc,
    language: () => mainLanguage(),
    settings: () => store.get().settings,
    onActivate: (tileId) => {
      void quickPanelService.activate(tileId, 'mouse').catch((err: unknown) => controller.reportError((err as Error).message))
    },
    onClose: () => quickPanelService.closeFromWindow()
  })
  let quickPanelPad: QpPadService | null = null // pad: set below
  const quickPanelService: QuickPanelService = new QuickPanelService({
    filePath: path.join(dataDir, QP_FILE),
    safeMode,
    hotkeysOff: safeMode ? t('main.safe.hotkeys') : null,
    registrar: {
      register: (accelerator, callback) => shortcuts.register(accelerator, callback), // hotkeys: recorded
      unregister: (accelerator) => shortcuts.unregister(accelerator)
    },
    others: () => [
      ...otherHotkeys(store.get(), collectBindings(soundsRuntime.service.snapshot().file).map((b) => ({ name: ownerLabel(soundsRuntime.service.snapshot().file, b.owner, t), accelerator: b.accelerator })), tMain),
      ...quickService.ownHotkeysNamed(),
      ...voiceService.ownHotkeysNamed(),
      ...voiceFxService.ownHotkeysNamed(),
      ...colorService.ownHotkeysNamed(),
      ...sbOverlayService.ownHotkeysNamed(),
      ...(obs?.ownHotkeysNamed() ?? []) // obs
    ],
    read: () => readQpInput(qpWire),
    execute: (action) => executeQpAction(qpWire, action),
    window: quickPanelWindow,
    displayArea: () => frontDisplayBounds(),
    foreground: () => frontProcessId(),
    push: (s) => {
      send(mainWindow, 'quickpanel:state', s)
      quickPanelPad?.sync() // pad: the controller is read only while the quick panel is on
    },
    reportError: (message) => controller.reportError(message)
  })
  quickPanel = quickPanelService
  // pad: begin (the quick panel with a game controller: XInput read in this process, never in the renderer)
  const padFake = new FakePadSource()
  if (process.env['VIZOR_PAD_FAKE'] === 'connected') padFake.slots[0] = idlePad()
  const quickPanelPadService = new QpPadService({
    filePath: path.join(dataDir, QP_PAD_FILE),
    safeMode,
    source: safeMode ? padFake : new XInputPadSource(),
    panel: quickPanelService,
    push: (s) => send(mainWindow, 'quickpanel:pad', s),
    reportError: (message) => controller.reportError(message)
  })
  quickPanelPad = quickPanelPadService
  app.once('will-quit', () => quickPanelPadService.shutdown())
  // pad: end
  quickPanelService.applyHotkey()
  app.once('will-quit', () => {
    quickPanelService.shutdown()
    quickPanelWindow.destroy()
  })
  // quickpanel: end
  colorService.start().catch((err: unknown) => controller.reportError((err as Error).message))
  // screen: end
  // hotkeys: begin (every feature reports its hotkeys from its own settings; Settings › Keyboard shortcuts lists them)
  const hotkeyRegistry = new HotkeyRegistry({
    records: () => shortcuts.list(),
    safeMode,
    simulatedTaken: safeMode ? parseSimulatedTaken(process.env['VIZOR_HOTKEYS_TAKEN']) : []
  })
  // hotkeyedit: each report carries its feature's own setter (the one its page uses), for editing in the list
  const saveCoreHotkey = (feature: 'overlay' | 'gamma' | 'crosshair', hotkey: string): unknown => {
    const s = store.get().settings
    const patch = feature === 'overlay' ? { overlay: { ...s.overlay, hotkey } } : feature === 'gamma' ? { gamma: { ...s.gamma, hotkey } } : { crosshair: { ...s.crosshair, hotkey } }
    return handlers['settings:update'](patch)
  }
  hotkeyRegistry.report('core', () => coreReports(store.get().settings, controller.hotkeyProblems, saveCoreHotkey))
  hotkeyRegistry.report('quick', () => quickReports(quickService.state(), (id, a) => quickService.setHotkey(id, a)))
  hotkeyRegistry.report('sounds', () => soundsReports(soundsRuntime.service.snapshot(), soundsRuntime.service))
  hotkeyRegistry.report('voice', () => voiceReports(voiceService.state(), (a) => voiceService.setPushKey(a)))
  hotkeyRegistry.report('screen', () => screenReports(colorService.state(), (a) => colorService.setHotkey(a)))
  hotkeyRegistry.report('voicefx', () => voiceFxReports(voiceFxService.snapshot(), (a) => voiceFxService.setHotkey(a)))
  hotkeyRegistry.report('sboverlay', () => sboReports(sbOverlayService.snapshot(), (a) => sbOverlayService.setHotkey(a)))
  hotkeyRegistry.report('quickpanel', () => quickPanelReports(quickPanelService.snapshot(), (a) => quickPanelService.setHotkey(a))) // quickpanel
  hotkeyRegistry.report('app', () => appReports())
  hotkeyRegistry.report('obs', () => obsReports(obsService.state(), (a) => obsService.setHotkey(a))) // obs
  // pivottools: begin (Pivot-inspired tools: resolution keep-or-revert, eye protection key, VALORANT pause, This PC)
  const pivotToolsService: PivotToolsService = new PivotToolsService({
    filePath: path.join(dataDir, PIVOT_FILE),
    safeMode,
    resolution,
    recorder: journal,
    registrar: {
      register: (accelerator, callback) => shortcuts.register(accelerator, callback), // hotkeys: recorded
      unregister: (accelerator) => shortcuts.unregister(accelerator)
    },
    shortcuts,
    hotkeysOff: safeMode ? t('main.safe.hotkeys') : null,
    otherKeys: () =>
      hotkeyRegistry
        .overview()
        .rows.filter((r) => r.id !== 'pivottools.eye')
        .map((r) => ({ name: translate(mainLanguage(), r.label, r.labelVars), accelerator: r.accelerator })),
    toggleEye: async () => {
      await colorService.setEye({ on: !colorService.state().file.eye.on })
    },
    notify: (title, body) => recordNotice('info', title, body),
    changed: (st) => send(mainWindow, 'pivottools:state', st),
    report: (message) => controller.reportError(message),
    log: (line) => helperLog.info(line),
    now: () => new Date(),
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (h) => clearTimeout(h as NodeJS.Timeout)
  })
  pivotTools = pivotToolsService
  pivotToolsService.applyHotkey()
  hotkeyRegistry.report('pivottools', () => {
    const st = pivotToolsService.state()
    if (st.eyeHotkey === null) return []
    return [{ id: 'pivottools.eye', feature: 'screen', label: 'pivottools.eye.hotkeyName', accelerator: st.eyeHotkey, scope: 'global', enabled: true, problem: st.eyeHotkeyProblem, settingId: 'pivottools.eyeHotkey', edit: 'change-or-clear', set: (a) => pivotToolsService.setEyeHotkey(a) }]
  })
  // Safe mode: a made-up PC (nothing is read). Otherwise read only: WMI for the cards, EnumDisplaySettings, the recording devices.
  const pivotHardware = new HardwareService(
    safeMode
      ? FAKE_HARDWARE
      : {
          gpus: async () => (await detectGpus()).gpus.map((g) => ({ name: g.name, vendor: g.vendor })),
          displays: async () =>
            listActiveDisplays().map((d) => ({ device: d.device, primary: d.primary, width: d.current.width, height: d.current.height, hz: d.current.refreshHz, maxHz: maxHzAtCurrent(d) ?? d.current.refreshHz })),
          mics: async () => (await ptt.devices()).devices.map((d) => d.name)
        },
    () => new Date(),
    (line) => helperLog.info(line)
  )
  // pivottools: end
  obsService.start() // obs: registers the clip key and connects when "connect" was on
  // hotkeys: end
  // profiles: begin (game profiles: every step goes through the services above; safe mode uses their memory backends)
  const outputDevices = safeMode ? new MemoryOutputDeviceBackend() : new PowerShellOutputDeviceBackend() // profaudio: safe mode never touches the real default device
  // corepark: begin (the CPU step: read with powercfg /qh, written through the admin helper; safe mode: a pretend laptop in memory)
  const coreParkStepListed = (): boolean => profileEngine?.state().active?.steps.some((s) => s.kind === 'cpu') ?? false
  const corePark = new CoreParkService({
    filePath: path.join(dataDir, COREPARK_FILE),
    ops: safeMode
      ? new MemoryCoreParkOps(true)
      : realCoreParkOps(async (scheme, values) => {
          await helper.request({ type: 'corepark.set', scheme, values: [...values] }, 30_000)
        }),
    safeMode,
    now: () => new Date(),
    log: (line) => helperLog.info(line),
    stepListed: coreParkStepListed
  })
  // corepark: end
  // footeq: begin (Game EQ through Equalizer APO; only after Connect: vizor.txt and one Include line. Safe mode: a pretend EAPO folder in the data folder)
  const footEq = new FootEqService({
    filePath: path.join(dataDir, FOOTEQ_FILE),
    finder: safeMode
      ? fakeEapoFinder(process.env['VIZOR_EAPO_FAKE'] === 'missing' ? null : path.join(dataDir, 'eapo-fake', 'config'), () => ['{sample-speakers}', '{sample-headset}'])
      : realEapoFinder(),
    output: outputDevices,
    safeMode,
    log: (line) => helperLog.info(line),
    changed: () => {
      footEq.state().then(
        (s) => send(mainWindow, 'footeq:state', s),
        (err: unknown) => helperLog.error(`footeq: state not sent: ${(err as Error).message}`)
      )
    }
  })
  // footeq: end
  // hpeq: begin (Headphone EQ: AutoEq corrections downloaded on demand into the data folder, played through EAPO like the Game EQ. Safe mode: a fake AutoEq and the same pretend EAPO folder)
  const hpEq = new HpEqService({
    filePath: path.join(dataDir, HPEQ_FILE),
    cacheDir: path.join(dataDir, AUTOEQ_CACHE_DIR),
    finder: safeMode
      ? fakeEapoFinder(process.env['VIZOR_EAPO_FAKE'] === 'missing' ? null : path.join(dataDir, 'eapo-fake', 'config'), () => ['{sample-speakers}', '{sample-headset}'])
      : realEapoFinder(),
    source: safeMode ? fakeAutoEqSource(process.env['VIZOR_AUTOEQ_FAKE'] === 'offline' ? 'offline' : 'ok') : realAutoEqSource((url, init) => net.fetch(url, { credentials: 'omit', cache: 'no-store', signal: init.signal })),
    safeMode,
    now: () => new Date(),
    log: (line) => helperLog.info(line),
    changed: () => {
      hpEq.state().then(
        (s) => send(mainWindow, 'hpeq:state', s),
        (err: unknown) => helperLog.error(`hpeq: state not sent: ${(err as Error).message}`)
      )
    }
  })
  hpEq.start().catch((err: unknown) => helperLog.error(`hpeq: start check failed: ${(err as Error).message}`))
  app.once('will-quit', () => {
    try {
      hpEq.endCompareSync()
    } catch (err) {
      helperLog.error(`hpeq: compare not ended at quit: ${(err as Error).message}`)
    }
  })
  // hpeq: end
  const profiles = new ProfileEngine({
    filePath: path.join(dataDir, PROFILES_FILE),
    backend: createProfileBackend({
      resolution,
      color: colorService,
      mic: { settings: () => mic.store.get().settings, setPreset: (name) => mic.setPreset(name), restoreSettings: (saved) => mic.restoreSettings(saved) },
      boost: advanced,
      // profaudio: begin
      output: outputDevices,
      voice: voiceLikeOf(voiceFxService),
      mixer: mixerService as MixerService,
      // profaudio: end
      obs: obsService, // obs
      cpu: corePark, // corepark
      eq: footEq // footeq
    }),
    recorder: journal,
    now: () => new Date(),
    safeMode,
    log: (line) => helperLog.info(line),
    gateSkipped: (gameId) => acgate.skipped(gameId),
    // volmerge: begin (v2.4.38 profiles' app volumes move into the mixer rule of their game at start-up)
    mixerRules: mixerService as MixerService,
    gameName: (gameId) => store.get().games.find((g) => g.id === gameId)?.name ?? null,
    notice: (title, body) => recordNotice('info', title, body)
    // volmerge: end
  })
  profileEngine = profiles
  // profiles: end
  // setupshare: begin (share a game's setup: only the fields of SharedSetup are read)
  const gameOrThrow = (id: string): AppData['games'][number] => {
    const game = store.get().games.find((g) => g.id === id)
    if (!game) throw new Error(t('games.fc.gameGone'))
    return game
  }
  const sharedSetupOf = (id: string): SharedSetup => buildSharedSetup(gameOrThrow(id), advanced.config(id), profiles.profileOf(id))
  // setupshare: end
  const batteryService = new BatteryService({
    filePath: path.join(dataDir, BATTERY_FILE),
    mode: batteryFixture ? 'fixture' : safeMode ? 'safe-mode' : 'live',
    read: batteryFixture
      ? fixtureBatteryReader(batteryFixture)
      : () => {
          if (!batteryCtx) throw new Error(t('main.safe.battery'))
          return readAllDevices(batteryCtx, batteryDrivers)
        },
    // A receiver or a charging cable that is plugged in or pulled out is noticed within two seconds.
    ...(batteryBus ? { presence: () => presenceMark(batteryBus, batteryDrivers) } : {}),
    now: () => Date.now(),
    emit: (snapshot) => {
      send(mainWindow, 'battery:snapshot', snapshot)
      batteryBar?.update(taskbarItems(snapshot.devices), snapshot.settings.enabled && snapshot.settings.taskbar)
      // The tray shows the levels: it is rebuilt when a line changed, not at every reading.
      const lines = trayLines(snapshot.devices, { t, fmt: fmt() }).join('\n')
      if (lines === batteryTray) return
      batteryTray = lines
      if (tray) updateTray(tray, controller.getStatus(), store.get(), trayActions, mic.trayItems())
    },
    notify: (title, body) => {
      recordNotice('info', title, body)
      if (safeMode) {
        // Safe mode shows nothing outside the app window.
        console.log(`[safe mode] notification: ${title} - ${body}`)
        return
      }
      toasts.show('battery', title, body, () => openNotice('battery')) // uxfix; notifprefs: kind
    },
    report: (message) => controller.reportError(message),
    ...(safeMode && process.env['VIZOR_BATTERY_POLL_MS'] ? { pollMs: Number(process.env['VIZOR_BATTERY_POLL_MS']) } : {})
  })
  battery = batteryService
  batteryService.start()
  app.once('will-quit', () => {
    batteryService.stop()
    batteryBar?.stop()
    for (const d of batteryDrivers) d.stop?.()
  })
  // battery: end

  // optimize: begin ("Optimize my PC": every change goes through the services above; safe mode keeps game settings in memory)
  const realOptimizeSettings: GameSettings = {
    games: () => store.get().games,
    setBasicBoost: (id, patch) => {
      const g = store.get().games.find((x) => x.id === id)
      if (!g) throw new Error(t('optimize.err.gameGone'))
      commit(store.update((d) => upsertGame(d, { ...g, boost: { ...g.boost, enabled: patch.enabled, ...(patch.powerPlan ? { powerPlan: patch.powerPlan } : {}) } })))
    },
    tweaksOf: (id) => advanced.config(id).tweaks,
    setTweaks: (id, tweaks) => void advanced.setConfig(id, { tweaks: [...tweaks] })
  }
  let optimizeSeq = 0
  const optimize = new OptimizeService({
    filePath: path.join(dataDir, OPTIMIZE_FILE),
    safeMode,
    settings: safeMode ? memoryGameSettings(realOptimizeSettings) : realOptimizeSettings,
    // Safe mode does not run powercfg: a Balanced PC that has High performance installed.
    powerPlans: async () => (safeMode ? SAFE_MODE_POWER_PLANS.map((p) => ({ ...p })) : listPowerPlans()),
    startup,
    doctorChecks: () => doctor.systemChecks(),
    helperConnected: () => helper.isConnected(),
    recorder: journal,
    journalEntries: () => journal.entries(),
    undoEntry: (id) => restoreService.undoOne(id),
    now: () => new Date(),
    newId: () => `${Date.now().toString(36)}-${(optimizeSeq++).toString(36)}`,
    log: (line) => helperLog.info(line),
    changed: () => controller.notifyChanged(),
    neverTouch: () => neverTouchOf(store.get().settings) // nevertouch
  })
  // optimize: end

  const toolsHandlers = createToolsHandlers(tools) // tools: handlers (wrapped below to tell the notification centre)
  const micWatched = new Set<number>() // mic: webContents ids whose close/crash/reload already drops their meters subscription
  const handlers: IpcHandlers = {
    ...toolsHandlers, // tools: handlers
    // extras: begin
    ...createExtrasHandlers({ startup, display, notifications, gameIds: () => store.get().games.map((g) => g.id) }),
    'tools:cleanRun': async (...args) => {
      const r = await toolsHandlers['tools:cleanRun'](...args)
      // shaderdriver: a finished clean that included the shader caches ends the new-driver note (warmup: and starts the warm-ups)
      // shortcut: removedCount is for the whole run (no per-category count), so a run that removed only non-shader files still counts; add per-category counts if that matters
      if (!r.cancelled && r.removedCount > 0 && args[1].some(isShaderCategory)) {
        try {
          shaderDriver.cleaned()
        } catch (err) {
          reportShaderDriver(err)
        }
      }
      recordNotice(
        'cleaner',
        r.cancelled ? t('main.clean.stopped') : t('main.clean.finished'),
        r.skippedCount > 0
          ? t('main.clean.bodySkipped', { files: fmt().number(r.removedCount), mb: fmt().number(Math.round(r.removedBytes / 1048576)), skipped: fmt().number(r.skippedCount) })
          : t('main.clean.body', { files: fmt().number(r.removedCount), mb: fmt().number(Math.round(r.removedBytes / 1048576)) })
      )
      return r
    },
    // extras: end
    ...createAcgateHandlers({
      gate: acgate,
      skipSession: (gameId) => controller.skipRiskyThisSession(gameId),
      // uxfix: Windows Security's Core isolation page; safe mode opens nothing outside the app window
      openExternal: async (uri) => {
        if (safeMode) throw new Error(t('main.safe.nothingOpened'))
        await shell.openExternal(uri)
      }
    }), // acgate: handlers
    ...createConductorHandlers({ service: conductorService, sheet: (id) => controller.runSheet(id) }), // conductor: handlers
    ...createDoctorHandlers(doctor, health, doctorHistory), // doctor: handlers
    ...createSetupHandlers(setupChecks), // setup: handlers
    ...createRestoreHandlers(restoreService, journal, doctor), // restore: handlers
    ...createDriftHandlers(driftService), // drift: handlers
    ...createNlHandlers(nlControl), // nlcontrol: handlers
    ...createBlackboxHandlers(blackbox), // blackbox: handlers
    ...createDevwatchHandlers(devWatch), // devwatch: handlers
    ...createDriverHandlers(driverService), // driver: handlers
    ...createNetqHandlers(netq, wifiShield, pingHours, wifiScan), // netq: handlers; pinghours; wifiscan
    ...createNetfixHandlers(netfixDeps, netfixFake !== null), // netfix: handlers
    ...createSaferunHandlers(saferun), // saferun: handlers
    ...createIspHandlers(isp), // isp: handlers
    ...createBatteryHandlers(batteryService), // battery: handlers
    ...createScreenHandlers({ resolution, color: colorService, guard: pivotToolsService }), // screen: handlers (pivottools: guard)
    ...createPivotToolsHandlers(pivotToolsService, pivotHardware), // pivottools: handlers
    ...createProfilesHandlers(profiles, () => outputDevicesState(outputDevices, safeMode)), // profiles: handlers (profaudio: the output devices)
    ...createOldappHandlers(oldApp), // oldapp: handlers
    ...createOptimizeHandlers(optimize), // optimize: handlers
    // dlpause: begin
    ...createLimiterHandlers(limiter), // limiter: handlers
    ...createDlPauseHandlers(dlPause, async () => {
      if (safeMode) throw new Error(t('dlpause.err.safeMode'))
      await shell.openExternal(STEAM_DOWNLOADS_URL)
    }),
    // dlpause: end
    // saves: begin
    ...createSavesHandlers(saves, async () => {
      if (safeMode) throw new Error(t('main.safe.fileDialogs'))
      const opts: Electron.OpenDialogOptions = { title: t('saves.pick.title'), defaultPath: saves.dir(), properties: ['openDirectory', 'createDirectory'] }
      const r = mainWindow && !mainWindow.isDestroyed() ? await dialog.showOpenDialog(mainWindow, opts) : await dialog.showOpenDialog(opts)
      return r.canceled ? null : (r.filePaths[0] ?? null)
    }),
    // saves: end
    // msimode: begin
    ...createMsiModeHandlers(msiMode, async () => {
      if (safeMode) throw new Error(t('msimode.err.safeModeShow'))
      const file = path.join(dataDir, MSIMODE_REG_FILE)
      if (!fs.existsSync(file)) throw new Error(t('msimode.err.noRegFile'))
      shell.showItemInFolder(file)
    }),
    // msimode: end
    ...createAppOutHandlers(appOutService), // appout: handlers
    ...createSchedabHandlers(sched, schedAb), // schedab: handlers
    ...createDpcDocHandlers(dpcDoc), // dpcdoc: handlers
    ...createCoreParkHandlers(corePark, coreParkStepListed), // corepark: handlers
    ...createNvProfileHandlers(nvProfile), // nvprofile: handlers
    ...createCpuLimitHandlers(cpuLimit), // cpulimit: handlers
    // footeq: begin
    ...createFootEqHandlers(footEq, async () => {
      if (safeMode) throw new Error(t('footeq.err.safeMode'))
      await shell.openExternal(EAPO_DOWNLOAD_URL)
    }),
    // footeq: end
    // hpeq: begin
    ...createHpEqHandlers(hpEq, async () => {
      if (safeMode) throw new Error(t('footeq.err.safeMode'))
      await shell.openExternal(AUTOEQ_REPO_URL)
    }),
    // hpeq: end
    // mate: begin
    ...createTeammatesHandlers(teammates, async () => {
      if (safeMode) throw new Error(t('audio.mate.error.safeModeLink'))
      await shell.openExternal(VB_AUDIO_CABLES_URL)
    }),
    // mate: end
    // micdoc: begin
    ...createMicDocHandlers(micDocService, async () => {
      if (safeMode) throw new Error(t('micdoc.error.safeModeLink'))
      await shell.openExternal('ms-settings:sound')
    }),
    // micdoc: end
    ...createMouseCheckHandlers(mouseCheck, mouseAccel), // mousecheck: handlers; mouseaccel
    ...createShaderDriverHandlers(shaderDriver), // shaderdriver: handlers
    ...createBypassAutoHandlers(bypassAutoService), // dashwarn: handlers
    ...createBackupHandlers(settingsBackup), // backup: handlers
    ...createAutoBackupHandlers(autoBackup), // autobackup: handlers
    ...createLaunchHandlers(launchService, pickLaunchExe), // launch: handlers
    ...createNotifprefsHandlers({ safeMode, show: (about, title, body) => toasts.showExample(title, body, () => openNotice(about)) }), // notifprefs: handlers
    ...createDepsHandlers(depsService), // deps: handlers
    ...createVoiceFxHandlers(voiceFxService), // voicefx: handlers
    ...createRecapHandlers(recapService), // recap: handlers
    // obs: begin
    ...createObsHandlers({
      service: obsService,
      clipsOf: (gameId, sessionId) => recapService.snapshot().games[gameId]?.find((r) => r.sessionId === sessionId)?.obs?.clips ?? [],
      showInFolder: (file) => {
        if (safeMode) throw new Error(t('main.safe.nothingOpened'))
        shell.showItemInFolder(file)
      }
    }),
    // obs: end
    // cs2clips: begin
    ...createCs2ClipsHandlers({
      service: cs2Clips,
      showInFolder: (file) => {
        if (safeMode) throw new Error(t('main.safe.nothingOpened'))
        shell.showItemInFolder(file)
      }
    }),
    // cs2clips: end
    ...createSboHandlers(sbOverlayService), // sboverlay: handlers
    ...createPttHandlers(ptt), // ptt: handlers
    ...createQpHandlers(quickPanelService), // quickpanel: handlers
    ...createQpPadHandlers(quickPanelPadService), // pad
    'hotkeys:overview': () => hotkeyRegistry.overview(), // hotkeys
    'hotkeys:set': (id, accelerator) => hotkeyRegistry.set(id, accelerator), // hotkeyedit
    'i18n:get': () => mainLanguage(),
    'errors:fix': (text) => errorFixFor(text),
    'app:info': () => ({ appName: APP_NAME, version: app.getVersion(), safeMode, dataDir, isDev: !app.isPackaged, windows: os.release(), beforeUninstall }),
    'app:selfUsage': () => selfUsage.read(), // light
    'temptrend:get': () => tempTrend.months(), // temptrend
    // guard: Windows Security's own pages; Vizor changes nothing in Defender. Safe mode opens nothing outside the app window.
    'guard:open': async (page) => {
      if (safeMode) throw new Error(t('main.safe.nothingOpened'))
      await shell.openExternal(GUARD_URIS[page])
    },
    'window:minimize': () => mainWindow?.minimize(),
    'window:toggleMaximize': () => {
      if (!mainWindow) return
      if (mainWindow.isMaximized()) mainWindow.unmaximize()
      else mainWindow.maximize()
    },
    'window:hide': () => mainWindow?.hide(),
    // Start with Windows: Electron's login item, started with --minimised (startopts: how it opens is in start-options.json).
    'app:startWithWindows': () => loginItemOn(app), // startopts
    'app:setStartWithWindows': (on) => {
      if (safeMode) throw new Error(t('main.loginItem.safeMode'))
      return setLoginItem(app, on) // startopts: read back; a change Windows refused is raised in words
    },
    ...createStartOptsHandlers(startOpts), // startopts: handlers
    ...createVexLinkHandlers(vexLink), // bridge: handlers
    'data:get': () => store.get(),
    'status:get': () => controller.getStatus(),
    'settings:update': (patch) => {
      const before = store.get().settings
      const refusal = coreHotkeyRefusal(before, { ...before, ...patch }, coreHotkeyOthers(), t) // corekeys: a key another Vizor action uses is refused
      if (refusal) throw new Error(refusal) // corekeys
      const next = store.update((d) => applySettingsPatch(d, patch))
      const s = next.settings
      if (before.overlay.hotkey !== s.overlay.hotkey || before.gamma.hotkey !== s.gamma.hotkey || before.crosshair.hotkey !== s.crosshair.hotkey) applyHotkeys()
      if (overlayWindow && !overlayWindow.isDestroyed()) {
        const { x, y } = overlayBounds(s.overlay.position, overlayKeeper?.workArea() ?? undefined)
        overlayWindow.setPosition(x, y)
        overlayWindow.setOpacity(s.overlay.opacity)
      }
      if (before.theme !== s.theme || before.themeContrast !== s.themeContrast) mainWindow?.setBackgroundColor(themeWindowBackground(s.theme, s.themeContrast))
      if (before.theme !== s.theme || before.themeContrast !== s.themeContrast || before.uiFont !== s.uiFont || before.uiStyle !== s.uiStyle) sbOverlay?.lookChanged() // ovtheme: a shown soundboard overlay redraws in the new look
      if (before.theme !== s.theme || before.themeContrast !== s.themeContrast || before.uiFont !== s.uiFont || before.uiStyle !== s.uiStyle || before.overlay.colors !== s.overlay.colors) quickPanel?.lookChanged() // quickpanel: an open panel redraws in the new look
      const language = s.language ?? systemLanguage
      if (language !== mainLanguage()) {
        // Every window (main, overlay, taskbar bar, ...) switches at once; the tray is rebuilt in the new language.
        setMainLanguage(language)
        for (const win of BrowserWindow.getAllWindows()) send(win, 'i18n:language', language)
        if (tray) updateTray(tray, controller.getStatus(), next, trayActions, mic.trayItems())
      }
      return commit(next)
    },
    'games:save': (game) => commit(store.update((d) => upsertGame(d, game))),
    'games:delete': (id) => commit(store.update((d) => removeGame(d, id))),
    'bypass:saveProfile': (p) => {
      validateWinwsArgs(p.args, store.get().settings.zapretDir) // same allow-list the helper enforces
      return commit(store.update((d) => upsertBypassProfile(d, p)))
    },
    'bypass:deleteProfile': (id) => commit(store.update((d) => removeBypassProfile(d, id))),
    'bypass:addRobloxPreset': () => commit(store.update((d) => addRobloxPreset(d))),
    'bypass:readBat': (name) => parseBatPreset(fs.readFileSync(path.join(store.get().settings.zapretDir, name), 'utf8')),
    'bypass:start': (id) => bypass.start(id),
    'bypass:stop': () => bypass.stop(),
    'bypass:logs': () => bypass.logs(),
    'helper:install': async () => {
      await setUpHelper()
      await zapret.renewAutostart().catch((err: unknown) => {
        throw new Error(t('main.helper.autostartNotRenewed', { why: (err as Error).message }))
      })
    },
    'helper:uninstall': async () => {
      if (safeMode) throw new Error(t('main.safe.helperRemoval'))
      if (bypass.status.state === 'running') await bypass.stop()
      helper.disconnect()
      await uninstallHelper()
      await helper.refresh()
    },
    'helper:connect': async () => {
      // A real round trip, so "Test connection" proves the helper answers, not just that it connected.
      const client = await helper.ensure()
      await client.request({ type: 'hello' })
    },
    'edit:run': async (command) => {
      if (mainWindow && !mainWindow.isDestroyed()) await runEditCommand(mainWindow.webContents, command)
    },
    'helper:openLog': async () => {
      if (safeMode) throw new Error(t('main.safe.nothingOpened'))
      helperLog.ensureExists()
      // Only these fixed paths: the app's lines, and the elevated helper's own log once it has written one.
      for (const file of [helperLog.file, ...(fs.existsSync(elevatedHelperLog) ? [elevatedHelperLog] : [])]) {
        const problem = await shell.openPath(file)
        if (problem !== '') throw new Error(t('main.err.openFailed', { file, problem }))
      }
    },
    'processes:list': async () => groupByName((await listProcesses()).filter((p) => p.pid > 4 && p.pid !== process.pid)),
    'boost:preview': (id) => controller.previewBoost(id),
    'boost:apply': (id) => controller.applyBoost(id),
    'boost:restore': () => controller.restoreBoostNow(),
    'boost:dismiss': () => controller.dismissBoostPrompt(),
    'network:subscribe': (on) => {
      if (on && !networkSubscribed) ping.subscribe()
      if (!on && networkSubscribed) ping.unsubscribe()
      networkSubscribed = on
      return ping.data()
    },
    'network:dns': () => readDns(),
    'network:setDns': (idx, preset) => controller.setDns(idx, preset),
    'network:restoreDns': () => controller.restoreDns(),
    'power:plans': () => listPowerPlans(),
    'gamma:apply': (preset) => controller.applyGamma(preset),
    'gamma:saveCustom': (custom) => {
      const next = store.update((d) => applySettingsPatch(d, { gamma: { ...d.settings.gamma, custom } }))
      if (gamma.getStatus().active === 'custom') controller.applyGamma('custom')
      return commit(next)
    },
    'overlay:toggle': () => controller.toggleOverlay(),
    'crosshair:toggle': () => crosshairService.toggle(),
    'crosshair:show': (id) => crosshairService.showPreset(id, 'manual'),
    'crosshair:preview': (spec) => crosshairService.preview(spec),
    'crosshair:hide': () => crosshairService.hide(),
    'crosshair:save': (c) => commit(store.update((d) => upsertCrosshair(d, c))),
    'crosshair:delete': (id) => commit(store.update((d) => removeCrosshair(d, id))),
    'crosshair:displays': () => displayProvider.list(),
    'crosshair:encode': (spec) => encodeShareCode(spec),
    'crosshair:decode': (text) => parseCrosshairText(text, t),
    'crosshair:copy': (text) => clipboard.writeText(text),
    'crosshair:list': () => listCrosshairs(store.get().crosshairs, t), // xhaircode
    'crosshair:exportFile': async (name, spec) => {
      if (safeMode) throw new Error(t('main.safe.fileDialogs'))
      const options = {
        title: t('main.pick.saveCrosshair'),
        defaultPath: `${name.replace(/[\\/:*?"<>|]+/g, '-')}.vizor-crosshair.json`,
        filters: [{ name: t('main.pick.crosshairFile'), extensions: ['json'] }]
      }
      const r = mainWindow && !mainWindow.isDestroyed() ? await dialog.showSaveDialog(mainWindow, options) : await dialog.showSaveDialog(options)
      if (r.canceled || !r.filePath) return null
      fs.writeFileSync(r.filePath, crosshairToFileText(name, spec), 'utf8')
      return r.filePath
    },
    'crosshair:importFile': async () => {
      if (safeMode) throw new Error(t('main.safe.fileDialogs'))
      const options = { title: t('main.pick.openCrosshair'), properties: ['openFile' as const], filters: [{ name: t('main.pick.crosshairFile'), extensions: ['json'] }] }
      const r = mainWindow && !mainWindow.isDestroyed() ? await dialog.showOpenDialog(mainWindow, options) : await dialog.showOpenDialog(options)
      const file = r.filePaths[0]
      if (r.canceled || !file) return null
      if (fs.statSync(file).size > 20000) throw new Error(t('main.err.crosshairTooBig'))
      const parsed = parseCrosshairFileText(fs.readFileSync(file, 'utf8'), t)
      return { name: parsed.name, spec: parsed.spec }
    },
    'library:get': () => library.snapshot(),
    'library:detect': () => library.detect(),
    'library:candidates': (presetId) => library.candidates(presetId),
    'library:unmatchedCandidates': (appId) => library.unmatchedCandidates(appId),
    'library:createBasicProfile': async (appId, exe, name) => commit(await library.createBasicProfile(appId, exe, name)),
    'library:confirmExe': async (presetId, exe) => commit(await library.confirmExe(presetId, exe)),
    'library:clearExe': (presetId) => commit(library.clearExe(presetId)),
    'library:createProfile': async (sel) => commit(await library.createProfile(sel)),
    'library:addPingTargets': (presetId, hosts) => {
      const r = library.addPingTargets(presetId, hosts)
      commit(r.data)
      return r
    },
    'library:openSettingsPage': async (uri) => {
      if (safeMode) throw new Error(t('main.safe.nothingOpened'))
      library.assertSettingsUri(uri)
      await shell.openExternal(uri)
    },
    // mic: begin
    'mic:subscribe': (sender, on) => {
      const id = sender.id
      if (on && !micWatched.has(id)) {
        // A window that closes, crashes or reloads never says "false": drop it here.
        micWatched.add(id)
        sender.once('destroyed', () => {
          micWatched.delete(id)
          mic.dropSubscriber(id)
        })
        sender.on('render-process-gone', () => mic.dropSubscriber(id))
        sender.on('did-start-navigation', (details) => {
          if (details.isMainFrame && !details.isSameDocument) mic.dropSubscriber(id)
        })
      }
      return mic.subscribe(on, id)
    },
    'mic:snapshot': () => mic.snapshot(),
    'mic:start': () => mic.start(),
    'mic:stop': () => mic.stop(),
    'mic:preset': (name) => mic.setPreset(name),
    'mic:set': (patch) => mic.set(patch),
    'mic:monitor': (on) => mic.monitor(on),
    'mic:refreshDevices': () => mic.refreshDevices(),
    'mic:checkConflict': () => mic.checkConflict(),
    'mic:saveApp': (patch) => mic.saveApp(patch),
    'mic:import': (file) => mic.importFrom(file),
    'mic:browse': (kind) => mic.browse(kind),
    // mic: end
    'audio:testMic': () => (audioHub as AudioHub).testMic(), // audio: Test my mic
    // mixer: begin
    'mixer:snapshot': () => (mixerService as MixerService).snapshot(),
    'mixer:setApp': ({ exe, volume, muted }) => (mixerService as MixerService).setApp(exe, { volume, muted }),
    'mixer:saveRule': async ({ gameId, entries }) => {
      const svc = mixerService as MixerService
      svc.saveRule(gameId, entries)
      return svc.snapshot()
    },
    'mixer:restoreAll': async () => {
      const svc = mixerService as MixerService
      const r = await svc.restoreAll()
      return { ...r, snapshot: await svc.snapshot() }
    },
    'mixer:resetBroken': () => (mixerService as MixerService).resetBroken(),
    // mixer: end
    'library:openSource': async (url) => {
      if (safeMode) throw new Error(t('main.safe.nothingOpened'))
      library.assertKnownSource(url)
      await shell.openExternal(url)
    },
    // zapret: begin
    'zapret:overview': () => zapret.overview(),
    'zapret:browseFolder': () => zapret.browseFolder(),
    'zapret:planImport': (dir) => zapret.planImport(dir),
    'zapret:import': (dir, confirmed) => zapret.import(dir, confirmed),
    'zapret:verify': () => zapret.verify(),
    'zapret:hostlists': () => zapret.hostlistOverview(),
    'zapret:hostlistView': (file) => zapret.hostlistView(file),
    'zapret:hostlistEdit': (file, op) => zapret.hostlistEdit(file, op),
    'zapret:hostlistUndo': () => zapret.hostlistUndo(),
    'zapret:autostartSet': (enable, profileId) => zapret.setAutostart(enable, profileId),
    'zapret:legacyScan': () => zapret.legacyScan(),
    'zapret:readClipboard': () => zapret.readClipboard(),
    'zapret:copyText': (text) => zapret.copyText(text),
    // zapret: end
    // sounds: begin
    ...soundsRuntime.handlers,
    // sounds: end
    // boost2: begin
    'boost2:state': (id) => advanced.snapshot(id),
    'boost2:overview': () => advanced.gamesOverview(),
    'boost2:setConfig': async (id, patch) => {
      advanced.setConfig(id, patch)
      return advanced.snapshot(id)
    },
    'boost2:preview': (id) => advanced.preview(id),
    'boost2:apply': async (id) => {
      await advanced.apply(id)
      return advanced.snapshot(id)
    },
    'boost2:restore': () => advanced.restoreNow(),
    'boost2:compare': (id) => advanced.compareSnapshot(id),
    'boost2:compareStart': (id, seconds) => {
      advanced.startCompare(id, seconds)
      return advanced.compareSnapshot(id)
    },
    'boost2:compareStop': (id) => {
      advanced.stopCompare()
      return advanced.compareSnapshot(id)
    },
    'boost2:compareDelete': (id, runId) => {
      advanced.deleteRun(runId)
      return advanced.compareSnapshot(id)
    },
    'boost2:compareClear': (id) => {
      advanced.clearRuns(id)
      return advanced.compareSnapshot(id)
    },
    // quick: begin
    'boost2:quick': (id) => quickTest.snapshot(id),
    'boost2:quickStart': async (id) => {
      await quickTest.start(id)
      return quickTest.snapshot(id)
    },
    'boost2:quickStop': async (id) => {
      await quickTest.stop(id)
      return quickTest.snapshot(id)
    },
    'boost2:quickTurnOff': async (id) => {
      await quickTest.turnOff(id)
      return quickTest.snapshot(id)
    },
    'boost2:quickUndo': async (id) => {
      await quickTest.undo(id)
      return quickTest.snapshot(id)
    },
    // quick: end
    // boost2: end
    // tune: begin
    'tune:state': (id) => tune.snapshot(id),
    'tune:setGame': (id, patch) => tune.setGame(id, patch),
    'tune:pause': (paused) => {
      tune.setPaused(paused)
      return null
    },
    'tune:reset': (id) => tune.reset(id),
    'tune:override': (id, unit, mode) => tune.override(id, unit, mode),
    'tune:applyLearned': (id) => tune.applyLearned(id),
    // tune: end
    // sessions: begin
    'sessions:get': () => sessionsService.snapshot(),
    'sessions:clear': () => sessionsService.clear(),
    'sessions:export': () => sessionsService.exportCsv(),
    'sessions:resetBroken': () => sessionsService.resetBroken(),
    // verify: begin
    'sessions:verifyTarget': (sessionId) => verifyFor(sessionId),
    'sessions:verifyFiles': async (sessionId) => {
      if (safeMode) throw new Error(t('main.safe.nothingOpened'))
      const action = await verifyFor(sessionId)
      if (!action) throw new Error(t('sessions.verify.none'))
      await shell.openExternal(action.url)
    },
    // verify: end
    // startfail: begin
    'sessions:installRuntime': async (runtime, bits) => {
      if (safeMode) throw new Error(t('main.safe.nothingOpened'))
      await shell.openExternal(runtimeUrl(runtime, bits))
    },
    // startfail: end
    // diary: begin
    'diary:get': () => diary.snapshot(),
    'diary:set': (edit) => diary.set(edit),
    'diary:export': (req) => diary.exportMarkdown(req.gameId),
    'diary:resetBroken': () => diary.resetBroken(),
    // diary: end
    // whatsnew: begin
    'updates:get': () => updates.snapshot(),
    'updates:check': () => updates.check(),
    'updates:install': () => updates.install(),
    'updates:settings': (patch) => updates.settings(patch),
    'updates:dismissWhatsNew': () => updates.dismissWhatsNew(),
    'updates:resetBroken': () => updates.resetBroken(),
    // whatsnew: end
    // runcard: begin
    'runcard:prepare': (id, user) => runcards.prepare(id, user),
    'runcard:make': (id, user, include) => runcards.make(id, user, include),
    'runcard:saveFile': (id, user, include) => runcards.saveFile(id, user, include),
    'runcard:copyCode': (id, user, include) => runcards.copyCode(id, user, include),
    'runcard:list': () => runcards.list(),
    'runcard:importText': (text) => runcards.importText(text),
    'runcard:importFile': () => runcards.importFile(),
    'runcard:remove': (id) => runcards.remove(id),
    // runcard: end
    // setupshare: begin
    'setupShare:make': (id) => {
      const setup = sharedSetupOf(id)
      return { setup, code: encodeSetup(setup) }
    },
    'setupShare:copy': async (id) => {
      const code = encodeSetup(sharedSetupOf(id))
      await clipboard.writeText(code) // a failed copy reaches the page as an error, not "Code copied"
      return code
    },
    'setupShare:read': (text) => decodeSetup(text),
    'setupShare:apply': (id, text) => {
      const s = decodeSetup(text)
      const game = gameOrThrow(id)
      // three stores: when a later write fails, the earlier ones are put back, so no half-imported setup is left
      const prevConfig = advanced.config(id)
      const prevProfile = profiles.profileOf(id)
      advanced.setConfig(id, { tweaks: s.tweaks, backgroundApps: s.backgroundApps })
      try {
        profiles.set(id, { ...(prevProfile ?? emptyProfile()), resolution: s.resolution, filter: s.filter })
        return commit(store.update((d) => upsertGame(d, { ...game, overlay: s.overlay, gammaPreset: s.gamma ?? game.gammaPreset })))
      } catch (err) {
        try {
          advanced.setConfig(id, { tweaks: prevConfig.tweaks, backgroundApps: prevConfig.backgroundApps })
          profiles.set(id, prevProfile ?? emptyProfile()) // no profile before: an empty one changes nothing either
        } catch (undoErr) {
          const text = (e: unknown): string => (e instanceof Error ? e.message : String(e))
          throw new Error(`${text(err)} (putting the earlier settings back failed too: ${text(undoErr)})`, { cause: undoErr })
        }
        throw err
      }
    },
    // setupshare: end
    // coach: begin
    'coach:status': () => coach.status(),
    'coach:setModel': (model) => coach.setModel(model),
    'coach:preview': (subject) => coach.preview(subject),
    'coach:explain': (subject) => coach.explain(subject),
    'coach:cancel': () => coach.cancel(),
    // coach: end
    // storagechat: begin
    'storage:status': () => storageChat.status(),
    'storage:preview': () => storageChat.preview(),
    'storage:rule': (id) => storageChat.rule(id),
    'storage:ask': (q) => storageChat.ask(q),
    'storage:cancel': () => storageChat.cancel(),
    'storage:clear': () => storageChat.clear(),
    // storagechat: end
    // scenes: begin
    'scenes:get': () => (sceneEngine as SceneEngine).state(),
    'scenes:save': (id, input) => (sceneEngine as SceneEngine).save(id, input),
    'scenes:remove': (id) => (sceneEngine as SceneEngine).remove(id),
    'scenes:bind': (gameId, binding) => (sceneEngine as SceneEngine).bind(gameId, binding),
    'scenes:preview': (id, gameId) => (sceneEngine as SceneEngine).preview(id, gameId),
    'scenes:apply': async (id, gameId) => {
      const r = await (sceneEngine as SceneEngine).apply(id, { forGameId: gameId })
      controller.notifyChanged()
      return r
    },
    'scenes:leave': async () => {
      const r = await (sceneEngine as SceneEngine).leave()
      controller.notifyChanged()
      return r
    },
    'scenes:resetBroken': () => (sceneEngine as SceneEngine).resetBroken(),
    // scenes: end
    // lag: begin
    'lag:get': () => (lagRecorder as LagRecorder).live(),
    'lag:setSettings': (settings) => {
      const snapshot = sessionsService.setLagSettings(settings)
      lagRecorder?.emitIfChanged()
      return snapshot
    },
    'lag:clear': () => sessionsService.clearIncidents().snapshot,
    // regress: begin (read only: what changed between this game's sessions)
    'regression:get': (gameId) =>
      buildRegression(
        {
          sessions: () => sessionsService.snapshot().sessions,
          blackBoxEvents: () => (blackbox.snapshot().settings.enabled ? queryEvents(blackbox.dir, { kinds: ['system.update'], limit: 200 }).events : []),
          driverSwaps: () => driverSwap.changes(), // driverswap
          journal: () => journal.entries(),
          autotune: () => tune.file()
        },
        gameId
      ),
    // regress: end
    // forecast: begin
    'forecast:get': (gameId) => forecastService.get(gameId),
    // forecast: end
    // flight: begin (export one incident or a session's incidents; the Black Box neighbourhood of an incident)
    'lag:export': async (req) => {
      const rec = sessionsService.finished(req.sessionId)
      if (!rec) throw new Error(t('main.err.sessionGone'))
      const all: readonly LagIncident[] = rec.incidents ?? []
      const chosen = req.incidentId === undefined ? all : all.filter((i) => i.id === req.incidentId)
      const first = chosen[0]
      if (req.incidentId !== undefined && !first) throw new Error(t('main.err.lagGone'))
      const header = { gameName: rec.gameName, startedAt: rec.startedAt, appVersion: app.getVersion() }
      const plain = req.incidentId === undefined || !first ? sessionIncidentsMarkdown(i18nFor(mainLanguage()), chosen, header) : incidentMarkdown(i18nFor(mainLanguage()), first, header)
      const redact = createRedactor({ userName: os.userInfo().username, homeDir: os.homedir(), computerName: os.hostname() })
      const target = await saveDialog({
        title: req.incidentId === undefined ? t('main.pick.exportSessionLag') : t('main.pick.exportLag'),
        defaultName: exportFileName(rec.gameName, first ? first.at : rec.startedAt, req.incidentId !== undefined),
        filterName: 'Markdown',
        extensions: ['md']
      })
      if (target === null) return { saved: false, path: null, incidents: chosen.length }
      fs.writeFileSync(target, redact(plain), 'utf8')
      return { saved: true, path: target, incidents: chosen.length }
    },
    // leaderboard: begin (the culprit leaderboard as masked Markdown; read-only over the stored incidents)
    'culprits:export': async () => {
      const board = buildLeaderboard(t, sessionsService.snapshot().sessions)
      const plain = leaderboardMarkdown(t, fmt().percent, board, app.getVersion())
      const redact = createRedactor({ userName: os.userInfo().username, homeDir: os.homedir(), computerName: os.hostname() })
      const target = await saveDialog({ title: t('main.pick.saveCulprits'), defaultName: 'lag-culprits.md', filterName: 'Markdown', extensions: ['md'] })
      if (target === null) return null
      fs.writeFileSync(target, redact(plain), 'utf8')
      return target
    },
    // leaderboard: end
    'lag:neighbourhood': (req) => {
      const rec = sessionsService.finished(req.sessionId)
      const inc = rec?.incidents?.find((i) => i.id === req.incidentId)
      if (!rec || !inc) throw new Error(t('main.err.lagGone'))
      const on = blackbox.snapshot().settings.enabled
      const events = on ? eventsAround(blackbox.dir, inc.at, NEIGHBOURHOOD_SECONDS * 1000, { limit: 60 }) : []
      const lines: LagNeighbourLine[] = []
      for (const e of events) {
        if (e.kind === 'perf.hitch' && e.ref?.id === inc.id) continue // the incident itself
        const d = describeBlackBoxEvent(i18nFor(mainLanguage()), e)
        lines.push({ t: e.t, kind: e.kind, title: maskText(d.title), detail: d.detail === null ? null : maskText(d.detail) })
      }
      lines.sort((a, b) => Date.parse(a.t) - Date.parse(b.t))
      // culprit: begin (its own query, so a busy minute cannot crowd the tab readings out of the 60-line list)
      const tabLines = on ? eventsAround(blackbox.dir, inc.at, NEIGHBOURHOOD_SECONDS * 1000, { kinds: ['perf.tabcost'], limit: 10 }) : []
      const tabCause = tabCulpritFor(i18nFor(mainLanguage()), tabLines, inc)
      // culprit: end
      return { blackBoxOn: on, windowSeconds: NEIGHBOURHOOD_SECONDS, events: lines, tabCause }
    },
    // flight: end
    // lag: end
    'quick:state': () => quickService.state(),
    'quick:run': (id) => quickService.run(id),
    'quick:setHotkey': (id, accelerator) => quickService.setHotkey(id, accelerator),
    'quick:setBypassProfile': (profileId) => quickService.setBypassProfile(profileId),
    'quick:resetBroken': () => quickService.resetBroken(),
    // sessions: end
    // voice: begin
    'voice:state': () => voiceService.state(),
    'voice:set': (patch) => voiceService.patch(patch),
    'voice:setKey': (accelerator) => voiceService.setPushKey(accelerator),
    'voice:listen': () => {
      voiceService.pushPressed()
      return voiceService.state()
    },
    'voice:resetBroken': () => voiceService.resetBroken(),
    'voice:simulate': (text, confidence) => voiceService.simulate(text, confidence),
    // voice: end
    // guide: begin
    'guide:get': () => guideService.state(),
    'guide:update': (patch) => guideService.update(patch),
    'guide:resetBroken': () => guideService.resetBroken()
    // guide: end
  }
  registerIpc(handlers, { devServerUrl, rendererIndexUrl: pageUrl(loc, 'index') }, () => mainWindow)

  // ---- lifecycle -----------------------------------------------------------
  app.on('second-instance', (_e, argv) => {
    if (asksToQuit(argv)) return app.quit()
    showMain()
    if (asksBeforeUninstall(argv)) send(mainWindow, 'navigate', { page: 'settings', anchor: 'settings.uninstall' })
  })
  app.on('window-all-closed', () => {
    // Tray app: keep running until Quit.
  })
  app.on('before-quit', (e) => {
    if (cleanedUp) return
    sensors.stop()
    e.preventDefault()
    if (quitting) return
    quitting = true
    const finish = (): void => {
      if (cleanedUp) return
      cleanedUp = true
      batteryBar?.stop() // battery: its timer would make the window again while the windows close, and the app would never end
      app.quit()
    }
    // A step that never answers must not keep a closed Vizor running: what it left is put back at the next start.
    const limit = setTimeout(() => {
      helperLog.error(`quit: the cleanup did not finish in ${QUIT_LIMIT_MS / 1000} s; quitting anyway`)
      finish()
    }, QUIT_LIMIT_MS)
    void controller.shutdown().catch((err: unknown) => [t('main.quit.shutdown', { error: (err as Error).message })]).then(async (problems) => {
      // ptt: begin (first, before the engines stop: every muted recording device gets its own mute back)
      try {
        problems.push(...(await ptt.shutdown()))
      } catch (err) {
        problems.push(t('ptt.err.switch', { error: (err as Error).message }))
      }
      // ptt: end
      // audio: begin (give the microphone its real level and a game's earlier settings back first)
      try {
        await audioHub?.shutdown()
      } catch (err) {
        problems.push(t('main.quit.micSettings', { error: (err as Error).message }))
      }
      // audio: end
      // mic: begin (quit the engine and wait; only the child we spawned is ever ended)
      try {
        problems.push(...(await mic.shutdown()))
      } catch (err) {
        problems.push(t('main.quit.micEngine', { error: (err as Error).message }))
      }
      // mic: end
      problems.push(...stay.shutdown()) // stayingame: the mouse free, the Windows key and the shortcuts back
      // pivottools: begin (a resolution change still waiting for Keep is put back)
      try {
        pivotToolsService.onQuit()
      } catch (err) {
        problems.push((err as Error).message)
      }
      // pivottools: end
      // screen: begin (the screen colour back to normal, the filter overlay stopped, only our engine child ended)
      try {
        problems.push(...(await colorService.shutdown()))
      } catch (err) {
        problems.push(t('screen.color.resetFailed', { error: (err as Error).message }))
      }
      // screen: end
      // voicefx: begin (the voice changer's engine, the same way)
      try {
        problems.push(...(await voiceFxService.shutdown()))
      } catch (err) {
        problems.push(t('audio.vfx.error.quit', { error: (err as Error).message }))
      }
      // voicefx: end
      // mate: begin (the teammates engine, the same way)
      try {
        problems.push(...(await teammates.shutdown()))
      } catch (err) {
        problems.push(t('audio.vfx.error.quit', { error: (err as Error).message }))
      }
      // mate: end
      // dlpause: begin (the Windows download limit back as it was)
      try {
        problems.push(...(await dlPause.shutdown()))
      } catch (err) {
        problems.push(t('dlpause.err.restore', { error: (err as Error).message }))
      }
      // dlpause: end
      // wifiscan: begin (Wi-Fi scanning back on)
      try {
        problems.push(...(await wifiScan.shutdown()))
      } catch (err) {
        problems.push(t('network.ws.scan.notBack', { error: (err as Error).message }))
      }
      // wifiscan: end
      // dpcdoc: begin (a stutter test still recording is cancelled; the helper also cancels it when the app goes away)
      try {
        problems.push(...(await dpcDoc.shutdown()))
      } catch (err) {
        problems.push(t('dpcdoc.err.quit', { error: (err as Error).message }))
      }
      // dpcdoc: end
      // schedab: begin (a running scheduling A/B test ends; the value goes back to what it was before it)
      try {
        problems.push(...(await schedAb.shutdown()))
      } catch (err) {
        problems.push(t('schedab.ab.putBackFailed', { error: (err as Error).message }))
      }
      // schedab: end
      // cpulimit: begin (background caps off, guard stopped)
      try {
        problems.push(...(await cpuLimit.shutdown()))
      } catch (err) {
        problems.push(t('cpulimit.err.lift', { error: (err as Error).message }))
      }
      // cpulimit: end
      // limiter: begin (after the audio hub: the app volumes and the master volume back to the person's level, the reader ended)
      try {
        problems.push(...(await limiter.shutdown()))
      } catch (err) {
        problems.push(t('limiter.err.restore', { problems: (err as Error).message }))
      }
      // limiter: end
      if (problems.length > 0) {
        dialog.showMessageBoxSync({ type: 'warning', title: APP_NAME, message: t('main.quit.notUndone'), detail: problems.join('\n') })
      }
    })
      .catch((err: unknown) => helperLog.error(`quit: the cleanup failed: ${(err as Error).message}`))
      .finally(() => {
        clearTimeout(limit)
        finish()
      })
  })

  applyHotkeys()
  // dlpause: begin (a download limit the last run left on is put back before the watcher can see a game)
  try {
    for (const p of await dlPause.recoverOnStartup()) controller.reportError(p)
  } catch (err) {
    controller.reportError(t('dlpause.err.restore', { error: (err as Error).message }))
  }
  // dlpause: end
  // wifiscan: begin (Wi-Fi scanning the last run left paused is turned back on; not in safe mode, whose in-memory
  // Wi-Fi cannot see or restore the real one, so a pause a real run left stays recorded for that run)
  try {
    if (!safeMode) for (const p of await wifiScan.recoverOnStartup()) controller.reportError(p)
  } catch (err) {
    controller.reportError(t('network.ws.scan.notBack', { error: (err as Error).message }))
  }
  // wifiscan: end
  // saves: the save list is checked again when a week old (only while backups are on; never in safe mode)
  if (savesOf(store.get().settings).on && !safeMode) saves.loadList().catch((err: unknown) => controller.reportError(t('saves.err.listFailed', { error: (err as Error).message })))
  // ptt: begin (a mute the last run left on is put back, then push to talk starts when it is on)
  try {
    for (const p of await ptt.recoverOnStartup()) controller.reportError(p)
  } catch (err) {
    controller.reportError(t('ptt.err.switch', { error: (err as Error).message }))
  }
  // ptt: end
  // cpulimit: begin (caps the last run left on: what the guard did)
  try {
    for (const p of await cpuLimit.recoverOnStartup()) controller.reportError(p)
  } catch (err) {
    controller.reportError(t('cpulimit.err.lift', { error: (err as Error).message }))
  }
  if (cpuLimitDemo) cpuLimit.gameStarted(DEMO_GAME).catch((err: unknown) => controller.reportError((err as Error).message))
  // cpulimit: end
  // limiter: begin (volumes a crashed run left turned down come back first, then the limiter starts if it is on)
  try {
    const note = await limiter.recoverOnStartup()
    if (note) helperLog.info(`limiter: ${note}`)
  } catch (err) {
    controller.reportError(t('limiter.err.restore', { problems: (err as Error).message }))
  }
  limiter.start()
  // limiter: end
  // appout: begin (app devices a game's rule still had changed when Vizor ended are put back)
  try {
    const note = await appOutService.recoverOnStartup()
    if (note) helperLog.info(`appout: ${note}`)
  } catch (err) {
    controller.reportError(t('appout.err.recoverShort', { problems: (err as Error).message }))
  }
  // appout: end
  // stayingame: begin (shortcut flags and a mouse clip a crashed run left changed come back, then the timer starts)
  try {
    const note = stay.recoverOnStartup()
    if (note) helperLog.info(`stayingame: ${note}`)
  } catch (err) {
    controller.reportError(t('games.stay.err.recover', { error: (err as Error).message }))
  }
  let stayProblems = ''
  setInterval(() => {
    const text = stay.tick().join('\n')
    if (text !== '' && text !== stayProblems) controller.reportError(text)
    stayProblems = text
  }, STAY_TICK_MS).unref()
  // stayingame: end
  // pivottools: begin (a resolution change the last run left waiting for Keep is put back)
  try {
    pivotToolsService.recoverOnStartup()
  } catch (err) {
    controller.reportError((err as Error).message)
  }
  // pivottools: end
  await controller.init()
  // corepark: begin (CPU values a crash left in the power plan while no profile step lists them: put back after the profiles did theirs)
  try {
    const note = await corePark.recoverLeftover()
    if (note) helperLog.info(`corepark: ${note}`)
  } catch (err) {
    controller.reportError(t('corepark.recoverFailed', { error: (err as Error).message }))
  }
  // corepark: end
  // restore: begin (the owners can be asked now; entries whose outcome was never written are settled from their record)
  if (restoreFixture) {
    for (const o of fixtureOwners(journal)) restoreService.register(o)
  } else if (nlFakePc) {
    for (const o of nlFakePc.owners) restoreService.register(o) // nlcontrol: in-memory PC for the safe-mode probe
  } else {
    restoreService.register(boost2Owner(advanced))
    restoreService.register(boostOwner(controller))
    restoreService.register(startupOwner(startup))
    restoreService.register(displayOwner(display))
    restoreService.register(dnsOwner({ dnsNow: (i) => controller.dnsNow(i), hasDnsSnapshot: () => controller.hasDnsSnapshot(), restoreDns: () => controller.restoreDns() }))
    restoreService.register(
      gammaOwner({
        active: () => gamma.getStatus().active,
        off: () => controller.applyGamma('off'),
        hasRestoreFile: () => readJsonFile(gammaFile, gammaRestoreSchema) !== null
      })
    )
    // scenes: History's Undo puts back ONE step, through the scene engine
    restoreService.register({
      source: 'scene',
      current: (e) => (sceneEngine as SceneEngine).currentFor(e),
      hasRecord: async (e) => (sceneEngine as SceneEngine).hasRecord(e),
      undo: (e) => (sceneEngine as SceneEngine).undoEntry(e)
    })
    restoreService.register(micOwner({ restorePoint: () => (audioHub as AudioHub).microphoneRestorePoint(), undoGamePreset: () => (audioHub as AudioHub).undoGamePreset() }))
    restoreService.register(mixerOwner(mixerService as MixerService)) // mixer
    restoreService.register(appOutOwner(appOutService)) // appout
    restoreService.register(devWatch.owner()) // devwatch
    restoreService.register(profileOwner(profiles)) // profiles: History's Undo puts back one step
    restoreService.register(optimizeOwner(optimize)) // optimize: the game boost settings an Optimize run changed
    restoreService.register(dlPause.owner()) // dlpause: the Windows download limit
    restoreService.register(msiMode.owner()) // msimode: the MSI mode of one device
    restoreService.register(sched.owner()) // schedab: Win32PrioritySeparation
    restoreService.register(pivotToolsService.owner()) // pivottools: a screen resolution change
    restoreService.register(mouseAccel.owner()) // mouseaccel: Enhance pointer precision
    restoreService.register(wifiScan.owner()) // wifiscan: Wi-Fi background scanning
  }
  // scenes: a scene left on by a crash is left now (its display and colour steps were already put back above)
  try {
    const left = await (sceneEngine as SceneEngine).recoverOnStartup()
    if (left) helperLog.info(`scenes: ${left}`)
  } catch (err) {
    helperLog.error(`scenes: could not leave the scene left on by the last run: ${(err as Error).message}`)
  }
  try {
    for (const note of await restoreService.resolvePending()) helperLog.info(`restore: ${note}`)
  } catch (err) {
    helperLog.error(`restore: could not settle the changes left unconfirmed by the last run: ${(err as Error).message}`)
  }
  // restore: end
  // drift: the first check runs shortly after this (the owners are registered and the pending lines settled), then every few hours
  if (!process.env['VIZOR_DRIFT_NO_AUTO']) driftService.start()
  app.once('will-quit', () => driftService.stop())
  if (tray) updateTray(tray, controller.getStatus(), store.get(), trayActions, mic.trayItems()) // mic: arg
  // audio: the earlier microphone settings of a game preset are put back inside controller.init() (before the watcher starts)
  mic.autoStart() // mic: start microphone processing at startup when the option is on
  // The sign-in start would fail with nobody told: say it when Vizor opens.
  if (!safeMode) {
    void zapret
      .autostartStatus()
      .then((s) => {
        if (!s.blocked) return
        const title = t('bypass.autostartMain.blockedTitle')
        recordNotice('problem', title, s.detail ?? '')
        toasts.show('bypass-auto', title, s.detail ?? '', () => openNotice('bypass-auto'))
      })
      .catch((err: unknown) => helperLog.error(`bypass autostart: the sign-in task could not be checked: ${(err as Error).message}`))
  }
  // driverswap: not awaited; runs whether or not a game runs, like the graphics driver read. Safe mode never reads the PC.
  if (!safeMode) driverSwap.check().catch((err: unknown) => controller.reportError(t('doctor.driverswap.err.read', { error: (err as Error).message })))
  updates.startup() // whatsnew: remember the version, then look for an update when automatic checking is on
  const updateTimer = setInterval(() => updates.recheckIfDue(), RECHECK_TICK_MS).unref()
  app.once('will-quit', () => clearInterval(updateTimer))
}
