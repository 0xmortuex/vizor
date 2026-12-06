/** English texts of the "netbasic" area: the Network page in Basic (pages/netbasic/, search/entries-netbasic.ts). */
import type { AreaCatalog } from '../types'

export const netbasic = {
  sub: 'Fix a connection that will not work, see if your internet is fine for playing, and which DNS you use. Switch to Advanced for ping graphs, the quality monitor, DNS switching, checks and reports.',
  'ping.title': 'Connection',
  'ping.to': 'Pinging {label} once per second while this page is open.',
  'status.waiting': 'Measuring',
  'status.offline': 'No connection',
  'status.unstable': 'Unstable',
  'status.slow': 'Slow',
  'status.good': 'Good',
  'statusText.waiting': 'The first replies are on their way.',
  'statusText.offline': 'Nothing is answering. Check your cable or Wi-Fi, or restart your modem.',
  'statusText.unstable': 'Replies are getting lost or jumping around. Games may lag or stutter.',
  'statusText.slow': 'Your connection works, but replies take long. Online games may feel delayed.',
  'statusText.good': 'Your connection is fine for playing.',
  'dns.title': 'DNS',
  'dns.using': 'Using: {providers}',
  'dns.automatic': "your internet provider's DNS (automatic)",
  'dns.custom': 'DNS servers set by hand',
  'dns.none': 'No DNS server is set on the connected adapters.',
  'dns.changed': 'Vizor changed your DNS. Restore it to go back to what you had before.',
  'dns.readFailed': 'Could not read which DNS is in use. Press Refresh to try again.',
  'debug.adaptersAria': 'Raw DNS data of each adapter',
  'debug.pingTitle': 'Raw ping statistics',
  'search.ping': 'Connection status (ping)',
  'search.pingKw': 'ping, connection, internet, lag, latency, online, offline, status, packet loss',
  'search.dns': 'DNS in use',
  'search.dnsKw': 'dns, dns server, cloudflare, google, quad9, restore dns, provider'
} as const satisfies AreaCatalog
