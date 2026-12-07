/** msimode: the MSI mode card in Doctor (Advanced). */
import { registerSearch } from './registry'

registerSearch([
  { kind: 'setting', id: 'msimode.card', page: 'doctor', anchor: 'msimode.card', title: 'msimode.search.title', crumbs: [], keywords: 'msimode.search.kw', min: 'advanced' }
])
