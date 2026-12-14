/** appout: each app's own output and input device (Audio › App volumes). */
import { registerSearch } from './registry'

registerSearch([
  { kind: 'setting', id: 'audio.appout', page: 'audio', audioTab: 'devices', anchor: 'audio.appout', title: 'appout.search.card', crumbs: ['audio.tab.mixer'], keywords: 'appout.search.kw', min: 'basic' },
  { kind: 'setting', id: 'audio.appout.reset', page: 'audio', audioTab: 'devices', anchor: 'audio.appout.reset', title: 'appout.search.reset', crumbs: ['audio.tab.mixer', 'appout.title'], keywords: 'appout.search.kw', min: 'basic' }
])
