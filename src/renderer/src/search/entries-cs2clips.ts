/** cs2clips: Settings › CS2 kill clips in the header search. */
import { registerSearch } from './registry'

registerSearch([
  { kind: 'setting', id: 'cs2clips.card', page: 'settings', anchor: 'cs2clips.card', title: 'cs2clips.search.card', crumbs: [], keywords: 'cs2clips.search.kw', min: 'basic' },
  { kind: 'setting', id: 'cs2clips.delay', page: 'settings', anchor: 'cs2clips.delay', title: 'cs2clips.search.delay', crumbs: ['cs2clips.title'], keywords: 'cs2clips.search.kw', min: 'advanced' },
  { kind: 'setting', id: 'cs2clips.multi', page: 'settings', anchor: 'cs2clips.multi', title: 'cs2clips.search.multi', crumbs: ['cs2clips.title'], keywords: 'cs2clips.search.kw', min: 'advanced' }
])
