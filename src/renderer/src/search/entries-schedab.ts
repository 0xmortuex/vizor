/** schedab: "Foreground scheduling" (pages/schedab/SchedCard.tsx on the Game boost page, Advanced) in the header search. */
import { registerSearch } from './registry'

registerSearch([
  { kind: 'setting', id: 'schedab.card', page: 'boost', anchor: 'schedab.card', title: 'schedab.search.title', crumbs: [], keywords: 'schedab.search.kw', min: 'advanced' },
  { kind: 'setting', id: 'schedab.ab', page: 'boost', anchor: 'schedab.ab', title: 'schedab.search.abTitle', crumbs: [], keywords: 'schedab.search.abKw', min: 'advanced' }
])
