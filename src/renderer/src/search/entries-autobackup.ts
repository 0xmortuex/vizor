/** autobackup: automatic backups (Settings › Back up and restore) in the search. */
import { registerSearch } from './registry'

registerSearch([
  { kind: 'setting', id: 'settings.autobackup', page: 'settings', anchor: 'settings.autobackup', title: 'autobackup.search.title', crumbs: ['settings.title', 'backup.ui.title'], keywords: 'autobackup.search.kw', min: 'basic' }
])
