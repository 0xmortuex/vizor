/** hpeq: the Headphone EQ card (Audio › App volumes) in the header search. */
import { registerSearch } from './registry'

registerSearch([
  { kind: 'setting', id: 'audio.hpeq', page: 'audio', audioTab: 'mixer', anchor: 'audio.hpeq', title: 'hpeq.search.card', crumbs: ['audio.tab.mixer'], keywords: 'hpeq.search.kw', min: 'basic' },
  { kind: 'setting', id: 'audio.hpeq.detail', page: 'audio', audioTab: 'mixer', anchor: 'audio.hpeq.detail', title: 'hpeq.search.detail', crumbs: ['audio.tab.mixer', 'hpeq.title'], keywords: 'hpeq.search.kw', min: 'advanced' },
  { kind: 'setting', id: 'audio.hpeq.device', page: 'audio', audioTab: 'mixer', anchor: 'audio.hpeq.device', title: 'hpeq.search.device', crumbs: ['audio.tab.mixer', 'hpeq.title'], keywords: 'hpeq.search.kw', min: 'advanced' }
])
