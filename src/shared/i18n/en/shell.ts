/** English texts of the "shell" area: title bar, sidebar and page names (components/Shell.tsx, main.tsx). */
import type { AreaCatalog } from '../types'

export const shell = {
  skipToPage: 'Skip to the page',
  safeModeBadge: 'Safe mode: no system changes',
  minimize: 'Minimize',
  maximize: 'Maximize or restore',
  closeLabel: 'Close to tray',
  closeTitle: 'Close to tray (the app keeps running)',
  sidebarLabel: 'Main',
  active: 'Active',
  activeSr: '(active)',
  'nav.dashboard': 'Dashboard',
  'nav.games': 'Games',
  'nav.library': 'Library',
  'nav.bypass': 'Bypass',
  'nav.boost': 'Game boost',
  'nav.network': 'Network',
  'nav.overlay': 'Overlay',
  'nav.crosshair': 'Crosshair',
  'nav.gamma': 'Gamma light',
  'nav.audio': 'Audio',
  'nav.battery': 'Battery',
  'nav.screen': 'Screen',
  'nav.tools': 'Tools',
  'nav.doctor': 'Doctor',
  'nav.sessions': 'Sessions',
  'nav.settings': 'Settings'
} as const satisfies AreaCatalog
