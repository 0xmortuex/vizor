/** "Fix my connection" in the header search: the feature (opens the question) and the card on the Network page. */
import { registerSearch } from './registry'
import { requestNetfixOpen } from '../pages/netfix/netfix-open'

registerSearch([
  {
    kind: 'feature',
    id: 'act.netfix',
    page: 'network',
    title: 'netfix.search.title',
    crumbs: [],
    keywords: 'netfix.search.kw',
    min: 'basic',
    action: (c) => {
      requestNetfixOpen()
      c.go('network')
    }
  },
  { kind: 'setting', id: 'netfix.card', page: 'network', anchor: 'netfix', title: 'netfix.search.card', crumbs: [], keywords: 'netfix.search.kw', min: 'basic' }
])
