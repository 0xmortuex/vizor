/** The Network page's Basic cards in the header search: the connection status and the DNS in use (pages/netbasic/). */
import { registerSearch } from './registry'

registerSearch([
  { kind: 'setting', id: 'netbasic.ping', page: 'network', anchor: 'netbasic.ping', title: 'netbasic.search.ping', crumbs: [], keywords: 'netbasic.search.pingKw', min: 'basic' },
  { kind: 'setting', id: 'netbasic.dns', page: 'network', anchor: 'netbasic.dns', title: 'netbasic.search.dns', crumbs: [], keywords: 'netbasic.search.dnsKw', min: 'basic' }
])
