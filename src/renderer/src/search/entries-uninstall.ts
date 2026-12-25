/** uninstall: "Before you uninstall Vizor" (Settings › Data & backup) in the search. */
import { registerSearch } from './registry'

registerSearch([
  { kind: 'setting', id: 'settings.uninstall', page: 'settings', anchor: 'settings.uninstall', title: 'uninstall.title', crumbs: ['layout.view.data'], keywords: 'uninstall.kw', min: 'basic' }
])
