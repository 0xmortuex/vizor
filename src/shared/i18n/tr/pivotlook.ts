/** Turkish texts of the "pivotlook" area: kış temaları, ana pencerede kar ve Ayarlar › Hakkında (Pivot'tan esinlenildi). */
import type { AreaTranslation } from '../types'
import type { pivotlook as en } from '../en/pivotlook'

export const pivotlook = {
  'snow.title': 'Kar',
  'snow.desc': 'Kar yalnızca Vizor penceresinin içinde yağar, asla bir oyunun üstünde değil. Vizor küçültülmüşken ya da tepsideyken ve bir oyun çalışırken durur.',
  'snow.autoOn': 'Otomatik: bir kış teması seçtiğiniz için az kar yağıyor.',
  'snow.autoOff': 'Otomatik: kar yalnızca bir kış temasıyla yağar.',
  'snow.pausedMotion': 'Duraklatıldı: Windows\'ta animasyon efektleri kapalı.',
  'snow.pausedGame': 'Bir oyun çalışırken duraklatılır.',
  'snow.noCanvas': 'Pencere karı çizemedi (2D tuval yok).',
  'snow.auto': 'Otomatik',
  'snow.off': 'Kapalı',
  'snow.light': 'Az',
  'snow.medium': 'Orta',
  'snow.heavy': 'Çok',
  'winter.title': 'Kış temaları',
  'winter.desc': 'Kar bölümünde başka bir seçim yapmazsanız bu temalarla az kar yağar.',
  'about.title': 'Hakkında',
  'about.credit': 'Bazı özellikler aligorgu10\'un Pivot uygulamasından esinlenmiştir',
  'kw.snow': 'kar, kar yağışı, kış, yılbaşı, yağan, tane, animasyon, efekt',
  'kw.winter': 'kış, yılbaşı, yeni yıl, buz, ayaz, kar, mevsim, tema, mavi, yeşil, kırmızı',
  'kw.about': 'hakkında, sürüm, emeği geçenler, pivot, aligorgu10'
} as const satisfies AreaTranslation<typeof en>
