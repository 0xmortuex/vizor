/** Back up and restore (Settings, and the Doctor page in Advanced) in the search. */
import { registerSearch } from './registry'

registerSearch([
  { kind: 'setting', id: 'settings.backup', page: 'settings', anchor: 'settings.backup', title: 'backup.search.title', crumbs: ['settings.title'], keywords: 'backup.search.kw', min: 'basic' }
])
