/**
 * The app's own data files, as one list: what each is called on the page, which schema
 * reads it, and the newest version this app understands. The Doctor reads them, the backup
 * exports them, and a restore refuses anything that does not pass the same check.
 *
 * Only files this app wrote are listed. Never micboost's files, never the helper session
 * file (it holds a token), never the restore records that exist only while something is changed.
 */
import { z } from 'zod'
import { DATA_FILE } from '../../shared/app'
import { MIC_DATA_VERSION, MIC_FILE, micFileSchema } from '../../shared/mic'
import { APP_DATA_VERSION, appDataSchema, appDataV1Schema, appDataV2Schema, appDataV3Schema } from '../../shared/schemas'
import { SOUNDS_FILE, SOUNDS_FILE_VERSION, soundsFileSchema } from '../../shared/sounds'
import { BYPASS_EXTRA_FILE } from '../../shared/zapret'
import { BYPASS_EXTRA_VERSION, bypassExtraSchema } from '../zapret/extra-store'
import { TOOLS_DATA_VERSION, TOOLS_FILE, toolsDataSchema } from '../tools/store'
import { BOOST2_CONFIG_FILE, BOOST2_CONFIG_VERSION, BOOST_COMPARE_FILE, BOOST_COMPARE_VERSION, boost2ConfigFileSchema, compareFileSchema } from '../../shared/boost2'
import { NETQ_FILE_VERSION, netqFileSchema } from '../../shared/netq'
import { AUTOTUNE_FILE, AUTOTUNE_VERSION, autotuneFileSchema } from '../../shared/autotune' // tune: Auto-tune
import { GUIDE_FILE, GUIDE_FILE_VERSION, guideFileSchema } from '../../shared/guide'
import { QUICK_FILE, QUICK_FILE_VERSION, quickFileSchema } from '../../shared/quick-actions'
import { VOICE_FILE, VOICE_FILE_VERSION, VOICE_MIGRATIONS, voiceFileSchema } from '../../shared/voice' // voice
import { SESSIONS_FILE, SESSIONS_FILE_VERSION, sessionsFileSchema } from '../../shared/sessions'
import { NETQ_FILE } from '../netq/store'
// isp: begin
import { ISP_FILE, ISP_FILE_VERSION, ispFileSchema } from '../../shared/isp'
// isp: end
import { SESSIONS_MIGRATIONS } from '../sessions/service'
import { DIARY_FILE, DIARY_FILE_VERSION, diaryFileSchema } from '../../shared/diary' // diary
import { DOCTOR_HISTORY_FILE, DOCTOR_HISTORY_VERSION, doctorHistoryFileSchema } from './history-store' // planc
import { UPDATES_FILE, UPDATES_FILE_VERSION, updatesFileSchema } from '../../shared/updates' // whatsnew
import { RUNCARDS_FILE, RUNCARDS_FILE_VERSION, runcardsFileSchema } from '../../shared/runcard' // runcard
import { COACH_FILE, COACH_FILE_VERSION, coachFileSchema } from '../../shared/coach' // coach
import { MAX_HISTORY, STORAGE_HISTORY_FILE, STORAGE_HISTORY_VERSION, storageHistorySchema } from '../../shared/storage-chat' // storagechat
import { SCENES_FILE, SCENES_FILE_VERSION, scenesFileSchema, MAX_SCENES } from '../../shared/scenes' // scenes
import { MAX_PROFILES, PROFILES_FILE, PROFILES_FILE_VERSION, profilesFileSchema } from '../../shared/profiles' // profiles
import { OPTIMIZE_FILE, OPTIMIZE_FILE_VERSION, optimizeFileSchema } from '../../shared/optimize' // optimize
import { DLPAUSE_FILE, DLPAUSE_FILE_VERSION, dlPauseFileSchema } from '../../shared/dlpause' // dlpause
import { STAY_FILE, STAY_FILE_VERSION, stayFileSchema } from '../../shared/stayingame' // stayingame
import { WIFISCAN_FILE, WIFISCAN_FILE_VERSION, wifiScanFileSchema } from '../../shared/wifi' // wifiscan
import { CS2CLIPS_FILE, CS2CLIPS_FILE_VERSION, cs2ClipsFileSchema } from '../../shared/cs2clips' // cs2clips
import { isInEffect as msiInEffect, MSIMODE_FILE, MSIMODE_FILE_VERSION, msiModeFileSchema } from '../../shared/msimode' // msimode
import { APPOUT_FILE, APPOUT_FILE_VERSION, appOutFileSchema } from '../../shared/appout' // appout
import { PIVOT_FILE, PIVOT_FILE_VERSION, pivotFileSchema } from '../../shared/pivottools' // pivottools
import { BYPASS_AUTO_FILE, BYPASS_AUTO_FILE_VERSION, bypassAutoFileSchema } from '../../shared/bypass-auto' // dashwarn
import { PTT_FILE, PTT_FILE_VERSION, pttFileSchema } from '../../shared/ptt' // ptt
import { COREPARK_FILE, COREPARK_FILE_VERSION, coreParkFileSchema } from '../../shared/corepark' // corepark
import { CPULIMIT_FILE, CPULIMIT_FILE_VERSION, cpuLimitFileSchema } from '../../shared/cpulimit' // cpulimit
import { LIMITER_FILE, LIMITER_FILE_VERSION, limiterFileSchema } from '../../shared/limiter' // limiter
import { FOOTEQ_FILE, FOOTEQ_FILE_VERSION, footEqFileSchema } from '../../shared/footeq' // footeq
import { HPEQ_FILE, HPEQ_FILE_VERSION, hpEqFileSchema } from '../../shared/hpeq' // hpeq
import { TEAMMATES_FILE, TEAMMATES_FILE_VERSION, teammatesFileSchema } from '../../shared/teammates' // mate
import { LAUNCH_FILE, LAUNCH_FILE_VERSION, launchFileSchema, MAX_LAUNCH_EXES } from '../../shared/launch' // launch
// saferun: begin
import { SAFERUN_FILE, SAFERUN_FILE_VERSION, saferunFileSchema } from '../../shared/saferun'
// saferun: end
// restore: begin
import { JOURNAL_FILE, JOURNAL_FILE_VERSION, journalFileSchema } from '../../shared/restore'
// restore: end
// conductor: begin
import { CONDUCTOR_FILE, CONDUCTOR_FILE_VERSION, conductorFileSchema } from '../../shared/conductor'
// conductor: end
// blackbox: begin
import { BLACKBOX_FILE, BLACKBOX_FILE_VERSION, blackBoxFileSchema } from '../../shared/blackbox'
// blackbox: end
// health: begin
import { HEALTH_FILE, HEALTH_FILE_VERSION, healthFileSchema } from '../../shared/health'
// health: end
// mixer: begin
import { MIXER_FILE, MIXER_FILE_VERSION, mixerFileSchema } from '../../shared/mixer'
// mixer: end
import { BATTERY_FILE, BATTERY_FILE_VERSION, BATTERY_MIGRATIONS, batteryFileSchema } from '../../shared/battery' // battery
// extras: begin
import { SCREEN_FILE, SCREEN_FILE_VERSION, screenFileSchema } from '../../shared/screen' // screen
import { SCREEN_COLOR_FILE, SCREEN_COLOR_FILE_VERSION, screenColorFileSchema } from '../../shared/screen-color' // screen
import { VOICEFX_FILE, VOICEFX_FILE_VERSION, voiceFxFileSchema } from '../../shared/voicefx' // voicefx
import { SBO_FILE, SBO_FILE_VERSION, sboFileSchema } from '../../shared/sboverlay' // sboverlay
import { QP_FILE, QP_FILE_VERSION, qpFileSchema } from '../../shared/quickpanel' // quickpanel
import { QP_PAD_FILE, QP_PAD_FILE_VERSION, qpPadFileSchema } from '../../shared/qp-pad' // pad
import { DISPLAY_FILE, DISPLAY_FILE_VERSION, displayFileSchema, NOTIFICATIONS_FILE, NOTIFICATIONS_FILE_VERSION, notificationsFileSchema, STARTUP_FILE, STARTUP_FILE_VERSION, startupFileSchema } from '../../shared/extras'
// extras: end

import { NL_FILE, NL_FILE_VERSION, nlFileSchema } from '../../shared/nlcontrol' // nlcontrol
import { RECAP_FILE, RECAP_FILE_VERSION, recapFileSchema } from '../../shared/recap' // recap
import { DEVWATCH_FILE, DEVWATCH_FILE_VERSION, devWatchFileSchema, isFixInEffect } from '../../shared/devwatch' // devwatch
import { MOUSECHECK_FILE, MOUSECHECK_FILE_VERSION, MOUSECHECK_MIGRATIONS, mouseCheckFileSchema } from '../../shared/mousecheck' // mousecheck
import { TEMPTREND_FILE, TEMPTREND_FILE_VERSION, tempTrendFileSchema } from '../../shared/temptrend' // temptrend
import { CLIPS_FILE, CLIPS_FILE_VERSION, clipsFileSchema } from '../../shared/clips' // clips
import { PINGHOURS_FILE, PINGHOURS_FILE_VERSION, pingHoursFileSchema } from '../../shared/pinghours' // pinghours
import { DRIVERSWAP_FILE, DRIVERSWAP_FILE_VERSION, driverSwapFileSchema } from '../../shared/driverswap' // driverswap
import { SHADERDRIVER_FILE, SHADERDRIVER_FILE_VERSION, SHADERDRIVER_MIGRATIONS, shaderDriverFileSchema } from '../../shared/shaderdriver' // shaderdriver; warmup: migrations
import { OLDAPP_FILE, OLDAPP_FILE_VERSION, oldAppFileSchema } from '../../shared/oldapp' // oldapp
import { DRIVER_FILE, DRIVER_FILE_VERSION, driverFileSchema, shownDriverVersion } from '../../shared/driver' // driver
import { AUTO_BACKUP_FILE, AUTO_BACKUP_FILE_VERSION, autoBackupFileSchema } from '../../shared/auto-backup' // autobackup
import { DRIFT_FILE, DRIFT_FILE_VERSION, driftFileSchema } from '../../shared/drift' // drift
import { STARTOPTS_FILE, STARTOPTS_FILE_VERSION, startOptsFileSchema } from '../../shared/startopts' // startopts
import { OBS_FILE, OBS_FILE_VERSION, obsFileSchema } from '../../shared/obs' // obs
import { BRIDGE_FILE, BRIDGE_VERSION, bridgeFileSchema, VEXLINK_FILE, VEXLINK_FILE_VERSION, vexLinkFileSchema } from '../../shared/vexlink' // bridge
import { t } from '../i18n'

export type DataFileInspection =
  | { state: 'ok'; version: number; summary: string[] }
  | { state: 'invalid'; reason: string }
  | { state: 'newer'; version: number; known: number }

export interface DataFileSpec {
  name: string
  label: string
  /** The app cannot run without it (data.json); the others are created when their page is first used. */
  required: boolean
  /** The newest version this app writes and understands. */
  currentVersion: number
  /** Validate parsed JSON of the given (known) version and describe it in counts. Throws a ZodError or Error when invalid. */
  describe(version: number, raw: unknown): string[]
}

export const DATA_FILES: readonly DataFileSpec[] = [
  // nlcontrol: begin
  {
    name: NL_FILE,
    get label(): string {
      return t('doctor.files.label.quickFindSentenceRuns')
    },
    required: false,
    currentVersion: NL_FILE_VERSION,
    describe(_v, raw) {
      const d = nlFileSchema.parse(raw)
      return [t('doctor.files.n.rememberedRun', { count: d.runs.length }), d.model === null ? t('doctor.files.rulesOnly') : t('doctor.files.helperModel', { model: d.model })]
    }
  },
  // nlcontrol: end
  // recap: begin
  {
    name: RECAP_FILE,
    get label(): string {
      return t('recap.files.label')
    },
    required: false,
    currentVersion: RECAP_FILE_VERSION,
    describe(_v, raw) {
      const d = recapFileSchema.parse(raw)
      const count = Object.values(d.games).reduce((n, list) => n + list.length, 0)
      return [t('recap.files.count', { count }), t('doctor.files.n.game', { count: Object.keys(d.games).length }), d.settings.notify ? t('recap.files.notifyOn') : t('recap.files.notifyOff')]
    }
  },
  // recap: end
  {
    name: DATA_FILE,
    get label(): string {
      return t('doctor.files.label.settingsProfilesGamesAndCrosshairs')
    },
    required: true,
    currentVersion: APP_DATA_VERSION,
    describe(version, raw) {
      // Older versions are upgraded by the app at its next start (with its own backup), so they are valid here too.
      const schema = version === 1 ? appDataV1Schema : version === 2 ? appDataV2Schema : version === 3 ? appDataV3Schema : appDataSchema
      const d = schema.parse(raw) as { games: unknown[]; bypassProfiles: unknown[]; crosshairs?: unknown[] }
      return [t('doctor.files.n.game', { count: d.games.length }), t('doctor.files.n.bypassProfile', { count: d.bypassProfiles.length }), t('doctor.files.n.savedCrosshair', { count: d.crosshairs?.length ?? 0 })]
    }
  },
  {
    name: MIC_FILE,
    get label(): string {
      return t('doctor.files.label.audioPageMicrophone')
    },
    required: false,
    currentVersion: MIC_DATA_VERSION,
    describe(_v, raw) {
      const d = micFileSchema.parse(raw)
      return [t('doctor.files.preset', { preset: d.settings.preset })]
    }
  },
  {
    name: SOUNDS_FILE,
    get label(): string {
      return t('doctor.files.label.audioPageSoundboard')
    },
    required: false,
    currentVersion: SOUNDS_FILE_VERSION,
    describe(_v, raw) {
      const d = soundsFileSchema.parse(raw)
      return [t('doctor.files.n.sound', { count: d.sounds.length }), t('doctor.files.n.category', { count: d.categories.length })]
    }
  },
  // mixer: begin
  {
    name: MIXER_FILE,
    get label(): string {
      return t('doctor.files.label.audioPageAppVolumesMixer')
    },
    required: false,
    currentVersion: MIXER_FILE_VERSION,
    describe(_v, raw) {
      const d = mixerFileSchema.parse(raw)
      return [t('doctor.files.n.gameRule', { count: Object.keys(d.rules).length }), t('doctor.files.n.appStillChanged', { count: d.held.length })]
    }
  },
  // mixer: end
  // battery: begin
  {
    name: BATTERY_FILE,
    get label(): string {
      return t('doctor.files.label.batteryPageSettingsAndLevelHistory')
    },
    required: false,
    currentVersion: BATTERY_FILE_VERSION,
    describe(v, raw) {
      // An older file is upgraded by the app at its next start (with its own copy), so it is valid here too.
      let upgraded: unknown = raw
      for (let at = v; at < BATTERY_FILE_VERSION; at++) {
        const step = BATTERY_MIGRATIONS[at]
        if (!step) throw new Error(t('doctor.files.noUpgrade', { version: at }))
        upgraded = step(upgraded)
      }
      const d = batteryFileSchema.parse(upgraded)
      const points = Object.values(d.devices).reduce((n, dev) => n + dev.history.length, 0)
      return [t('doctor.files.n.device', { count: Object.keys(d.devices).length }), t('doctor.files.n.historyPoint', { count: points })]
    }
  },
  // battery: end
  {
    name: TOOLS_FILE,
    get label(): string {
      return t('doctor.files.label.toolsPageCleaningLog')
    },
    required: false,
    currentVersion: TOOLS_DATA_VERSION,
    describe(_v, raw) {
      const d = toolsDataSchema.parse(raw)
      return [t('doctor.files.n.cleaningLogEntry', { count: d.cleanLog.length })]
    }
  },
  {
    name: BYPASS_EXTRA_FILE,
    get label(): string {
      return t('doctor.files.label.zapretInTheAppImportRecordAndHostlistUnd')
    },
    required: false,
    currentVersion: BYPASS_EXTRA_VERSION,
    describe(_v, raw) {
      const d = bypassExtraSchema.parse(raw)
      return [d.bundle ? t('doctor.files.zapretImported', { files: t('doctor.files.n.file', { count: d.bundle.files.length }) }) : t('doctor.files.nothingImported'), t('doctor.files.n.undoStep', { count: d.hostlistHistory.length })]
    }
  },
  {
    name: SESSIONS_FILE,
    get label(): string {
      return t('doctor.files.label.playSessionHistory')
    },
    required: false,
    currentVersion: SESSIONS_FILE_VERSION,
    describe(v, raw) {
      // An older file is upgraded by the app at its next start (with its own copy), so it is valid here too.
      let upgraded: unknown = raw
      for (let at = v; at < SESSIONS_FILE_VERSION; at++) {
        const step = SESSIONS_MIGRATIONS[at]
        if (!step) throw new Error(t('doctor.files.noUpgrade', { version: at }))
        upgraded = step(upgraded)
      }
      const d = sessionsFileSchema.parse(upgraded)
      return [t('doctor.files.n.recordedSession', { count: d.sessions.length })]
    }
  },
  {
    name: QUICK_FILE,
    get label(): string {
      return t('doctor.files.label.quickActionsHotkeys')
    },
    required: false,
    currentVersion: QUICK_FILE_VERSION,
    describe(_v, raw) {
      const d = quickFileSchema.parse(raw)
      return [t('doctor.files.n.hotkey', { count: Object.values(d.hotkeys).filter((h) => h !== null).length })]
    }
  },
  // voice: begin
  {
    name: VOICE_FILE,
    get label(): string {
      return t('doctor.files.label.voiceCommandsSettings')
    },
    required: false,
    currentVersion: VOICE_FILE_VERSION,
    describe(v, raw) {
      // An older file is upgraded by the app at its next start (with its own copy), so it is valid here too.
      let upgraded: unknown = raw
      for (let at = v; at < VOICE_FILE_VERSION; at++) {
        const step = VOICE_MIGRATIONS[at]
        if (!step) throw new Error(t('doctor.files.noUpgrade', { version: at }))
        upgraded = step(upgraded)
      }
      const d = voiceFileSchema.parse(upgraded)
      return [d.enabled ? t('doctor.files.voiceOn') : t('doctor.files.voiceOff')]
    }
  },
  // voice: end
  {
    name: NETQ_FILE,
    get label(): string {
      return t('doctor.files.label.networkQualityTargetsAndGameServers')
    },
    required: false,
    currentVersion: NETQ_FILE_VERSION,
    describe(_v, raw) {
      const d = netqFileSchema.parse(raw)
      return [t('doctor.files.n.target', { count: d.targets.length }), t('doctor.files.n.gameWithServers', { count: Object.keys(d.gameServers).length })]
    }
  },
  // isp: begin
  {
    name: ISP_FILE,
    get label(): string {
      return t('doctor.files.label.networkQualityISPEvidenceLog')
    },
    required: false,
    currentVersion: ISP_FILE_VERSION,
    describe(_v, raw) {
      const d = ispFileSchema.parse(raw)
      return [t('doctor.files.n.problemMinute', { count: d.windows.length }), t('doctor.files.n.dayWithMeasurements', { count: Object.keys(d.coverage).length })]
    }
  },
  // isp: end
  {
    name: BOOST2_CONFIG_FILE,
    get label(): string {
      return t('doctor.files.label.advancedBoostPerGameChoices')
    },
    required: false,
    currentVersion: BOOST2_CONFIG_VERSION,
    describe(_v, raw) {
      const d = boost2ConfigFileSchema.parse(raw)
      return [t('doctor.files.n.gameWithAdvancedChoices', { count: Object.keys(d.games).length })]
    }
  },
  {
    name: BOOST_COMPARE_FILE,
    get label(): string {
      return t('doctor.files.label.advancedBoostComparisons')
    },
    required: false,
    currentVersion: BOOST_COMPARE_VERSION,
    describe(_v, raw) {
      const d = compareFileSchema.parse(raw)
      return [t('doctor.files.n.comparisonRun', { count: d.runs.length })]
    }
  },
  // tune: begin
  {
    name: AUTOTUNE_FILE,
    get label(): string {
      return t('doctor.files.label.autoTuneWhatItLearnedPerGame')
    },
    required: false,
    currentVersion: AUTOTUNE_VERSION,
    describe(_v, raw) {
      const d = autotuneFileSchema.parse(raw)
      const games = Object.values(d.games)
      const kept = games.reduce((n, g) => n + Object.values(g.units).filter((u) => u.status === 'kept' || u.override === 'keep').length, 0)
      return [t('doctor.files.n.gameBeingTuned', { count: games.filter((g) => g.enabled).length }), t('doctor.files.n.tweakKept', { count: kept }), d.paused ? t('doctor.files.paused') : t('doctor.files.notPaused')]
    }
  },
  // tune: end
  // extras: begin
  {
    name: STARTUP_FILE,
    get label(): string {
      return t('doctor.files.label.startupManagerChangeHistory')
    },
    required: false,
    currentVersion: STARTUP_FILE_VERSION,
    describe(_v, raw) {
      const d = startupFileSchema.parse(raw)
      return [t('doctor.files.n.recordedChange', { count: d.changes.length })]
    }
  },
  {
    name: DISPLAY_FILE,
    get label(): string {
      return t('doctor.files.label.displayRefreshRatePerGame')
    },
    required: false,
    currentVersion: DISPLAY_FILE_VERSION,
    describe(_v, raw) {
      const d = displayFileSchema.parse(raw)
      return [t('doctor.files.n.gameWithARefreshRate', { count: Object.keys(d.perGame).length }), d.active ? t('doctor.files.refreshChanged') : t('doctor.files.nothingChanged')]
    }
  },
  // screen: begin
  {
    name: SCREEN_FILE,
    get label(): string {
      return t('screen.files.label')
    },
    required: false,
    currentVersion: SCREEN_FILE_VERSION,
    describe(_v, raw) {
      const d = screenFileSchema.parse(raw)
      return [d.resolutions === null ? t('screen.files.defaults') : t('screen.files.list', { count: d.resolutions.length })]
    }
  },
  {
    name: SCREEN_COLOR_FILE,
    get label(): string {
      return t('screen.files.colorLabel')
    },
    required: false,
    currentVersion: SCREEN_COLOR_FILE_VERSION,
    describe(_v, raw) {
      const d = screenColorFileSchema.parse(raw)
      return [d.eye.on ? t('screen.files.eyeOn', { level: d.eye.level }) : t('screen.files.eyeOff'), t('screen.files.profiles', { count: d.profiles.length })]
    }
  },
  // screen: end
  // voicefx: begin
  {
    name: VOICEFX_FILE,
    get label(): string {
      return t('audio.vfx.files.label')
    },
    required: false,
    currentVersion: VOICEFX_FILE_VERSION,
    describe(_v, raw) {
      const d = voiceFxFileSchema.parse(raw)
      return [t('audio.vfx.files.phrases', { count: d.phrases.length })]
    }
  },
  // voicefx: end
  // sboverlay: begin
  {
    name: SBO_FILE,
    get label(): string {
      return t('sboverlay.files.label')
    },
    required: false,
    currentVersion: SBO_FILE_VERSION,
    describe(_v, raw) {
      const d = sboFileSchema.parse(raw)
      return [d.enabled ? t('sboverlay.files.on') : t('sboverlay.files.off'), t('sboverlay.files.chosen', { count: d.chosen.length })]
    }
  },
  // sboverlay: end
  // quickpanel: begin
  {
    name: QP_FILE,
    get label(): string {
      return t('quickpanel.files.label')
    },
    required: false,
    currentVersion: QP_FILE_VERSION,
    describe(_v, raw) {
      const d = qpFileSchema.parse(raw)
      return [d.enabled ? t('quickpanel.files.on') : t('quickpanel.files.off'), t('quickpanel.files.tiles', { count: d.tiles.filter((x) => x.show).length })]
    }
  },
  // quickpanel: end
  // pad: begin
  {
    name: QP_PAD_FILE,
    get label(): string {
      return t('quickpanel.pad.files.label')
    },
    required: false,
    currentVersion: QP_PAD_FILE_VERSION,
    describe(_v, raw) {
      const d = qpPadFileSchema.parse(raw)
      return [d.enabled ? t('quickpanel.files.on') : t('quickpanel.files.off'), t('quickpanel.pad.files.chord', { chord: t(`quickpanel.pad.chord.${d.chord}`) })]
    }
  },
  // pad: end
  {
    name: NOTIFICATIONS_FILE,
    get label(): string {
      return t('doctor.files.label.notificationCentre')
    },
    required: false,
    currentVersion: NOTIFICATIONS_FILE_VERSION,
    describe(_v, raw) {
      const d = notificationsFileSchema.parse(raw)
      return [t('doctor.files.n.notice', { count: d.items.length })]
    }
  },
  // extras: end
  // diary: begin
  {
    name: DIARY_FILE,
    get label(): string {
      return t('doctor.files.label.playDiaryNotesAndWhatChanged')
    },
    required: false,
    currentVersion: DIARY_FILE_VERSION,
    describe(_v, raw) {
      const d = diaryFileSchema.parse(raw)
      return [t('doctor.files.n.note', { count: d.entries.filter((e) => e.note !== '').length }), t('doctor.files.n.diaryEntry', { count: d.entries.length })]
    }
  },
  // diary: end
  // planc: begin (the Doctor's past scans)
  {
    name: DOCTOR_HISTORY_FILE,
    get label(): string {
      return t('doctor.files.label.doctorCheckups')
    },
    required: false,
    currentVersion: DOCTOR_HISTORY_VERSION,
    describe(_v, raw) {
      return [t('doctor.files.n.checkup', { count: doctorHistoryFileSchema.parse(raw).reports.length })]
    }
  },
  // planc: end
  // whatsnew: begin
  {
    name: UPDATES_FILE,
    get label(): string {
      return t('updates.doctor.label')
    },
    required: false,
    currentVersion: UPDATES_FILE_VERSION,
    describe(_v, raw) {
      const d = updatesFileSchema.parse(raw)
      return [d.autoCheck ? t('updates.doctor.autoOn') : t('updates.doctor.autoOff'), t('updates.doctor.channel', { channel: d.channel })]
    }
  },
  // whatsnew: end
  // saferun: begin
  {
    name: SAFERUN_FILE,
    get label(): string {
      return t('doctor.files.label.safeRunRunsOfFilesTriedInWindowsSandbox')
    },
    required: false,
    currentVersion: SAFERUN_FILE_VERSION,
    describe(_v, raw) {
      const d = saferunFileSchema.parse(raw)
      return [t('doctor.files.n.keptRun', { count: d.runs.length })]
    }
  },
  // saferun: end
  // runcard: begin
  {
    name: RUNCARDS_FILE,
    get label(): string {
      return t('doctor.files.label.runCardsCardsYouImported')
    },
    required: false,
    currentVersion: RUNCARDS_FILE_VERSION,
    describe(_v, raw) {
      const d = runcardsFileSchema.parse(raw)
      return [t('doctor.files.n.importedCard', { count: d.cards.length })]
    }
  },
  // runcard: end
  // coach: begin
  {
    name: COACH_FILE,
    get label(): string {
      return t('doctor.files.label.localAICoachTheModelYouChose')
    },
    required: false,
    currentVersion: COACH_FILE_VERSION,
    describe(_v, raw) {
      const d = coachFileSchema.parse(raw)
      return [d.model === null ? t('doctor.files.coachOff') : t('doctor.files.model', { model: d.model })]
    }
  },
  // coach: end
  // storagechat: begin
  {
    name: STORAGE_HISTORY_FILE,
    get label(): string {
      return t('doctor.files.label.storageChatCompactTotalsOfEarlierScans')
    },
    required: false,
    currentVersion: STORAGE_HISTORY_VERSION,
    describe(_v, raw) {
      const d = storageHistorySchema.parse(raw)
      return [t('doctor.files.atMost', { what: t('doctor.files.n.rememberedScan', { count: d.scans.length }), max: MAX_HISTORY })]
    }
  },
  // storagechat: end
  // scenes: begin
  {
    name: SCENES_FILE,
    get label(): string {
      return t('doctor.files.label.scenesNamedBundlesOfSettings')
    },
    required: false,
    currentVersion: SCENES_FILE_VERSION,
    describe(_v, raw) {
      const d = scenesFileSchema.parse(raw)
      const lines = [t('doctor.files.atMost', { what: t('doctor.files.n.scene', { count: d.scenes.length }), max: MAX_SCENES })]
      if (d.active) lines.push(t('doctor.files.sceneOn', { name: d.active.sceneName }))
      return lines
    }
  },
  // scenes: end
  // profiles: begin
  {
    name: PROFILES_FILE,
    get label(): string {
      return t('profiles.files.label')
    },
    required: false,
    currentVersion: PROFILES_FILE_VERSION,
    describe(_v, raw) {
      const d = profilesFileSchema.parse(raw)
      const lines = [t('doctor.files.atMost', { what: t('profiles.files.count', { count: Object.keys(d.profiles).length }), max: MAX_PROFILES })]
      if (d.active) lines.push(t('profiles.files.on', { game: d.active.gameName }))
      return lines
    }
  },
  // profiles: end
  // driver: begin
  {
    name: DRIVER_FILE,
    get label(): string {
      return t('driver.files.label')
    },
    required: false,
    currentVersion: DRIVER_FILE_VERSION,
    describe(_v, raw) {
      const d = driverFileSchema.parse(raw)
      return [t(d.track === 'studio' ? 'driver.files.studio' : 'driver.files.gameReady'), d.lastCheck ? t('driver.files.checked', { at: d.lastCheck.at.slice(0, 16).replace('T', ' ') }) : t('driver.files.never')]
    }
  },
  // driver: end
  // startopts: begin
  {
    name: STARTOPTS_FILE,
    get label(): string {
      return t('startopts.files.label')
    },
    required: false,
    currentVersion: STARTOPTS_FILE_VERSION,
    describe(_v, raw) {
      const d = startOptsFileSchema.parse(raw)
      return [t(d.loginWindow === 'window' ? 'startopts.loginWindow.window' : 'startopts.loginWindow.tray'), d.delaySec === 0 ? t('startopts.delay.off') : t('startopts.delay.seconds', { seconds: d.delaySec })]
    }
  },
  // startopts: end
  // obs: begin (the password is not in it: obs-password.bin is encrypted and never listed here)
  {
    name: OBS_FILE,
    get label(): string {
      return t('obs.files.label')
    },
    required: false,
    currentVersion: OBS_FILE_VERSION,
    describe(_v, raw) {
      const d = obsFileSchema.parse(raw)
      return [t('obs.files.summary', { host: d.host, port: d.port }), t(d.autoConnect ? 'obs.files.connectOn' : 'obs.files.connectOff')]
    }
  },
  // obs: end
  // bridge: begin
  {
    name: VEXLINK_FILE,
    get label(): string {
      return t('vexlink.files.label')
    },
    required: false,
    currentVersion: VEXLINK_FILE_VERSION,
    describe(_v, raw) {
      return [vexLinkFileSchema.parse(raw).enabled ? t('vexlink.files.on') : t('vexlink.files.off')]
    }
  },
  {
    name: BRIDGE_FILE,
    get label(): string {
      return t('vexlink.files.bridgeLabel')
    },
    required: false,
    currentVersion: BRIDGE_VERSION,
    describe(_v, raw) {
      const d = bridgeFileSchema.parse(raw)
      return [d.game?.running ? t('vexlink.files.game', { game: d.game.name }) : t('vexlink.files.noGame')]
    }
  },
  // bridge: end
  // optimize: begin
  {
    name: OPTIMIZE_FILE,
    get label(): string {
      return t('optimize.files.label')
    },
    required: false,
    currentVersion: OPTIMIZE_FILE_VERSION,
    describe(_v, raw) {
      const d = optimizeFileSchema.parse(raw)
      if (!d.lastRun) return [t('optimize.files.none')]
      const applied = d.lastRun.items.filter((i) => i.status === 'applied').length
      return [t('optimize.files.last', { count: applied }), d.lastRun.undoneAt ? t('optimize.files.undone') : t('optimize.files.notUndone')]
    }
  },
  // optimize: end
  // dlpause: begin
  {
    name: DLPAUSE_FILE,
    get label(): string {
      return t('dlpause.files.label')
    },
    required: false,
    currentVersion: DLPAUSE_FILE_VERSION,
    describe(_v, raw) {
      const d = dlPauseFileSchema.parse(raw)
      const lines = [t(d.settings.enabled ? 'dlpause.files.on' : 'dlpause.files.off')]
      if (d.active) lines.push(t('dlpause.files.active', { game: d.active.gameName }))
      return lines
    }
  },
  // dlpause: end
  // stayingame: begin (exists only while something is changed)
  {
    name: STAY_FILE,
    get label(): string {
      return t('games.stay.files.label')
    },
    required: false,
    currentVersion: STAY_FILE_VERSION,
    describe(_v, raw) {
      const d = stayFileSchema.parse(raw)
      return [...(d.keys ? [t('games.stay.files.keys')] : []), ...(d.clipped ? [t('games.stay.files.clipped')] : [])]
    }
  },
  // stayingame: end
  // wifiscan: begin
  {
    name: WIFISCAN_FILE,
    get label(): string {
      return t('network.ws.scan.files.label')
    },
    required: false,
    currentVersion: WIFISCAN_FILE_VERSION,
    describe(_v, raw) {
      const d = wifiScanFileSchema.parse(raw)
      const lines = [t(d.enabled ? 'network.ws.scan.files.on' : 'network.ws.scan.files.off')]
      if (d.active) lines.push(t('network.ws.scan.files.active', { game: d.active.gameName }))
      return lines
    }
  },
  // wifiscan: end
  // cs2clips: begin
  {
    name: CS2CLIPS_FILE,
    get label(): string {
      return t('cs2clips.files.label')
    },
    required: false,
    currentVersion: CS2CLIPS_FILE_VERSION,
    describe(_v, raw) {
      const d = cs2ClipsFileSchema.parse(raw)
      return [t(d.enabled ? 'cs2clips.files.on' : 'cs2clips.files.off'), t('cs2clips.files.summary', { count: d.clips.length })]
    }
  },
  // cs2clips: end
  // msimode: begin
  {
    name: MSIMODE_FILE,
    get label(): string {
      return t('msimode.files.label')
    },
    required: false,
    currentVersion: MSIMODE_FILE_VERSION,
    describe(_v, raw) {
      const d = msiModeFileSchema.parse(raw)
      return [t('msimode.files.changes', { count: d.changes.length }), t('msimode.files.inEffect', { count: d.changes.filter(msiInEffect).length })]
    }
  },
  // msimode: end
  // appout: begin
  {
    name: APPOUT_FILE,
    get label(): string {
      return t('appout.files.label')
    },
    required: false,
    currentVersion: APPOUT_FILE_VERSION,
    describe(_v, raw) {
      const d = appOutFileSchema.parse(raw)
      return [t('appout.files.changed', { count: d.held.filter((h) => h.owners.length > 0).length }), t('appout.files.waiting', { count: d.held.filter((h) => h.pending).length })]
    }
  },
  // appout: end
  // pivottools: begin
  {
    name: PIVOT_FILE,
    get label(): string {
      return t('pivottools.files.label')
    },
    required: false,
    currentVersion: PIVOT_FILE_VERSION,
    describe(_v, raw) {
      const d = pivotFileSchema.parse(raw)
      const lines = [t(d.valorantPause ? 'pivottools.files.valorantOn' : 'pivottools.files.valorantOff')]
      if (d.pendingRes !== null) lines.push(t('pivottools.files.pending'))
      return lines
    }
  },
  // pivottools: end
  // dashwarn: begin
  {
    name: BYPASS_AUTO_FILE,
    get label(): string {
      return t('dashwarn.files.label')
    },
    required: false,
    currentVersion: BYPASS_AUTO_FILE_VERSION,
    describe(_v, raw) {
      const d = bypassAutoFileSchema.parse(raw)
      return [t(d.enabled ? 'dashwarn.files.on' : 'dashwarn.files.off')]
    }
  },
  // dashwarn: end
  // ptt: begin
  {
    name: PTT_FILE,
    get label(): string {
      return t('ptt.files.label')
    },
    required: false,
    currentVersion: PTT_FILE_VERSION,
    describe(_v, raw) {
      const d = pttFileSchema.parse(raw)
      const lines = [t(d.enabled ? 'ptt.files.on' : 'ptt.files.off')]
      if (d.held.length > 0) lines.push(t('ptt.files.held', { names: d.held.map((h) => h.name).join(', ') }))
      return lines
    }
  },
  // ptt: end
  // corepark: begin
  {
    name: COREPARK_FILE,
    get label(): string {
      return t('corepark.files.label')
    },
    required: false,
    currentVersion: COREPARK_FILE_VERSION,
    describe(_v, raw) {
      const d = coreParkFileSchema.parse(raw)
      return [d.applied ? t('corepark.files.applied', { game: d.applied.gameName }) : t('corepark.files.none')]
    }
  },
  // corepark: end
  // cpulimit: begin
  {
    name: CPULIMIT_FILE,
    get label(): string {
      return t('cpulimit.files.label')
    },
    required: false,
    currentVersion: CPULIMIT_FILE_VERSION,
    describe(_v, raw) {
      const d = cpuLimitFileSchema.parse(raw)
      const lines = [t(d.settings.enabled ? 'cpulimit.files.on' : 'cpulimit.files.off', { count: d.settings.apps.length })]
      if (d.active) lines.push(t('cpulimit.files.active', { game: d.active.gameName }))
      return lines
    }
  },
  // cpulimit: end
  // limiter: begin
  {
    name: LIMITER_FILE,
    get label(): string {
      return t('limiter.files.label')
    },
    required: false,
    currentVersion: LIMITER_FILE_VERSION,
    describe(_v, raw) {
      const d = limiterFileSchema.parse(raw)
      const lines = [t(d.settings.enabled ? 'limiter.files.on' : 'limiter.files.off')]
      if (d.settings.capEnabled) lines.push(t('limiter.files.cap', { percent: d.settings.capPercent }))
      if (d.held.length > 0) lines.push(t('limiter.files.held', { count: d.held.length }))
      return lines
    }
  },
  // limiter: end
  // footeq: begin
  {
    name: FOOTEQ_FILE,
    get label(): string {
      return t('footeq.files.label')
    },
    required: false,
    currentVersion: FOOTEQ_FILE_VERSION,
    describe(_v, raw) {
      const d = footEqFileSchema.parse(raw)
      return [t('footeq.files.summary', { preset: t(`footeq.preset.${d.active}`) }), t(d.connected ? 'footeq.files.connected' : 'footeq.files.notConnected')]
    }
  },
  // footeq: end
  // hpeq: begin
  {
    name: HPEQ_FILE,
    get label(): string {
      return t('hpeq.files.label')
    },
    required: false,
    currentVersion: HPEQ_FILE_VERSION,
    describe(_v, raw) {
      const d = hpEqFileSchema.parse(raw)
      return [d.model ? t('hpeq.files.model', { name: d.model.name, source: d.model.source }) : t('hpeq.files.noModel'), t(d.enabled ? 'hpeq.files.on' : 'hpeq.files.off')]
    }
  },
  // hpeq: end
  // mate: begin
  {
    name: TEAMMATES_FILE,
    get label(): string {
      return t('audio.mate.files.label')
    },
    required: false,
    currentVersion: TEAMMATES_FILE_VERSION,
    describe(_v, raw) {
      const d = teammatesFileSchema.parse(raw)
      return [t(d.enabled ? 'audio.mate.files.on' : 'audio.mate.files.off', { suppressor: t(`audio.mate.level.${d.suppressor}`) })]
    }
  },
  // mate: end
  // launch: begin
  {
    name: LAUNCH_FILE,
    get label(): string {
      return t('launch.files.label')
    },
    required: false,
    currentVersion: LAUNCH_FILE_VERSION,
    describe(_v, raw) {
      const d = launchFileSchema.parse(raw)
      return [t('doctor.files.atMost', { what: t('launch.files.count', { count: Object.keys(d.exePaths).length }), max: MAX_LAUNCH_EXES })]
    }
  },
  // launch: end
  // autobackup: begin
  {
    name: AUTO_BACKUP_FILE,
    get label(): string {
      return t('autobackup.files.label')
    },
    required: false,
    currentVersion: AUTO_BACKUP_FILE_VERSION,
    describe(_v, raw) {
      const d = autoBackupFileSchema.parse(raw)
      return [t(`autobackup.freq.${d.settings.frequency}`), t('autobackup.files.made', { count: d.made.length })]
    }
  },
  // autobackup: end
  // drift: begin
  {
    name: DRIFT_FILE,
    get label(): string {
      return t('drift.files.label')
    },
    required: false,
    currentVersion: DRIFT_FILE_VERSION,
    describe(_v, raw) {
      const d = driftFileSchema.parse(raw)
      return [t('drift.files.mode', { mode: t(`drift.mode.${d.mode}`) }), t('drift.files.ignored', { count: d.ignored.length })]
    }
  },
  // drift: end
  // restore: begin
  {
    name: JOURNAL_FILE,
    get label(): string {
      return t('doctor.files.label.changeHistoryRestorePoints')
    },
    required: false,
    currentVersion: JOURNAL_FILE_VERSION,
    describe(_v, raw) {
      const d = journalFileSchema.parse(raw)
      const on = d.entries.filter((e) => e.status === 'applied' || e.status === 'persistent').length
      return [t('doctor.files.n.recordedChange', { count: d.entries.length }), t('doctor.files.stillApplied', { count: on })]
    }
  },
  // restore: end
  // blackbox: begin (settings only; the events are in the shared PCBlackBox folder and are never part of a backup)
  {
    name: BLACKBOX_FILE,
    get label(): string {
      return t('doctor.files.label.pcBlackBoxOnOffAndHowLongEventsAreKept')
    },
    required: false,
    currentVersion: BLACKBOX_FILE_VERSION,
    describe(_v, raw) {
      const d = blackBoxFileSchema.parse(raw)
      return [d.enabled ? t('doctor.files.on') : t('doctor.files.off'), t('doctor.files.kept', { days: d.retentionDays, mb: d.maxMegabytes })]
    }
  },
  // blackbox: end
  // devwatch: begin
  {
    name: DEVWATCH_FILE,
    get label(): string {
      return t('devwatch.files.label')
    },
    required: false,
    currentVersion: DEVWATCH_FILE_VERSION,
    describe(_v, raw) {
      const d = devWatchFileSchema.parse(raw)
      return [t('devwatch.files.devices', { count: Object.keys(d.devices).length }), t('devwatch.files.fixesOn', { count: d.fixes.filter(isFixInEffect).length })]
    }
  },
  // devwatch: end
  // mousecheck: begin
  {
    name: MOUSECHECK_FILE,
    get label(): string {
      return t('mousecheck.files.label')
    },
    required: false,
    currentVersion: MOUSECHECK_FILE_VERSION,
    describe(v, raw) {
      // An older file is upgraded by the app at its next start (with its own copy), so it is valid here too.
      let upgraded: unknown = raw
      for (let at = v; at < MOUSECHECK_FILE_VERSION; at++) {
        const step = MOUSECHECK_MIGRATIONS[at]
        if (!step) throw new Error(t('doctor.files.noUpgrade', { version: at }))
        upgraded = step(upgraded)
      }
      const d = mouseCheckFileSchema.parse(upgraded)
      return [d.last ? t('mousecheck.files.last', { hz: d.last.hz }) : t('mousecheck.files.none'), d.pad ? t('mousecheck.files.pad') : t('mousecheck.files.padNone')]
    }
  },
  // mousecheck: end
  // shaderdriver: begin
  {
    name: SHADERDRIVER_FILE,
    get label(): string {
      return t('tools.driverNote.fileLabel')
    },
    required: false,
    currentVersion: SHADERDRIVER_FILE_VERSION,
    describe(v, raw) {
      // warmup: an older file is upgraded by the app at its next start (with its own copy), so it is valid here too.
      let upgraded: unknown = raw
      for (let at = v; at < SHADERDRIVER_FILE_VERSION; at++) {
        const step = SHADERDRIVER_MIGRATIONS[at]
        if (!step) throw new Error(t('doctor.files.noUpgrade', { version: at }))
        upgraded = step(upgraded)
      }
      const d = shaderDriverFileSchema.parse(upgraded)
      return [d.lastSeen ? t('tools.driverNote.fileSeen', { version: shownDriverVersion(d.lastSeen) }) : t('tools.driverNote.fileNone')]
    }
  },
  // shaderdriver: end
  // driverswap: begin (version 1 is the only version so far)
  {
    name: DRIVERSWAP_FILE,
    get label(): string {
      return t('doctor.driverswap.files.label')
    },
    required: false,
    currentVersion: DRIVERSWAP_FILE_VERSION,
    describe(_v, raw) {
      const d = driverSwapFileSchema.parse(raw)
      return [t('doctor.files.n.device', { count: Object.keys(d.devices).length }), t('doctor.files.n.recordedChange', { count: d.changes.length })]
    }
  },
  // driverswap: end
  // temptrend: begin (version 1 is the only version so far)
  {
    name: TEMPTREND_FILE,
    get label(): string {
      return t('insights.temp.files.label')
    },
    required: false,
    currentVersion: TEMPTREND_FILE_VERSION,
    describe(_v, raw) {
      return [t('insights.temp.files.months', { n: tempTrendFileSchema.parse(raw).months.length })]
    }
  },
  // temptrend: end
  // clips: begin (version 1 is the only version so far)
  {
    name: CLIPS_FILE,
    get label(): string {
      return t('sessions.clips.fileLabel')
    },
    required: false,
    currentVersion: CLIPS_FILE_VERSION,
    describe(_v, raw) {
      return [t('sessions.clips.fileTold', { count: clipsFileSchema.parse(raw).told.length })]
    }
  },
  // clips: end
  // pinghours: begin (version 1 is the only version so far)
  {
    name: PINGHOURS_FILE,
    get label(): string {
      return t('network.hours.title')
    },
    required: false,
    currentVersion: PINGHOURS_FILE_VERSION,
    describe(_v, raw) {
      return [t('network.hours.fileDays', { n: Object.keys(pingHoursFileSchema.parse(raw).days).length })]
    }
  },
  // pinghours: end
  // oldapp: begin
  {
    name: OLDAPP_FILE,
    get label(): string {
      return t('oldapp.files.label')
    },
    required: false,
    currentVersion: OLDAPP_FILE_VERSION,
    describe(_v, raw) {
      const d = oldAppFileSchema.parse(raw)
      return [d.neverAsk ? t('oldapp.files.never') : d.hiddenForVersion !== null ? t('oldapp.files.hiddenVersion') : t('oldapp.files.shown')]
    }
  },
  // oldapp: end
  // health: begin
  {
    name: HEALTH_FILE,
    get label(): string {
      return t('doctor.files.label.hardwareHealthOneReadingPerDay')
    },
    required: false,
    currentVersion: HEALTH_FILE_VERSION,
    describe(_v, raw) {
      const d = healthFileSchema.parse(raw)
      return [t('doctor.files.n.dailyReading', { count: d.days.length }), t('doctor.files.n.item', { count: d.latest.length })]
    }
  },
  // health: end
  // conductor: begin
  {
    name: CONDUCTOR_FILE,
    get label(): string {
      return t('doctor.files.label.gameRunSheetsStepsSwitchedOffStepOrderLa')
    },
    required: false,
    currentVersion: CONDUCTOR_FILE_VERSION,
    describe(_v, raw) {
      const d = conductorFileSchema.parse(raw)
      const games = Object.values(d.games)
      return [t('doctor.files.n.game', { count: games.length }), t('doctor.files.n.customisedSheet', { count: games.filter((g) => g.off.length > 0 || g.order.length > 0).length })]
    }
  },
  // conductor: end
  {
    name: GUIDE_FILE,
    get label(): string {
      return t('doctor.files.label.gettingStartedHelpChecklistAndTour')
    },
    required: false,
    currentVersion: GUIDE_FILE_VERSION,
    describe(_v, raw) {
      const d = guideFileSchema.parse(raw)
      const wizard = d.wizard === 'done' ? 'doctor.files.wizardDone' : d.wizard === 'skipped' ? 'doctor.files.wizardSkipped' : d.wizard === 'banner' ? 'doctor.files.wizardBanner' : 'doctor.files.wizardNotSeen'
      return [t(wizard)]
    }
  }
]

export const DATA_FILE_NAMES: readonly string[] = DATA_FILES.map((f) => f.name)

export function dataFileSpec(name: string): DataFileSpec | null {
  return DATA_FILES.find((f) => f.name === name) ?? null
}

function firstIssue(err: unknown): string {
  if (err instanceof z.ZodError) {
    const issue = err.issues[0]
    return issue ? `${issue.path.join('.') || '(root)'}: ${issue.message}` : t('doctor.files.wrongShape')
  }
  return (err as Error).message
}

/** Read the text of one data file against its spec. Never throws: the answer says what is wrong. */
export function inspectDataFile(spec: DataFileSpec, text: string): DataFileInspection {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch (err) {
    return { state: 'invalid', reason: t('doctor.files.notJson', { error: (err as Error).message }) }
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { state: 'invalid', reason: t('doctor.files.notObject') }
  const version = (raw as { version?: unknown }).version
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) return { state: 'invalid', reason: t('doctor.files.badVersion') }
  if (version > spec.currentVersion) return { state: 'newer', version, known: spec.currentVersion }
  try {
    return { state: 'ok', version, summary: spec.describe(version, raw) }
  } catch (err) {
    return { state: 'invalid', reason: firstIssue(err) }
  }
}
