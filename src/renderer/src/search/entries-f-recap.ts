/** Game recap (pages/RecapCard.tsx on the Dashboard) in the header search. */
import { registerSearch } from './registry'

registerSearch([
  { kind: 'setting', id: 'recap.card', page: 'dashboard', anchor: 'recap.card', title: 'recap.title', crumbs: [], keywords: 'recap.kw.card', min: 'basic' },
  { kind: 'setting', id: 'recap.notify', page: 'dashboard', anchor: 'recap.notify', title: 'recap.notifyTitle', crumbs: ['recap.title'], keywords: 'recap.kw.notify', min: 'basic' }
])
