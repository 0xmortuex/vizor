/** Settings › Startup in the header search: start with Windows, how Vizor opens at sign-in, the wait before starting. */
import { registerSearch } from './registry'

registerSearch([
  { kind: 'setting', id: 'startopts.withWindows', page: 'settings', anchor: 'startopts.withWindows', title: 'startopts.search.withWindows', crumbs: ['startopts.title'], keywords: 'startopts.search.kw', min: 'basic' },
  { kind: 'setting', id: 'startopts.loginWindow', page: 'settings', anchor: 'startopts.loginWindow', title: 'startopts.search.loginWindow', crumbs: ['startopts.title'], keywords: 'startopts.search.kw', min: 'basic' },
  { kind: 'setting', id: 'startopts.delay', page: 'settings', anchor: 'startopts.delay', title: 'startopts.search.delay', crumbs: ['startopts.title'], keywords: 'startopts.search.kw', min: 'basic' }
])
