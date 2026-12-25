/** Every area's Turkish catalog. The check at the end fails when an area of ../en is not registered here. */
import type { AreaTranslation } from '../types'
import type { en } from '../en'
import { common } from './common'
import { shell } from './shell'
import { palette } from './palette'
import { settings } from './settings'
import { tray } from './tray'
import { taskbar } from './taskbar'
import { main } from './main'
import { errors } from './errors'
import { dashboard } from './dashboard'
import { games } from './games'
import { library } from './library'
import { bypass } from './bypass'
import { boost } from './boost'
import { tune } from './tune'
import { insights } from './insights'
import { network } from './network'
import { overlay } from './overlay'
import { crosshair } from './crosshair'
import { gamma } from './gamma'
import { audio } from './audio'
import { mic } from './mic'
import { sounds } from './sounds'
import { battery } from './battery'
import { screen } from './screen'
import { tools } from './tools'
import { space } from './space'
import { saferun } from './saferun'
import { doctor } from './doctor'
import { sessions } from './sessions'
import { blackbox } from './blackbox'
import { runcard } from './runcard'
import { assist } from './assist'
import { deps } from './deps'
import { updates } from './updates' // whatsnew
import { netfix } from './netfix' // netfix
import { netbasic } from './netbasic' // netbasic
import { ui } from './ui'
import { recap } from './recap' // recap
import { devwatch } from './devwatch' // devwatch
import { oldapp } from './oldapp' // oldapp
import { uninstall } from './uninstall' // uninstall
import { driver } from './driver' // driver
import { sboverlay } from './sboverlay' // sboverlay
import { quickpanel } from './quickpanel' // quickpanel
import { profiles } from './profiles' // profiles
import { hotkeys } from './hotkeys' // hotkeys
import { optimize } from './optimize' // optimize
import { backup } from './backup' // backup
import { launch } from './launch' // launch
import { datamove } from './datamove' // rename
import { notifprefs } from './notifprefs' // notifprefs
import { autobackup } from './autobackup' // autobackup
import { nevertouch } from './nevertouch' // nevertouch
import { boostui } from './boostui' // boostui
import { startopts } from './startopts' // startopts
import { vexlink } from './vexlink' // bridge
import { dnd } from './dnd' // dnd
import { obs } from './obs' // obs
import { dlpause } from './dlpause' // dlpause
import { latbadge } from './latbadge' // latbadge
import { bound } from './bound' // bound
import { cs2clips } from './cs2clips' // cs2clips
import { msimode } from './msimode' // msimode
import { appout } from './appout' // appout
import { ptt } from './ptt' // ptt
import { adshide } from './adshide' // adshide
import { schedab } from './schedab' // schedab
import { dpcdoc } from './dpcdoc' // dpcdoc
import { corepark } from './corepark' // corepark
import { nvprofile } from './nvprofile' // nvprofile
import { cpulimit } from './cpulimit' // cpulimit
import { limiter } from './limiter' // limiter
import { footeq } from './footeq' // footeq
import { hpeq } from './hpeq' // hpeq
import { drift } from './drift' // drift
import { micdoc } from './micdoc' // micdoc
import { mousecheck } from './mousecheck' // mousecheck
import { pivotlook } from './pivotlook' // pivotlook
import { pivottools } from './pivottools' // pivottools
import { dashwarn } from './dashwarn' // dashwarn
import { layout } from './layout' // layout
import { psound } from './psound' // psound
import { pplay } from './pplay' // pplay
import { phealth } from './phealth' // phealth
import { saves } from './saves' // saves

export const tr = {
  common,
  shell,
  palette,
  settings,
  tray,
  taskbar,
  main,
  errors,
  dashboard,
  games,
  library,
  bypass,
  boost,
  tune,
  insights,
  network,
  overlay,
  crosshair,
  gamma,
  audio,
  mic,
  sounds,
  battery,
  screen,
  tools,
  space,
  saferun,
  doctor,
  sessions,
  blackbox,
  runcard,
  assist,
  deps,
  updates, // whatsnew
  ui,
  recap, // recap
  devwatch, // devwatch
  driver, // driver
  sboverlay, // sboverlay
  quickpanel, // quickpanel
  netfix, // netfix
  netbasic, // netbasic
  profiles, // profiles
  oldapp, // oldapp
  uninstall, // uninstall
  hotkeys, // hotkeys
  optimize, // optimize
  backup, // backup
  datamove, // rename
  launch, // launch
  notifprefs, // notifprefs
  autobackup, // autobackup
  nevertouch, // nevertouch
  boostui, // boostui
  startopts, // startopts
  dnd, // dnd
  obs, // obs
  vexlink, // bridge
  dlpause, // dlpause
  latbadge, // latbadge
  cs2clips, // cs2clips
  msimode, // msimode
  appout, // appout
  ptt, // ptt
  adshide, // adshide
  schedab, // schedab
  dpcdoc, // dpcdoc
  corepark, // corepark
  nvprofile, // nvprofile
  cpulimit, // cpulimit
  limiter, // limiter
  bound, // bound
  micdoc, // micdoc
  mousecheck, // mousecheck
  footeq, // footeq
  hpeq, // hpeq
  drift, // drift
  pivotlook, // pivotlook
  pivottools, // pivottools
  dashwarn, // dashwarn
  layout, // layout
  psound, // psound
  pplay, // pplay
  phealth, // phealth
  saves, // saves
} satisfies { [A in keyof typeof en]: AreaTranslation<(typeof en)[A]> }
