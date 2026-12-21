/**
 * What a settings backup carries, decided once for EVERY file in src/main/doctor/data-files.ts
 * (tests/settings-backup.test.ts fails when a data file is added without a decision here).
 *
 * - A file is either in one area, or never backed up with the reason why. data.json is split over
 *   three areas (settings, games, crosshairs).
 * - Per-machine things are excluded: device ids, undo records of something changed on this PC,
 *   measurements of this hardware or connection, logs, change journals, setup progress.
 * - Inside an included file, the per-machine FIELDS are blanked on export and, on restore, taken
 *   from the file this PC already has (so an undo record of this PC is never lost or replaced).
 * - No secrets are kept in data files today. Any file whose JSON has a key that looks like a token
 *   or password is still left out of a backup (`looksLikeSecret`).
 */
import { DATA_FILE } from '../../shared/app'
import { MIC_FILE } from '../../shared/mic'
import { SOUNDS_FILE } from '../../shared/sounds'
import { BYPASS_EXTRA_FILE } from '../../shared/zapret'
import { TOOLS_FILE } from '../tools/store'
import { BOOST2_CONFIG_FILE, BOOST_COMPARE_FILE } from '../../shared/boost2'
import { AUTOTUNE_FILE } from '../../shared/autotune'
import { GUIDE_FILE } from '../../shared/guide'
import { QUICK_FILE } from '../../shared/quick-actions'
import { VOICE_FILE } from '../../shared/voice'
import { SESSIONS_FILE } from '../../shared/sessions'
import { NETQ_FILE } from '../netq/store'
import { ISP_FILE } from '../../shared/isp'
import { DIARY_FILE } from '../../shared/diary'
import { UPDATES_FILE } from '../../shared/updates'
import { RUNCARDS_FILE } from '../../shared/runcard'
import { COACH_FILE } from '../../shared/coach'
import { STORAGE_HISTORY_FILE } from '../../shared/storage-chat'
import { SCENES_FILE } from '../../shared/scenes'
import { PROFILES_FILE } from '../../shared/profiles'
import { SAFERUN_FILE } from '../../shared/saferun'
import { JOURNAL_FILE } from '../../shared/restore'
import { CONDUCTOR_FILE } from '../../shared/conductor'
import { BLACKBOX_FILE } from '../../shared/blackbox'
import { HEALTH_FILE } from '../../shared/health'
import { TEMPTREND_FILE } from '../../shared/temptrend' // temptrend
import { CLIPS_FILE } from '../../shared/clips' // clips
import { PINGHOURS_FILE } from '../../shared/pinghours' // pinghours
import { MIXER_FILE } from '../../shared/mixer'
import { BATTERY_FILE } from '../../shared/battery'
import { SCREEN_FILE } from '../../shared/screen'
import { SCREEN_COLOR_FILE } from '../../shared/screen-color'
import { VOICEFX_FILE } from '../../shared/voicefx'
import { SBO_FILE } from '../../shared/sboverlay'
import { QP_FILE } from '../../shared/quickpanel' // quickpanel
import { QP_PAD_FILE } from '../../shared/qp-pad' // pad
import { DISPLAY_FILE, NOTIFICATIONS_FILE, STARTUP_FILE } from '../../shared/extras'
import { NL_FILE } from '../../shared/nlcontrol'
import { RECAP_FILE } from '../../shared/recap'
import { DEVWATCH_FILE } from '../../shared/devwatch'
import { MOUSECHECK_FILE } from '../../shared/mousecheck' // mousecheck
import { DRIVERSWAP_FILE } from '../../shared/driverswap' // driverswap
import { SHADERDRIVER_FILE } from '../../shared/shaderdriver' // shaderdriver
import { DRIVER_FILE } from '../../shared/driver'
import { STARTOPTS_FILE } from '../../shared/startopts' // startopts
import { LAUNCH_FILE } from '../../shared/launch'
import { OLDAPP_FILE } from '../../shared/oldapp'
import { OPTIMIZE_FILE } from '../../shared/optimize'
import type { BackupArea } from '../../shared/settings-backup'
import { AUTO_BACKUP_FILE } from '../../shared/auto-backup' // autobackup
import { OBS_FILE, OBS_SECRET_FILE } from '../../shared/obs' // obs
import { BRIDGE_FILE, VEXLINK_FILE } from '../../shared/vexlink' // bridge
import { DLPAUSE_FILE } from '../../shared/dlpause' // dlpause
import { STAY_FILE } from '../../shared/stayingame' // stayingame
import { WIFISCAN_FILE } from '../../shared/wifi' // wifiscan
import { CS2CLIPS_FILE } from '../../shared/cs2clips' // cs2clips
import { MSIMODE_FILE } from '../../shared/msimode' // msimode
import { APPOUT_FILE } from '../../shared/appout' // appout
import { PIVOT_FILE } from '../../shared/pivottools' // pivottools
import { PTT_FILE } from '../../shared/ptt' // ptt
import { COREPARK_FILE } from '../../shared/corepark' // corepark
import { CPULIMIT_FILE } from '../../shared/cpulimit' // cpulimit
import { LIMITER_FILE } from '../../shared/limiter' // limiter
import { FOOTEQ_FILE } from '../../shared/footeq' // footeq
import { HPEQ_FILE } from '../../shared/hpeq' // hpeq
import { TEAMMATES_FILE } from '../../shared/teammates' // mate
import { DRIFT_FILE } from '../../shared/drift' // drift
import { BYPASS_AUTO_FILE } from '../../shared/bypass-auto' // dashwarn
import { DOCTOR_HISTORY_FILE } from '../doctor/history-store' // planc

/** An i18n key under `backup.why.*`: the reason shown in the Debug list. */
export type ExclusionReason = 'devices' | 'undo' | 'measured' | 'log' | 'journal' | 'zapret' | 'localModel' | 'display' | 'setup' | 'token' | 'cache' | 'self' | 'paths' | 'schedule' /* autobackup */ | 'live' /* bridge */

/** A field inside an included file that belongs to this PC: its value in a backup is `empty`. */
export interface MachineField {
  path: readonly string[]
  empty: unknown
  /** Why (for the code reader; the Debug list shows the file's areas only). */
  why: string
}

export type FileRule = { kind: 'area'; areas: readonly BackupArea[]; machineFields: readonly MachineField[] } | { kind: 'excluded'; reason: ExclusionReason }

const area = (a: BackupArea, machineFields: readonly MachineField[] = []): FileRule => ({ kind: 'area', areas: [a], machineFields })
const excluded = (reason: ExclusionReason): FileRule => ({ kind: 'excluded', reason })

/** The areas of data.json and the top-level keys each one owns (settings minus the two below). */
export const DATA_JSON_AREAS = ['settings', 'games', 'crosshairs'] as const satisfies readonly BackupArea[]

export const FILE_RULES: Readonly<Record<string, FileRule>> = {
  // data.json: settings (look, language, level, overlay, gamma, ping targets), games + bypass profiles + library, crosshairs.
  // settings.zapretDir is a folder on this PC: always kept from the PC being restored (see restore.ts).
  [DATA_FILE]: { kind: 'area', areas: DATA_JSON_AREAS, machineFields: [] },

  // settings
  [QUICK_FILE]: area('settings'),
  [VOICE_FILE]: area('settings'),
  [NETQ_FILE]: area('settings'),
  [WIFISCAN_FILE]: area('settings', [
    { path: ['active'], empty: null, why: 'the Wi-Fi interfaces of this PC whose scanning is paused now (undo record)' },
    { path: ['problem'], empty: null, why: "this PC's Wi-Fi driver's last answer" }
  ]), // wifiscan: the switch goes along
  [BLACKBOX_FILE]: area('settings'),
  [SCENES_FILE]: area('settings', [{ path: ['active'], empty: null, why: 'the scene that is on now, with the undo record of what it changed on this PC' }]),
  [QP_FILE]: area('settings'), // quickpanel: the in-game quick panel's key and tiles
  [QP_PAD_FILE]: area('settings'), // pad: the quick panel's controller switch and chord
  [STARTOPTS_FILE]: area('settings'), // startopts: how Vizor opens at sign-in and the wait before starting (the login item itself is not a file)
  [VEXLINK_FILE]: area('settings'), // bridge: the switch "Tell Vex what I'm playing"
  [OBS_FILE]: area('settings'), // obs: OBS's address, the clip key and the overlay switch (the password is in OBS_SECRET_FILE, never backed up)
  [UPDATES_FILE]: area('settings', [
    { path: ['lastCheckAt'], empty: null, why: 'when THIS PC last looked for an update' },
    { path: ['lastError'], empty: null, why: 'the last update error on this PC' },
    { path: ['lastRunVersion'], empty: null, why: 'the version that last ran on this PC (drives "What\'s new")' },
    { path: ['whatsNew'], empty: null, why: 'the "What\'s new" card of this PC' }
  ]),

  // games
  [PROFILES_FILE]: area('games', [{ path: ['active'], empty: null, why: 'the game profile that is on now, with the undo record of what it changed on this PC' }]),
  [BOOST2_CONFIG_FILE]: area('games'),
  [CONDUCTOR_FILE]: area('games'),
  [CPULIMIT_FILE]: area('games', [{ path: ['active'], empty: null, why: 'whether caps are on on this PC right now' }]), // cpulimit: the switch and the list of programs to keep light

  // audio
  [MIC_FILE]: area('audio', [
    { path: ['app', 'gameRestore'], empty: null, why: 'the microphone settings to put back after a game on this PC (undo record)' },
    { path: ['app', 'enginePath'], empty: null, why: 'an engine program chosen by hand on this PC' },
    { path: ['app', 'importPath'], empty: null, why: 'a micboost file on this PC' }
  ]),
  [VOICEFX_FILE]: area('audio'),
  [MIXER_FILE]: area('audio', [{ path: ['held'], empty: [], why: 'app volumes this PC changed and must put back (undo record)' }]),
  // ptt: the key, mode and delay travel; the chosen device and the mutes to put back belong to this PC
  [PTT_FILE]: area('audio', [
    { path: ['held'], empty: [], why: 'recording devices this PC muted and must put back (undo record)' },
    { path: ['device'], empty: null, why: 'a recording device id of this PC' },
  ]),

  // sounds (the sound files themselves are an option of the export)
  [SOUNDS_FILE]: area('sounds', [
    // Device ids are Chromium's ids on this PC; the device NAME (deviceLabel) is kept and finds the device again.
    { path: ['settings', 'cable', 'deviceId'], empty: null, why: "Chromium's id of an output device on this PC" },
    { path: ['settings', 'headphones', 'deviceId'], empty: null, why: "Chromium's id of an output device on this PC" }
  ]),
  [SBO_FILE]: area('sounds'),

  // screen
  [SCREEN_FILE]: area('screen', [{ path: ['previous'], empty: null, why: 'the resolution to go back to on this PC (undo record)' }]),
  [SCREEN_COLOR_FILE]: area('screen'),
  [PIVOT_FILE]: area('screen', [{ path: ['pendingRes'], empty: null, why: 'a resolution change on this PC still waiting for Keep (undo record)' }]), // pivottools: the eye protection key and the VALORANT pause

  // history (unticked by default)
  [RECAP_FILE]: area('history'),
  [SESSIONS_FILE]: area('history', [{ path: ['active'], empty: [], why: 'play sessions running on this PC right now' }]),
  [DIARY_FILE]: area('history'),
  [RUNCARDS_FILE]: area('history'),
  [DOCTOR_HISTORY_FILE]: area('history'), // planc: the Doctor's past scans

  // never backed up
  [BATTERY_FILE]: excluded('devices'), // the device ids and battery levels of devices connected to this PC
  [DEVWATCH_FILE]: excluded('devices'), // this PC's audio devices and the fixes made for them
  [MOUSECHECK_FILE]: excluded('measured'), // mousecheck: the last report rate measured on this PC's mouse
  [SHADERDRIVER_FILE]: excluded('measured'), // shaderdriver: the graphics driver version last seen on this PC
  [DRIVERSWAP_FILE]: excluded('devices'), // driverswap: the sound and network drivers last seen on this PC
  [JOURNAL_FILE]: excluded('journal'), // the change journal: undo records of changes made to this PC
  [STARTUP_FILE]: excluded('undo'), // startup programs this PC switched off, kept to put them back
  [DISPLAY_FILE]: excluded('display'), // refresh rates of this PC's monitor and a change in progress
  [BYPASS_EXTRA_FILE]: excluded('zapret'), // the Zapret files imported into this PC's folder and their undo steps
  [ISP_FILE]: excluded('measured'), // measurements of this PC's internet connection
  [BOOST_COMPARE_FILE]: excluded('measured'), // FPS comparisons measured on this hardware
  [AUTOTUNE_FILE]: excluded('measured'), // what auto-tune learned on this hardware
  [HEALTH_FILE]: excluded('measured'), // hardware readings of this PC
  [TEMPTREND_FILE]: excluded('measured'), // temptrend: this PC's GPU and CPU temperatures in games, month by month
  [CLIPS_FILE]: excluded('measured'), // clips: the games during which THIS PC's Discord Clips was seen busy (told once each)
  [PINGHOURS_FILE]: excluded('measured'), // pinghours: this connection's ping per hour of the day, last 30 days
  [STORAGE_HISTORY_FILE]: excluded('measured'), // scans of this PC's disks
  [TOOLS_FILE]: excluded('log'), // the cleaning log of this PC
  [NOTIFICATIONS_FILE]: excluded('log'), // notices about things that happened on this PC
  [SAFERUN_FILE]: excluded('log'), // files tried in this PC's Windows Sandbox
  [NL_FILE]: excluded('localModel'), // names a helper model installed on this PC, and runs made here
  [COACH_FILE]: excluded('localModel'), // names a local AI model installed on this PC
  [OLDAPP_FILE]: excluded('setup'), // whether this PC's old Game Control Center prompt was hidden
  [DRIVER_FILE]: excluded('measured'), // this PC's graphics driver and the last lookup
  [OPTIMIZE_FILE]: excluded('undo'), // the last Optimize run on this PC, kept to undo it
  [LAUNCH_FILE]: excluded('paths'), // program paths picked on this PC for starting games
  [BRIDGE_FILE]: excluded('live'), // bridge: what Vizor tells Vex right now (rewritten while it runs)
  [DLPAUSE_FILE]: excluded('undo'), // dlpause: holds the Windows download limit to put back on this PC (a copy on another PC would put back the wrong value)
  [STAY_FILE]: excluded('undo'), // stayingame: the Sticky Keys flags and mouse clip to put back on this PC
  [CS2CLIPS_FILE]: excluded('token'), // cs2clips: the GSI token, the cfg file written on this PC and this PC's clip paths
  [MSIMODE_FILE]: excluded('undo'), // msimode: the original MSI values of this PC's devices, for Undo (a copy on another PC would undo the wrong devices)
  [APPOUT_FILE]: excluded('undo'), // appout: what each app's device was on this PC before Vizor changed it (device ids of this PC only)
  [COREPARK_FILE]: excluded('undo'), // corepark: the CPU values to put back on this PC's power plan (a copy on another PC would write the wrong values)
  [LIMITER_FILE]: area('audio', [{ path: ['held'], empty: [], why: 'app volumes the limiter turned down on this PC and must put back (undo record)' }, { path: ['capHeld'], empty: null, why: 'the master volume the cap lowered on this PC (undo record)' }]), // limiter
  [FOOTEQ_FILE]: area('audio', [
    { path: ['connected'], empty: false, why: 'whether Equalizer APO on this PC has the Include line of Vizor (another PC connects itself)' },
    { path: ['device'], empty: null, why: 'a playback device of this PC' }
  ]), // footeq: the Game EQ preset and custom bands
  [HPEQ_FILE]: area('audio', [
    { path: ['enabled'], empty: false, why: 'whether Equalizer APO on this PC has the Include line of the headphone EQ (another PC turns it on itself)' },
    { path: ['device'], empty: null, why: 'a playback device of this PC' }
  ]), // hpeq: the chosen headphone model and its checked correction
  // mate: on/off and the suppressor travel; the cable and the output are devices of this PC
  [TEAMMATES_FILE]: area('audio', [
    { path: ['inputName'], empty: null, why: 'a virtual cable of this PC' },
    { path: ['outputName'], empty: null, why: 'a playback device of this PC' },
  ]),
  [AUTO_BACKUP_FILE]: excluded('schedule'), // autobackup: this PC's automatic backup folder and what its runs did
  [DRIFT_FILE]: excluded('journal'), // drift: names lines of this PC's change journal (not tracked, last seen) and this PC's Windows build
  [BYPASS_AUTO_FILE]: excluded('zapret'), // dashwarn: when this PC starts its own Zapret bypass (Roblox / Discord) and which profile
  [GUIDE_FILE]: excluded('setup') // the setup wizard and tour progress of this PC
}

/** Things outside the data-file list that a backup never reads, with the reason (shown in the Debug list). */
export const NEVER_INCLUDED: readonly { what: string; reason: ExclusionReason }[] = [
  { what: 'helper-session.json', reason: 'token' },
  { what: OBS_SECRET_FILE, reason: 'token' }, // obs: the OBS WebSocket password, encrypted for this Windows account
  { what: 'dns-snapshot.json', reason: 'undo' },
  { what: 'gamma-restore.json, boost-session.json, boost2-session.json', reason: 'undo' },
  { what: 'restore-staged\\, *.bak', reason: 'undo' },
  { what: 'helper.log, *.log', reason: 'log' },
  { what: 'electron\\ (window position, caches)', reason: 'cache' },
  { what: 'PCBlackBox events', reason: 'log' },
  { what: 'backups\\', reason: 'self' }
]

export function ruleFor(name: string): FileRule | null {
  return FILE_RULES[name] ?? null
}

/** The included files of an area (data.json is in three). */
export function filesOfArea(a: BackupArea): string[] {
  return Object.entries(FILE_RULES)
    .filter(([, r]) => r.kind === 'area' && r.areas.includes(a))
    .map(([name]) => name)
}

// ---- per-machine fields ---------------------------------------------------------------

export function getPath(obj: unknown, path: readonly string[]): { found: boolean; value: unknown } {
  let at: unknown = obj
  for (const key of path) {
    if (typeof at !== 'object' || at === null || Array.isArray(at) || !(key in at)) return { found: false, value: undefined }
    at = (at as Record<string, unknown>)[key]
  }
  return { found: true, value: at }
}

/** A copy of `obj` with `value` at `path`; the parents must exist (a missing parent is left alone). */
export function setPath(obj: unknown, path: readonly string[], value: unknown): unknown {
  if (path.length === 0) return value
  if (typeof obj !== 'object' || obj === null || Array.isArray(obj)) return obj
  const [head, ...rest] = path as [string, ...string[]]
  const o = obj as Record<string, unknown>
  if (rest.length > 0 && !(head in o)) return obj
  return { ...o, [head]: rest.length === 0 ? value : setPath(o[head], rest, value) }
}

/** The file as it goes into a backup: every per-machine field blanked. */
export function blankMachineFields(raw: unknown, fields: readonly MachineField[]): unknown {
  return fields.reduce((acc, f) => (getPath(acc, f.path).found ? setPath(acc, f.path, f.empty) : acc), raw)
}

/** The file as it is restored: every per-machine field taken from this PC's file (`current`, null when there is none). */
export function keepMachineFields(fromBackup: unknown, current: unknown, fields: readonly MachineField[]): unknown {
  return fields.reduce((acc, f) => {
    if (!getPath(acc, f.path).found) return acc
    const mine = current === null ? { found: false, value: undefined } : getPath(current, f.path)
    return setPath(acc, f.path, mine.found ? mine.value : f.empty)
  }, fromBackup)
}

// ---- secrets ---------------------------------------------------------------------------

const SECRET_WORDS = new Set(['token', 'tokens', 'secret', 'secrets', 'password', 'passwords', 'passwd', 'apikey', 'authorization', 'bearer', 'cookie', 'cookies', 'credential', 'credentials', 'privatekey'])
const SECRET_PAIRS = [
  ['api', 'key'],
  ['private', 'key'],
  ['access', 'key'],
  ['client', 'secret'],
  ['session', 'key']
] as const

function keyLooksSecret(key: string): boolean {
  const words = key
    .split(/[^A-Za-z0-9]+|(?<=[a-z0-9])(?=[A-Z])/)
    .filter((w) => w !== '')
    .map((w) => w.toLowerCase())
  if (words.some((w) => SECRET_WORDS.has(w))) return true
  return SECRET_PAIRS.some(([a, b]) => words.some((w, i) => w === a && words[i + 1] === b))
}

/** The first key path in the JSON that looks like it names a token or password, or null. */
export function looksLikeSecret(raw: unknown, at: string[] = []): string | null {
  if (Array.isArray(raw)) {
    for (let i = 0; i < raw.length; i++) {
      const hit = looksLikeSecret(raw[i], [...at, String(i)])
      if (hit) return hit
    }
    return null
  }
  if (typeof raw !== 'object' || raw === null) return null
  for (const [k, v] of Object.entries(raw)) {
    if (keyLooksSecret(k)) return [...at, k].join('.')
    const hit = looksLikeSecret(v, [...at, k])
    if (hit) return hit
  }
  return null
}
