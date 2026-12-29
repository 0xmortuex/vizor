/**
 * What to do about every error Vizor can show: the steps in plain words, and the buttons that do them.
 *
 * ERROR_KEYS sorts each error text (its i18n key) into one fix; FIXES says what that fix shows. Which error a
 * text came from is known from the key it was made with (error-text.ts), never from its words, so it works the
 * same in every language. components/ErrorFix.tsx shows the result under every error toast and red notice.
 *
 * A new error text must be added to one of the lists: tests/error-fixes.test.ts reads the source and fails
 * otherwise. No fix may tell people to switch their antivirus off, add an exclusion or restore from quarantine.
 */
import type { MessageKey } from './i18n'
import type { DetailLevel } from './levels'
import type { NavPageId } from './nav'

/** Things a fix button does by itself (components/ErrorFix.tsx runs them). */
export type FixAction = 'helperInstall' | 'helperConnect' | 'getZapret' | 'bypassStart' | 'bypassStop' | 'micStart' | 'micStop' | 'changerStart' | 'changerStop' | 'speakStop' | 'boostRestore' | 'checkUpdates' | 'openReleases' | 'getOllama' | 'resetScreenGuard' | 'resetMixer' | 'resetNl' | 'builtInMicEngine' | 'refresh' | 'restart'

/** A place in the app: the page, its view, and the element to scroll to. */
export interface FixPlace {
  page: NavPageId
  tab?: string
  anchor?: string
  level?: Exclude<DetailLevel, 'basic'>
  /** The button's own name; without one it is "Open <page>". */
  name?: 'report' | 'history'
}

export interface ErrorFix {
  /** What to do, in order. One step is shown as a sentence, more as a numbered list. */
  steps: readonly StepKey[]
  /** The button that does it. */
  action?: FixAction
  /** Doing the same thing again can work: an error toast then has a "Try again" button. */
  retry?: true
  /** Once the action worked, the thing that failed is done again at once, when the error knows what that was. */
  resume?: true
  /** A button that opens a place; 'own' = the page the error's feature is on (AREA_PLACES). */
  open?: FixPlace | 'own'
}

type StepKey = Exclude<Extract<MessageKey, `errors.fix.${string}` | `errors.rule.${string}.todo`>, `errors.fix.btn.${string}`>

const HELPER: FixPlace = { page: 'settings', tab: 'general', anchor: 'settings.helper' }
const REPORT: FixPlace = { page: 'settings', tab: 'about', anchor: 'doctor.problem', name: 'report' }
const HISTORY: FixPlace = { page: 'doctor', tab: 'history', name: 'history' }
const OTHER_BYPASS: FixPlace = { page: 'bypass', tab: 'others', anchor: 'bypass.others', level: 'advanced' }
const OBS: FixPlace = { page: 'settings', tab: 'connections', anchor: 'obs.card' }
const BACKUP: FixPlace = { page: 'settings', tab: 'data', anchor: 'settings.backup' }

export const FIXES = {
  // ---- the bypass and Zapret
  zapretGet: { steps: ['errors.fix.zapretGet.1', 'errors.fix.zapretGet.2', 'errors.fix.zapretGet.3'], action: 'getZapret' },
  zapretAgain: { steps: ['errors.fix.zapretAgain.1', 'errors.fix.zapretAgain.2'], action: 'getZapret' },
  bypassAgain: { steps: ['errors.fix.bypassAgain.1', 'errors.fix.bypassAgain.2', 'errors.fix.bypassAgain.3'], action: 'bypassStart', open: { page: 'bypass' } },
  bypassOutside: { steps: ['errors.fix.bypassOutside.1', 'errors.fix.bypassOutside.2', 'errors.fix.bypassOutside.3'], retry: true, open: OTHER_BYPASS },
  bypassStop: { steps: ['errors.fix.bypassStop.1'], action: 'bypassStop', resume: true },
  bypassProfile: { steps: ['errors.fix.bypassProfile.1'], open: { page: 'bypass' } },
  bypassArgs: { steps: ['errors.fix.bypassArgs.1'], open: { page: 'bypass' } },
  // ---- the admin helper
  helper: { steps: ['errors.fix.helper.1'], action: 'helperInstall', resume: true },
  /** The setup itself failed: doing it again at once would ask Windows' question a second time by itself. */
  helperAgain: { steps: ['errors.fix.helper.1'], action: 'helperInstall' },
  helperBack: { steps: ['errors.fix.helperBack.1', 'errors.fix.helperBack.2'], action: 'helperConnect', resume: true, open: HELPER },
  uacNo: { steps: ['errors.fix.uacNo.1'], retry: true },
  // ---- sound
  micStart: { steps: ['errors.fix.micStart.1'], action: 'micStart' },
  micStop: { steps: ['errors.fix.micStop.1'], action: 'micStop', resume: true },
  changerStart: { steps: ['errors.fix.changerStart.1'], action: 'changerStart' },
  changerStop: { steps: ['errors.fix.changerStop.1'], action: 'changerStop', resume: true },
  speakStop: { steps: ['errors.fix.speakStop.1'], action: 'speakStop', resume: true },
  micPick: { steps: ['errors.fix.micPick.1'], open: { page: 'audio', tab: 'microphone' } },
  mic: { steps: ['errors.fix.mic.1', 'errors.fix.mic.2', 'errors.fix.restartVizor'], action: 'micStart', open: { page: 'audio', tab: 'microphone' } },
  engine: { steps: ['errors.fix.tryAgain', 'errors.fix.restartVizor'], retry: true, action: 'restart' },
  soundOut: { steps: ['errors.fix.soundOut.1'], open: { page: 'audio', tab: 'routing' } },
  soundFile: { steps: ['errors.fix.soundFile.1'], open: { page: 'audio', tab: 'soundboard' } },
  soundAdd: { steps: ['errors.fix.soundAdd.1'], open: { page: 'audio', tab: 'soundboard' } },
  speechPack: { steps: ['errors.fix.speechPack.1', 'errors.fix.speechPack.2'], retry: true },
  /** The engine file chosen by hand is gone; a reinstall would keep pointing at it. */
  micEngineFile: { steps: ['errors.fix.micEngineFile.1'], action: 'builtInMicEngine', resume: true, open: { page: 'audio', tab: 'microphone' } },
  soundpad: { steps: ['errors.fix.soundpad.1', 'errors.fix.soundpad.2'], retry: true },
  eqapo: { steps: ['errors.fix.eqapo.1'], open: { page: 'audio', tab: 'eq' } },
  device: { steps: ['errors.fix.device.1', 'errors.fix.device.2'], retry: true },
  // ---- screen and graphics card
  display: { steps: ['errors.fix.display.1', 'errors.fix.display.2'], retry: true, open: { page: 'screen', tab: 'resolution' } },
  nvidia: { steps: ['errors.fix.nvidia.1', 'errors.fix.nvidia.2'], retry: true },
  crosshair: { steps: ['errors.fix.crosshair.1'], open: { page: 'crosshair' } },
  // ---- other programs
  obs: { steps: ['errors.fix.obs.1', 'errors.fix.obs.2', 'errors.fix.obs.3'], retry: true, open: OBS },
  obsPassword: { steps: ['errors.fix.obsPassword.1', 'errors.fix.obsPassword.2'], open: OBS },
  ollama: { steps: ['errors.fix.ollama.1', 'errors.fix.ollama.2'], retry: true, action: 'getOllama' },
  ollamaModel: { steps: ['errors.fix.ollamaModel.1'], retry: true },
  sandbox: { steps: ['errors.fix.sandbox.1', 'errors.fix.sandbox.2', 'errors.fix.sandbox.3'], retry: true },
  gameStart: { steps: ['errors.fix.gameStart.1', 'errors.fix.gameStart.2'], retry: true, open: { page: 'games' } },
  oldApp: { steps: ['errors.fix.oldApp.1', 'errors.fix.oldApp.2'], open: BACKUP },
  closeApp: { steps: ['errors.fix.closeApp.1'], retry: true },
  /** A program Vizor paused did not go on; it may hold unsaved work. */
  stillPaused: { steps: ['errors.fix.tryAgain', 'errors.fix.stillPaused.1'], retry: true, action: 'boostRestore' },
  openApp: { steps: ['errors.fix.openApp.1'] },
  // ---- files
  startFresh: { steps: ['errors.fix.startFresh.1'], open: 'own' },
  resetScreenGuard: { steps: ['errors.fix.resetScreenGuard.1'], action: 'resetScreenGuard' },
  moveFile: { steps: ['errors.fix.moveFile.1', 'errors.fix.moveFile.2', 'errors.fix.moveFile.3'] },
  /** The file itself may be fine: it is read again at the next start. */
  fileLocked: { steps: ['errors.fix.fileLocked.1', 'errors.fix.restartPc'], action: 'restart' },
  resetMixer: { steps: ['errors.fix.resetScreenGuard.1'], action: 'resetMixer' },
  resetNl: { steps: ['errors.fix.resetScreenGuard.1'], action: 'resetNl', resume: true },
  /** corepark.json remembers the CPU settings from before a game; without it they cannot be put back. */
  cpuFile: { steps: ['errors.fix.cpuFile.1', 'errors.fix.cpuFile.2'], open: REPORT },
  backupBad: { steps: ['errors.fix.backupBad.1'], open: BACKUP },
  folder: { steps: ['errors.fix.folder.1'], retry: true, open: { page: 'settings', tab: 'data', anchor: 'settings.autobackup' } },
  file: { steps: ['errors.fix.file.1'] },
  code: { steps: ['errors.fix.code.1'] },
  access: { steps: ['errors.fix.access.1', 'errors.fix.access.2'], retry: true },
  missing: { steps: ['errors.fix.missing.1'], retry: true },
  fileBusy: { steps: ['errors.fix.fileBusy.1'], retry: true },
  disk: { steps: ['errors.fix.disk.1'], retry: true, open: { page: 'tools', tab: 'cleaner' } },
  saveList: { steps: ['errors.fix.saveList.1'], open: { page: 'settings', tab: 'data' } },
  // ---- Vizor itself
  updateVizor: { steps: ['errors.fix.updateVizor.1'], action: 'checkUpdates' },
  updateManual: { steps: ['errors.fix.updateManual.1', 'errors.fix.updateManual.2'], action: 'openReleases' },
  /** The downloaded file is not the one the publisher made. Never send people to run such a file by hand. */
  updateRefused: { steps: ['errors.fix.updateRefused.1', 'errors.fix.updateRefused.2', 'errors.fix.updateRefused.3'], action: 'checkUpdates', open: REPORT },
  reinstall: { steps: ['errors.fix.reinstall.1', 'errors.fix.reinstall.2'], action: 'openReleases' },
  hotkey: { steps: ['errors.fix.hotkey.1'], open: { page: 'settings', tab: 'hotkeys' } },
  boostRestore: { steps: ['errors.fix.boostRestore.1'], action: 'boostRestore', resume: true },
  undo: { steps: ['errors.fix.undo.1', 'errors.fix.undo.2'], open: HISTORY },
  undoByHand: { steps: ['errors.fix.undoByHand.1'] },
  stale: { steps: ['errors.fix.stale.1'], action: 'refresh' },
  wait: { steps: ['errors.fix.wait.1'], retry: true },
  network: { steps: ['errors.fix.network.1', 'errors.fix.network.2'], retry: true, open: { page: 'network', tab: 'doctor' } },
  timeout: { steps: ['errors.fix.timeout.1', 'errors.fix.restartPc'], retry: true },
  // ---- known by their code (friendly.ts); the steps are the ones written there
  micSystems: { steps: ['errors.rule.micSystems.todo'], open: { page: 'audio', tab: 'microphone' } },
  processList: { steps: ['errors.rule.processList.todo'], retry: true },
  protected: { steps: ['errors.rule.protected.todo'] },
  signature: { steps: ['errors.rule.signature.todo'], open: { page: 'doctor' } },
  /** Windows did not do or answer something. */
  windows: { steps: ['errors.fix.tryAgain', 'errors.fix.restartPc', 'errors.fix.report'], retry: true, open: REPORT },
  /** A text around another error ("Overlay: {error}"): the inner error decides; this shows when that one is unknown. */
  wrap: { steps: ['errors.fix.tryAgain', 'errors.fix.restartVizor', 'errors.fix.report'], retry: true, open: REPORT },
  /** The sentence itself says what to do or why nothing is needed (a wrong value, "start the game first", safe mode). */
  own: { steps: [] }
} as const satisfies Record<string, ErrorFix>

export type FixId = keyof typeof FIXES

/** How much a fix says: general steps, then a sentence that says it all, then steps for exactly this error. */
export function fixRank(id: FixId): number {
  return id === 'wrap' ? 0 : id === 'windows' ? 1 : id === 'own' ? 2 : 3
}

export function fixOf(id: FixId): ErrorFix {
  return FIXES[id]
}

/** Where a feature's own card is, by the area of the error's key (areaOf); only the areas a fix with open: 'own' uses. */
export const AREA_PLACES: Readonly<Record<string, FixPlace>> = {
  appout: { page: 'audio', tab: 'devices', anchor: 'audio.appout' },
  assist: { page: 'dashboard' },
  audio: { page: 'audio' },
  'audio.vfx': { page: 'audio', tab: 'voicefx' },
  autobackup: { page: 'settings', tab: 'data', anchor: 'settings.autobackup' },
  cpulimit: { page: 'boost', anchor: 'cpulimit.card' },
  cs2clips: { page: 'settings', tab: 'connections', anchor: 'cs2clips.card' },
  dashboard: { page: 'dashboard' },
  devwatch: { page: 'doctor', tab: 'audio', anchor: 'devwatch.doctor' },
  dlpause: { page: 'network', tab: 'ping', anchor: 'dlpause.card' },
  doctor: { page: 'doctor', tab: 'history' },
  drift: { page: 'doctor', anchor: 'drift.card' },
  driver: { page: 'doctor', tab: 'stutter', anchor: 'driver.card' },
  footeq: { page: 'audio', tab: 'eq', anchor: 'audio.footeq' },
  hpeq: { page: 'audio', tab: 'eq', anchor: 'audio.hpeq' },
  limiter: { page: 'audio', tab: 'limiter', anchor: 'limiter.card' },
  main: { page: 'doctor' },
  msimode: { page: 'doctor', tab: 'stutter', anchor: 'msimode.card', level: 'advanced' },
  obs: OBS,
  optimize: { page: 'dashboard' },
  profiles: { page: 'games' },
  ptt: { page: 'audio', tab: 'microphone', anchor: 'ptt.card' },
  quickpanel: { page: 'overlay' },
  saferun: { page: 'tools', tab: 'saferun' },
  sboverlay: { page: 'audio', tab: 'soundboard' },
  sounds: { page: 'audio', tab: 'soundboard' }
}

/** The area of a key: its first word, or its first two when they have a place of their own. */
export function areaOf(key: string): string {
  const [first = key, second] = key.split('.')
  const both = `${first}.${second}`
  return both in AREA_PLACES ? both : first
}

/** Every error text by the fix it gets. */
export const ERROR_KEYS = {
  access: [
    'library.detect.steamDirUnlisted', 'sounds.err.folderUnreadable', 'sounds.skip.folderUnreadable', 'space.cannotOpen', 'tools.cat.unreadable',
    'vexlink.err.write'
  ],
  backupBad: [
    'backup.err.entry', 'backup.err.fileHash', 'backup.err.fileRefused', 'backup.err.hash', 'backup.err.header', 'backup.err.noMachineUpgrade',
    'backup.err.notBackup', 'backup.err.notBackupFile', 'backup.err.notJson', 'backup.err.nothingInLegacy', 'backup.err.soundHash',
    'backup.err.tooBig', 'backup.err.twice', 'backup.err.wrongArea', 'backup.why.zeroFilled', 'doctor.backupMain.empty',
    'doctor.backupMain.entryDamaged', 'doctor.backupMain.fileHash', 'doctor.backupMain.fileInvalid', 'doctor.backupMain.hash',
    'doctor.backupMain.header', 'doctor.backupMain.noManifest', 'doctor.backupMain.noVersion', 'doctor.backupMain.notBackup',
    'doctor.backupMain.notJson', 'doctor.backupMain.stagedChanged', 'doctor.backupMain.stagedForeign', 'doctor.backupMain.stagedInvalid',
    'doctor.backupMain.twice', 'saves.err.badCopy', 'saves.err.restoreOutside'
  ],
  boostRestore: [
    'main.ctrl.boost.alreadyActive', 'tune.svc.alreadyOn', 'tune.svc.alreadyOnUnknown'
  ],
  bypassAgain: [
    'bypass.gate.dataRefused', 'bypass.manager.helperStopped', 'bypass.manager.unexpected', 'bypass.manager.unexpectedCode'
  ],
  bypassArgs: [
    'bypass.args.badFileName', 'bypass.args.badFlag', 'bypass.args.badValue', 'bypass.args.batchVar', 'bypass.args.noCommand', 'bypass.args.none',
    'bypass.args.notAllowed', 'bypass.args.notOption', 'bypass.args.outside', 'bypass.args.quotes', 'bypass.args.tooMany'
  ],
  bypassOutside: [
    'bypass.manager.externalRefused', 'bypass.manager.stopExternal', 'dashboard.quick.externalReason'
  ],
  bypassProfile: [
    'bypass.autostartMain.noProfile', 'bypass.autostartMain.noProfileInTask', 'bypass.manager.noProfile', 'bypass.service.chooseProfile',
    'bypass.service.noProfile', 'dashboard.quick.noProfile', 'dashboard.quick.noSuchProfile', 'dashboard.scenesMain.profileGone',
    'library.selection.bypassMissing', 'main.store.bypassProfileMissing'
  ],
  bypassStop: [
    'bypass.service.stopFirst', 'main.helper.stopBypass'
  ],
  changerStart: [
    'audio.vfx.error.startFirst'
  ],
  changerStop: [
    'audio.vfx.error.changerRunning', 'audio.vfx.error.changerUsesCable'
  ],
  closeApp: [
    'boost.error.stillRunning', 'dashboard.quick.micboost', 'mic.error.conflict', 'mic.error.conflictNoPath'
  ],
  code: [
    'crosshair.code.badChars', 'crosshair.code.checksum', 'crosshair.code.empty', 'crosshair.code.missingChar', 'crosshair.code.notVizor',
    'crosshair.code.otherKind', 'crosshair.code.outOfRange', 'crosshair.code.tooShort', 'crosshair.code.wrongLength', 'crosshair.notAccepted',
    'crosshair.val.err.empty', 'crosshair.val.err.noFields', 'crosshair.val.err.notCode', 'crosshair.val.err.vizor', 'games.share.err.chars',
    'games.share.err.empty', 'games.share.err.invalid', 'games.share.err.notCode', 'games.share.err.private', 'games.share.err.tooLong',
    'games.share.err.unpack', 'runcard.err.codeChars', 'runcard.err.codeCount', 'runcard.err.codeCrc', 'runcard.err.codeEmpty',
    'runcard.err.codeShort', 'runcard.err.codeTooLong', 'runcard.err.codeUnpack', 'runcard.err.notCode', 'runcard.err.otherCode'
  ],
  cpuFile: [
    'corepark.err.broken'
  ],
  crosshair: [
    'crosshair.err.noDisplay', 'crosshair.err.notConnected', 'crosshair.settings.chosenGone', 'crosshair.settings.noDisplayTitle'
  ],
  device: [
    'appout.err.deviceMissing', 'appout.err.notConnected', 'appout.err.notConnectedNamed', 'audio.mate.error.noOutput', 'battery.hid.closed',
    'battery.hid.featureRefused', 'battery.hid.featureTooLong', 'battery.hid.noEvent', 'battery.hid.noFeature', 'battery.hid.noFeatureReport',
    'battery.hid.noInputReport', 'battery.hid.noList', 'battery.hid.noOutputReport', 'battery.hid.openRefused', 'battery.hid.outputTooLong',
    'battery.hid.readFailed', 'battery.hid.sendFailed', 'battery.hid.timeout', 'battery.problemAsk', 'profiles.out.err.missing',
    'profiles.out.err.notConnected', 'ptt.err.notConnected', 'quickpanel.pad.err.read'
  ],
  disk: [
    'deps.error.disk'
  ],
  display: [
    'assist.display.couldNotPutBack', 'assist.display.didNotReturn', 'assist.display.didNotSwitch', 'assist.display.modesUnreadable',
    'assist.display.notBack', 'assist.display.notPossible', 'dashboard.scenesMain.refreshUnreadable', 'profiles.err.resUnreadable',
    'screen.res.failed', 'screen.res.notListedNoNvidia', 'screen.res.unreadable'
  ],
  engine: [
    'assist.voice.rec.failed', 'assist.voice.rec.notCreated', 'assist.voice.rec.notStarted', 'assist.voice.rec.notStartedDetail',
    'assist.voice.rec.timeout', 'audio.mate.error.didNotStart', 'audio.vfx.error.dfnUnavailable', 'audio.vfx.error.didNotStart',
    'audio.vfx.error.didNotStop', 'audio.vfx.error.gaveUp', 'audio.vfx.error.noAnswer', 'audio.vfx.error.noiseUnavailable',
    'audio.vfx.error.notRunning', 'audio.vfx.error.stopped', 'audio.vfx.error.voices', 'corepark.err.writeAndBack', 'limiter.err.badAnswer',
    'limiter.err.master', 'limiter.err.noAnswer', 'limiter.err.readerStopped', 'limiter.err.recover', 'limiter.err.restore', 'ptt.err.badAnswer',
    'ptt.err.helperEnded', 'ptt.err.noAnswer', 'ptt.err.restore', 'ptt.err.startTimeout', 'ptt.err.switch', 'screen.engine.couldNotStart',
    'screen.engine.didNotStop', 'screen.engine.noAnswer', 'screen.engine.notRunning', 'screen.engine.shutdownFailed', 'screen.engine.stopped',
    'sounds.err.engineTimeout', 'sounds.err.playerNotRunning', 'sounds.err.playerPageLoad', 'sounds.err.playerStartTimeout',
    'sounds.master.playerStopped'
  ],
  eqapo: [
    'footeq.err.noConfig', 'footeq.err.notConnected', 'footeq.err.notInstalled', 'footeq.err.read', 'footeq.err.regRead', 'footeq.err.write',
    'hpeq.err.lineGone'
  ],
  file: [
    'crosshair.file.invalid', 'crosshair.file.notJson', 'crosshair.file.notVizor', 'main.err.crosshairTooBig', 'mic.importError.invalid',
    'mic.importError.invalidDefault', 'mic.importError.missing', 'mic.importError.notJson', 'mic.importError.notObject', 'mic.importError.tooLarge',
    'mic.importError.unreadable', 'runcard.err.extraField', 'runcard.err.fileTooBig', 'runcard.err.hash', 'runcard.err.invalid',
    'runcard.err.invalidShape', 'runcard.err.noVersion', 'runcard.err.notCard', 'runcard.err.notJson', 'runcard.err.sensitive',
    'runcard.err.tooLargeFile'
  ],
  fileLocked: [
    'audio.mixer.file.unreadable', 'main.file.unreadable', 'sounds.store.unreadable'
  ],
  folder: [
    'autobackup.err.folderMissing', 'autobackup.err.notFolder', 'autobackup.err.notWritable', 'autobackup.ui.listError'
  ],
  gameStart: [
    'launch.err.startFailed'
  ],
  helper: [
    'bypass.autostartMain.changedPin', 'bypass.autostartMain.outdatedPin', 'bypass.gate.copyChanged', 'bypass.gate.outdatedPin',
    'datamove.helper.noDir', 'datamove.helper.oldDir', 'main.ctrl.fps.testNoHelper', 'main.helper.notSetUp', 'main.helper.timeoutLowPriority',
    'overlay.hint.elevated', 'tools.svc.needsHelper'
  ],
  helperAgain: [
    'main.helper.autostartNotRenewed', 'main.helper.elevatedFailed', 'main.helper.elevatedFailedDetail', 'main.helper.notElevated',
    'main.helper.taskMissing'
  ],
  helperBack: [
    'main.ctrl.fps.testNotConnected', 'main.helper.closed', 'main.helper.closedNow', 'main.helper.noAnswer', 'main.helper.noPipe',
    'main.helper.timeout', 'main.helper.timeoutEnded', 'main.helper.timeoutStarting', 'overlay.reason.helperError.long'
  ],
  hotkey: [
    'assist.voice.keyTaken', 'assist.voice.keyUsedBy', 'audio.vfx.error.keyTaken', 'dashboard.quick.usedBy', 'dashboard.quick.usedByQuick',
    'hotkeys.edit.partial', 'main.hotkeys.usedBy', 'obs.err.keyTaken', 'pivottools.eye.keyTaken', 'pivottools.eye.keyUsedBy',
    'quickpanel.err.keyUsedBy', 'quickpanel.err.taken', 'sboverlay.err.cannotWatch', 'sboverlay.err.digitHotkey', 'sboverlay.err.keyUsedBy',
    'sboverlay.err.taken', 'screen.filter.hotkeyTaken', 'screen.filter.hotkeyUsedBy', 'settings.hotkeys.conflict', 'sounds.err.hotkeyNext',
    'sounds.err.hotkeyRandom', 'sounds.err.hotkeySound', 'sounds.err.hotkeyStopAll', 'sounds.hk.reserved.altF4', 'sounds.hk.reserved.editing',
    'sounds.hk.reserved.system', 'sounds.hk.reserved.winKey', 'sounds.hk.usedBy'
  ],
  mic: [
    'dashboard.scenesMain.micUnreadable', 'mic.error.didNotStart', 'mic.error.didNotStop', 'mic.error.gaveUp', 'mic.error.noAnswer',
    'mic.error.stopped', 'mic.error.terminated', 'mic.notice.failedDefault', 'micdoc.open.both', 'micdoc.open.input', 'micdoc.open.output',
    'micdoc.ui.couldNotLoad'
  ],
  micEngineFile: [
    'mic.error.engineFileMissing'
  ],
  micPick: [
    'audio.vfx.error.noAudio', 'audio.vfx.error.pickDevices', 'mic.error.inputMissing', 'mic.error.inputNone', 'mic.error.outputMissing',
    'micdoc.error.noMic', 'ptt.problem.chosenMissing', 'ptt.problem.noDefault'
  ],
  micStart: [
    'audio.test.tooFew', 'mic.error.notRunning', 'mic.error.startFirst'
  ],
  micStop: [
    'audio.vfx.error.micRunning'
  ],
  moveFile: [
    'main.file.refused', 'network.ws.scan.broken'
  ],
  network: [
    'deps.error.extract', 'deps.error.hash', 'deps.error.http', 'deps.error.network', 'deps.error.offline', 'deps.error.proxy', 'deps.error.size',
    'driver.err.format', 'driver.err.http', 'driver.err.offline', 'hpeq.err.badIndex', 'hpeq.err.http', 'hpeq.err.reach', 'hpeq.err.timeout',
    'hpeq.err.tooBig', 'netfix.fix.noAdapters', 'netfix.fix.noDns', 'network.probe.tcpFailed', 'network.probe.unresolved', 'network.svc.gatewayPing',
    'network.svc.gatewayRead', 'network.svc.internet', 'network.svc.noDns', 'saves.err.download', 'saves.err.listFailed',
    'updates.error.kind.offline'
  ],
  nvidia: [
    'nvprofile.err.cannotUndo', 'nvprofile.err.gpuUnknown', 'nvprofile.err.readBack', 'nvprofile.err.undoFailed', 'screen.nv.missingFunction',
    'screen.nv.noDisplay', 'screen.nv.saveFailed', 'screen.nv.timing', 'screen.nv.tryFailed', 'screen.nv.unavailable', 'screen.res.customRefused',
    'screen.res.stillMissing'
  ],
  obs: [
    'obs.err.applyAndBack', 'obs.err.closed', 'obs.err.not-running', 'obs.err.notReady', 'obs.err.other', 'obs.err.refused', 'obs.err.request',
    'obs.err.timeout', 'obs.err.ws-off'
  ],
  obsPassword: [
    'obs.err.auth-failed', 'obs.err.auth-needed', 'obs.err.secret'
  ],
  oldApp: [
    'oldapp.card.failed', 'oldapp.refuse.badCommand', 'oldapp.refuse.deletesData', 'oldapp.refuse.noCommand', 'oldapp.refuse.notOurs',
    'oldapp.refuse.otherFolder', 'oldapp.refuse.unknownFlags', 'oldapp.refuse.version'
  ],
  ollama: [
    'assist.nl.svc.modelFailed', 'assist.nl.svc.noHelperShort', 'assist.nl.svc.noOllamaChoose', 'insights.coach.err.noOllamaChoose',
    'insights.coach.err.unreachable', 'insights.coach.status.noOllama'
  ],
  ollamaModel: [
    'assist.nl.ai.action', 'assist.nl.ai.fields', 'assist.nl.ai.format', 'assist.nl.ai.game', 'assist.nl.ai.hz', 'assist.nl.ai.json',
    'assist.nl.ai.startup', 'assist.nl.ollama.empty', 'assist.nl.ollama.refused', 'assist.nl.ollama.status', 'assist.nl.svc.noSuchModel',
    'insights.coach.err.empty', 'insights.coach.err.noSuchModel', 'insights.coach.err.notAnswer', 'insights.coach.err.ollamaStatus',
    'insights.coach.err.refused', 'insights.coach.err.timeout', 'insights.coach.err.tooLong', 'insights.coach.err.unreadable',
    'insights.coach.status.missing', 'space.err.badFormat', 'space.err.stepLimit', 'space.err.timeout'
  ],
  openApp: [
    'boost.error.noPath', 'boost.error.relaunch'
  ],
  reinstall: [
    'assist.nl.act.micMissing', 'audio.vfx.error.engineNotFound', 'dashboard.quick.notOnPc', 'dashboard.scenesMain.micMissing',
    'games.acTable.badDriverPattern', 'games.acTable.badProductPattern', 'games.acTable.invalid', 'games.acTable.unreadable',
    'mic.error.engineNotFound', 'quickpanel.reason.noMic', 'screen.engine.notFound'
  ],
  resetMixer: [
    'audio.mixer.file.notJson', 'audio.mixer.file.notUsable'
  ],
  resetNl: [
    'assist.nl.svc.loadErrorRun', 'assist.nl.svc.loadErrorUndo'
  ],
  resetScreenGuard: [
    'pivottools.res.fileBroken'
  ],
  sandbox: [
    'saferun.err.couldNotStart', 'saferun.err.didNotStart', 'saferun.err.notAvailable', 'saferun.feature.notEnabled'
  ],
  saveList: [
    'saves.err.cache', 'saves.err.emptyList', 'saves.err.noList'
  ],
  soundAdd: [
    'sounds.err.categoryEmpty', 'sounds.err.noSounds'
  ],
  soundFile: [
    'sounds.err.fileMissing', 'sounds.err.notFile'
  ],
  soundOut: [
    'sounds.dev.cableNotConnected', 'sounds.dev.defaultIsCable', 'sounds.dev.noCable', 'sounds.dev.phonesIsCable', 'sounds.dev.phonesNotConnected',
    'sounds.dev.sameDevice', 'sounds.err.micOnlyOff', 'sounds.err.phonesOnlyOff', 'sounds.master.listFailed'
  ],
  soundpad: [
    'sounds.sp.answered', 'sounds.sp.answeredText', 'sounds.sp.bridgeFailed', 'sounds.sp.err.closed', 'sounds.sp.err.connection',
    'sounds.sp.err.noRc', 'sounds.sp.err.notDetected', 'sounds.sp.err.notFound', 'sounds.sp.err.openTimeout', 'sounds.sp.err.startFailed',
    'sounds.sp.err.timeout', 'sounds.sp.err.unexpected', 'sounds.sp.msg.accessDenied', 'sounds.sp.msg.busy', 'sounds.sp.msg.notRunning',
    'sounds.sp.msg.pipeMissingMaybe', 'sounds.sp.msg.pipeMissingRunning', 'sounds.sp.msg.timeout'
  ],
  speakStop: [
    'audio.vfx.error.ttsPlaying'
  ],
  stale: [
    'assist.nl.svc.notInPlan', 'assist.nl.svc.planGone', 'assist.nl.svc.planOld', 'assist.nl.svc.runGone', 'assist.startup.changeGone',
    'assist.startup.gone', 'autobackup.err.gone', 'backup.err.previewStale', 'crosshair.err.gone', 'cs2clips.err.noClip', 'dashboard.scenesMain.gone',
    'dashboard.scenesMain.stepGone', 'devwatch.err.fixGone', 'devwatch.err.planGone', 'doctor.restoreMain.gone', 'doctor.service.reportGone',
    'games.fc.gameGone', 'hotkeys.err.unknown', 'launch.err.noGame', 'library.service.noPreset', 'library.service.notInUnmatched',
    'main.ctrl.boost.gameMissing', 'main.ctrl.dns.noAdapter', 'main.err.gameGone', 'main.err.lagGone', 'main.err.sessionGone',
    'main.store.crosshairMissing', 'main.store.defaultCrosshairMissing', 'main.store.gameCrosshairMissing', 'main.store.gameMissing',
    'msimode.err.changeGone', 'msimode.err.changedSince', 'msimode.err.notListed', 'msimode.err.planGone', 'network.svc.noGame',
    'network.svc.noTarget', 'nevertouch.noEntry', 'nvprofile.err.noEntry', 'nvprofile.err.noGame', 'optimize.err.gameGone', 'optimize.err.planOld',
    'optimize.err.startupGone', 'optimize.err.unknownItem', 'profiles.err.stepGone', 'quickpanel.err.notOnPanel', 'runcard.err.sessionGone',
    'saferun.err.notInList', 'saves.err.noCopy', 'saves.err.noGame', 'sboverlay.err.notOnOverlay', 'screen.profiles.missing',
    'sessions.diary.notInHistory', 'sounds.err.categoryMissing', 'sounds.err.orderCategories', 'sounds.err.orderSounds', 'sounds.err.soundMissing',
    'sounds.player.notInMemory', 'space.err.noQuestion', 'space.notInIndex', 'space.notInScan', 'space.notInsideScan', 'tools.svc.listChanged',
    'tools.svc.outOfDate', 'tune.quick.err.noOffer', 'tune.svc.stepGone', 'ui.search.unknownTab'
  ],
  speechPack: [
    'assist.voice.rec.language', 'assist.voice.rec.none'
  ],
  startFresh: [
    'appout.err.store', 'audio.page.soundsFileErrorBody', 'audio.vfx.loadErrorBody', 'autobackup.ui.loadError', 'cpulimit.broken.title',
    'cpulimit.err.broken', 'cs2clips.err.broken', 'dashboard.scenesMain.broken', 'devwatch.card.loadError', 'dlpause.broken.title',
    'dlpause.err.broken', 'doctor.history.brokenText', 'drift.err.broken', 'drift.ui.loadError', 'footeq.err.broken', 'hpeq.err.broken',
    'limiter.broken.title', 'msimode.card.loadError', 'msimode.err.broken', 'obs.err.broken', 'optimize.broken', 'profiles.err.broken',
    'ptt.broken.title', 'quickpanel.card.loadError', 'quickpanel.pad.loadError', 'saferun.err.loadError', 'sboverlay.card.loadError',
    'sounds.store.badJson', 'sounds.store.refused', 'sounds.store.unusable'
  ],
  stillPaused: [
    'boost.error.resume'
  ],
  uacNo: [
    'deps.error.install-cancelled', 'main.helper.promptCancelled'
  ],
  undo: [
    'appout.err.couldNotPutBack', 'appout.err.recover', 'appout.err.recoverShort', 'assist.nl.act.boost2RestoreProblems',
    'assist.nl.act.boostRestoreProblems', 'audio.hub.presetRecoverFailed', 'audio.hub.shutdownProblems', 'audio.mixer.err.recover',
    'boost.error.restorePower', 'boost.error.restorePriority', 'boostui.err.restore', 'dashboard.quick.restoreProblems',
    'dashboard.scenesMain.recordMissing', 'dashboard.scenesMain.unknownPreset', 'devwatch.err.undoFailed', 'devwatch.err.undoVerifyFailed',
    'dlpause.err.restore', 'dlpause.err.verifyBack', 'launch.err.undoNotAll', 'main.ctrl.dns.restoreFailed', 'main.scene.rollbackFailed',
    'main.voice.restoreProblems', 'msimode.err.undo', 'msimode.err.verifyBack', 'pivottools.res.revertFailed', 'profiles.ctrl.exit',
    'profiles.ctrl.quit', 'profiles.err.restoreStep', 'quickpanel.err.restore', 'schedab.ab.putBackFailed', 'schedab.err.restore',
    'sessions.notPutBack', 'tune.exec.undoHalfFailed', 'tune.svc.stepNotPutBack'
  ],
  undoByHand: [
    'doctor.restoreMain.noAdapter', 'doctor.restoreMain.noChange', 'doctor.restoreMain.noStep'
  ],
  updateManual: [
    'main.helper.unsafeFolder', 'updates.error.installNotStarted', 'updates.error.kind.install'
  ],
  updateRefused: [
    'updates.error.kind.checksum', 'updates.error.kind.signature'
  ],
  updateVizor: [
    'audio.mate.error.oldEngine', 'audio.mixer.file.newer', 'audio.mixer.file.noUpgrade', 'audio.vfx.error.dfnOldEngine',
    'audio.vfx.error.noiseOldEngine', 'audio.vfx.error.oldEngine', 'audio.vfx.error.protocol', 'backup.err.dataVersion', 'backup.err.fileNewer',
    'backup.err.newerApp', 'crosshair.code.newer', 'crosshair.code.unknownStyle', 'doctor.backupMain.fileNewer', 'doctor.backupMain.newer',
    'doctor.files.noUpgrade', 'main.file.newer', 'main.file.noUpgrade', 'mic.error.protocol', 'runcard.err.codeNewer', 'runcard.err.newer',
    'runcard.err.unknownVersion', 'screen.engine.protocol', 'sounds.store.newer', 'sounds.store.noUpgrade', 'updates.error.notReady'
  ],
  wait: [
    'assist.nl.svc.busy', 'audio.vfx.error.restartingNow', 'audio.vfx.error.shuttingDown', 'corepark.err.notReady', 'dashboard.quick.bypassStarting',
    'dashboard.quick.bypassStopping', 'dashboard.quick.notNow', 'dashboard.scenesMain.busy', 'deps.error.busy', 'devwatch.err.busy',
    'doctor.restoreMain.busy', 'dpcdoc.err.busy', 'footeq.err.notReady', 'insights.coach.err.busy', 'launch.err.busy', 'launch.err.stillPreparing',
    'launch.err.undoRunning', 'mic.error.restartingNow', 'mic.error.shuttingDown', 'micdoc.restart.busy', 'network.route.busyError',
    'oldapp.error.busy', 'optimize.err.busy', 'profiles.err.notReady', 'quickpanel.reason.vfxBusy', 'saferun.err.alreadyGoing',
    'saferun.err.stillGoing', 'saves.err.changedDuringCopy', 'space.err.busy', 'tools.clean.alreadyRunning', 'tune.svc.busy'
  ],
  windows: [
    'adshide.err.read', 'appout.err.badAnswer', 'appout.err.noAnswer', 'appout.err.notKept', 'appout.err.run', 'appout.loadError',
    'audio.mixer.err.badAnswer', 'audio.mixer.err.noAnswer', 'audio.mixer.err.notConfirmed', 'audio.mixer.err.notList', 'audio.mixer.err.run',
    'audio.mixer.err.unavailable', 'blackbox.main.openFailed', 'boost.setup.badShape', 'boost.setup.garbled', 'boost.setup.noAnswer',
    'boost.setup.noScriptAnswer', 'boost.setup.unreadable', 'bypass.autostartMain.notCreated', 'bypass.autostartMain.notRemoved',
    'bypass.autostartMain.unreadable', 'corepark.err.battery', 'corepark.err.read', 'cpulimit.err.guard', 'cpulimit.err.lift', 'crosshair.noFreeId',
    'devwatch.err.verifyFailed', 'dlpause.err.verify', 'doctor.backupMain.copyMismatch', 'doctor.checks.gameModeParse', 'doctor.driverswap.err.log',
    'doctor.driverswap.err.read', 'doctor.healthMain.driveUnreadable', 'doctor.healthMain.eventsShape', 'doctor.healthMain.garbled',
    'doctor.healthMain.noAnswer', 'doctor.healthMain.noAnswerEmpty', 'doctor.healthMain.notList', 'doctor.healthMain.powerShape',
    'doctor.restoreMain.unreadable', 'doctor.service.noHistory', 'drift.err.os', 'drift.err.verify', 'footeq.device.listFailed',
    'footeq.device.noDefault', 'footeq.device.regFailed', 'games.stay.err.front', 'games.stay.err.hook', 'games.stay.err.hookEnded',
    'games.stay.err.recover', 'games.stay.err.step', 'gamma.applyFailed', 'limiter.err.tick', 'main.crashed.gammaFailed', 'main.ctrl.processWatcher',
    'main.ctrl.recover.gammaFailed', 'main.data.backupMismatch', 'main.err.doctorLast', 'main.err.foreground', 'main.err.gpuUnknown',
    'main.err.gpuUnreadable', 'main.err.noSystemDrive', 'main.err.openFailed', 'main.err.powercfgUnreadable', 'main.err.target.foreground',
    'main.err.target.tree', 'main.err.target.windows', 'main.helper.taskStillThere', 'mousecheck.accel.verify', 'msimode.err.verify',
    'network.ws.neighborsFailed', 'network.ws.netshFailed', 'network.ws.powerFailed', 'network.ws.readerFailed', 'network.ws.scan.code',
    'network.ws.scan.ignored', 'network.ws.scan.notBack', 'network.ws.scan.stillOff', 'obs.err.noEncryption', 'oldapp.error.registry',
    'oldapp.error.task', 'overlay.counter.coreUnresolved', 'overlay.counter.cpuUnresolved', 'overlay.counter.diskUnresolved',
    'overlay.counter.freqUnresolved', 'overlay.counter.gpuUnresolved', 'overlay.counter.notStarted', 'overlay.counter.stopped',
    'overlay.counter.stoppedErr', 'pivotlook.snow.noCanvas', 'profiles.out.err.badAnswer', 'profiles.out.err.notConfirmed', 'profiles.out.err.run',
    'profiles.vol.err.unavailable', 'ptt.problem.listFailed', 'quickpanel.err.foreground', 'quickpanel.err.show', 'saferun.done.unreadable',
    'saferun.err.badId', 'saferun.err.resultsUnreadable', 'saferun.feature.editionError', 'saferun.feature.noEditionId', 'sboverlay.err.foreground',
    'sboverlay.err.keyState', 'sboverlay.err.show', 'schedab.err.verify', 'screen.color.initFailed', 'screen.color.loadFailed',
    'screen.color.resetFailed', 'screen.color.setFailed', 'screen.color.unavailable', 'screen.eye.couldNotStart', 'screen.filter.fitFailed',
    'screen.filter.note.fullFailed', 'screen.vision.couldNotStart', 'sessions.clips.err.failed', 'sessions.clips.err.read', 'sessions.clips.err.save',
    'sessions.leak.err.counter', 'sessions.leak.err.ram', 'sessions.paddrop.err.read', 'sessions.vram.err.counter', 'sessions.vram.err.size',
    'space.indexIncomplete', 'startopts.loginItem.failed', 'tools.launcher.couldNotStart', 'tools.svc.noEnv', 'tools.win32.failed',
    'tools.win32.hresult'
  ],
  wrap: [
    'appout.err.couldNotSet', 'appout.err.gameFailed', 'appout.err.gameSome', 'appout.err.read', 'assist.nl.svc.readFirst',
    'assist.startup.publishers', 'assist.voice.failed', 'assist.voice.stopped', 'assist.vp.loadError', 'audio.guide.checkError',
    'audio.hotkeys.quickError', 'audio.hub.appVolumesProblem', 'audio.hub.presetProblem', 'audio.mate.error.autostart', 'audio.mate.error.stopped',
    'audio.mixer.err.couldNotChange', 'audio.mixer.err.notChanged', 'audio.mixer.err.ruleFailed', 'audio.mixer.err.someFailed',
    'audio.mixer.err.storeProblem', 'audio.mixer.file.broken', 'audio.mixer.file.format', 'audio.mixer.file.noVersion', 'audio.mixer.loadError',
    'audio.mixer.paused', 'audio.page.loadError', 'audio.page.soundsLoadError', 'audio.vfx.error.couldNotRestart', 'audio.vfx.error.couldNotStart',
    'audio.vfx.error.preview', 'audio.vfx.error.quit', 'audio.vfx.error.spoken', 'autobackup.ui.failedText', 'backup.ui.invError',
    'battery.loadFailed', 'blackbox.main.lagMachine', 'blackbox.main.lagPrograms', 'blackbox.tl.readError', 'boost.error.close',
    'boost.error.journal', 'boost.error.paths', 'boost.error.powerPlan', 'boost.error.priority', 'boost.error.suspend', 'boostui.err.partly',
    'boostui.err.title', 'bypass.others.partFailed', 'cpulimit.fail.helperError', 'crosshair.err.background', 'crosshair.err.couldNotShow',
    'cs2clips.err.find', 'cs2clips.err.noteFailed', 'cs2clips.err.saveFailed', 'dashboard.quickHotkeys.loadFailed', 'dashboard.quickStrip.loadFailed',
    'dashwarn.auto.readFailed', 'devwatch.card.couldNotLoad', 'devwatch.result.partial', 'dlpause.err.apply', 'doctor.files.badVersion',
    'doctor.files.notJson', 'doctor.files.notObject', 'doctor.files.wrongShape', 'doctor.health.couldNotRead', 'doctor.healthMain.notSaved',
    'doctor.history.couldNotRead', 'doctor.history.readFailed', 'dpcdoc.err.quit', 'dpcdoc.err.read', 'dpcdoc.err.start', 'drift.err.journal',
    'drift.ui.resultSome', 'driver.detectFailed', 'games.forecast.failed', 'games.gate.bypassStopFailed', 'games.run.failed', 'hotkeys.loadFailed',
    'insights.temp.loadError', 'launch.err.prepareFailed', 'library.detect.epicFileUnreadable', 'library.detect.steamFileUnreadable',
    'library.detect.steamListUnreadable', 'library.detectFailed', 'library.presetsLoadFailed', 'main.ctrl.dns.adapterFailed',
    'main.ctrl.problem.advanced', 'main.ctrl.problem.boost', 'main.ctrl.problem.bypass', 'main.ctrl.problem.crosshair', 'main.ctrl.problem.display',
    'main.ctrl.problem.gamma', 'main.ctrl.problem.mic', 'main.ctrl.problem.scene', 'main.ctrl.problem.shutdown', 'main.data.notJson',
    'main.err.crosshair', 'main.err.gamma', 'main.err.overlay', 'main.err.overlaySensors', 'main.err.restoreBoost', 'main.err.sessionHistory',
    'main.err.soundHotkeys', 'main.err.startBypass', 'main.err.stopBypass', 'main.err.stopSounds', 'main.err.tempTrend', 'main.err.voice',
    'main.file.noVersion', 'main.file.notJson', 'main.file.notUsable', 'main.helper.timeoutNoState', 'main.quit.micEngine', 'main.quit.micSettings',
    'main.quit.shutdown', 'mic.error.background', 'mic.error.couldNotRestart', 'mic.error.couldNotStart', 'mousecheck.ui.padsError',
    'msimode.card.couldNotLoad', 'msimode.card.readError', 'msimode.err.apply', 'msimode.err.regFile', 'network.ispr.loadFailed',
    'obs.err.clipFailed', 'oldapp.error.unexpected', 'optimize.problem.read', 'overlay.reason.refused.long', 'ptt.err.cue', 'ptt.err.input',
    'quickpanel.err.action', 'quickpanel.msg.failed', 'quickpanel.pad.err.panel', 'recap.err.report', 'runcard.cmp.readError', 'runcard.err.make',
    'saferun.page.readError', 'saves.err.backupFailed', 'sboverlay.err.play', 'schedab.ab.err.tick', 'sessions.diary.loadError', 'sessions.loadError',
    'sounds.err.duckAdapter', 'sounds.err.player', 'sounds.store.noMatch', 'sounds.store.noVersion', 'tune.card.readError', 'tune.exec.journalFailed',
    'tune.exec.readFirstFailed', 'tune.exec.withError', 'tune.note.couldNotApply', 'tune.quick.end.failed', 'tune.quick.err.tick',
    'tune.svc.noneApplied', 'tune.svc.tune.notRunning', 'tune.ui.readError', 'ui.wizard.loadFailed', 'uninstall.readFailed',
    'updates.error.kind.other', 'vexlink.errorTitle'
  ],
  zapretAgain: [
    'bypass.bundle.changed', 'bypass.bundle.damaged', 'bypass.bundle.gone', 'bypass.bundle.notConfirmed', 'bypass.bundle.swapFailed',
    'bypass.files.verifyBad', 'bypass.gate.changed', 'bypass.plan.cannot', 'main.helper.winwsChanged'
  ],
  zapretGet: [
    'bypass.autostartMain.noPin', 'bypass.bundle.missing', 'bypass.bundle.noWinws', 'bypass.gate.blocked', 'bypass.gate.missing', 'bypass.gate.noPin',
    'bypass.service.importFirst', 'bypass.service.nothingImported', 'main.helper.winwsMissing'
  ],
  own: [
    'appout.err.noRef', 'appout.err.notRunning', 'appout.err.notRunningNamed', 'appout.err.protected', 'appout.err.tooOld',
    'appout.err.unsupportedBuild', 'appout.err.windowsOnly', 'assist.display.noLonger', 'assist.display.notOffered', 'assist.nl.notAccepted',
    'assist.nl.nothingPlanned', 'assist.nl.ollama.loopback', 'assist.nl.svc.noneTicked', 'assist.startup.alreadyUndone', 'assist.startup.badName',
    'assist.startup.folderUnknown', 'assist.startup.hklm', 'assist.voice.safeModeOff', 'audio.mate.error.cableMissing', 'audio.mate.error.noCable',
    'audio.mate.error.noDevices', 'audio.mate.error.outputMissing', 'audio.mate.error.safeModeLink', 'audio.mixer.err.neverChanged',
    'audio.mixer.err.notPlaying', 'audio.mixer.err.nothingToChange', 'audio.mixer.err.protectedEntry', 'audio.mixer.err.thatNeverChanged',
    'audio.mixer.err.tooMany', 'audio.mixer.err.volume01', 'audio.mixer.err.volumeRange', 'audio.mixer.err.windowsOnly',
    'audio.vfx.error.phrasesFull', 'audio.vfx.error.restarting', 'audio.vfx.error.voiceMissing', 'audio.vfx.tts.chooseVoice',
    'autobackup.err.notAbsolute', 'autobackup.err.notAuto', 'autobackup.err.safeDialog', 'autobackup.ui.keepRange', 'backup.err.allSame',
    'backup.err.noArea', 'backup.err.nothingToBackUp', 'backup.err.safeRestart', 'backup.err.soundsTooBig', 'blackbox.ev.notADay',
    'blackbox.main.noOpen', 'blackbox.main.safeFolder', 'boostui.err.nothingSetUp', 'boostui.err.nothingToChange', 'boostui.err.startGameFirst',
    'bypass.bundle.notFolder', 'bypass.bundle.notFullPath', 'bypass.host.badFile', 'bypass.host.changedOutside', 'bypass.host.noUndo',
    'bypass.host.notInFolder', 'bypass.host.tooLarge', 'bypass.manager.alreadyRunning', 'bypass.manager.alreadyStarting',
    'bypass.service.listsElsewhere', 'corepark.err.leftoverOn', 'corepark.err.missing', 'corepark.err.nothing', 'corepark.err.oddBefore',
    'corepark.err.range', 'corepark.err.stepOn', 'cpulimit.err.duplicate', 'cpulimit.err.gameJoined', 'cpulimit.err.guardLost',
    'cpulimit.refuse.game', 'cpulimit.refuse.never-touch', 'cpulimit.refuse.protected', 'cpulimit.refuse.starts-game', 'crosshair.code.invalid',
    'crosshair.err.goneHidden', 'crosshair.err.noDefault', 'crosshair.err.nothingToDraw', 'crosshair.err.windowLost', 'crosshair.file.rejected',
    'cs2clips.err.changed', 'cs2clips.err.listen', 'cs2clips.err.noCs2', 'cs2clips.err.noPath', 'cs2clips.err.notListening', 'cs2clips.err.notOurs',
    'cs2clips.err.nothingInstalled', 'cs2clips.err.safeOnly', 'dashboard.quick.safeMode', 'dashboard.scenesMain.cannotSave',
    'dashboard.scenesMain.duplicate', 'dashboard.scenesMain.noneOn', 'dashboard.scenesMain.notValid', 'dashboard.scenesMain.onApply',
    'dashboard.scenesMain.onChange', 'dashboard.scenesMain.onDelete', 'dashboard.scenesMain.planGone', 'dashboard.scenesMain.planSafe',
    'dashboard.scenesMain.refreshHeld', 'dashboard.scenesMain.refreshUnsupported', 'dashboard.scenesMain.tooMany',
    'dashboard.scenesMain.tooManyBindings', 'deps.error.cancelled', 'deps.error.file', 'deps.error.install-failed', 'deps.error.noInstaller',
    'deps.error.notDownload', 'deps.error.notReady', 'deps.error.quarantined', 'deps.error.still-missing', 'deps.safeMode',
    'deps.zapret.quarantineHelp', 'devwatch.err.alreadyUndone', 'devwatch.err.noSetting', 'devwatch.err.nothingToChange',
    'devwatch.err.unknownDevice', 'dlpause.err.changedSince', 'dlpause.err.safeMode', 'doctor.backupMain.allSame', 'doctor.backupMain.notDataFile',
    'doctor.backupMain.nothing', 'doctor.checkups.gone', 'doctor.restoreMain.noRef', 'doctor.restoreMain.noVolume',
    'doctor.restoreMain.ownerMissingRead', 'drift.err.dnsWords', 'drift.err.noApplier', 'drift.err.notRegistry', 'drift.err.notTracked',
    'drift.err.nvValue', 'drift.err.schedValue', 'driver.err.noProduct', 'driver.err.noRelease', 'errors.valueRejected', 'errors.valueRejectedField',
    'errors.valueRejectedProblem', 'footeq.err.safeMode', 'games.check.exeForm', 'games.check.exeLong', 'games.check.exeTaken',
    'games.check.listFull', 'games.check.nameLong', 'games.check.nameTaken', 'games.protected.startBlocked', 'games.protected.stopBlocked',
    'hotkeys.err.fixed', 'hotkeys.err.noClear', 'hpeq.err.badProfile', 'hpeq.err.cacheBroken', 'hpeq.err.noModel', 'hpeq.err.notFound',
    'hpeq.err.notOn', 'hpeq.err.unknownModel', 'insights.coach.err.loopback', 'insights.coach.err.off', 'launch.err.alreadyPrepared',
    'launch.err.alreadyRunning', 'launch.err.nothingPrepared', 'launch.err.nothingWaiting', 'library.detect.epicAmbiguous',
    'library.detect.folderAmbiguous', 'library.detect.steamAmbiguous', 'library.detect.steamBadFolderName', 'library.detect.steamListMissing',
    'library.selection.both', 'library.selection.itself', 'library.selection.nameLength', 'library.selection.notInClose',
    'library.selection.notInSuspend', 'library.selection.notPresetBypass', 'library.selection.notRunning', 'library.selection.notVerified',
    'library.selection.usedByOther', 'library.selection.wrongPreset', 'library.service.badSettingsUri', 'library.service.notFoundOrRunning',
    'library.service.notInAppFolder', 'library.service.unknownSource', 'limiter.err.windowsOnly', 'main.ctrl.boost.noAppsMatch',
    'main.ctrl.boost.nothingToDo', 'main.ctrl.dns.noSnapshot', 'main.ctrl.dns.restoreCustom', 'main.ctrl.fps.testCannotRun',
    'main.ctrl.fps.testNoGame', 'main.ctrl.fps.testRunning', 'main.ctrl.fps.testSafeMode', 'main.helper.safeMode', 'main.helper.standardAccount',
    'main.loginItem.safeMode', 'main.safe.battery', 'main.safe.fileDialogs', 'main.safe.helperRemoval', 'main.safe.helperSetup', 'main.safe.hotkeys',
    'main.safe.mixer', 'main.safe.nothingOpened', 'main.safe.sandbox', 'main.safe.typePath', 'main.store.exeInUse', 'main.store.profileBuiltIn',
    'main.store.profileInUse', 'main.store.robloxClash', 'main.store.tooManyCrosshairs', 'main.voice.noGame', 'main.voice.noPing',
    'main.voice.severalGames', 'mic.error.hashWarning', 'mic.error.restarting', 'mic.error.script', 'mic.importError.unknownPreset',
    'mic.notice.failedRetry', 'micdoc.error.safeModeLink', 'micdoc.loop', 'micdoc.verdict.disabledTitle', 'micdoc.verdict.notFoundTitle',
    'micdoc.verdict.silentTitle', 'micdoc.verdict.title', 'mousecheck.doc.padDrift', 'mousecheck.doc.padTrigger', 'mousecheck.ui.tooLittle',
    'mousecheck.ui.unsupported', 'msimode.block.in-effect', 'msimode.block.no-driver-key', 'msimode.err.alreadyLine', 'msimode.err.alreadyMsi',
    'msimode.err.alreadyUndone', 'msimode.err.noRegFile', 'msimode.err.notPci', 'msimode.err.restorePoint', 'msimode.err.restorePointNone',
    'msimode.err.safeModeShow', 'netfix.cause.offline.title', 'network.benchNoNames', 'network.isp.retentionError', 'network.nd.dnsBroken.title',
    'network.nd.internetDown.title', 'network.nd.noRoute.title', 'network.nd.routerDown.title', 'network.probe.refused', 'network.rep.refused',
    'network.route.cancelledError', 'network.route.noTarget', 'network.rv.delayHead', 'network.rv.lossHead', 'network.svc.full',
    'network.svc.keepOne', 'network.svc.maxServers', 'network.svc.samePing', 'network.svc.samePort', 'network.target.badHost', 'network.target.empty',
    'network.target.full', 'network.target.nameLong', 'network.target.taken', 'network.ws.unreadableNeighbors', 'network.ws.unreadableStatus',
    'nevertouch.full', 'notifprefs.safeMode', 'nvprofile.err.badRef', 'nvprofile.err.noNvidia', 'obs.err.kicked', 'obs.err.noClips',
    'obs.err.passwordLong', 'obs.err.replayOff', 'obs.err.replayUnavailable', 'obs.err.sceneGone', 'obs.err.too-old', 'oldapp.refuse.missing',
    'oldapp.refuse.newer', 'oldapp.refuse.taskNotHelper', 'optimize.err.badRef', 'optimize.err.noJournal', 'optimize.err.noRun',
    'optimize.err.nothingTicked', 'optimize.err.nothingToUndo', 'optimize.skip.alreadyOff', 'optimize.skip.nothingToDo', 'optimize.skip.presetSet',
    'overlay.diagPanel.testResult', 'overlay.hint.other', 'overlay.hint.session', 'pivottools.res.noBefore', 'pivottools.res.nothingPending',
    'profiles.err.filterProfileGone', 'profiles.err.nothingOn', 'profiles.err.tooMany', 'profiles.out.err.missingBack',
    'profiles.out.err.windowsOnly', 'ptt.err.closed', 'ptt.err.windowsOnly', 'ptt.problem.cableMissing', 'quickpanel.err.navTaken',
    'quickpanel.err.notOpen', 'quickpanel.reason.noGame', 'quickpanel.reason.noSaved', 'quickpanel.reason.severalGames', 'recap.err.noRecap',
    'recap.week.err.none', 'runcard.err.codeTooBig', 'runcard.err.tooBigForCode', 'saferun.config.limit', 'saferun.err.antiCheat',
    'saferun.err.changed', 'saferun.err.chooseFirst', 'saferun.err.emptyFile', 'saferun.err.interrupted', 'saferun.err.notPlainFile',
    'saferun.err.notPlainResult', 'saferun.err.notRunId', 'saferun.err.outsideFolder', 'saferun.err.stopFirst', 'saferun.err.tooBig',
    'saferun.feature.edition', 'saferun.feature.notWindows', 'saferun.folder.badChar', 'saferun.folder.notDrive', 'saferun.folder.upLevel',
    'saferun.name.archive', 'saferun.name.badChar', 'saferun.name.badExt', 'saferun.name.edge', 'saferun.name.empty', 'saferun.name.noExt',
    'saferun.name.reserved', 'saferun.name.tooLong', 'saferun.wsb.memory', 'saferun.wsb.sameFolders', 'saves.err.isLink', 'saves.err.nothingChosen',
    'saves.err.nothingCopied', 'saves.err.restoreNoPlace', 'saves.err.restoreRunning', 'saves.err.restoreTooBig', 'saves.err.safeMode',
    'saves.err.safeRestore', 'saves.err.stillRunning', 'saves.err.tooManyFiles', 'saves.err.walkTooBig', 'schedab.ab.end.noFps',
    'schedab.ab.err.noResult', 'schedab.ab.err.notRunning', 'schedab.ab.err.samePreset', 'schedab.ab.err.sameValue', 'schedab.ab.why.noFps',
    'schedab.ab.why.notRunning', 'schedab.ab.why.otherGame', 'schedab.ab.why.running', 'schedab.err.abRunning', 'schedab.err.nothingToUndo',
    'schedab.err.otherType', 'screen.engine.pathNotExe', 'screen.profiles.full', 'screen.res.already', 'screen.res.exactGone', 'screen.res.full',
    'screen.res.noPrevious', 'screen.res.outOfRange', 'sessions.diary.noteTooLong', 'sessions.diary.tagTooLong', 'sessions.linkGone',
    'sessions.verify.none', 'sessions.vram.err.noSize', 'settings.zapret.badChars', 'settings.zapret.empty', 'settings.zapret.notFull',
    'settings.zapret.tooLong', 'sounds.dev.bothOff', 'sounds.err.alreadyCopy', 'sounds.err.categoryExists', 'sounds.err.categoryNeedsName',
    'sounds.err.copyOutside', 'sounds.err.folderNotAbsolute', 'sounds.err.maxCategories', 'sounds.err.noFolderPicker', 'sounds.err.playerGone',
    'sounds.err.safeDialogs', 'sounds.err.safeOpen', 'sounds.err.tooBigToPlay', 'sounds.skip.onlyFirst', 'sounds.sp.err.safeOff',
    'sounds.sp.msg.notInstalled', 'sounds.sp.msg.safeMode', 'sounds.store.nothingToReset', 'sounds.trim.endNotPositive',
    'sounds.trim.endsBeforeStart', 'sounds.trim.startAfterEnd', 'sounds.trim.startNegative', 'sounds.trim.tooShort', 'space.err.nothingScanned',
    'space.err.tooLong', 'space.err.typeFirst', 'space.q.notAllowed', 'space.q.notInScan', 'space.q.outside', 'space.q.unknownVar',
    'space.q.unknownVarAny', 'startopts.loginItem.refusedOff', 'startopts.loginItem.refusedOn', 'tools.cat.needsAdminError', 'tools.cat.redirected',
    'tools.launcher.needsAdmin', 'tools.launcher.notInstalled', 'tools.launcher.refused', 'tools.mem.tooMany', 'tools.refuse.drive',
    'tools.refuse.notInside', 'tools.refuse.personal', 'tools.refuse.profile', 'tools.refuse.realElsewhere', 'tools.refuse.system',
    'tools.refuse.topLevel', 'tools.refuse.unresolved', 'tools.refuse.unusable', 'tools.svc.binFixture', 'tools.svc.fixtureOnly',
    'tools.svc.fixturePick', 'tools.svc.helperForGood', 'tools.svc.noneTicked', 'tools.svc.nothingScanned', 'tools.svc.nvCacheMoved',
    'tools.svc.safeBin', 'tools.svc.safeClean', 'tools.svc.safeExplorer', 'tools.svc.safeLaunch', 'tools.svc.safeRecycle', 'tools.svc.safeTrim',
    'tools.svc.shaderAck', 'tools.win32.openProcess', 'tools.win32.refusePid', 'tune.cmp.alreadyRunning', 'tune.cmp.notRunning', 'tune.cmp.switched',
    'tune.exec.denied.cpuSet', 'tune.exec.denied.other', 'tune.exec.denied.priority', 'tune.exec.denied.throttle', 'tune.exec.mismatch',
    'tune.quick.err.noUndo', 'tune.quick.err.notRunning', 'tune.quick.err.running', 'tune.quick.why.compare', 'tune.quick.why.noFps',
    'tune.quick.why.noTweaks', 'tune.quick.why.notRunning', 'tune.quick.why.otherGame', 'tune.quick.why.running', 'tune.quick.why.trial',
    'tune.svc.compareNotRunning', 'tune.svc.gameNotRunning', 'tune.svc.gateSkip', 'tune.svc.noFps', 'tune.svc.noReadings', 'tune.svc.noTweakOn',
    'tune.svc.notAllowed', 'tune.svc.notRunning', 'tune.svc.nothingToDo', 'tune.svc.tune.notTestable', 'tune.svc.tune.nothingKept',
    'tune.svc.tune.trialRunning', 'uninstall.unread', 'updates.error.kind.no-release', 'updates.error.kind.rate-limit', 'updates.error.notPackaged',
    'updates.error.safeMode', 'vexlink.err.clipsDir', 'vexlink.err.input', 'vexlink.err.tooBig'
  ]
} as const satisfies Partial<Record<FixId, readonly MessageKey[]>>

const BY_KEY: ReadonlyMap<string, FixId> = new Map(Object.entries(ERROR_KEYS).flatMap(([id, keys]) => keys.map((k): [string, FixId] => [k, id as FixId])))

export function fixForKey(key: string): FixId | undefined {
  return BY_KEY.get(key)
}
