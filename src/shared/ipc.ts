/* eslint-disable @typescript-eslint/no-invalid-void-type -- `void` here means "this call returns nothing", which is what the rule wants for return positions. */
/**
 * The IPC contract. The preload exposes exactly these channels; the main
 * process registers exactly these handlers and validates every argument
 * (see src/main/ipc.ts). No zod here: the preload must stay tiny.
 */
import type { PresetSelection } from './library'
import type { Language } from './i18n/types'
// mic: begin
import type { MicAppOptionsPatch, MicConflict, MicImportResult, MicMeters, MicPresetName, MicSettingsPatch, MicSnapshot } from './mic'
// mic: end
import type { MicTestResult } from './audio-test' // audio: import
import type { MixerRestoreOutcome, MixerRuleEntry, MixerSnapshot } from './mixer' // mixer: import
import type { CrosshairLibraryEntry } from './crosshair-library' // xhaircode: import
import type { AppData, BypassProfile, CrosshairSpec, DisplayInfo, GameProfile, GammaPresetId, GammaSettings, SettingsPatch, UserCrosshair } from './schemas'
// zapret: begin
import type {
  AutostartStatus,
  ConfirmedFile,
  HostlistEditResult,
  HostlistOp,
  HostlistOverview,
  HostlistUndoResult,
  HostlistView,
  ImportPlan,
  ImportResult,
  LegacyReport,
  VerifyReport,
  ZapretOverview
} from './zapret'
// zapret: end
// doctor: begin (imports)
import type { DiagnosticsResult, DoctorLast, DoctorReport } from './doctor'
import type { HealthReport } from './health' // health
import type { FpsDiagState, FpsTestResult } from './fps-diag'
// doctor: end (imports)
// netq: begin (imports)
import type { DnsBenchResult, NetDoctorReport, NetqGameServer, NetqSettings, NetqSnapshot, NetqTargetInput } from './netq'
import type { WifiSnapshot } from './wifi' // wifi
import type { PingHoursSnapshot } from './pinghours' // pinghours
// netq: end (imports)
// isp: begin (imports)
import type { IspReportOptions, IspReportResult, IspSnapshot, RouteRequest, RouteResult } from './isp'
// isp: end (imports)
// sessions: begin
import type { QuickActionId, QuickOwnId, QuickState } from './quick-actions'
import type { SessionsSnapshot } from './sessions'
import type { RegressionReport } from './regression' // regress
import type { Forecast } from './forecast' // forecast
// sessions: end
import type { DiaryEdit, DiaryExportRequest, DiarySnapshot } from './diary' // diary
import type { UpdatesSettingsPatch, UpdatesSnapshot } from './updates' // whatsnew
// voice: begin
import type { VoicePatch, VoiceState } from './voice'
// voice: end
import type { SceneApplyResult, SceneBinding, SceneInput, SceneLeaveResult, ScenePreview, ScenesState } from './scenes' // scenes
import type { CardInclude, CardMade, CardPrepared, CardUserInput, CardImportResult, StoredCard } from './runcard' // runcard
import type { SharedSetup } from './setup-share' // setupshare
import type { CoachPreview, CoachResult, CoachStatus, CoachSubject } from './coach' // coach
import type { RuleQuestionId, StorageAskResult, StorageAnswer, StoragePreview, StorageStatus } from './storage-chat' // storagechat
// lag: begin (imports)
import type { LagExportRequest, LagExportResult, LagLive, LagNeighbourhood, LagNeighbourhoodRequest, LagSettings } from './lag'
import type { VramReading } from './vram' // vram
// lag: end (imports)
// guide: begin (imports)
import type { GuidePatch, GuideState } from './guide'
// guide: end (imports)
// boost2: begin (imports)
import type { AdvancedPlan, Boost2Snapshot, CompareSnapshot, ConfigPatch } from './boost2'
import type { QuickSnapshot } from './quicktest' // quick
// boost2: end (imports)
// tune: begin (imports)
import type { TuneGamePatch, TuneOverride, TuneSnapshot } from './autotune'
// tune: end (imports)
// sounds: begin
import type { SoundpadCommand, SoundpadState } from './soundpad'
import type { AddOptions, AddSoundsResult, CategoryPatch, ImportFolderResult, PlayInCategory, SoundPatch, SoundPeaks, SoundsOutputs, SoundsSettingsPatch, SoundsSnapshot } from './sounds'
// sounds: end
import type {
  AdapterDns,
  AddPingTargetsResult,
  AppInfo,
  AppStatus,
  BoostPlan,
  DetectionResult,
  DnsPresetId,
  EditCommand,
  ExeCandidate,
  LibrarySnapshot,
  LogLine,
  NetworkTargetData,
  OverlayMetrics,
  PowerPlan,
  ProcessGroup,
  RestoreResult
} from './types'

// extras: begin (types)
import type { DisplayState, NotificationsSnapshot, StartupList } from './extras'

export interface ExtrasInvokeMap {
  /** Start-up entries (registry Run keys, Startup folders) with enabled state and the undo list. Reads only. */
  'startup:list': { args: []; result: StartupList }
  /** Turn one entry on or off by writing its StartupApproved bytes (the same way Task Manager does). Never deletes anything. */
  'startup:set': { args: [string, boolean]; result: StartupList }
  /** Put back the bytes a recorded change replaced. */
  'startup:undo': { args: [string]; result: StartupList }
  /** The primary display's mode, the refresh rates it offers, and each game's choice. Reads only. */
  'display:get': { args: []; result: DisplayState }
  /** Choose the refresh rate (Hz) a game runs at, or null to leave the display alone. Refuses a rate the display does not list. */
  'display:setGame': { args: [string, number | null]; result: DisplayState }
  'notifications:get': { args: []; result: NotificationsSnapshot }
  /** One notice by id, or all of them (null). */
  'notifications:markRead': { args: [string | null]; result: NotificationsSnapshot }
  'notifications:clear': { args: []; result: NotificationsSnapshot }
  /** notifications.json could not be read: move it aside (never deleted) and start empty. */
  'notifications:resetBroken': { args: []; result: NotificationsSnapshot }
}

export const EXTRAS_INVOKE_CHANNELS = [
  'startup:list',
  'startup:set',
  'startup:undo',
  'display:get',
  'display:setGame',
  'notifications:get',
  'notifications:markRead',
  'notifications:clear',
  'notifications:resetBroken'
] as const satisfies readonly (keyof ExtrasInvokeMap)[]
export type ExtrasChannel = (typeof EXTRAS_INVOKE_CHANNELS)[number]
// extras: end (types)

// acgate: begin (types)
import type { AcTable, DriverScanResult, GateFeature } from './acgate'

export interface AcgateInvokeMap {
  /** The bundled anti-cheat table (versioned, with review dates). Reads only. */
  'acgate:table': { args: []; result: AcTable }
  /** The risky-driver scan: installed drivers, running tools and three Windows settings. Reads only; nothing is loaded, stopped or elevated. */
  'acgate:scanDrivers': { args: []; result: DriverScanResult }
  /** The one click of the warning: skip what the anti-cheat documents as risky for the rest of this run. Resolves to what was skipped. */
  'acgate:skipSession': { args: [string]; result: GateFeature[] }
  /** uxfix: open Windows Security's Core isolation page (windowsdefender://coreisolation/). Opens only; Vizor changes nothing there. */
  'acgate:openCoreIsolation': { args: []; result: void }
}

export const ACGATE_INVOKE_CHANNELS = ['acgate:table', 'acgate:scanDrivers', 'acgate:skipSession', 'acgate:openCoreIsolation'] as const // uxfix: openCoreIsolation satisfies readonly (keyof AcgateInvokeMap)[]
export type AcgateChannel = (typeof ACGATE_INVOKE_CHANNELS)[number]
// acgate: end (types)

// setup: begin (types)
import type { SetupChecksReport } from './setup-checks'

export interface SetupInvokeMap {
  /** The Boost page's setup checks: the last report, or a first read. Reads only; nothing on the PC is changed. */
  'setup:checks': { args: []; result: SetupChecksReport }
  /** Read the setup checks again now. Reads only. */
  'setup:checksRefresh': { args: []; result: SetupChecksReport }
}

export const SETUP_INVOKE_CHANNELS = ['setup:checks', 'setup:checksRefresh'] as const satisfies readonly (keyof SetupInvokeMap)[]
export type SetupChannel = (typeof SETUP_INVOKE_CHANNELS)[number]
// setup: end (types)

// conductor: begin (types)
import type { RunSheet } from './conductor'

export interface ConductorInvokeMap {
  /** The run sheet of a game: what happens when it starts and ends and why (a dry run; nothing is changed). */
  'conductor:sheet': { args: [string]; result: RunSheet }
  /** Switch steps off and/or reorder the movable ones for one game. Resolves to the new sheet. */
  'conductor:set': { args: [string, { off?: string[]; order?: string[] }]; result: RunSheet }
  /** Forget the switched-off steps and the order for one game. */
  'conductor:reset': { args: [string]; result: RunSheet }
}

export const CONDUCTOR_INVOKE_CHANNELS = ['conductor:sheet', 'conductor:set', 'conductor:reset'] as const satisfies readonly (keyof ConductorInvokeMap)[]
export type ConductorChannel = (typeof CONDUCTOR_INVOKE_CHANNELS)[number]
// conductor: end (types)

// tools: begin (types)
import type {
  CleanCategoryId,
  CleanMode,
  CleanState,
  CleanFileList,
  CleanLogEntry,
  CleanResult,
  CleanScanResult,
  LargestFile,
  LauncherId,
  LauncherInfo,
  MemorySnapshot,
  SpaceDrive,
  SpaceSummary,
  SpaceView,
  ToolsProgress,
  TrimRequestItem,
  TrimResult
} from './tools'

export interface ToolsInvokeMap {
  'tools:launchers': { args: []; result: LauncherInfo[] }
  /** Start an installed tool by id (the path is found again in the main process, never sent). */
  'tools:launch': { args: [LauncherId]; result: void }
  'tools:cleanScan': { args: []; result: CleanScanResult }
  'tools:cleanCancel': { args: []; result: void }
  'tools:cleanFiles': { args: [string, CleanCategoryId]; result: CleanFileList }
  /** The running state (or the result of the last run) for a page that was opened mid-run. */
  'tools:cleanState': { args: []; result: CleanState }
  /** scan id, ticked categories, the count and bytes the confirmation dialog showed, and how to remove them. */
  /** The last argument: the person ticked "I understand games rebuild these…" (required when a shader cache is in the list). */
  'tools:cleanRun': { args: [string, CleanCategoryId[], number, number, CleanMode, boolean]; result: CleanResult }
  'tools:cleanLog': { args: []; result: CleanLogEntry[] }
  'tools:recycleEmpty': { args: []; result: { bytes: number; items: number } }
  'tools:spaceDrives': { args: []; result: SpaceDrive[] }
  'tools:spacePick': { args: []; result: string | null }
  'tools:spaceScan': { args: [string]; result: SpaceSummary }
  'tools:spaceView': { args: [number]; result: SpaceView }
  'tools:spaceLargest': { args: []; result: LargestFile[] }
  'tools:spaceTrash': { args: [number]; result: SpaceView }
  'tools:spaceReveal': { args: [number]; result: void }
  'tools:memory': { args: []; result: MemorySnapshot }
  'tools:trim': { args: [TrimRequestItem[]]; result: TrimResult }
}

export const TOOLS_INVOKE_CHANNELS = [
  'tools:launchers',
  'tools:launch',
  'tools:cleanScan',
  'tools:cleanCancel',
  'tools:cleanFiles',
  'tools:cleanState',
  'tools:cleanRun',
  'tools:cleanLog',
  'tools:recycleEmpty',
  'tools:spaceDrives',
  'tools:spacePick',
  'tools:spaceScan',
  'tools:spaceView',
  'tools:spaceLargest',
  'tools:spaceTrash',
  'tools:spaceReveal',
  'tools:memory',
  'tools:trim'
] as const satisfies readonly (keyof ToolsInvokeMap)[]
export type ToolsChannel = (typeof TOOLS_INVOKE_CHANNELS)[number]
// tools: end (types)

// doctor: begin (types)
export interface DoctorInvokeMap {
  /** Read-only health checks: PASS / WARN / FAIL with what to do. Nothing is fixed. */
  'doctor:run': { args: []; result: DoctorReport }
  /** The last saved Doctor result (time and counts), or null before the first run. Never runs the Doctor. */
  'doctor:last': { args: []; result: DoctorLast | null }
  /** Every kept scan's time and counts, newest first. */
  'doctor:history': { args: []; result: DoctorLast[] }
  /** One kept scan in full, by its time; null = the newest. Null when there is none. */
  'doctor:report': { args: [at: string | null]; result: DoctorReport | null }
  /** Remove a staged restore that has not been applied yet. */
  'doctor:backupCancel': { args: []; result: void }
  /** Ask where to save and write a masked text report; null when cancelled. Never uploaded. */
  'doctor:diagnostics': { args: []; result: DiagnosticsResult | null }
  /** What the FPS capture is doing and why there is no number, with the capture log. Read only. */
  'doctor:fpsDiag': { args: []; result: FpsDiagState }
  /** A 5-second capture of the running game through the admin helper, and what it found. Raises with the reason when it cannot run. */
  'doctor:fpsTest': { args: []; result: FpsTestResult }
  // health: begin
  /** The hardware health items and trend. Reads Windows (read-only) at most once a day; otherwise returns the stored read. */
  'doctor:health': { args: []; result: HealthReport }
  /** Read the hardware health again now (not more than once a minute). Read-only. */
  'doctor:healthRefresh': { args: []; result: HealthReport }
  // health: end
}

export const DOCTOR_INVOKE_CHANNELS = [
  'doctor:run',
  'doctor:last',
  'doctor:history',
  'doctor:report',
  'doctor:backupCancel',
  'doctor:diagnostics',
  'doctor:fpsDiag',
  'doctor:fpsTest',
  'doctor:health', // health
  'doctor:healthRefresh' // health
] as const satisfies readonly (keyof DoctorInvokeMap)[]
export type DoctorChannel = (typeof DOCTOR_INVOKE_CHANNELS)[number]
// doctor: end (types)

// netq: begin (types)
export interface NetqInvokeMap {
  /** Targets, rolling-window stats and verdicts, and the user's list. */
  'netq:get': { args: []; result: NetqSnapshot }
  /** The Network page opened (true) or left (false); probing runs only while subscribed or while a game runs with the setting on. */
  'netq:subscribe': { args: [boolean]; result: NetqSnapshot }
  /** The game whose servers the page is editing: they are measured while the page is open even if it is not running. */
  'netq:focusGame': { args: [string | null]; result: NetqSnapshot }
  'netq:addTarget': { args: [NetqTargetInput]; result: NetqSnapshot }
  'netq:removeTarget': { args: [string]; result: NetqSnapshot }
  'netq:restoreTargets': { args: []; result: NetqSnapshot }
  'netq:setGameServers': { args: [string, NetqGameServer[]]; result: NetqSnapshot }
  'netq:settings': { args: [NetqSettings]; result: NetqSnapshot }
  /** Measures each DNS preset's servers from this PC. Changes nothing. */
  'netq:dnsBench': { args: []; result: DnsBenchResult }
  /** Read-only checks plus ranked advice. Applies nothing. */
  'netq:doctor': { args: []; result: NetDoctorReport }
  // wifi: begin
  /** The Wi-Fi shield's current picture (read-only; refreshed by the monitor loop, never by this call). */
  'netq:wifi': { args: []; result: WifiSnapshot }
  /** wifiscan: "Pause scanning while I play" on or off (off while paused turns scanning back on now). */
  'netq:wifiScanPause': { args: [boolean]; result: WifiSnapshot }
  // wifi: end
  /** pinghours: ping by time of day over the last 30 days (read only). */
  'netq:pingHours': { args: []; result: PingHoursSnapshot }
}

export const NETQ_INVOKE_CHANNELS = [
  'netq:get',
  'netq:subscribe',
  'netq:focusGame',
  'netq:addTarget',
  'netq:removeTarget',
  'netq:restoreTargets',
  'netq:setGameServers',
  'netq:settings',
  'netq:dnsBench',
  'netq:doctor',
  'netq:wifi', // wifi
  'netq:wifiScanPause', // wifiscan
  'netq:pingHours' // pinghours
] as const satisfies readonly (keyof NetqInvokeMap)[]
export type NetqChannel = (typeof NETQ_INVOKE_CHANNELS)[number]
// netq: end (types)

// isp: begin (types)
export interface IspInvokeMap {
  /** The evidence log summary, the targets a route check can use and the last route results. */
  'isp:get': { args: []; result: IspSnapshot }
  /** How many days of evidence to keep (7, 14, 30, 60 or 90). */
  'isp:setRetention': { args: [number]; result: IspSnapshot }
  /** Delete every stored evidence window. */
  'isp:clear': { args: []; result: IspSnapshot }
  /** One tracert.exe (quick) or one pathping.exe (long, about 5 to 6 minutes). Read-only. */
  'isp:route': { args: [RouteRequest]; result: RouteResult }
  /** Stop a running route check; true when one was running. */
  'isp:routeCancel': { args: []; result: boolean }
  /** Build the report and write it where the Save dialog says; null when cancelled. */
  'isp:report': { args: [IspReportOptions]; result: IspReportResult | null }
}

export const ISP_INVOKE_CHANNELS = [
  'isp:get',
  'isp:setRetention',
  'isp:clear',
  'isp:route',
  'isp:routeCancel',
  'isp:report'
] as const satisfies readonly (keyof IspInvokeMap)[]
export type IspChannel = (typeof ISP_INVOKE_CHANNELS)[number]
// isp: end (types)

// restore: begin (types)
import type { PutBackPreview, RestoreSnapshot, ThreeWay, UndoBatchResult } from './restore'

export interface RestoreInvokeMap {
  /** The change journal, newest first. Reads only. */
  'restore:get': { args: []; result: RestoreSnapshot }
  /** before / now / after for one entry; reads the live value through the feature that made the change. */
  'restore:inspect': { args: [string]; result: ThreeWay }
  /** Undo these entries through the features that made them. The second argument is "restore anyway" for entries that changed since. */
  'restore:undo': { args: [string[], boolean]; result: UndoBatchResult }
  /** What "Put my PC back" would restore and what it cannot. Changes nothing. */
  'restore:previewPutBack': { args: []; result: PutBackPreview }
  /** Restore everything still applied that has not been changed by something else since. */
  'restore:putBack': { args: []; result: UndoBatchResult }
  /** Ask where to save and write the history as a masked text report; null when cancelled. */
  'restore:export': { args: []; result: DiagnosticsResult | null }
  /** journal.json could not be read: move it aside (never deleted) and start empty. */
  'restore:resetBroken': { args: []; result: RestoreSnapshot }
}

export const RESTORE_INVOKE_CHANNELS = [
  'restore:get',
  'restore:inspect',
  'restore:undo',
  'restore:previewPutBack',
  'restore:putBack',
  'restore:export',
  'restore:resetBroken'
] as const satisfies readonly (keyof RestoreInvokeMap)[]
export type RestoreChannel = (typeof RESTORE_INVOKE_CHANNELS)[number]
// restore: end (types)

// nlcontrol: begin (types)
import type { NlAssistState, NlResult, NlRunResult, NlUndoResult } from './nlcontrol'

export interface NlInvokeMap {
  /** Read a sentence and return a plan to confirm, a question, or the undo preview. Changes nothing. */
  'nl:interpret': { args: [string]; result: NlResult }
  /** Run the ticked steps of a shown plan (plan id, step numbers). Every step goes through the action's own validation and journal. */
  'nl:run': { args: [string, number[]]; result: NlRunResult }
  /** Take back the steps of one earlier run ("undo that"), through the restore points and the actions' own put-back. */
  'nl:undo': { args: [string]; result: NlUndoResult }
  /** The optional local model helper: which model is chosen and which exist. */
  'nl:assist': { args: []; result: NlAssistState }
  /** Choose a local model (null = rules only). */
  'nl:setModel': { args: [string | null]; result: NlAssistState }
  /** nlcontrol.json could not be read: move it aside (never deleted) and start empty. */
  'nl:resetBroken': { args: []; result: void }
}

export const NL_INVOKE_CHANNELS = ['nl:interpret', 'nl:run', 'nl:undo', 'nl:assist', 'nl:setModel', 'nl:resetBroken'] as const satisfies readonly (keyof NlInvokeMap)[]
export type NlChannel = (typeof NL_INVOKE_CHANNELS)[number]
// nlcontrol: end (types)

// blackbox: begin (types)
import type { BlackBoxEvents, BlackBoxQuery, BlackBoxSettingsPatch, BlackBoxSnapshot } from './blackbox'

export interface BlackboxInvokeMap {
  /** Settings and what is in the Black Box folder. Reads only. */
  'blackbox:get': { args: []; result: BlackBoxSnapshot }
  /** Switch it on or off, or change how long events are kept. */
  'blackbox:set': { args: [BlackBoxSettingsPatch]; result: BlackBoxSnapshot }
  /** Events newest first, for the Timeline. Reads only. */
  'blackbox:events': { args: [BlackBoxQuery]; result: BlackBoxEvents }
  /** Show the folder in Explorer. */
  'blackbox:openFolder': { args: []; result: void }
  /** Delete every event file (settings stay). */
  'blackbox:clear': { args: []; result: BlackBoxSnapshot }
  /** blackbox.json could not be read: move it aside (never deleted) and start with the defaults. */
  'blackbox:resetBroken': { args: []; result: BlackBoxSnapshot }
}

export const BLACKBOX_INVOKE_CHANNELS = [
  'blackbox:get',
  'blackbox:set',
  'blackbox:events',
  'blackbox:openFolder',
  'blackbox:clear',
  'blackbox:resetBroken'
] as const satisfies readonly (keyof BlackboxInvokeMap)[]
export type BlackboxChannel = (typeof BLACKBOX_INVOKE_CHANNELS)[number]
// blackbox: end (types)

// saferun: begin (types)
import type { PickedFile, SafeRunSnapshot, StartOptions } from './saferun'
import type { RunReportView } from './saferun-report'

export interface SaferunInvokeMap {
  /** Whether Windows Sandbox is available (cached), the kept runs and the run in progress. Reads only. */
  'saferun:get': { args: []; result: SafeRunSnapshot }
  /** Look for Windows Sandbox again (after the person turned it on). */
  'saferun:recheck': { args: []; result: SafeRunSnapshot }
  /** Ask which file to test; null when cancelled. Reads the file (hash, signature); never runs it. */
  'saferun:pick': { args: []; result: PickedFile | null }
  /** Start a run of the picked file. Refuses with a sentence when the sandbox is not available. */
  'saferun:start': { args: [StartOptions]; result: SafeRunSnapshot }
  /** Stop the run: closes only the sandbox this app opened and keeps what was recorded. */
  'saferun:cancel': { args: []; result: SafeRunSnapshot }
  'saferun:report': { args: [string]; result: RunReportView }
  /** Delete one run and its results folder. */
  'saferun:remove': { args: [string]; result: SafeRunSnapshot }
  /** Ask where to save a masked text report; the path, or null when cancelled. */
  'saferun:export': { args: [string]; result: string | null }
  /** saferun.json could not be read: move it aside (never deleted) and start empty. */
  'saferun:resetBroken': { args: []; result: SafeRunSnapshot }
}

export const SAFERUN_INVOKE_CHANNELS = [
  'saferun:get',
  'saferun:recheck',
  'saferun:pick',
  'saferun:start',
  'saferun:cancel',
  'saferun:report',
  'saferun:remove',
  'saferun:export',
  'saferun:resetBroken'
] as const satisfies readonly (keyof SaferunInvokeMap)[]
export type SaferunChannel = (typeof SAFERUN_INVOKE_CHANNELS)[number]
// saferun: end (types)

// battery: begin (types)
import type { BatterySettingsPatch, BatterySnapshot, TaskbarPayload } from './battery'

export interface BatteryInvokeMap {
  /** The headset's and the mouse's battery as last read, with their history. Reads only. */
  'battery:get': { args: []; result: BatterySnapshot }
  /** Ask the devices now. */
  'battery:refresh': { args: []; result: BatterySnapshot }
  'battery:set': { args: [BatterySettingsPatch]; result: BatterySnapshot }
  /** battery.json could not be read: move it aside (never deleted) and start empty. */
  'battery:resetBroken': { args: []; result: BatterySnapshot }
}

export const BATTERY_INVOKE_CHANNELS = ['battery:get', 'battery:refresh', 'battery:set', 'battery:resetBroken'] as const satisfies readonly (keyof BatteryInvokeMap)[]
export type BatteryChannel = (typeof BATTERY_INVOKE_CHANNELS)[number]
// battery: end (types)

// screen: begin (types)
import type { CustomTiming, ScreenState, Size } from './screen' // refresh: CustomTiming
import type { FilterMode, FilterParams, FilterPreview, LookKey, ScreenColorState } from './screen-color'
import type { VisionPreset } from './screen-vision' // cbfilter

export interface ScreenInvokeMap {
  /** The display, the resolution list and what can be done (reads only). */
  'screen:get': { args: []; result: ScreenState }
  /** Switch the main display to this size (an NVIDIA custom resolution is added first when Windows does not list it). */
  'screen:resApply': { args: [Size]; result: ScreenState }
  'screen:resBack': { args: []; result: ScreenState }
  // refresh: begin
  /** After NVIDIA refused a custom resolution: add it at this rate with this timing, then switch to it. */
  'screen:resCustom': { args: [Size, number, CustomTiming]; result: ScreenState }
  'screen:resCustomDismiss': { args: []; result: ScreenState }
  // refresh: end
  'screen:resAdd': { args: [Size]; result: ScreenState }
  'screen:resRemove': { args: [Size]; result: ScreenState }
  'screen:resFavourite': { args: [Size, boolean]; result: ScreenState }
  /** screen.json could not be read: move it aside (never deleted) and start empty. */
  'screen:resetBroken': { args: []; result: ScreenState }
  /** Eye protection and the picture filter (reads only). */
  'screen:colorGet': { args: []; result: ScreenColorState }
  'screen:eyeSet': { args: [{ on?: boolean; level?: number }]; result: ScreenColorState }
  /** Turn the picture filter on or off. */
  'screen:filterSet': { args: [boolean]; result: ScreenColorState }
  'screen:filterMode': { args: [FilterMode]; result: ScreenColorState }
  'screen:filterParams': { args: [Partial<FilterParams>]; result: ScreenColorState }
  /** Every slider back to its default. */
  'screen:filterReset': { args: []; result: ScreenColorState }
  /** A ready-made look: Normal turns the filter off, the others turn it on with that look. */
  'screen:filterLook': { args: [LookKey]; result: ScreenColorState }
  'screen:profileSave': { args: [string]; result: ScreenColorState }
  'screen:profileLoad': { args: [string]; result: ScreenColorState }
  'screen:profileDelete': { args: [string]; result: ScreenColorState }
  /** Before/after of the current settings on a neutral test scene (scene, width, height). */
  'screen:filterPreview': { args: [number, number, number]; result: FilterPreview }
  /** The ready-made looks' thumbnails in the current mode (width, height). */
  'screen:lookThumbs': { args: [number, number]; result: { key: LookKey; preview: FilterPreview }[] }
  /** Set or clear the filter on/off hotkey. Raises with the reason when the key is reserved or used. */
  'screen:filterHotkey': { args: [string | null]; result: ScreenColorState }
  /** vizor-filter-engine.exe chosen by hand, or null to look in the usual places. */
  'screen:enginePath': { args: [string | null]; result: ScreenColorState }
  /** screen-color.json could not be read: move it aside (never deleted) and start empty. */
  'screen:colorResetBroken': { args: []; result: ScreenColorState }
  // cbfilter: begin
  /** The colour-vision preset: choose one and/or switch it on or off. */
  'screen:visionSet': { args: [{ on?: boolean; preset?: VisionPreset }]; result: ScreenColorState }
  /** The colour-vision on/off hotkey; null = none. */
  'screen:visionHotkey': { args: [string | null]; result: ScreenColorState }
  // cbfilter: end
}

export const SCREEN_INVOKE_CHANNELS = [
  'screen:get',
  'screen:resApply',
  'screen:resBack',
  'screen:resCustom', // refresh
  'screen:resCustomDismiss', // refresh
  'screen:resAdd',
  'screen:resRemove',
  'screen:resFavourite',
  'screen:resetBroken',
  'screen:colorGet',
  'screen:eyeSet',
  'screen:filterSet',
  'screen:filterMode',
  'screen:filterParams',
  'screen:filterReset',
  'screen:filterLook',
  'screen:profileSave',
  'screen:profileLoad',
  'screen:profileDelete',
  'screen:filterPreview',
  'screen:lookThumbs',
  'screen:filterHotkey',
  'screen:enginePath',
  'screen:colorResetBroken',
  'screen:visionSet', // cbfilter
  'screen:visionHotkey', // cbfilter
] as const satisfies readonly (keyof ScreenInvokeMap)[]
export type ScreenChannel = (typeof SCREEN_INVOKE_CHANNELS)[number]
// screen: end (types)

// voicefx: begin (types)
import type { VoiceFxLevel, VoiceFxPatch, VoiceFxSnapshot } from './voicefx'
import type { VoiceFxDebug, VoiceFxPresetId } from './voicefx-effects' // vfxpresets

export interface VoiceFxInvokeMap {
  /** The Voice changer tab opened (true) or closed: level updates on or off; opening starts the engine without audio. */
  'voicefx:subscribe': { args: [boolean]; result: VoiceFxSnapshot }
  /** Start the voice changer (refused while the microphone engine or text-to-speech runs). */
  'voicefx:start': { args: []; result: VoiceFxSnapshot }
  'voicefx:stop': { args: []; result: VoiceFxSnapshot }
  'voicefx:set': { args: [VoiceFxPatch]; result: VoiceFxSnapshot }
  /** Hear yourself on the Windows default output (only while the voice changer runs). */
  'voicefx:monitor': { args: [boolean]; result: VoiceFxSnapshot }
  'voicefx:refreshDevices': { args: []; result: VoiceFxSnapshot }
  'voicefx:refreshVoices': { args: []; result: VoiceFxSnapshot }
  /** Say this text on the output (and the headphones when "hear it myself" is on). Refused while the voice changer runs. */
  'voicefx:speak': { args: [string]; result: VoiceFxSnapshot }
  'voicefx:stopSpeaking': { args: []; result: VoiceFxSnapshot }
  'voicefx:addPhrase': { args: [string]; result: VoiceFxSnapshot }
  'voicefx:removePhrase': { args: [string]; result: VoiceFxSnapshot }
  /** Set or clear the start/stop hotkey; a key in use or reserved is refused with the reason. */
  'voicefx:setHotkey': { args: [string | null]; result: VoiceFxSnapshot }
  /** voicefx.json could not be read: move it aside (never deleted) and start with the defaults. */
  'voicefx:resetBroken': { args: []; result: VoiceFxSnapshot }
  // vfxpresets: begin
  /** Set every effect value to a preset's. */
  'voicefx:preset': { args: [VoiceFxPresetId]; result: VoiceFxSnapshot }
  /** Play a preset on the sample, to the Windows default output only (never the cable). */
  'voicefx:preview': { args: [VoiceFxPresetId]; result: VoiceFxSnapshot }
  'voicefx:stopPreview': { args: []; result: VoiceFxSnapshot }
  /** Debug: the engine's timing numbers and the last protocol lines. */
  'voicefx:debug': { args: []; result: VoiceFxDebug }
  // vfxpresets: end
}

export const VOICEFX_INVOKE_CHANNELS = [
  'voicefx:subscribe',
  'voicefx:start',
  'voicefx:stop',
  'voicefx:set',
  'voicefx:monitor',
  'voicefx:refreshDevices',
  'voicefx:refreshVoices',
  'voicefx:speak',
  'voicefx:stopSpeaking',
  'voicefx:addPhrase',
  'voicefx:removePhrase',
  'voicefx:setHotkey',
  'voicefx:resetBroken',
  // vfxpresets: begin
  'voicefx:preset',
  'voicefx:preview',
  'voicefx:stopPreview',
  'voicefx:debug'
  // vfxpresets: end
] as const satisfies readonly (keyof VoiceFxInvokeMap)[]
export type VoiceFxChannel = (typeof VOICEFX_INVOKE_CHANNELS)[number]
// voicefx: end (types)
// sboverlay: begin (types)
import type { SboPatch, SboSnapshot } from './sboverlay'

export interface SboInvokeMap {
  'sboverlay:get': { args: []; result: SboSnapshot }
  'sboverlay:set': { args: [SboPatch]; result: SboSnapshot }
  /** Set or clear the hold-to-show key; refused with the reason when it is reserved or used. */
  'sboverlay:setHotkey': { args: [string | null]; result: SboSnapshot }
  /** Show the overlay for a few seconds without the hotkey (also in safe mode). */
  'sboverlay:preview': { args: []; result: SboSnapshot }
  /** sboverlay.json could not be read: move it aside (never deleted) and start with the defaults. */
  'sboverlay:resetBroken': { args: []; result: SboSnapshot }
}

export const SBO_INVOKE_CHANNELS = ['sboverlay:get', 'sboverlay:set', 'sboverlay:setHotkey', 'sboverlay:preview', 'sboverlay:resetBroken'] as const satisfies readonly (keyof SboInvokeMap)[]
export type SboChannel = (typeof SBO_INVOKE_CHANNELS)[number]
// sboverlay: end (types)
// quickpanel: begin (types)
import type { QpPatch, QpSnapshot } from './quickpanel'

export interface QpInvokeMap {
  'quickpanel:get': { args: []; result: QpSnapshot }
  'quickpanel:set': { args: [QpPatch]; result: QpSnapshot }
  /** Set or clear the panel's hotkey; refused with the reason when it is reserved or another Vizor action uses it. */
  'quickpanel:setHotkey': { args: [string | null]; result: QpSnapshot }
  /** Open (true) or close (false) the panel from the page, without the hotkey (also in safe mode). */
  'quickpanel:open': { args: [boolean]; result: QpSnapshot }
  /** quickpanel.json could not be read: move it aside (never deleted) and start with the defaults. */
  'quickpanel:resetBroken': { args: []; result: QpSnapshot }
}

export const QP_INVOKE_CHANNELS = ['quickpanel:get', 'quickpanel:set', 'quickpanel:setHotkey', 'quickpanel:open', 'quickpanel:resetBroken'] as const satisfies readonly (keyof QpInvokeMap)[]
export type QpChannel = (typeof QP_INVOKE_CHANNELS)[number]
// quickpanel: end (types)
// pad: begin (types)
import type { QpPadPatch, QpPadSnapshot } from './qp-pad'

export interface QpPadInvokeMap {
  'quickpanel:padGet': { args: []; result: QpPadSnapshot }
  /** "Use a controller" and the chord; reading starts or stops to match. */
  'quickpanel:padSet': { args: [QpPadPatch]; result: QpPadSnapshot }
  /** quickpanel-pad.json could not be read: move it aside (never deleted) and start with the defaults. */
  'quickpanel:padResetBroken': { args: []; result: QpPadSnapshot }
}

export const QP_PAD_INVOKE_CHANNELS = ['quickpanel:padGet', 'quickpanel:padSet', 'quickpanel:padResetBroken'] as const satisfies readonly (keyof QpPadInvokeMap)[]
export type QpPadChannel = (typeof QP_PAD_INVOKE_CHANNELS)[number]
// pad: end (types)

// deps: begin (types)
import type { DepId, DepLink, DepStatus } from './deps'

export interface DepsInvokeMap {
  /** What the card shows now (no side effect, except that an imported Zapret download is tidied up). */
  'deps:status': { args: [DepId]; result: DepStatus }
  /** Download the pinned file, verify its SHA-256, unpack and verify again. Failures come back in the status. */
  'deps:download': { args: [DepId]; result: DepStatus }
  'deps:cancel': { args: [DepId]; result: DepStatus }
  /** VB-Cable: run its own installer elevated (one UAC prompt). */
  'deps:install': { args: [DepId]; result: DepStatus }
  /** Look for the dependency again (VB-Cable: its audio devices). */
  'deps:recheck': { args: [DepId]; result: DepStatus }
  /** Open one of the manifest's addresses for that dependency (never a free URL). */
  'deps:open': { args: [DepId, DepLink]; result: void }
}

export const DEPS_INVOKE_CHANNELS = ['deps:status', 'deps:download', 'deps:cancel', 'deps:install', 'deps:recheck', 'deps:open'] as const satisfies readonly (keyof DepsInvokeMap)[]
export type DepsChannel = (typeof DEPS_INVOKE_CHANNELS)[number]
// deps: end (types)

// recap: begin (types)
import type { RecapSettings, RecapSnapshot } from './recap'

export interface RecapInvokeMap {
  /** The recaps per game and the newest one not dismissed. */
  'recap:get': { args: []; result: RecapSnapshot }
  /** Hide one recap from the Dashboard (game id, session id); it stays in the game's list. */
  'recap:dismiss': { args: [string, string]; result: RecapSnapshot }
  /** The Windows notification after each game on or off. */
  'recap:setSettings': { args: [RecapSettings]; result: RecapSnapshot }
  /** recap.json could not be read: move it aside (never deleted) and start empty. */
  'recap:resetBroken': { args: []; result: RecapSnapshot }
  /** weekly: "Got it" on last week's recap: hidden from the Dashboard until next Monday. */
  'recap:weeklySeen': { args: []; result: RecapSnapshot }
}

export const RECAP_INVOKE_CHANNELS = ['recap:get', 'recap:dismiss', 'recap:setSettings', 'recap:resetBroken', 'recap:weeklySeen'] as const satisfies readonly (keyof RecapInvokeMap)[]
export type RecapChannel = (typeof RECAP_INVOKE_CHANNELS)[number]
// recap: end (types)

// devwatch: begin (types)
import type { ApplyFixResult, DevWatchSnapshot, UsbPowerPlan } from './devwatch'

export interface DevwatchInvokeMap {
  /** Audio devices that dropped (counted from the Windows event log), raw events and the power-saving fixes. Reads only. */
  'devwatch:get': { args: []; result: DevWatchSnapshot }
  /** Read the event log now. Reads only. */
  'devwatch:refresh': { args: []; result: DevWatchSnapshot }
  /** What 'turn off USB power saving' would change for this device, read now. Changes nothing. */
  'devwatch:planFix': { args: [deviceId: string]; result: UsbPowerPlan }
  /** Apply the plan the page showed (admin helper; one change at a time, journal first, read back after). */
  'devwatch:applyFix': { args: [planId: string]; result: ApplyFixResult }
  /** Put the setting back for every device of one fix. */
  'devwatch:undoFix': { args: [fixId: string]; result: DevWatchSnapshot }
  /** devwatch.json could not be read: move it aside (never deleted) and start counting again. */
  'devwatch:resetBroken': { args: []; result: DevWatchSnapshot }
}

export const DEVWATCH_INVOKE_CHANNELS = ['devwatch:get', 'devwatch:refresh', 'devwatch:planFix', 'devwatch:applyFix', 'devwatch:undoFix', 'devwatch:resetBroken'] as const satisfies readonly (keyof DevwatchInvokeMap)[]
export type DevwatchChannel = (typeof DEVWATCH_INVOKE_CHANNELS)[number]
// devwatch: end (types)

// netfix: begin (types)
import type { NetfixProbeReport, NetfixTarget } from './netfix'

export interface NetfixInvokeMap {
  /** "Fix my connection": read-only probes for Discord, Roblox, a game or everything. Changes nothing. */
  'netfix:check': { args: [NetfixTarget]; result: NetfixProbeReport }
}

export const NETFIX_INVOKE_CHANNELS = ['netfix:check'] as const satisfies readonly (keyof NetfixInvokeMap)[]
export type NetfixChannel = (typeof NETFIX_INVOKE_CHANNELS)[number]
// netfix: end (types)

// profiles: begin (types; merged into InvokeMap by the declaration below)
import type { ProfileSettings, ProfilesState } from './profiles'
import type { OutputDevicesState } from './profiles' // profaudio

export interface ProfilesInvokeMap {
  /** The game profiles, which one is on, and the log (reads only). */
  'profiles:get': { args: []; result: ProfilesState }
  /** Save one game's choices (gameId, choices). Every choice "Don't change" removes the profile. */
  'profiles:set': { args: [string, ProfileSettings]; result: ProfilesState }
  /** Try again to put back the steps that could not be put back. */
  'profiles:retry': { args: []; result: ProfilesState }
  'profiles:clearLog': { args: []; result: ProfilesState }
  /** game-profiles.json could not be read: move it aside (never deleted) and start empty. */
  'profiles:resetBroken': { args: []; result: ProfilesState }
  /** profaudio: the playback devices a profile can make the default, and the default now (reads only). */
  'profiles:outputDevices': { args: []; result: OutputDevicesState }
}

export const PROFILES_INVOKE_CHANNELS = ['profiles:get', 'profiles:set', 'profiles:retry', 'profiles:clearLog', 'profiles:resetBroken', 'profiles:outputDevices' /* profaudio */] as const satisfies readonly (keyof ProfilesInvokeMap)[]
export type ProfilesChannel = (typeof PROFILES_INVOKE_CHANNELS)[number]

// profiles: end (types)
// obs: begin (types)
import type { ObsOverlay, ObsPatch, ObsState } from './obs'

export interface ObsInvokeMap {
  /** The OBS connection, its settings and what OBS reports (reads only). */
  'obs:get': { args: []; result: ObsState }
  /** Host, port, the overlay switch. */
  'obs:update': { args: [ObsPatch]; result: ObsState }
  /** Save the password encrypted (DPAPI); null or '' removes it. */
  'obs:setPassword': { args: [string | null]; result: ObsState }
  /** Connect now and keep connecting when OBS comes back. */
  'obs:connect': { args: []; result: ObsState }
  'obs:disconnect': { args: []; result: ObsState }
  /** Read OBS's scene list again. */
  'obs:scenes': { args: []; result: ObsState }
  /** The clip hotkey (null = none). */
  'obs:setHotkey': { args: [string | null]; result: ObsState }
  /** Save the replay buffer now (the same as the hotkey). */
  'obs:saveClip': { args: []; result: ObsState }
  /** Show a recap's clips in Explorer (game id, session id). */
  'obs:showClips': { args: [string, string]; result: void }
  /** obs.json could not be read: move it aside (never deleted) and use the defaults. */
  'obs:resetBroken': { args: []; result: ObsState }
}

export const OBS_INVOKE_CHANNELS = ['obs:get', 'obs:update', 'obs:setPassword', 'obs:connect', 'obs:disconnect', 'obs:scenes', 'obs:setHotkey', 'obs:saveClip', 'obs:showClips', 'obs:resetBroken'] as const satisfies readonly (keyof ObsInvokeMap)[]
export type ObsChannel = (typeof OBS_INVOKE_CHANNELS)[number]
// obs: end (types)
// cs2clips: begin (types)
import type { Cs2Clip, Cs2ClipsPatch, Cs2ClipsState } from './cs2clips'

export interface Cs2ClipsInvokeMap {
  /** The switches, CS2's cfg file, the listener and the newest clips (reads only). */
  'cs2clips:get': { args: []; result: Cs2ClipsState }
  /** Look for CS2 again. */
  'cs2clips:refresh': { args: []; result: Cs2ClipsState }
  /** On/off, the delay, "only multi-kills". */
  'cs2clips:update': { args: [Cs2ClipsPatch]; result: Cs2ClipsState }
  /** Write gamestate_integration_vizor.cfg into CS2's cfg folder. */
  'cs2clips:install': { args: []; result: Cs2ClipsState }
  /** Delete exactly the cfg file Vizor wrote. */
  'cs2clips:remove': { args: []; result: Cs2ClipsState }
  /** The kill clips saved between two times (ISO): a recap's session. */
  'cs2clips:between': { args: [string, string]; result: Cs2Clip[] }
  /** Show one kill clip in Explorer (by its id). */
  'cs2clips:show': { args: [string]; result: void }
  /** Safe mode only: the fake GSI feed sends this many own kills. */
  'cs2clips:simulate': { args: [number]; result: Cs2ClipsState }
  /** cs2clips.json could not be read: move it aside (never deleted) and use the defaults. */
  'cs2clips:resetBroken': { args: []; result: Cs2ClipsState }
}

export const CS2CLIPS_INVOKE_CHANNELS = ['cs2clips:get', 'cs2clips:refresh', 'cs2clips:update', 'cs2clips:install', 'cs2clips:remove', 'cs2clips:between', 'cs2clips:show', 'cs2clips:simulate', 'cs2clips:resetBroken'] as const satisfies readonly (keyof Cs2ClipsInvokeMap)[]
export type Cs2ClipsChannel = (typeof CS2CLIPS_INVOKE_CHANNELS)[number]
// cs2clips: end (types)
// hotkeys: begin (types)
import type { HotkeyOverview } from './hotkey-registry'
// hotkeys: end (types)

// oldapp: begin (types; the old "Game Control Center" install left next to Vizor)
import type { OldAppStatus } from './oldapp'

export interface OldappInvokeMap {
  /** What was found at start (read only): the old app's uninstall entries, its helper task, whether it runs. */
  'oldapp:get': { args: []; result: OldAppStatus }
  'oldapp:refresh': { args: []; result: OldAppStatus }
  /** Hide the card: 'version' = not now (until the next version), 'never' = don't ask again. */
  'oldapp:dismiss': { args: ['version' | 'never']; result: OldAppStatus }
  /** The one button: uninstall the old app silently and delete its helper task; the result lists every step. */
  'oldapp:remove': { args: []; result: OldAppStatus }
  /** oldapp.json could not be read: move it aside (never deleted) and start fresh. */
  'oldapp:resetBroken': { args: []; result: OldAppStatus }
}

export const OLDAPP_INVOKE_CHANNELS = ['oldapp:get', 'oldapp:refresh', 'oldapp:dismiss', 'oldapp:remove', 'oldapp:resetBroken'] as const satisfies readonly (keyof OldappInvokeMap)[]
export type OldappChannel = (typeof OLDAPP_INVOKE_CHANNELS)[number]
// oldapp: end (types)

// notifprefs: begin (types; per-kind Windows notification switches, Settings > Notifications)
import type { NoticeAbout } from './notice-targets'

export interface NotifprefsInvokeMap {
  /** "Show an example": shows one sample Windows notification of this kind, even if the kind is off. Refused in safe mode. */
  'notifprefs:example': { args: [NoticeAbout]; result: void }
}

export const NOTIFPREFS_INVOKE_CHANNELS = ['notifprefs:example'] as const satisfies readonly (keyof NotifprefsInvokeMap)[]
export type NotifprefsChannel = (typeof NOTIFPREFS_INVOKE_CHANNELS)[number]
// notifprefs: end (types)

// driver: begin (types)
import type { DriverSnapshot, DriverTrack } from './driver'

export interface DriverInvokeMap {
  /** Graphics cards, their drivers and whether NVIDIA has a newer one; runs NVIDIA's lookup first when it is due (once a day). Reads only. */
  'driver:get': { args: []; result: DriverSnapshot }
  /** "Check now": read the cards again and ask NVIDIA now. Reads only. */
  'driver:check': { args: []; result: DriverSnapshot }
  /** Compare with Game Ready or Studio drivers. */
  'driver:setTrack': { args: [DriverTrack]; result: DriverSnapshot }
  /** Open a vendor's driver download page in the browser (only a known vendor page). Refused in safe mode. */
  'driver:openDownload': { args: [url: string]; result: void }
  /** driver-check.json could not be read: move it aside (never deleted) and start fresh. */
  'driver:resetBroken': { args: []; result: DriverSnapshot }
}

export const DRIVER_INVOKE_CHANNELS = ['driver:get', 'driver:check', 'driver:setTrack', 'driver:openDownload', 'driver:resetBroken'] as const satisfies readonly (keyof DriverInvokeMap)[]
export type DriverChannel = (typeof DRIVER_INVOKE_CHANNELS)[number]
// driver: end (types)

// optimize: begin (types; merged into InvokeMap by the declaration below)
import type { ApplyRequest, OptimizePlan, OptimizeState } from './optimize'

export interface OptimizeInvokeMap {
  /** The last "Optimize my PC" run and whether one is running (reads only). */
  'optimize:get': { args: []; result: OptimizeState }
  /** What would change and why, read just now. Changes nothing. */
  'optimize:plan': { args: []; result: OptimizePlan }
  /** Apply the ticked items of the latest plan, one by one; a failed item is recorded and the rest continue. */
  'optimize:apply': { args: [ApplyRequest]; result: OptimizeState }
  /** Undo what the last run changed, newest first, through the restore layer. */
  'optimize:undo': { args: []; result: OptimizeState }
  /** optimize.json could not be read: move it aside (never deleted) and start empty. */
  'optimize:resetBroken': { args: []; result: OptimizeState }
}

export const OPTIMIZE_INVOKE_CHANNELS = ['optimize:get', 'optimize:plan', 'optimize:apply', 'optimize:undo', 'optimize:resetBroken'] as const satisfies readonly (keyof OptimizeInvokeMap)[]
export type OptimizeChannel = (typeof OPTIMIZE_INVOKE_CHANNELS)[number]
// optimize: end (types)

// backup: begin (types; merged into InvokeMap by the interface declaration in this block)
import type { BackupApplyResult, BackupArea, BackupExportResult, BackupInventory, BackupOptions, BackupPreview } from './settings-backup'

export interface BackupInvokeMap {
  /** What a settings backup made now would hold: areas, sizes, the sound files, every data file (reads only). */
  'backup:inventory': { args: []; result: BackupInventory }
  /** Write a .vizorbackup file the person chooses; null when the dialog is cancelled. */
  'backup:export': { args: [BackupOptions]; result: BackupExportResult | null }
  /** Choose a backup and check it completely; changes nothing. Null when cancelled. */
  'backup:preview': { args: []; result: BackupPreview | null }
  /** Restore the previewed backup (preview id, areas): saves the current data first, then stages the files for the next start. */
  'backup:apply': { args: [string, BackupArea[]]; result: BackupApplyResult }
  /** Restart the app so the restored files are used. Refused in safe mode. */
  'backup:restart': { args: []; result: void }
}

export const BACKUP_INVOKE_CHANNELS = ['backup:inventory', 'backup:export', 'backup:preview', 'backup:apply', 'backup:restart'] as const satisfies readonly (keyof BackupInvokeMap)[]
export type BackupChannel = (typeof BACKUP_INVOKE_CHANNELS)[number]

// backup: end (types)

// autobackup: begin (types)
import type { AutoBackupSettingsPatch, AutoBackupState } from './auto-backup'

export interface AutoBackupInvokeMap {
  /** The schedule, the folder, the last run and the automatic backups in the folder (reads only). */
  'autobackup:get': { args: []; result: AutoBackupState }
  'autobackup:set': { args: [AutoBackupSettingsPatch]; result: AutoBackupState }
  /** Choose another folder in a dialog; it is checked writable (raises with the reason). Null when cancelled. */
  'autobackup:pickFolder': { args: []; result: AutoBackupState | null }
  'autobackup:useDefaultFolder': { args: []; result: AutoBackupState }
  /** Make an automatic backup now; a failure is recorded and shown like a scheduled one. */
  'autobackup:runNow': { args: []; result: AutoBackupState }
  /** The restore preview of one automatic backup (its file name in the folder); apply it with backup:apply. */
  'autobackup:preview': { args: [string]; result: BackupPreview }
  /** auto-backup.json could not be read: move it aside (never deleted) and start with the defaults. */
  'autobackup:resetBroken': { args: []; result: AutoBackupState }
}

export const AUTOBACKUP_INVOKE_CHANNELS = ['autobackup:get', 'autobackup:set', 'autobackup:pickFolder', 'autobackup:useDefaultFolder', 'autobackup:runNow', 'autobackup:preview', 'autobackup:resetBroken'] as const satisfies readonly (keyof AutoBackupInvokeMap)[]
export type AutoBackupChannel = (typeof AUTOBACKUP_INVOKE_CHANNELS)[number]
// autobackup: end (types)

// launch: begin (types)
import type { LaunchPlayResult, LaunchState, VerifyAction } from './launch'

export interface LaunchInvokeMap {
  /** Launches in progress and recent ones, and the programs picked per game (reads only). */
  'launch:get': { args: []; result: LaunchState }
  /** Play (gameId): apply the game's start steps, then start it. "unknown" = Vizor does not know how to start it. */
  'launch:play': { args: [string]; result: LaunchPlayResult }
  /** "Undo the preparation" of the launch that is waiting for its game. */
  'launch:undo': { args: []; result: LaunchState }
  /** Pick the game's program in a file dialog (gameId); null when the dialog was cancelled. */
  'launch:pickExe': { args: [string]; result: LaunchState | null }
  'launch:clearExe': { args: [string]; result: LaunchState }
  /** game-launch.json could not be read: move it aside (never deleted) and start empty. */
  'launch:resetBroken': { args: []; result: LaunchState }
}

export const LAUNCH_INVOKE_CHANNELS = ['launch:get', 'launch:play', 'launch:undo', 'launch:pickExe', 'launch:clearExe', 'launch:resetBroken'] as const satisfies readonly (keyof LaunchInvokeMap)[]
export type LaunchChannel = (typeof LAUNCH_INVOKE_CHANNELS)[number]
// launch: end (types)

// startopts: begin (types; merged into InvokeMap by this interface declaration)
import type { StartOptsPatch, StartOptsState } from './startopts'

export interface InvokeMap {
  /** The start options: how Vizor opens at sign-in and how long it waits first (reads only). */
  'startopts:get': { args: []; result: StartOptsState }
  'startopts:update': { args: [StartOptsPatch]; result: StartOptsState }
  /** start-options.json could not be read: move it aside (never deleted) and use the defaults. */
  'startopts:resetBroken': { args: []; result: StartOptsState }
}

export const STARTOPTS_INVOKE_CHANNELS = ['startopts:get', 'startopts:update', 'startopts:resetBroken'] as const satisfies readonly (keyof InvokeMap)[]
export type StartOptsChannel = (typeof STARTOPTS_INVOKE_CHANNELS)[number]
// startopts: end (types)

// bridge: begin (types; merged into InvokeMap and EventMap by these interface declarations)
import type { VexLinkState } from './vexlink'

export interface InvokeMap {
  /** "Tell Vex what I'm playing": the switch and the last file written (reads only). */
  'vexlink:get': { args: []; result: VexLinkState }
  /** On: write vex-bridge.json from now on. Off: a last write says nothing is running. */
  'vexlink:setEnabled': { args: [boolean]; result: VexLinkState }
  /** vex-link.json could not be read: move it aside (never deleted) and use the defaults. */
  'vexlink:resetBroken': { args: []; result: VexLinkState }
}

export interface EventMap {
  /** The Vex link's card: a write, a failure or the switch changed. */
  'vexlink:state': VexLinkState
}

export const VEXLINK_INVOKE_CHANNELS = ['vexlink:get', 'vexlink:setEnabled', 'vexlink:resetBroken'] as const satisfies readonly (keyof InvokeMap)[]
export type VexLinkChannel = (typeof VEXLINK_INVOKE_CHANNELS)[number]
// bridge: end (types)

// dlpause: begin (types; merged into InvokeMap by this interface declaration)
import type { DlPauseSettingsPatch, DlPauseSnapshot } from './dlpause'

export interface InvokeMap {
  /** "Pause downloads while I play": the switches, the Windows value now, Steam and Epic (reads only). */
  'dlpause:get': { args: []; result: DlPauseSnapshot }
  /** Save the switches; turning it off while the limit is on puts the value back now. */
  'dlpause:set': { args: [DlPauseSettingsPatch]; result: DlPauseSnapshot }
  /** Open Steam's Downloads page (steam://open/downloads). Changes nothing. */
  'dlpause:openSteamDownloads': { args: []; result: void }
  /** dlpause.json could not be read: move it aside (never deleted) and start fresh. */
  'dlpause:resetBroken': { args: []; result: DlPauseSnapshot }
}

export const DLPAUSE_INVOKE_CHANNELS = ['dlpause:get', 'dlpause:set', 'dlpause:openSteamDownloads', 'dlpause:resetBroken'] as const satisfies readonly (keyof InvokeMap)[]
export type DlPauseChannel = (typeof DLPAUSE_INVOKE_CHANNELS)[number]
// dlpause: end (types)

// saves: begin (types; merged into InvokeMap by this interface declaration)
import type { GameSaves, SaveFileKind, SavesListState, SavesSnapshot } from './saves'

export interface InvokeMap {
  /** Game save backups: the save list's state and the copies folder in use. */
  'saves:get': { args: []; result: SavesSnapshot }
  /** Download the save list when it is missing, check it again when a week old (safe mode: the fixture). */
  'saves:loadList': { args: []; result: SavesListState }
  /** One game: its save folders found now and its copies. */
  'saves:game': { args: [string]; result: GameSaves }
  /** Pick the copies folder (a folder dialog). Null: cancelled. */
  'saves:pickFolder': { args: []; result: string | null }
  /** Put back the chosen kinds of a copy (game id, copy id, kinds): a safety copy of the files it overwrites first. Refused while the game runs. */
  'saves:restore': { args: [string, string, SaveFileKind[]]; result: GameSaves }
}

export const SAVES_INVOKE_CHANNELS = ['saves:get', 'saves:loadList', 'saves:game', 'saves:pickFolder', 'saves:restore'] as const satisfies readonly (keyof InvokeMap)[]
export type SavesChannel = (typeof SAVES_INVOKE_CHANNELS)[number]
// saves: end (types)

// msimode: begin (types; merged into InvokeMap by this interface declaration)
import type { MsiApplyResult, MsiPlan, MsiSnapshot } from './msimode'

export interface InvokeMap {
  /** The PCI devices that matter for games, their interrupt mode, and Vizor's MSI changes. Reads only. */
  'msimode:get': { args: []; result: MsiSnapshot }
  /** What switching one device (true = to MSI, false = to line-based) would change. Reads only. */
  'msimode:plan': { args: [instanceId: string, enable: boolean]; result: MsiPlan }
  /** Restore point, journal, undo file, then the change through the admin helper. */
  'msimode:apply': { args: [planId: string]; result: MsiApplyResult }
  /** Put the exact original value back (delete it when there was none). */
  'msimode:undo': { args: [changeId: string]; result: MsiSnapshot }
  /** Show the undo .reg file in Explorer. Changes nothing. */
  'msimode:showRegFile': { args: []; result: void }
  /** msimode.json could not be read: move it aside (never deleted) and start fresh. */
  'msimode:resetBroken': { args: []; result: MsiSnapshot }
}

export const MSIMODE_INVOKE_CHANNELS = ['msimode:get', 'msimode:plan', 'msimode:apply', 'msimode:undo', 'msimode:showRegFile', 'msimode:resetBroken'] as const satisfies readonly (keyof InvokeMap)[]
export type MsiModeChannel = (typeof MSIMODE_INVOKE_CHANNELS)[number]
// msimode: end (types)

// appout: begin (types; merged into InvokeMap by this interface declaration)
import type { AppOutFlow, AppOutResetResult, AppOutState } from './appout'

export interface InvokeMap {
  /** The running apps with sound, the devices and each app's own device (also puts back a closed app that was waiting). */
  'appout:state': { args: []; result: AppOutState }
  /** Send one app to a device (null = Default). Records what it had first; raises with that app's problem. */
  'appout:set': { args: [{ exe: string; flow: AppOutFlow; id: string | null }]; result: AppOutState }
  /** Every listed app with its own device goes back to Default. */
  'appout:resetAll': { args: []; result: AppOutResetResult }
  /** appout.json could not be read: move it aside (never deleted) and start fresh. */
  'appout:resetBroken': { args: []; result: AppOutState }
}

export const APPOUT_INVOKE_CHANNELS = ['appout:state', 'appout:set', 'appout:resetAll', 'appout:resetBroken'] as const satisfies readonly (keyof InvokeMap)[]
export type AppOutChannel = (typeof APPOUT_INVOKE_CHANNELS)[number]
// appout: end (types)

// pivottools: begin (types; merged into InvokeMap and EventMap by these interface declarations)
import type { HardwareSummary, PivotState } from './pivottools'

export interface InvokeMap {
  /** The Pivot-inspired tools: eye protection key, VALORANT pause, a resolution change waiting for Keep. */
  'pivottools:get': { args: []; result: PivotState }
  /** Keep the resolution change that is waiting. */
  'pivottools:resKeep': { args: []; result: PivotState }
  /** Put back the mode before the waiting change now (raises with Windows' reason). */
  'pivottools:resRevert': { args: []; result: PivotState }
  /** The eye protection on/off key; null = none (raises when it clashes). */
  'pivottools:eyeHotkey': { args: [string | null]; result: PivotState }
  /** Release every Vizor hotkey while VALORANT runs. */
  'pivottools:valorantPause': { args: [boolean]; result: PivotState }
  /** pivottools.json could not be read: move it aside (never deleted) and start fresh. */
  'pivottools:resetBroken': { args: []; result: PivotState }
  /** This PC: graphics cards, displays, microphones and which features work (the last read, or a fresh one). */
  'pivottools:hardware': { args: []; result: HardwareSummary }
  /** Read the hardware again. */
  'pivottools:hardwareRefresh': { args: []; result: HardwareSummary }
}

export interface EventMap {
  'pivottools:state': PivotState
}

export const PIVOTTOOLS_INVOKE_CHANNELS = ['pivottools:get', 'pivottools:resKeep', 'pivottools:resRevert', 'pivottools:eyeHotkey', 'pivottools:valorantPause', 'pivottools:resetBroken', 'pivottools:hardware', 'pivottools:hardwareRefresh'] as const satisfies readonly (keyof InvokeMap)[]
export type PivotToolsChannel = (typeof PIVOTTOOLS_INVOKE_CHANNELS)[number]
// pivottools: end (types)

// ptt: begin (types; merged into InvokeMap and EventMap by these interface declarations)
import type { CaptureList, PttPatch, PttSnapshot } from './ptt'

export interface InvokeMap {
  /** Push-to-talk: the settings, what is muted now and why (reads only). */
  'ptt:get': { args: []; result: PttSnapshot }
  /** Save; turning it off gives every device its mute back (raises with what could not be put back). */
  'ptt:set': { args: [PttPatch]; result: PttSnapshot }
  /** The connected recording devices, for the "Microphone to mute" picker (reads only). */
  'ptt:devices': { args: []; result: CaptureList }
  /** ptt.json could not be read: move it aside (never deleted) and use the defaults. */
  'ptt:resetBroken': { args: []; result: PttSnapshot }
}

export interface EventMap {
  /** Push-to-talk's card: talking or muted, the devices, a problem. */
  'ptt:state': PttSnapshot
}

export const PTT_INVOKE_CHANNELS = ['ptt:get', 'ptt:set', 'ptt:devices', 'ptt:resetBroken'] as const satisfies readonly (keyof InvokeMap)[]
export type PttChannel = (typeof PTT_INVOKE_CHANNELS)[number]
// ptt: end (types)

// schedab: begin (types; merged into InvokeMap by this interface declaration)
import type { AbArm, AbSnapshot, SchedPresetId, SchedSnapshot } from './schedab'

export interface InvokeMap {
  /** Windows foreground scheduling (Win32PrioritySeparation): the value now, the original, and the A/B test of this game (null: none). */
  'schedab:get': { args: [gameId: string | null]; result: SchedSnapshot }
  /** Only the A/B test of this game (cheap: no registry read), for the progress shown each second. */
  'schedab:ab': { args: [gameId: string]; result: AbSnapshot }
  /** Apply a preset now (admin helper, journal first; no restart needed). */
  'schedab:apply': { args: [preset: SchedPresetId, gameId: string | null]; result: SchedSnapshot }
  /** Put back the value from before Vizor's first change, exactly. */
  'schedab:undo': { args: [gameId: string | null]; result: SchedSnapshot }
  /** Start the A/B test of two presets while the game runs (about 7 minutes). */
  'schedab:abStart': { args: [gameId: string, a: SchedPresetId, b: SchedPresetId]; result: SchedSnapshot }
  'schedab:abStop': { args: [gameId: string]; result: SchedSnapshot }
  /** After a test: keep A or B (the other is undone). */
  'schedab:abKeep': { args: [gameId: string, arm: AbArm]; result: SchedSnapshot }
}

export const SCHEDAB_INVOKE_CHANNELS = ['schedab:get', 'schedab:ab', 'schedab:apply', 'schedab:undo', 'schedab:abStart', 'schedab:abStop', 'schedab:abKeep'] as const satisfies readonly (keyof InvokeMap)[]
export type SchedabChannel = (typeof SCHEDAB_INVOKE_CHANNELS)[number]
// schedab: end (types)

// drift: begin (types; merged into InvokeMap by this interface declaration)
import type { DriftMode, DriftSnapshot } from './drift'

export interface InvokeMap {
  /** The tweaks Windows undid, the ones still fine and the ones that cannot be checked (from the last check; reads nothing). */
  'drift:get': { args: []; result: DriftSnapshot }
  /** Read every tracked tweak now (read-only). */
  'drift:check': { args: []; result: DriftSnapshot }
  /** Re-apply these journal lines through their features (each on its own; the snapshot holds the outcomes). */
  'drift:reapply': { args: [entryIds: string[]]; result: DriftSnapshot }
  /** "Stop tracking this one" / "Track again". */
  'drift:ignore': { args: [entryId: string]; result: DriftSnapshot }
  'drift:unignore': { args: [entryId: string]; result: DriftSnapshot }
  /** "When Windows undoes a tweak": ask me / re-apply automatically. */
  'drift:setMode': { args: [mode: DriftMode]; result: DriftSnapshot }
  /** drift.json could not be read: move it aside (never deleted) and start with the defaults. */
  'drift:resetBroken': { args: []; result: DriftSnapshot }
}

export const DRIFT_INVOKE_CHANNELS = ['drift:get', 'drift:check', 'drift:reapply', 'drift:ignore', 'drift:unignore', 'drift:setMode', 'drift:resetBroken'] as const satisfies readonly (keyof InvokeMap)[]
export type DriftChannel = (typeof DRIFT_INVOKE_CHANNELS)[number]
// drift: end (types)

// dpcdoc: begin (types; merged into InvokeMap by this interface declaration)
import type { DpcDocSnapshot, DpcFocus, DpcSeconds } from './dpcdoc'

export interface InvokeMap {
  /** The stutter driver finder / crackle doctor: the test running now or the last report. */
  'dpcdoc:get': { args: []; result: DpcDocSnapshot }
  /** Record a kernel trace for 30 or 60 seconds through the admin helper (safe mode: sample data), then analyze it. */
  'dpcdoc:start': { args: [focus: DpcFocus, seconds: DpcSeconds]; result: DpcDocSnapshot }
  'dpcdoc:cancel': { args: []; result: DpcDocSnapshot }
  /** Forget the last report. */
  'dpcdoc:clear': { args: []; result: DpcDocSnapshot }
}

export const DPCDOC_INVOKE_CHANNELS = ['dpcdoc:get', 'dpcdoc:start', 'dpcdoc:cancel', 'dpcdoc:clear'] as const satisfies readonly (keyof InvokeMap)[]
export type DpcDocChannel = (typeof DPCDOC_INVOKE_CHANNELS)[number]
// dpcdoc: end (types)

// corepark: begin (types; merged into InvokeMap by this interface declaration)
import type { CoreParkState } from './corepark'

export interface InvokeMap {
  /** The CPU step of game profiles: the active plan's processor values, whether there is a battery, a left-over record. Reads only. */
  'corepark:get': { args: []; result: CoreParkState }
  /** Put back CPU values a stopped run left on (only when no game profile lists them). */
  'corepark:putBack': { args: []; result: CoreParkState }
}

export const COREPARK_INVOKE_CHANNELS = ['corepark:get', 'corepark:putBack'] as const satisfies readonly (keyof InvokeMap)[]
export type CoreParkChannel = (typeof COREPARK_INVOKE_CHANNELS)[number]
// corepark: end (types)

// nvprofile: begin (types; merged into InvokeMap by this interface declaration)
import type { NvChoice, NvProfileSnapshot } from './nvprofile'

export interface InvokeMap {
  /** One game's NVIDIA driver settings (and the global shader cache). Reads only; nothing on a PC without an NVIDIA card. */
  'nvprofile:get': { args: [gameId: string]; result: NvProfileSnapshot }
  /** Change one group of settings: journal first, written by the admin helper, read back. */
  'nvprofile:set': { args: [gameId: string, choice: NvChoice]; result: NvProfileSnapshot }
  /** Undo one of Vizor's changes to this game's settings (the History entry), to exactly what it was. */
  'nvprofile:undo': { args: [gameId: string, entryId: string]; result: NvProfileSnapshot }
}

export const NVPROFILE_INVOKE_CHANNELS = ['nvprofile:get', 'nvprofile:set', 'nvprofile:undo'] as const satisfies readonly (keyof InvokeMap)[]
export type NvProfileChannel = (typeof NVPROFILE_INVOKE_CHANNELS)[number]
// nvprofile: end (types)

// cpulimit: begin (types; merged into InvokeMap by this interface declaration)
import type { CpuLimitSettingsPatch, CpuLimitSnapshot } from './cpulimit'

export interface InvokeMap {
  /** "Keep background apps light while playing": the switch, the list and, while a game runs, what is capped. */
  'cpulimit:get': { args: []; result: CpuLimitSnapshot }
  /** Save the switch and the list; off (or a program removed) while a game runs turns those caps off now. */
  'cpulimit:set': { args: [CpuLimitSettingsPatch]; result: CpuLimitSnapshot }
  /** cpulimit.json could not be read: move it aside (never deleted) and start fresh. */
  'cpulimit:resetBroken': { args: []; result: CpuLimitSnapshot }
}

export const CPULIMIT_INVOKE_CHANNELS = ['cpulimit:get', 'cpulimit:set', 'cpulimit:resetBroken'] as const satisfies readonly (keyof InvokeMap)[]
export type CpuLimitChannel = (typeof CPULIMIT_INVOKE_CHANNELS)[number]
// cpulimit: end (types)

// limiter: begin (types; merged into InvokeMap by this interface declaration)
import type { LimiterSettingsPatch, LimiterSnapshot } from './limiter'

export interface InvokeMap {
  /** The loudness spike limiter and the max volume cap: settings, the apps turned down now, the master volume. */
  'limiter:get': { args: []; result: LimiterSnapshot }
  /** Save settings; turning it off puts every app (and the master volume) back to the person's level now. */
  'limiter:set': { args: [LimiterSettingsPatch]; result: LimiterSnapshot }
  /** limiter.json could not be read: move it aside (never deleted) and start fresh. */
  'limiter:resetBroken': { args: []; result: LimiterSnapshot }
}

export const LIMITER_INVOKE_CHANNELS = ['limiter:get', 'limiter:set', 'limiter:resetBroken'] as const satisfies readonly (keyof InvokeMap)[]
export type LimiterChannel = (typeof LIMITER_INVOKE_CHANNELS)[number]
// limiter: end (types)

// footeq: begin (types; merged into InvokeMap and EventMap by these interface declarations)
import type { EqPresetId, FootEqPatch, FootEqState } from './footeq'

export interface InvokeMap {
  /** Game EQ through Equalizer APO: the preset, what was found of EAPO, whether Vizor's line is in config.txt. */
  'footeq:get': { args: []; result: FootEqState }
  /** Look for Equalizer APO again (after installing it). */
  'footeq:refresh': { args: []; result: FootEqState }
  /** Write vizor.txt and add the one Include line to EAPO's config.txt (a copy is kept first). */
  'footeq:connect': { args: []; result: FootEqState }
  /** Remove exactly that line and empty vizor.txt. */
  'footeq:disconnect': { args: []; result: FootEqState }
  /** The preset now (written to vizor.txt when connected). */
  'footeq:choose': { args: [EqPresetId]; result: FootEqState }
  /** The custom preset's bands or the device filter. */
  'footeq:update': { args: [FootEqPatch]; result: FootEqState }
  /** Open Equalizer APO's download page. */
  'footeq:openDownload': { args: []; result: void }
  /** footeq.json could not be read: move it aside (never deleted) and start fresh. */
  'footeq:resetBroken': { args: []; result: FootEqState }
}

export const FOOTEQ_INVOKE_CHANNELS = ['footeq:get', 'footeq:refresh', 'footeq:connect', 'footeq:disconnect', 'footeq:choose', 'footeq:update', 'footeq:openDownload', 'footeq:resetBroken'] as const satisfies readonly (keyof InvokeMap)[]
export type FootEqChannel = (typeof FOOTEQ_INVOKE_CHANNELS)[number]

export interface EventMap {
  /** The Game EQ changed (also when a game profile switched the preset). */
  'footeq:state': FootEqState
}
// footeq: end (types)

// hpeq: begin (types; merged into InvokeMap and EventMap by these interface declarations)
import type { EqDevice } from './footeq'
import type { HpEqState, HpModel, HpSearchResult } from './hpeq'

export interface InvokeMap {
  /** Headphone EQ (AutoEq through Equalizer APO): the model, its correction, EAPO, the line in config.txt. */
  'hpeq:get': { args: []; result: HpEqState }
  /** Look for Equalizer APO again. */
  'hpeq:refresh': { args: []; result: HpEqState }
  /** Search the AutoEq model list (downloaded first when there is no copy yet). */
  'hpeq:search': { args: [string]; result: HpSearchResult }
  /** Download the AutoEq model list again. */
  'hpeq:refreshIndex': { args: []; result: HpEqState }
  /** Download and check a listed model's correction, then use it. */
  'hpeq:choose': { args: [HpModel]; result: HpEqState }
  /** On: write vizor-headphone.txt and add its Include line. Off: remove the line and empty the file. */
  'hpeq:setEnabled': { args: [boolean]; result: HpEqState }
  /** Compare: true bypasses the correction for now, false puts it back. */
  'hpeq:compare': { args: [boolean]; result: HpEqState }
  /** Only on one playback device, or null for every device. */
  'hpeq:setDevice': { args: [EqDevice | null]; result: HpEqState }
  /** Open AutoEq's page on GitHub. */
  'hpeq:openSource': { args: []; result: void }
  /** hpeq.json could not be read: move it aside (never deleted) and start fresh. */
  'hpeq:resetBroken': { args: []; result: HpEqState }
}

export const HPEQ_INVOKE_CHANNELS = ['hpeq:get', 'hpeq:refresh', 'hpeq:search', 'hpeq:refreshIndex', 'hpeq:choose', 'hpeq:setEnabled', 'hpeq:compare', 'hpeq:setDevice', 'hpeq:openSource', 'hpeq:resetBroken'] as const satisfies readonly (keyof InvokeMap)[]
export type HpEqChannel = (typeof HPEQ_INVOKE_CHANNELS)[number]

export interface EventMap {
  /** The Headphone EQ changed. */
  'hpeq:state': HpEqState
}
// hpeq: end (types)

// mate: begin (types; Clean up teammates, merged into InvokeMap and EventMap by these interface declarations)
import type { TeammatesPatch, TeammatesSnapshot } from './teammates'

export interface InvokeMap {
  /** The card opened (true) or closed: opening starts its engine (no audio) so the cables are listed; level updates while open. */
  'teammates:subscribe': { args: [boolean]; result: TeammatesSnapshot }
  /** On: start cable -> suppressor -> output (refused with the reason when a cable or device is missing). Off: stop. */
  'teammates:setEnabled': { args: [boolean]; result: TeammatesSnapshot }
  /** The suppressor (live) or the devices (the path restarts with them when it runs). */
  'teammates:set': { args: [TeammatesPatch]; result: TeammatesSnapshot }
  /** List the devices again (after installing the cable). */
  'teammates:refreshDevices': { args: []; result: TeammatesSnapshot }
  /** teammates.json could not be read: move it aside (never deleted) and start fresh. */
  'teammates:resetBroken': { args: []; result: TeammatesSnapshot }
  /** Open VB-Audio's cable page in the browser (Vizor installs nothing). */
  'teammates:openCablePage': { args: []; result: void }
}

export const TEAMMATES_INVOKE_CHANNELS = ['teammates:subscribe', 'teammates:setEnabled', 'teammates:set', 'teammates:refreshDevices', 'teammates:resetBroken', 'teammates:openCablePage'] as const satisfies readonly (keyof InvokeMap)[]
export type TeammatesChannel = (typeof TEAMMATES_INVOKE_CHANNELS)[number]

export interface EventMap {
  /** Clean up teammates changed (also the level and latency, once a second while its card is open). */
  'teammates:state': TeammatesSnapshot
}
// mate: end (types)
// micdoc: begin (types; "Windows audio is broken for this mic", merged into InvokeMap and EventMap by these interface declarations)
import type { MicDocState } from './micdoc'

export interface InvokeMap {
  /** The microphone problem seen last (voice changer could not open it, or the mic engine stays silent) and the endpoint check. */
  'micdoc:get': { args: []; result: MicDocState }
  /** Check the mic's Windows endpoint again (read-only): the problem's mic, else the one the engines use. */
  'micdoc:recheck': { args: []; result: MicDocState }
  /** Hide the notice until the next failure. */
  'micdoc:dismiss': { args: []; result: MicDocState }
  /** Open Windows' sound settings (where "Audio enhancements" is turned off). Nothing is changed by Vizor. */
  'micdoc:openSettings': { args: []; result: void }
  /** Restart the Windows audio services through the admin helper (the page asks first); Vizor's engines are started again. */
  'micdoc:restartAudio': { args: []; result: MicDocState }
}

export const MICDOC_INVOKE_CHANNELS = ['micdoc:get', 'micdoc:recheck', 'micdoc:dismiss', 'micdoc:openSettings', 'micdoc:restartAudio'] as const satisfies readonly (keyof InvokeMap)[]
export type MicDocChannel = (typeof MICDOC_INVOKE_CHANNELS)[number]

export interface EventMap {
  /** The microphone problem, its check or a restart of Windows audio changed. */
  'micdoc:state': MicDocState
}
// micdoc: end (types)
// mousecheck: begin (types; Doctor › Mouse & controller)
import type { MouseCheckState, MouseRate, PadResult } from './mousecheck'
import type { PadRaw } from './qp-pad'

export interface InvokeMap {
  /** The last mouse test (mouse-check.json). */
  'mousecheck:get': { args: []; result: MouseCheckState }
  /** Keep a mouse test measured in the renderer (the time is stamped by main). */
  'mousecheck:save': { args: [rate: MouseRate]; result: MouseCheckState }
  /** The XInput slots (0-3) with a controller connected; raises when XInput cannot be read. */
  'mousecheck:pads': { args: []; result: number[] }
  /** One controller slot now (polled by the controller test while a step runs), null when unplugged. */
  'mousecheck:padRead': { args: [slot: number]; result: PadRaw | null }
  /** Keep a controller test worked out in the renderer (the time is stamped by main). */
  'mousecheck:savePad': { args: [result: PadResult]; result: MouseCheckState }
  /** mouseaccel: turn off Windows' "Enhance pointer precision" for this user (journal first, undone in Doctor › History). */
  'mousecheck:accelOff': { args: []; result: void }
}

export const MOUSECHECK_INVOKE_CHANNELS = ['mousecheck:get', 'mousecheck:save', 'mousecheck:pads', 'mousecheck:padRead', 'mousecheck:savePad', 'mousecheck:accelOff'] as const satisfies readonly (keyof InvokeMap)[]
export type MouseCheckChannel = (typeof MOUSECHECK_INVOKE_CHANNELS)[number]
// mousecheck: end (types)
// shaderdriver: begin (types; the Cleaner note after a graphics driver update)
import type { ShaderDriverState } from './shaderdriver'

export interface InvokeMap {
  /** The Cleaner note about a new graphics driver (shader-driver.json). */
  'shaderdriver:get': { args: []; result: ShaderDriverState }
  /** Dismiss the note for good. */
  'shaderdriver:dismiss': { args: []; result: ShaderDriverState }
}

export const SHADERDRIVER_INVOKE_CHANNELS = ['shaderdriver:get', 'shaderdriver:dismiss'] as const satisfies readonly (keyof InvokeMap)[]
export type ShaderDriverChannel = (typeof SHADERDRIVER_INVOKE_CHANNELS)[number]
// shaderdriver: end (types)
// temptrend: begin (types; Sessions › Insights, temperatures over the months)
export interface InvokeMap {
  /** The months kept in temp-trend.json, each part's median °C at high load (null = not enough data). */
  'temptrend:get': { args: []; result: import('./temptrend').TempMonth[] }
}
// temptrend: end (types)

// dashwarn: begin (types; the bypass starts while Roblox or Discord runs, src/shared/bypass-auto.ts)
import type { BypassAutoPatch, BypassAutoState } from './bypass-auto'

export interface InvokeMap {
  /** The two switches, what runs now and whether the start-at-sign-in task is registered (read again). */
  'bypassauto:get': { args: []; result: BypassAutoState }
  /** Turn one target on or off, or choose its profile. */
  'bypassauto:update': { args: [BypassAutoPatch]; result: BypassAutoState }
  /** bypass-auto.json could not be read: move it aside (never deleted) and use the defaults. */
  'bypassauto:resetBroken': { args: []; result: BypassAutoState }
}

export const BYPASSAUTO_INVOKE_CHANNELS = ['bypassauto:get', 'bypassauto:update', 'bypassauto:resetBroken'] as const satisfies readonly (keyof InvokeMap)[]
export type BypassAutoChannel = (typeof BYPASSAUTO_INVOKE_CHANNELS)[number]

export interface EventMap {
  /** Roblox or Discord opened or closed, or the bypass was started or stopped for them. */
  'bypassauto:state': BypassAutoState
}
// dashwarn: end (types)

export interface InvokeMap extends ToolsInvokeMap, DoctorInvokeMap, NetqInvokeMap, IspInvokeMap, ExtrasInvokeMap, RestoreInvokeMap, AcgateInvokeMap, SetupInvokeMap, ConductorInvokeMap, BlackboxInvokeMap, NlInvokeMap, SaferunInvokeMap, BatteryInvokeMap, DepsInvokeMap, ScreenInvokeMap, VoiceFxInvokeMap, RecapInvokeMap, DevwatchInvokeMap, SboInvokeMap, QpInvokeMap /* quickpanel */, QpPadInvokeMap /* pad */, NetfixInvokeMap /* netfix */, ProfilesInvokeMap, OldappInvokeMap /* oldapp */, DriverInvokeMap /* driver */, OptimizeInvokeMap /* optimize */, BackupInvokeMap, LaunchInvokeMap /* launch */, NotifprefsInvokeMap /* notifprefs */, AutoBackupInvokeMap /* autobackup */, ObsInvokeMap /* obs */, Cs2ClipsInvokeMap /* cs2clips */ { // all feature maps
  'hotkeys:overview': { args: []; result: HotkeyOverview } // hotkeys: every Vizor hotkey with its conflicts
  'hotkeys:set': { args: [string, string | null]; result: HotkeyOverview } // hotkeyedit: new keys for one row (null = off), through the feature's own setter
  'app:info': { args: []; result: AppInfo }
  'app:selfUsage': { args: []; result: import('./self-usage').SelfUsage } // light: Vizor's own memory and CPU (Debug line)
  /** The language the app is shown in now (the setting, or the Windows display language when there is none). */
  'i18n:get': { args: []; result: Language }
  'window:minimize': { args: []; result: void }
  'window:toggleMaximize': { args: []; result: void }
  'window:hide': { args: []; result: void }
  /** The app starts (hidden in the tray) when the person signs in to Windows. */
  'app:startWithWindows': { args: []; result: boolean }
  /** Turn starting with Windows on or off; resolves to the state after the change. Refused in safe mode. */
  'app:setStartWithWindows': { args: [boolean]; result: boolean }
  'data:get': { args: []; result: AppData }
  'status:get': { args: []; result: AppStatus }
  'settings:update': { args: [SettingsPatch]; result: AppData }
  'games:save': { args: [GameProfile]; result: AppData }
  'games:delete': { args: [string]; result: AppData }
  'bypass:saveProfile': { args: [BypassProfile]; result: AppData }
  'bypass:deleteProfile': { args: [string]; result: AppData }
  'bypass:addRobloxPreset': { args: []; result: AppData }
  /** Read the winws arguments out of a .bat file in the Zapret folder (e.g. roblox.bat). */
  'bypass:readBat': { args: [string]; result: string[] }
  'bypass:start': { args: [string]; result: void }
  'bypass:stop': { args: []; result: void }
  'bypass:logs': { args: []; result: LogLine[] }
  'helper:install': { args: []; result: void }
  'helper:uninstall': { args: []; result: void }
  'helper:connect': { args: []; result: void }
  /** Opens helper.log in the default text editor (a fixed path; no argument). */
  'helper:openLog': { args: []; result: void }
  /** Run an editing command on the focused field of the app window (the Ctrl+V/C/X/A/Z/Y shortcuts). */
  'edit:run': { args: [EditCommand]; result: void }
  'processes:list': { args: []; result: ProcessGroup[] }
  'boost:preview': { args: [string]; result: BoostPlan }
  'boost:apply': { args: [string]; result: void }
  'boost:restore': { args: []; result: RestoreResult }
  'boost:dismiss': { args: []; result: void }
  'network:subscribe': { args: [boolean]; result: NetworkTargetData[] }
  'network:dns': { args: []; result: AdapterDns[] }
  'network:setDns': { args: [number, DnsPresetId]; result: void }
  'network:restoreDns': { args: []; result: void }
  'power:plans': { args: []; result: PowerPlan[] }
  'gamma:apply': { args: [GammaPresetId]; result: void }
  'gamma:saveCustom': { args: [GammaSettings]; result: AppData }
  'overlay:toggle': { args: []; result: void }
  /** The crosshair overlay: show the default crosshair, or hide it (same as the hotkey). */
  'crosshair:toggle': { args: []; result: void }
  /** Show a stock or saved crosshair on the screen by id (manual; it stays until hidden). */
  'crosshair:show': { args: [string]; result: void }
  /** Show an unsaved design on the screen (the designer's "Show on screen"). */
  'crosshair:preview': { args: [CrosshairSpec]; result: void }
  'crosshair:hide': { args: []; result: void }
  /** Save a new crosshair or replace the one with the same id (rename, duplicate, undo of a delete). */
  'crosshair:save': { args: [UserCrosshair]; result: AppData }
  'crosshair:delete': { args: [string]; result: AppData }
  'crosshair:displays': { args: []; result: DisplayInfo[] }
  /** Share code (VIZOR-XH1-...) for a design. */
  'crosshair:encode': { args: [CrosshairSpec]; result: string }
  /** Read pasted text: a share code or an exported file's JSON. Raises a sentence on bad input. */
  'crosshair:decode': { args: [string]; result: { name: string; spec: CrosshairSpec } }
  /** Put text on the clipboard (the renderer has no clipboard permission). */
  'crosshair:copy': { args: [string]; result: void }
  /** Ask where to save and write a crosshair file; resolves to the path, or null when cancelled. */
  'crosshair:exportFile': { args: [string, CrosshairSpec]; result: string | null }
  /** Ask for a crosshair file and read it; resolves to null when cancelled. */
  'crosshair:importFile': { args: []; result: { name: string; spec: CrosshairSpec } | null }
  // xhaircode: begin
  /** Every crosshair that can be picked by id: saved ones, then the built-in presets. Contract: docs/CROSSHAIR-LIBRARY.md. */
  'crosshair:list': { args: []; result: CrosshairLibraryEntry[] }
  // xhaircode: end
  /** The shipped game presets, validated at startup, plus the files that were skipped and why. */
  'library:get': { args: []; result: LibrarySnapshot }
  /** Read-only scan of launcher manifests and standard install folders. No network. */
  'library:detect': { args: []; result: DetectionResult }
  /** Program files in the install folder found by the last detection (for confirming the game's program). */
  'library:candidates': { args: [string]; result: ExeCandidate[] }
  /** Program files in the install folder of an installed Steam app that has no preset. */
  'library:unmatchedCandidates': { args: [number]; result: ExeCandidate[] }
  /** Create a basic profile (the general options only, all unticked) for an installed Steam app that has no preset: app id, program name, profile name. */
  'library:createBasicProfile': { args: [number, string, string]; result: AppData }
  'library:confirmExe': { args: [string, string]; result: AppData }
  'library:clearExe': { args: [string]; result: AppData }
  /** Turn the ticked choices into a normal game profile. Nothing is applied by this. */
  'library:createProfile': { args: [PresetSelection]; result: AppData }
  'library:addPingTargets': { args: [string, string[]]; result: { data: AppData; result: AddPingTargetsResult } }
  /** Open one Windows Settings page (ms-settings:<page> only). */
  'library:openSettingsPage': { args: [string]; result: void }
  /** Open a source link a preset cites, in the default browser (https only). */
  'library:openSource': { args: [string]; result: void }
  // mic: begin
  /** This window wants meters (true) or no longer does (false). Meters are sent while any window wants them. Returns the state. */
  'mic:subscribe': { args: [boolean]; result: MicSnapshot }
  /** Read the state only: leaves the meters subscription alone. */
  'mic:snapshot': { args: []; result: MicSnapshot }
  'mic:start': { args: []; result: void }
  'mic:stop': { args: []; result: void }
  'mic:preset': { args: [MicPresetName]; result: void }
  'mic:set': { args: [MicSettingsPatch]; result: void }
  'mic:monitor': { args: [boolean]; result: void }
  'mic:refreshDevices': { args: []; result: void }
  'mic:checkConflict': { args: []; result: MicConflict }
  'mic:saveApp': { args: [MicAppOptionsPatch]; result: MicSnapshot }
  /** Read a micboost settings.json (null = the last or default path) and store it in mic.json. Never writes to micboost's files. */
  'mic:import': { args: [string | null]; result: MicImportResult }
  /** Native open-file dialog for the import file or the engine exe. */
  'mic:browse': { args: ['import' | 'engine']; result: string | null },
  // mic: end
  // audio: begin
  /** "Test my mic": about five seconds of the engine's level meters, read into a plain verdict. Nothing is recorded. */
  'audio:testMic': { args: []; result: MicTestResult }
  // audio: end
  // mixer: begin
  /** The apps making sound now (read-only), the rules and what is still changed. */
  'mixer:snapshot': { args: []; result: MixerSnapshot }
  /** One program's volume (0 to 100) and/or mute, all of its sessions. Never the system volume. */
  'mixer:setApp': { args: [{ exe: string; volume?: number; muted?: boolean }]; result: MixerSnapshot }
  /** A game's rule (null removes it). */
  'mixer:saveRule': { args: [{ gameId: string; entries: MixerRuleEntry[] | null }]; result: MixerSnapshot }
  /** "Restore my volumes": everything this app changed goes back exactly. */
  'mixer:restoreAll': { args: []; result: MixerRestoreOutcome }
  // mixer: end
  // zapret: begin
  /** The app's own Zapret copy, the logon autostart and other WinDivert users. */
  'zapret:overview': { args: []; result: ZapretOverview }
  /** Folder picker for the Zapret source folder (null = cancelled). */
  'zapret:browseFolder': { args: []; result: string | null }
  /** Read-only: hash and size every file that would be copied, so the owner can confirm. */
  'zapret:planImport': { args: [string]; result: ImportPlan }
  /** Copy the confirmed files into the app's folder (refuses when a hash differs from what was confirmed). */
  'zapret:import': { args: [string, ConfirmedFile[]]; result: ImportResult }
  /** Re-hash the app's copy against what was recorded at import. */
  'zapret:verify': { args: []; result: VerifyReport }
  'zapret:hostlists': { args: []; result: HostlistOverview }
  'zapret:hostlistView': { args: [string]; result: HostlistView }
  'zapret:hostlistEdit': { args: [string, HostlistOp]; result: HostlistEditResult }
  'zapret:hostlistUndo': { args: []; result: HostlistUndoResult }
  /** Turn the logon autostart on (with a profile id) or off, through the admin helper. */
  'zapret:autostartSet': { args: [boolean, string | null]; result: AutostartStatus }
  /** Read-only scan for other things that start winws. Never deletes anything. */
  'zapret:legacyScan': { args: []; result: LegacyReport }
  'zapret:readClipboard': { args: []; result: string }
  /** Put the panel's schtasks /delete commands on the clipboard. */
  'zapret:copyText': { args: [string]; result: void },
  // zapret: end
  // sounds: begin
  /** The Sounds page: library, settings, what plays, hotkey status, player window state. */
  'sounds:get': { args: []; result: SoundsSnapshot }
  /** Opens the file picker (main process) and adds the chosen files. */
  'sounds:pickFiles': { args: [AddOptions]; result: { snapshot: SoundsSnapshot; report: AddSoundsResult } }
  /** Add files by path (drag and drop). Each is checked; the report says what was skipped and why. */
  'sounds:addFiles': { args: [string[], AddOptions]; result: { snapshot: SoundsSnapshot; report: AddSoundsResult } }
  /** Opens the folder picker and adds every sound file in it (a few levels deep). Only files already on this PC. */
  'sounds:importFolder': { args: [AddOptions]; result: ImportFolderResult }
  /** The categories in a new order (every category id exactly once). */
  'sounds:categoryReorder': { args: [string[]]; result: SoundsSnapshot }
  'sounds:update': { args: [string, SoundPatch]; result: SoundsSnapshot }
  'sounds:remove': { args: [string]; result: SoundsSnapshot }
  'sounds:reorder': { args: [string[]]; result: SoundsSnapshot }
  'sounds:copyIn': { args: [string]; result: SoundsSnapshot }
  'sounds:categoryAdd': { args: [string]; result: SoundsSnapshot }
  'sounds:categoryUpdate': { args: [string, CategoryPatch]; result: SoundsSnapshot }
  'sounds:categoryDelete': { args: [string]; result: SoundsSnapshot }
  'sounds:settings': { args: [SoundsSettingsPatch]; result: SoundsSnapshot }
  'sounds:play': { args: [string]; result: { warnings: string[] } }
  'sounds:playInCategory': { args: [string | null, PlayInCategory]; result: { soundId: string; warnings: string[] } }
  /** A sound id, or null = stop everything. */
  'sounds:stop': { args: [string | null]; result: void }
  /** The output devices the player window can see (starts the player window if needed). */
  'sounds:outputs': { args: []; result: SoundsOutputs }
  'sounds:peaks': { args: [string]; result: SoundPeaks }
  'sounds:resetBroken': { args: []; result: SoundsSnapshot }
  'sounds:soundpad': { args: [SoundpadCommand]; result: SoundpadState }
  /** Starts the detected Soundpad.exe (no shell, no arguments). */
  'sounds:soundpadOpen': { args: []; result: void }
  // sounds: end
  // sessions: begin
  /** Play-session history (newest first) and what is running now. */
  'sessions:get': { args: []; result: SessionsSnapshot }
  /** Delete the finished sessions (the page asks first). Running games are not touched. */
  'sessions:clear': { args: []; result: SessionsSnapshot }
  /** Ask where to save and write the history as CSV; resolves to the path, or null when cancelled. */
  'sessions:export': { args: []; result: string | null }
  /** sessions.json could not be read: move it aside (never deleted) and start with an empty history. */
  'sessions:resetBroken': { args: []; result: SessionsSnapshot }
  /** verify: the launcher's repair Vizor can open for this session's crash (sessionId); null when there is none or the crash does not call for it. */
  'sessions:verifyTarget': { args: [string]; result: VerifyAction | null }
  /** verify: open it (sessionId). Raises when there is none, and in safe mode. */
  'sessions:verifyFiles': { args: [string]; result: void }
  // sessions: end
  // diary: begin
  /** The Play Diary: notes, tags, feels and the facts read when sessions started (diary.json). */
  'diary:get': { args: []; result: DiarySnapshot }
  /** Set the note, tag and feel of one session; an empty entry is removed. */
  'diary:set': { args: [DiaryEdit]; result: DiarySnapshot }
  /** Ask where to save and write the diary as masked Markdown; the path, or null when cancelled. */
  'diary:export': { args: [DiaryExportRequest]; result: string | null }
  /** diary.json could not be read: move it aside (never deleted) and start fresh. */
  'diary:resetBroken': { args: []; result: DiarySnapshot }
  // diary: end
  // whatsnew: begin
  /** Updates and "What's new" (updates.json). */
  'updates:get': { args: []; result: UpdatesSnapshot }
  /** Look for an update now; a newer version downloads in the background. A failure comes back in lastError. */
  'updates:check': { args: []; result: UpdatesSnapshot }
  /** "Restart to install": quit (normal cleanup) and start the downloaded installer. Raises when nothing is ready. */
  'updates:install': { args: []; result: void }
  'updates:settings': { args: [UpdatesSettingsPatch]; result: UpdatesSnapshot }
  /** Hide the Dashboard's "What's new" card for this version. */
  'updates:dismissWhatsNew': { args: []; result: UpdatesSnapshot }
  /** updates.json could not be read: move it aside (never deleted) and start fresh. */
  'updates:resetBroken': { args: []; result: UpdatesSnapshot }
  // whatsnew: end
  // leaderboard: begin
  /** Ask where to save and write the culprit leaderboard as masked Markdown; the path, or null when cancelled. */
  'culprits:export': { args: []; result: string | null }
  // leaderboard: end
  // regress: begin
  /** What changed for one game (a game id): the before / after comparison at each change point. Read only. */
  'regression:get': { args: [string]; result: RegressionReport }
  // regress: end
  // forecast: begin
  /** Before a game starts: what is likely to go wrong on this PC and why (a game id). Read only; reuses cached results. */
  'forecast:get': { args: [string]; result: Forecast }
  // forecast: end
  // runcard: begin
  /** What could go on the card for a session (nothing is written). */
  'runcard:prepare': { args: [string, CardUserInput]; result: CardPrepared }
  /** The sealed card, its code (or why there is none) and file text, with the switched-off fields blanked. */
  'runcard:make': { args: [string, CardUserInput, CardInclude]; result: CardMade }
  /** Ask where to save and write the card file; the path, or null when cancelled. */
  'runcard:saveFile': { args: [string, CardUserInput, CardInclude]; result: string | null }
  /** Put the compact code on the clipboard; refuses with a sentence when it is over the size limit. */
  'runcard:copyCode': { args: [string, CardUserInput, CardInclude]; result: string }
  'runcard:list': { args: []; result: StoredCard[] }
  /** Read a pasted code (or pasted card-file text) and keep the card. Refusals raise with a sentence. */
  'runcard:importText': { args: [string]; result: CardImportResult }
  /** Ask which card file to open; null when cancelled. */
  'runcard:importFile': { args: []; result: CardImportResult | null }
  'runcard:remove': { args: [string]; result: StoredCard[] }
  // runcard: end
  // setupshare: begin
  /** A game's shareable setup and its code (nothing is written). */
  'setupShare:make': { args: [string]; result: { setup: SharedSetup; code: string } }
  /** Put a game's setup code on the clipboard; returns the code. */
  'setupShare:copy': { args: [string]; result: string }
  /** Read a pasted code for the preview. Nothing is written; refusals raise with a sentence. */
  'setupShare:read': { args: [string]; result: SharedSetup }
  /** Read the code again and apply it to a game (a game id, the code), after the person confirmed the preview. */
  'setupShare:apply': { args: [string, string]; result: AppData }
  // setupshare: end
  // coach: begin
  /** Whether the local AI coach is off, ready, or cannot reach Ollama on this PC. Never raises for an absent Ollama. */
  'coach:status': { args: []; result: CoachStatus }
  /** Choose the local model (null turns the coach off). Raises when Ollama is absent or does not list it. */
  'coach:setModel': { args: [string | null]; result: CoachStatus }
  /** Exactly what a question would send to the model (nothing is sent). */
  'coach:preview': { args: [CoachSubject]; result: CoachPreview }
  /** Ask the chosen local model. Raises when no model is chosen; text only, never applies anything. */
  'coach:explain': { args: [CoachSubject]; result: CoachResult }
  /** Stop the question in progress; true when there was one. */
  'coach:cancel': { args: []; result: boolean }
  // coach: end
  // storagechat: begin
  /** The scan state, the facts the chat answers from, the one-click questions. Reads only. */
  'storage:status': { args: []; result: StorageStatus }
  /** Exactly what a model would be sent (nothing is sent). */
  'storage:preview': { args: []; result: StoragePreview }
  /** A one-click question answered by fixed rules from the scan (no AI). Raises when nothing is scanned. */
  'storage:rule': { args: [RuleQuestionId]; result: StorageAnswer }
  /** Ask the chosen local model. Raises when no model is chosen or nothing is scanned; it can only read. */
  'storage:ask': { args: [string]; result: StorageAskResult }
  /** Stop the question in progress; true when there was one. */
  'storage:cancel': { args: []; result: boolean }
  /** Forget this session's earlier questions. */
  'storage:clear': { args: []; result: void }
  // storagechat: end
  // scenes: begin
  /** The scenes, which one is on, and the game bindings. */
  'scenes:get': { args: []; result: ScenesState }
  /** Create (null id) or replace a scene. Raises with the reason for a bad name or step. */
  'scenes:save': { args: [string | null, SceneInput]; result: ScenesState }
  'scenes:remove': { args: [string]; result: ScenesState }
  /** Bind a scene to a game (null clears it). */
  'scenes:bind': { args: [string, SceneBinding | null]; result: ScenesState }
  /** What applying would change: current -> new for every step, and what is blocked. Changes nothing. */
  'scenes:preview': { args: [string, string | null]; result: ScenePreview }
  /** Apply through the existing setters; a failed step puts back what was applied and says which step failed. */
  'scenes:apply': { args: [string, string | null]; result: SceneApplyResult }
  /** Put back every step the scene changed. */
  'scenes:leave': { args: []; result: SceneLeaveResult }
  'scenes:resetBroken': { args: []; result: ScenesState }
  // scenes: end
  // lag: begin
  /** The lag detective's live state: switches, this session's event counts, the measured cost of reading. */
  'lag:get': { args: []; result: LagLive }
  /** Turn the lag detective on or off and set how easily it reports. Raises when sessions.json cannot be written. */
  'lag:setSettings': { args: [LagSettings]; result: SessionsSnapshot }
  /** Remove every stored lag incident (the play sessions stay). */
  'lag:clear': { args: []; result: SessionsSnapshot }
  // flight: begin
  /** Export one incident (incidentId) or all of a session's incidents as a masked Markdown file chosen in a save dialog. */
  'lag:export': { args: [LagExportRequest]; result: LagExportResult }
  /** What else the PC Black Box recorded within two minutes of an incident. */
  'lag:neighbourhood': { args: [LagNeighbourhoodRequest]; result: LagNeighbourhood }
  // flight: end
  // lag: end
  // boost2: begin
  /** Advanced boost for one game: the switches, current and applied values, info rows. Reads only. */
  'boost2:state': { args: [string]; result: Boost2Snapshot }
  'boost2:overview': { args: []; result: import('./boost2').GamesBoostOverview }
  /** Change the switches (a preset, a tweak list, the ticked background apps, auto-apply). */
  'boost2:setConfig': { args: [string, ConfigPatch]; result: Boost2Snapshot }
  /** Exactly what would change right now. Changes nothing. */
  'boost2:preview': { args: [string]; result: AdvancedPlan }
  'boost2:apply': { args: [string]; result: Boost2Snapshot }
  /** Put back everything the advanced boost changed, including "stays until undone" entries. */
  'boost2:restore': { args: []; result: RestoreResult }
  'boost2:compare': { args: [string]; result: CompareSnapshot }
  /** game id, seconds to measure */
  'boost2:compareStart': { args: [string, number]; result: CompareSnapshot }
  'boost2:compareStop': { args: [string]; result: CompareSnapshot }
  /** game id, run id */
  'boost2:compareDelete': { args: [string, string]; result: CompareSnapshot }
  'boost2:compareClear': { args: [string]; result: CompareSnapshot }
  // quick: begin (Quick test: the boost off and on in parts of one play session)
  /** The Quick test for one game: can it start (and why not), its progress, the last result. Reads only. */
  'boost2:quick': { args: [string]; result: QuickSnapshot }
  'boost2:quickStart': { args: [string]; result: QuickSnapshot }
  /** Ends the test; the boost is put back as it was before it. */
  'boost2:quickStop': { args: [string]; result: QuickSnapshot }
  /** "Turn boost off for this game", offered after "no clear difference". */
  'boost2:quickTurnOff': { args: [string]; result: QuickSnapshot }
  /** Undo of "turned off for this game". */
  'boost2:quickUndo': { args: [string]; result: QuickSnapshot }
  // quick: end
  // boost2: end
  // tune: begin
  /** Auto-tune for one game: the per-tweak table, the log, the current trial. Reads only. */
  'tune:state': { args: [string]; result: TuneSnapshot }
  /** The per-game switch, the mode (one tweak at a time or the whole Safe preset), the sample-size limits. */
  'tune:setGame': { args: [string, TuneGamePatch]; result: TuneSnapshot }
  /** The global "Pause auto-tuning". */
  'tune:pause': { args: [boolean]; result: null }
  /** Forget everything learned for this game and start again in a new order. */
  'tune:reset': { args: [string]; result: TuneSnapshot }
  /** game id, unit id, "keep" | "drop" | "auto" */
  'tune:override': { args: [string, string, TuneOverride]; result: TuneSnapshot }
  /** Save the kept tweaks as the game's advanced boost choices and apply them now when the game runs. */
  'tune:applyLearned': { args: [string]; result: TuneSnapshot }
  // tune: end
  // quick: begin
  /** The quick-action strip's inputs besides the app status: its own hotkeys, Sounds and Microphone state. */
  'quick:state': { args: []; result: QuickState }
  /** Run one quick action (the same calls the page buttons, the tray and the hotkeys make). */
  'quick:run': { args: [QuickActionId]; result: void }
  /** Set or clear a new hotkey (bypass, restore boost, microphone). Raises with the reason when refused. */
  'quick:setHotkey': { args: [QuickOwnId, string | null]; result: QuickState }
  /** The bypass profile the strip and its hotkey start (null = the first profile). */
  'quick:setBypassProfile': { args: [string | null]; result: QuickState }
  'quick:resetBroken': { args: []; result: QuickState }
  // quick: end
  // voice: begin
  'voice:state': { args: []; result: VoiceState }
  /** Turn voice commands on or off, or change the mode, wake phrase or confidence threshold. Raises with the reason when the Windows recogniser is missing. */
  'voice:set': { args: [VoicePatch]; result: VoiceState }
  /** Set or clear the push-to-listen key. Raises with the reason when refused. */
  'voice:setKey': { args: [string | null]; result: VoiceState }
  /** Open the microphone for one short listening window (the same as pressing the push key). */
  'voice:listen': { args: []; result: VoiceState }
  'voice:resetBroken': { args: []; result: VoiceState }
  /** Test only: raises unless VIZOR_VOICE_FAKE=1. Acts as if the recogniser heard this text. */
  'voice:simulate': { args: [string, number]; result: VoiceState }
  // voice: end
  // guide: begin
  /** What the getting-started help remembers (the boost checklist open or closed, the tour seen). */
  'guide:get': { args: []; result: GuideState }
  'guide:update': { args: [GuidePatch]; result: GuideState }
  'guide:resetBroken': { args: []; result: GuideState }
  // guide: end
}

export type InvokeChannel = keyof InvokeMap

export const INVOKE_CHANNELS = [
  'app:info',
  'app:selfUsage', // light
  'i18n:get',
  'window:minimize',
  'window:toggleMaximize',
  'window:hide',
  'app:startWithWindows',
  'app:setStartWithWindows',
  'data:get',
  'status:get',
  'settings:update',
  'games:save',
  'games:delete',
  'bypass:saveProfile',
  'bypass:deleteProfile',
  'bypass:addRobloxPreset',
  'bypass:readBat',
  'bypass:start',
  'bypass:stop',
  'bypass:logs',
  'helper:install',
  'helper:uninstall',
  'helper:connect',
  'helper:openLog',
  'edit:run',
  'processes:list',
  'boost:preview',
  'boost:apply',
  'boost:restore',
  'boost:dismiss',
  'network:subscribe',
  'network:dns',
  'network:setDns',
  'network:restoreDns',
  'power:plans',
  'gamma:apply',
  'gamma:saveCustom',
  'overlay:toggle',
  'crosshair:toggle',
  'crosshair:show',
  'crosshair:preview',
  'crosshair:hide',
  'crosshair:save',
  'crosshair:delete',
  'crosshair:displays',
  'crosshair:encode',
  'crosshair:decode',
  'crosshair:copy',
  'crosshair:exportFile',
  'crosshair:importFile',
  'crosshair:list', // xhaircode
  'library:get',
  'library:detect',
  'library:candidates',
  'library:unmatchedCandidates',
  'library:createBasicProfile',
  'library:confirmExe',
  'library:clearExe',
  'library:createProfile',
  'library:addPingTargets',
  'library:openSettingsPage',
  'library:openSource',
  // mic: begin
  'mic:subscribe',
  'mic:snapshot',
  'mic:start',
  'mic:stop',
  'mic:preset',
  'mic:set',
  'mic:monitor',
  'mic:refreshDevices',
  'mic:checkConflict',
  'mic:saveApp',
  'mic:import',
  'mic:browse',
  // mic: end
  // audio: begin
  'audio:testMic',
  // audio: end
  // mixer: begin
  'mixer:snapshot',
  'mixer:setApp',
  'mixer:saveRule',
  'mixer:restoreAll',
  // mixer: end
  // zapret: begin
  'zapret:overview',
  'zapret:browseFolder',
  'zapret:planImport',
  'zapret:import',
  'zapret:verify',
  'zapret:hostlists',
  'zapret:hostlistView',
  'zapret:hostlistEdit',
  'zapret:hostlistUndo',
  'zapret:autostartSet',
  'zapret:legacyScan',
  'zapret:readClipboard',
  'zapret:copyText',
  // zapret: end
  ...TOOLS_INVOKE_CHANNELS, // tools: registered here
  ...DOCTOR_INVOKE_CHANNELS, // doctor: registered here
  ...NETQ_INVOKE_CHANNELS, // netq: registered here
  ...ISP_INVOKE_CHANNELS, // isp: registered here
  ...EXTRAS_INVOKE_CHANNELS, // extras: registered here
  ...RESTORE_INVOKE_CHANNELS, // restore: registered here
  ...ACGATE_INVOKE_CHANNELS, // acgate: registered here
  ...SETUP_INVOKE_CHANNELS, // setup: registered here
  ...CONDUCTOR_INVOKE_CHANNELS, // conductor: registered here
  ...BLACKBOX_INVOKE_CHANNELS, // blackbox: registered here
  ...SAFERUN_INVOKE_CHANNELS, // saferun: registered here
  ...BATTERY_INVOKE_CHANNELS, // battery: registered here
  ...DEPS_INVOKE_CHANNELS, // deps: registered here
  ...SCREEN_INVOKE_CHANNELS, // screen: registered here
  ...VOICEFX_INVOKE_CHANNELS, // voicefx: registered here
  ...RECAP_INVOKE_CHANNELS, // recap: registered here
  ...SBO_INVOKE_CHANNELS, // sboverlay: registered here
  ...QP_INVOKE_CHANNELS, // quickpanel: registered here
  ...QP_PAD_INVOKE_CHANNELS, // pad
  ...NETFIX_INVOKE_CHANNELS, // netfix: registered here
  ...NL_INVOKE_CHANNELS, // nlcontrol: registered here
  ...DEVWATCH_INVOKE_CHANNELS, // devwatch: registered here
  ...PROFILES_INVOKE_CHANNELS, // profiles: registered here
  ...OBS_INVOKE_CHANNELS, // obs: registered here
  ...CS2CLIPS_INVOKE_CHANNELS, // cs2clips: registered here
  ...OLDAPP_INVOKE_CHANNELS, // oldapp: registered here
  ...DRIVER_INVOKE_CHANNELS, // driver: registered here
  'hotkeys:overview', // hotkeys
  'hotkeys:set', // hotkeyedit
  ...OPTIMIZE_INVOKE_CHANNELS, // optimize: registered here
  ...BACKUP_INVOKE_CHANNELS, // backup: registered here
  ...LAUNCH_INVOKE_CHANNELS, // launch: registered here
  ...NOTIFPREFS_INVOKE_CHANNELS, // notifprefs: registered here
  ...AUTOBACKUP_INVOKE_CHANNELS, // autobackup: registered here
  ...STARTOPTS_INVOKE_CHANNELS, // startopts: registered here
  ...VEXLINK_INVOKE_CHANNELS, // bridge: registered here
  ...DLPAUSE_INVOKE_CHANNELS, // dlpause: registered here
  ...SAVES_INVOKE_CHANNELS, // saves: registered here
  ...MSIMODE_INVOKE_CHANNELS, // msimode: registered here
  ...APPOUT_INVOKE_CHANNELS, // appout: registered here
  ...PTT_INVOKE_CHANNELS, // ptt: registered here
  ...SCHEDAB_INVOKE_CHANNELS, // schedab: registered here
  ...DPCDOC_INVOKE_CHANNELS, // dpcdoc: registered here
  ...COREPARK_INVOKE_CHANNELS, // corepark: registered here
  ...NVPROFILE_INVOKE_CHANNELS, // nvprofile: registered here
  ...CPULIMIT_INVOKE_CHANNELS, // cpulimit: registered here
  ...LIMITER_INVOKE_CHANNELS, // limiter: registered here
  ...FOOTEQ_INVOKE_CHANNELS, // footeq: registered here
  ...HPEQ_INVOKE_CHANNELS, // hpeq: registered here
  ...TEAMMATES_INVOKE_CHANNELS, // mate: registered here
  ...DRIFT_INVOKE_CHANNELS, // drift: registered here
  ...MICDOC_INVOKE_CHANNELS, // micdoc: registered here
  ...MOUSECHECK_INVOKE_CHANNELS, // mousecheck: registered here
  ...SHADERDRIVER_INVOKE_CHANNELS, // shaderdriver: registered here
  'temptrend:get', // temptrend
  ...BYPASSAUTO_INVOKE_CHANNELS, // dashwarn: registered here
  ...PIVOTTOOLS_INVOKE_CHANNELS, // pivottools: registered here
  // sounds: begin
  'sounds:get',
  'sounds:pickFiles',
  'sounds:addFiles',
  'sounds:importFolder',
  'sounds:categoryReorder',
  'sounds:update',
  'sounds:remove',
  'sounds:reorder',
  'sounds:copyIn',
  'sounds:categoryAdd',
  'sounds:categoryUpdate',
  'sounds:categoryDelete',
  'sounds:settings',
  'sounds:play',
  'sounds:playInCategory',
  'sounds:stop',
  'sounds:outputs',
  'sounds:peaks',
  'sounds:resetBroken',
  'sounds:soundpad',
  'sounds:soundpadOpen',
  // sounds: end
  // sessions: begin
  'sessions:get',
  'sessions:clear',
  'sessions:export',
  'sessions:resetBroken',
  'sessions:verifyTarget', // verify
  'sessions:verifyFiles', // verify
  // sessions: end
  // diary: begin
  'diary:get',
  'diary:set',
  'diary:export',
  'diary:resetBroken',
  // diary: end
  // whatsnew: begin
  'updates:get',
  'updates:check',
  'updates:install',
  'updates:settings',
  'updates:dismissWhatsNew',
  'updates:resetBroken',
  // whatsnew: end
  'culprits:export', // leaderboard
  'regression:get', // regress
  'forecast:get', // forecast
  // runcard: begin
  'runcard:prepare',
  'runcard:make',
  'runcard:saveFile',
  'runcard:copyCode',
  'runcard:list',
  'runcard:importText',
  'runcard:importFile',
  'runcard:remove',
  // runcard: end
  // setupshare: begin
  'setupShare:make',
  'setupShare:copy',
  'setupShare:read',
  'setupShare:apply',
  // setupshare: end
  // coach: begin
  'coach:status',
  'coach:setModel',
  'coach:preview',
  'coach:explain',
  'coach:cancel',
  // coach: end
  // storagechat: begin
  'storage:status',
  'storage:preview',
  'storage:rule',
  'storage:ask',
  'storage:cancel',
  'storage:clear',
  // storagechat: end
  // scenes: begin
  'scenes:get',
  'scenes:save',
  'scenes:remove',
  'scenes:bind',
  'scenes:preview',
  'scenes:apply',
  'scenes:leave',
  'scenes:resetBroken',
  // scenes: end
  // lag: begin
  'lag:get',
  'lag:setSettings',
  'lag:clear',
  'lag:export', // flight
  'lag:neighbourhood', // flight
  // lag: end
  // boost2: begin
  'boost2:state',
  'boost2:overview',
  'boost2:setConfig',
  'boost2:preview',
  'boost2:apply',
  'boost2:restore',
  'boost2:compare',
  'boost2:compareStart',
  'boost2:compareStop',
  'boost2:compareDelete',
  'boost2:compareClear',
  'boost2:quick', // quick
  'boost2:quickStart',
  'boost2:quickStop',
  'boost2:quickTurnOff',
  'boost2:quickUndo',
  // boost2: end
  // tune: begin
  'tune:state',
  'tune:setGame',
  'tune:pause',
  'tune:reset',
  'tune:override',
  'tune:applyLearned',
  // tune: end
  // quick: begin
  'quick:state',
  'quick:run',
  'quick:setHotkey',
  'quick:setBypassProfile',
  'quick:resetBroken',
  // quick: end
  // voice: begin
  'voice:state',
  'voice:set',
  'voice:setKey',
  'voice:listen',
  'voice:resetBroken',
  'voice:simulate',
  // voice: end
  // guide: begin
  'guide:get',
  'guide:update',
  'guide:resetBroken'
  // guide: end
] as const satisfies readonly InvokeChannel[]

export interface EventMap {
  status: AppStatus
  /** To every window: the language changed; show everything in it now. */
  'i18n:language': Language
  data: AppData
  'bypass:log': LogLine
  'network:samples': NetworkTargetData[]
  'overlay:metrics': OverlayMetrics
  'overlay:settings': AppData['settings']['overlay']
  /** To the overlay window: the theme, font and style its card follows. */
  'overlay:look': Pick<AppData['settings'], 'theme' | 'themeContrast' | 'uiFont' | 'uiStyle'>, // ovtheme
  /** To the crosshair window: what to draw (null = nothing). */
  'crosshair:spec': { spec: CrosshairSpec | null }
  /** Main asks the window to open a page, e.g. the boost preview after a tray click. */
  navigate: { page: string; gameId?: string; anchor?: string; sessionId?: string } // uxfix: anchor = the element to scroll to and highlight; crash: sessionId = the session row to open
  // mic: begin
  'mic:state': MicSnapshot
  'mic:meters': MicMeters,
  // mic: end
  'tools:progress': ToolsProgress, // tools: event
  'netq:snapshot': NetqSnapshot, // netq: event
  'notifications:snapshot': NotificationsSnapshot, // extras: event
  /** dnd: open the bell (a click on the "While you played" summary). */
  'notifications:open': null, // dnd
  // sounds: begin
  'sounds:snapshot': SoundsSnapshot
  /** Something failed in the background (a hotkey press, the player window). */
  'sounds:error': { message: string }
  // sounds: end
  /** To the main window after each Doctor run: the new last result. */
  'doctor:last': DoctorLast, // doctor: event
  // sessions: begin
  'sessions:snapshot': SessionsSnapshot
  // sessions: end
  // lag: begin
  'lag:live': LagLive
  // lag: end
  /** vram: the live bar's chip; the reading while graphics memory has been full for 30 s, null when it is not. */
  'vram:live': VramReading | null // vram
  // quick: begin
  'quick:state': QuickState
  // quick: end
  // voice: begin
  'voice:state': VoiceState
  // voice: end
  'battery:snapshot': BatterySnapshot // battery: event
  /** To the bar on the taskbar: what to draw. */
  'battery:taskbar': TaskbarPayload, // battery: event
  'deps:state': DepStatus, // deps: event (progress and every change of a dependency card)
  'updates:state': UpdatesSnapshot, // whatsnew: event (every change of the updater or the What's new card)
  'screen:color': ScreenColorState, // screen: event (eye protection and the picture filter changed, also from the hotkey)
  'voicefx:state': VoiceFxSnapshot, // voicefx: event
  /** About ten a second while the voice changer runs and its tab is open. */
  'voicefx:level': VoiceFxLevel, // voicefx: event
  'recap:snapshot': RecapSnapshot, // recap: event
  'sboverlay:state': SboSnapshot, // sboverlay: event
  'quickpanel:state': QpSnapshot, // quickpanel: event
  'quickpanel:pad': QpPadSnapshot, // pad: event
  'obs:state': ObsState, // obs: event
  /** To the overlay window: the REC dot and OBS's skipped frames (null = draw nothing). */
  'overlay:obs': ObsOverlay | null, // obs: event
  'cs2clips:state': Cs2ClipsState // cs2clips: event
}

export type EventChannel = keyof EventMap

// pivotlook: begin
export interface EventMap {
  /** To the main window: whether it can be seen (false while minimized or hidden in the tray). Its snow stops while false. */
  'pivotlook:shown': boolean
}
// pivotlook: end

export const EVENT_CHANNELS = [
  'status',
  'i18n:language',
  'data',
  'bypass:log',
  'network:samples',
  'overlay:metrics',
  'overlay:settings',
  'overlay:look', // ovtheme
  'crosshair:spec',
  'navigate',
  // mic: begin
  'mic:state',
  'mic:meters',
  // mic: end
  'tools:progress', // tools: event
  'netq:snapshot', // netq: event
  'notifications:snapshot', // extras: event
  'notifications:open', // dnd
  // sounds: begin
  'sounds:snapshot',
  'sounds:error',
  // sounds: end
  'doctor:last', // doctor: event
  // sessions: begin
  'sessions:snapshot',
  // sessions: end
  // lag: begin
  'lag:live',
  // lag: end
  'vram:live', // vram
  // quick: begin
  'quick:state',
  // quick: end
  // voice: begin
  'voice:state',
  // voice: end
  'battery:snapshot', // battery: event
  'battery:taskbar', // battery: event
  'deps:state', // deps: event
  'updates:state', // whatsnew: event
  'screen:color', // screen: event
  'voicefx:state', // voicefx: event
  'voicefx:level', // voicefx: event
  'recap:snapshot', // recap: event
  'sboverlay:state', // sboverlay: event
  'quickpanel:state', // quickpanel: event
  'quickpanel:pad', // pad: event
  'obs:state', // obs: event
  'overlay:obs', // obs: event
  'vexlink:state', // bridge: event
  'cs2clips:state', // cs2clips: event
  'ptt:state', // ptt: event
  'footeq:state', // footeq: event
  'hpeq:state', // hpeq: event
  'teammates:state', // mate: event
  'micdoc:state', // micdoc: event
  'pivotlook:shown', // pivotlook: event
  'pivottools:state', // pivottools: event
  'bypassauto:state', // dashwarn: event
] as const satisfies readonly EventChannel[]

/** What the preload puts on window.vizor. */
export interface VizorApi {
  invoke<C extends InvokeChannel>(channel: C, ...args: InvokeMap[C]['args']): Promise<InvokeMap[C]['result']>
  on<E extends EventChannel>(channel: E, listener: (payload: EventMap[E]) => void): () => void
  // sounds: begin
  /** The full path of a dropped file (Electron's webUtils.getPathForFile); '' when it is not a file on disk. */
  pathForFile(file: unknown): string
  // sounds: end
}


/** Compatibility name for existing integrations. */
export type GccApi = VizorApi
