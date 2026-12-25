/**
 * The settings and features the search knows today (seeded by the redesign foundation). Page agents add
 * their own entries next to these: one `registerSearch([...])` per page, imported from ./index.ts.
 * Each setting's anchor is a `data-search-id` on its page (Card / SettingRow `searchId`).
 */
import { registerSearch } from './registry'
import './entries-f-whatsnew' // whatsnew
import './entries-f-recap' // recap
import './entries-f-xhaircode' // xhaircode
import './entries-f-vfxpresets' // vfxpresets
import './entries-f-devwatch' // devwatch
import './entries-f-sboverlay' // sboverlay: the soundboard overlay's entries
import './entries-f-netfix' // netfix
import './entries-netbasic' // netbasic
import './entries-driver' // driver
import './entries-f-profiles' // profiles: game profiles on the Games page
import './entries-g-oldapp' // oldapp
import './entries-uninstall' // uninstall: Before you uninstall Vizor
import './entries-xhairbasic' // xhairbasic
import './entries-hotkeys' // hotkeys
import './entries-optimize' // optimize: "Optimize my PC" on the Dashboard
import './entries-nevertouch' // nevertouch: the Never touch card in Settings
import './entries-g-backup' // backup: back up and restore
import './entries-launch' // launch: Play on the Games page
import './entries-ovtheme' // ovtheme
import './entries-notifprefs' // notifprefs: Settings > Notifications
import './entries-h-cbfilter' // cbfilter: colour-vision presets on the Screen page
import './entries-autobackup' // autobackup
import './entries-startopts' // startopts: Settings › Startup
import './entries-bridge' // bridge: Settings › Vex link
import './entries-dnd' // dnd: Quiet while I play
import './entries-pivottools' // pivottools: stretched presets, eye protection key, VALORANT pause, This PC
import './entries-micdoc' // micdoc: a mic Windows will not open, and "Restart Windows audio"
import './entries-quickpanel' // quickpanel
import './entries-light' // light
import './entries-pad' // pad
import './entries-profaudio' // profaudio: sound choices of a game profile
import './entries-obs' // obs: Settings › OBS Studio
import './entries-noise' // noise: noise suppression on the Voice changer tab
import './entries-dfn' // dfn: Standard or Strong (AI) noise suppression, and Strong's limit
import './entries-dlpause' // dlpause: Pause downloads while I play
import './entries-saves' // saves: game save backup
import './entries-latbadge' // latbadge: latency badges of the overlay
import './entries-bound' // bound: CPU/GPU limit badge, recap limit timeline and stutter score
import './entries-cs2clips' // cs2clips: Settings › CS2 kill clips
import './entries-msimode' // msimode: the MSI mode card in Doctor
import './entries-ptt' // ptt: push to talk
import './entries-adshide' // adshide
import './entries-schedab' // schedab: Foreground scheduling
import './entries-dpcdoc' // dpcdoc: stutter driver finder and crackle doctor
import './entries-mousecheck' // mousecheck: Doctor › Mouse & controller
import './entries-corepark' // corepark: CPU choice of a game profile
import './entries-nvprofile' // nvprofile: NVIDIA driver settings on the Games page
import './entries-cpulimit' // cpulimit: Keep background apps light while playing
import './entries-limiter' // limiter: the loudness limiter and the max volume cap
import './entries-footeq' // footeq: Game EQ through Equalizer APO
import './entries-hpeq' // hpeq: Headphone EQ by model (AutoEq)
import './entries-mate' // mate: Clean up teammates (noise suppression on what you hear)
import './entries-drift' // drift: tweaks Windows undid (Doctor)
import './entries-appout' // appout: each app's own output and input device
import './entries-pivotlook' // pivotlook: winter themes, snow, About
import './entries-dashwarn' // dashwarn: readiness card "Got it"; bypass auto start for Roblox / Discord
import './entries-boostui' // boostui: the engine-start button and auto boost on the Game boost page

// ---- Settings page
registerSearch([
  { kind: 'setting', id: 'settings.helper', page: 'settings', anchor: 'settings.helper', title: 'settings.helper.title', crumbs: [], keywords: 'ui.kw.helper', min: 'basic' },
  { kind: 'setting', id: 'settings.theme', page: 'settings', anchor: 'settings.theme', title: 'settings.look.theme', crumbs: ['settings.look.title'], keywords: 'ui.kw.theme', min: 'basic' },
  { kind: 'setting', id: 'settings.layout', page: 'settings', anchor: 'settings.layout', title: 'ui.nav.layout', crumbs: ['settings.look.title'], keywords: 'ui.kw.layout', min: 'basic' },
  { kind: 'setting', id: 'settings.liveBar', page: 'settings', anchor: 'settings.liveBar', title: 'layout.live.setting', crumbs: ['settings.look.title'], keywords: 'layout.live.kw', min: 'basic' }, // planc
  { kind: 'setting', id: 'settings.font', page: 'settings', anchor: 'settings.font', title: 'settings.look.font', crumbs: ['settings.look.title'], keywords: 'ui.kw.font', min: 'advanced' },
  { kind: 'setting', id: 'settings.size', page: 'settings', anchor: 'settings.size', title: 'settings.look.size', crumbs: ['settings.look.title'], keywords: 'ui.kw.size', min: 'basic' },
  { kind: 'setting', id: 'settings.style', page: 'settings', anchor: 'settings.style', title: 'settings.look.style', crumbs: ['settings.look.title'], keywords: 'ui.kw.style', min: 'advanced' },
  { kind: 'setting', id: 'settings.language', page: 'settings', anchor: 'settings.language', title: 'settings.appearance.language', crumbs: ['settings.appearance.title'], keywords: 'ui.kw.language', min: 'basic' },
  { kind: 'setting', id: 'settings.level', page: 'settings', anchor: 'settings.level', title: 'ui.level.label', crumbs: ['settings.appearance.title'], keywords: 'ui.kw.level', min: 'basic' },
  { kind: 'setting', id: 'settings.debug', page: 'settings', anchor: 'settings.debug', title: 'ui.level.debugToggle', crumbs: ['settings.appearance.title'], keywords: 'ui.kw.debug', min: 'advanced' },
  { kind: 'setting', id: 'settings.startMinimized', page: 'settings', anchor: 'settings.startMinimized', title: 'startopts.manualMinimised', crumbs: ['startopts.title'], keywords: 'ui.kw.startMinimized', min: 'basic' }, // startopts: moved to Settings › Startup
  { kind: 'setting', id: 'settings.wizard', page: 'settings', anchor: 'settings.wizard', title: 'ui.wizard.settings.title', crumbs: [], keywords: 'ui.kw.wizard', min: 'basic' },
  { kind: 'setting', id: 'settings.hotkeys', page: 'settings', anchor: 'settings.hotkeys', title: 'settings.hotkeys.title', crumbs: [], keywords: 'ui.kw.hotkeys', min: 'basic' },
  { kind: 'setting', id: 'settings.zapret', page: 'settings', anchor: 'settings.zapret', title: 'settings.zapret.title', crumbs: [], keywords: 'ui.kw.zapret', min: 'advanced' }
])

// ---- other pages (their main cards)
registerSearch([
  { kind: 'setting', id: 'overlay.look', page: 'overlay', anchor: 'overlay.look', title: 'overlay.page.look', crumbs: [], keywords: 'ui.kw.overlayLook', min: 'basic' },
  { kind: 'setting', id: 'overlay.shows', page: 'overlay', anchor: 'overlay.shows', title: 'overlay.page.whatShows', crumbs: [], keywords: 'ui.kw.overlayShows', min: 'basic' },
  { kind: 'setting', id: 'gamma.presets', page: 'gamma', anchor: 'gamma.presets', title: 'gamma.presets', crumbs: [], keywords: 'ui.kw.gammaPresets', min: 'advanced' },
  { kind: 'setting', id: 'gamma.curve', page: 'gamma', anchor: 'gamma.curve', title: 'gamma.customCurve', crumbs: [], keywords: 'ui.kw.gammaCurve', min: 'advanced' },
  { kind: 'setting', id: 'gamma.hotkey', page: 'gamma', anchor: 'gamma.hotkey', title: 'gamma.hotkeyCard', crumbs: [], keywords: 'ui.kw.gammaHotkey', min: 'advanced' },
  { kind: 'setting', id: 'crosshair.perGame', page: 'crosshair', anchor: 'crosshair.perGame', title: 'crosshair.perGame.title', crumbs: [], keywords: 'ui.kw.crosshairGame', min: 'advanced' },
  { kind: 'setting', id: 'doctor.backup', page: 'doctor', anchor: 'doctor.backup', tab: 'backup', title: 'backup.search.title', crumbs: [], keywords: 'ui.kw.backup', min: 'advanced' }, // backup: the shared card; phealth: its own Doctor group
  { kind: 'setting', id: 'doctor.diag', page: 'doctor', anchor: 'doctor.diag', tab: 'pc', title: 'doctor.diag.title', crumbs: [], keywords: 'ui.kw.diag', min: 'advanced' }, // phealth: in the This PC group
  { kind: 'setting', id: 'network.addPing', page: 'network', anchor: 'network.addPing', tab: 'ping', title: 'network.ping.addTitle', crumbs: [], keywords: 'ui.kw.ping', min: 'advanced' },
  // the Audio page's tabs
  { kind: 'setting', id: 'audio.microphone', page: 'audio', audioTab: 'microphone', title: 'ui.search.tab.microphone', crumbs: [], keywords: 'ui.kw.mic', min: 'basic' },
  { kind: 'setting', id: 'audio.voicefx', page: 'audio', audioTab: 'voicefx', title: 'ui.search.tab.voicefx', crumbs: [], keywords: 'ui.kw.voicefx', min: 'basic' },
  { kind: 'setting', id: 'audio.soundboard', page: 'audio', audioTab: 'soundboard', title: 'ui.search.tab.soundboard', crumbs: [], keywords: 'ui.kw.soundboard', min: 'basic' },
  { kind: 'setting', id: 'audio.hotkeys', page: 'audio', audioTab: 'hotkeys', title: 'ui.search.tab.hotkeys', crumbs: [], keywords: 'ui.kw.soundHotkeys', min: 'basic' },
  { kind: 'setting', id: 'audio.mixer', page: 'audio', audioTab: 'volumes', title: 'ui.search.tab.mixer', crumbs: [], keywords: 'ui.kw.mixer', min: 'advanced' },
  { kind: 'setting', id: 'audio.routing', page: 'audio', audioTab: 'routing', title: 'ui.search.tab.routing', crumbs: [], keywords: 'ui.kw.routing', min: 'advanced' }
])

// ---- features (actions that run from the search)
registerSearch([
  { kind: 'feature', id: 'act.overlay', page: 'overlay', title: 'ui.search.act.overlay', crumbs: [], keywords: 'ui.kw.overlayAct', min: 'basic', action: (c) => c.run(c.t('shell.nav.overlay'), () => c.invoke('overlay:toggle')) },
  { kind: 'feature', id: 'act.crosshair', page: 'crosshair', title: 'ui.search.act.crosshair', crumbs: [], keywords: 'ui.kw.crosshairAct', min: 'basic', action: (c) => c.run(c.t('shell.nav.crosshair'), () => c.invoke('crosshair:toggle')) },
  { kind: 'feature', id: 'act.restore', page: 'boost', title: 'ui.search.act.restore', crumbs: [], keywords: 'ui.kw.restore', min: 'basic', action: (c) => c.run(c.t('ui.search.act.restore'), async () => {
    const r = await c.invoke('boost:restore')
    if (r.errors.length > 0) throw new Error(r.errors.join('; '))
  }, c.t('ui.search.act.restoreDone')) },
  { kind: 'feature', id: 'act.micStart', page: 'audio', title: 'ui.search.act.micStart', crumbs: [], keywords: 'ui.kw.micAct', min: 'basic', action: (c) => c.run(c.t('ui.search.act.micStart'), () => c.invoke('mic:start')) },
  { kind: 'feature', id: 'act.micStop', page: 'audio', title: 'ui.search.act.micStop', crumbs: [], keywords: 'ui.kw.micAct', min: 'basic', action: (c) => c.run(c.t('ui.search.act.micStop'), () => c.invoke('mic:stop')) },
  { kind: 'feature', id: 'act.doctor', page: 'doctor', title: 'ui.search.act.doctor', crumbs: [], keywords: 'ui.kw.doctorAct', min: 'basic', action: (c) => c.go('doctor') },
  { kind: 'feature', id: 'act.gammaOff', page: 'gamma', title: 'ui.search.act.gammaOff', crumbs: [], keywords: 'ui.kw.gammaAct', min: 'advanced', action: (c) => c.run(c.t('shell.nav.gamma'), () => c.invoke('gamma:apply', 'off')) },
  { kind: 'feature', id: 'act.gammaLight', page: 'gamma', title: 'ui.search.act.gammaLight', crumbs: [], keywords: 'ui.kw.gammaAct', min: 'advanced', action: (c) => c.run(c.t('shell.nav.gamma'), () => c.invoke('gamma:apply', 'light')) },
  { kind: 'feature', id: 'act.gammaStrong', page: 'gamma', title: 'ui.search.act.gammaStrong', crumbs: [], keywords: 'ui.kw.gammaAct', min: 'advanced', action: (c) => c.run(c.t('shell.nav.gamma'), () => c.invoke('gamma:apply', 'strong')) },
  { kind: 'feature', id: 'act.levelAdvanced', page: 'settings', title: 'ui.search.act.levelAdvanced', crumbs: [], keywords: 'ui.kw.level', min: 'basic', when: (s) => s.uiLevel === 'basic', action: (c) => c.raiseTo('advanced') },
  { kind: 'feature', id: 'act.levelBasic', page: 'settings', title: 'ui.search.act.levelBasic', crumbs: [], keywords: 'ui.kw.level', min: 'basic', when: (s) => s.uiLevel === 'advanced', action: (c) => c.run(c.t('ui.level.run'), () => c.invoke('settings:update', { uiLevel: 'basic' })) },
  { kind: 'feature', id: 'act.debugOn', page: 'settings', title: 'ui.search.act.debugOn', crumbs: [], keywords: 'ui.kw.debug', min: 'advanced', when: (s) => !s.debugOn || s.uiLevel === 'basic', action: (c) => c.raiseTo('debug') },
  { kind: 'feature', id: 'act.debugOff', page: 'settings', title: 'ui.search.act.debugOff', crumbs: [], keywords: 'ui.kw.debug', min: 'debug', when: (s) => s.level === 'debug', action: (c) => c.run(c.t('ui.level.run'), () => c.invoke('settings:update', { uiDebug: false })) },
  { kind: 'feature', id: 'act.wizard', page: 'settings', title: 'ui.search.act.wizard', crumbs: [], keywords: 'ui.kw.wizard', min: 'basic', action: (c) => c.openWizard() }
])
