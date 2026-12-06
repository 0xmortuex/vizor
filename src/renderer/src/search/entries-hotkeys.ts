/** hotkeys: the "Keyboard shortcuts" list in Settings, and the hotkey settings its Change buttons open. */
import { registerSearch } from './registry'

registerSearch([
  { kind: 'setting', id: 'hotkeys.overview', page: 'settings', anchor: 'hotkeys.overview', title: 'hotkeys.search.title', crumbs: [], keywords: 'hotkeys.kw.overview', min: 'basic' },
  { kind: 'setting', id: 'hotkeys.sounds.stopAll', page: 'audio', audioTab: 'hotkeys', anchor: 'hotkeys.sounds.stopAll', title: 'sounds.hk.stopAll', crumbs: ['sounds.hk.title'], keywords: 'hotkeys.kw.stopAll', min: 'basic' },
  { kind: 'setting', id: 'hotkeys.voice.key', page: 'settings', anchor: 'hotkeys.voice.key', title: 'assist.vp.pushKey', crumbs: ['assist.vp.title'], keywords: 'hotkeys.kw.voiceKey', min: 'advanced' }
])
