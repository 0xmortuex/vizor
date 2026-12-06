/** Removing the old Game Control Center install (oldapp): its card on the Settings page (shown while the old app is found). */
import { registerSearch } from './registry'

registerSearch([
  { kind: 'setting', id: 'oldapp.card', page: 'settings', anchor: 'oldapp.card', title: 'oldapp.search.title', crumbs: [], keywords: 'oldapp.search.kw', min: 'basic' }
])
