/** footeq: the Game EQ card (Audio › App volumes) and the Game EQ choice of a game profile in the header search. */
import { registerSearch } from './registry'

registerSearch([
  { kind: 'setting', id: 'audio.footeq', page: 'audio', audioTab: 'mixer', anchor: 'audio.footeq', title: 'footeq.search.card', crumbs: ['audio.tab.mixer'], keywords: 'footeq.search.kw', min: 'basic' },
  { kind: 'setting', id: 'audio.footeq.custom', page: 'audio', audioTab: 'mixer', anchor: 'audio.footeq.custom', title: 'footeq.search.custom', crumbs: ['audio.tab.mixer', 'footeq.title'], keywords: 'footeq.search.kw', min: 'advanced' },
  { kind: 'setting', id: 'audio.footeq.device', page: 'audio', audioTab: 'mixer', anchor: 'audio.footeq.device', title: 'footeq.search.device', crumbs: ['audio.tab.mixer', 'footeq.title'], keywords: 'footeq.search.kw', min: 'advanced' },
  { kind: 'setting', id: 'games.profile.eq', page: 'games', anchor: 'games.profile.eq', title: 'footeq.search.profile', crumbs: ['games.title', 'profiles.ui.title'], keywords: 'footeq.search.kw', min: 'basic', tab: 'options' }
])
