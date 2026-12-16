/** saves: game save backup (Settings › Data & backup) in the search. */
import { registerSearch } from './registry'

registerSearch([
  { kind: 'setting', id: 'saves.settings', page: 'settings', anchor: 'saves.settings', title: 'saves.settings.title', crumbs: ['settings.title', 'saves.settings.sec'], keywords: 'saves.search.kw', min: 'basic' }
])
