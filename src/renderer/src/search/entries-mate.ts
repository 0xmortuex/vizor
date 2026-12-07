/** mate: Clean up teammates on the Audio page's Voice changer tab (the switch; the suppressor and the devices in Advanced). */
import { registerSearch } from './registry'

registerSearch([
  { kind: 'setting', id: 'audio.mate', page: 'audio', audioTab: 'voicefx', anchor: 'audio.mate.toggle', title: 'audio.mate.title', crumbs: [], keywords: 'audio.kw.mate', min: 'basic' },
  { kind: 'setting', id: 'audio.mateLevel', page: 'audio', audioTab: 'voicefx', anchor: 'audio.mate.level', title: 'audio.mate.searchLevel', crumbs: ['audio.mate.title'], keywords: 'audio.kw.mate', min: 'advanced' },
  { kind: 'setting', id: 'audio.mateDevices', page: 'audio', audioTab: 'voicefx', anchor: 'audio.mate.devices', title: 'audio.mate.searchDevices', crumbs: ['audio.mate.title'], keywords: 'audio.kw.mateDevices', min: 'advanced' }
])
