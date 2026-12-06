/** Audio device watcher (devwatch): the Doctor card with the disconnect notice, the USB power-saving fix and the history. */
import { registerSearch } from './registry'

registerSearch([
  { kind: 'setting', id: 'devwatch.doctor', page: 'doctor', anchor: 'devwatch.doctor', title: 'devwatch.search.title', crumbs: [], keywords: 'devwatch.search.kw', min: 'basic' }
])
