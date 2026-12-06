/** Turkish texts of the "shell" area: exactly the keys of ../en/shell.ts. Style guide and glossary: docs/I18N.md. */
import type { AreaTranslation } from '../types'
import type { shell as en } from '../en/shell'

export const shell = {
  skipToPage: 'Sayfaya atla',
  safeModeBadge: 'Güvenli mod: sistemde değişiklik yapılmaz',
  minimize: 'Simge durumuna küçült',
  maximize: 'Ekranı kapla veya önceki boyutuna getir',
  closeLabel: 'Sistem tepsisine küçült',
  closeTitle: 'Sistem tepsisine küçült (uygulama çalışmaya devam eder)',
  sidebarLabel: 'Ana menü',
  active: 'Etkin',
  activeSr: '(etkin)',
  'nav.dashboard': 'Genel bakış',
  'nav.games': 'Oyunlar',
  'nav.library': 'Kitaplık',
  'nav.bypass': 'Bypass',
  'nav.boost': 'Oyun hızlandırma',
  'nav.network': 'Ağ',
  'nav.overlay': 'Oyun içi gösterge',
  'nav.crosshair': 'Nişangah',
  'nav.gamma': 'Gama aydınlatma',
  'nav.audio': 'Ses',
  'nav.battery': 'Pil',
  'nav.screen': 'Ekran',
  'nav.tools': 'Araçlar',
  'nav.doctor': 'Doktor',
  'nav.sessions': 'Oturumlar',
  'nav.settings': 'Ayarlar'
} satisfies AreaTranslation<typeof en>
