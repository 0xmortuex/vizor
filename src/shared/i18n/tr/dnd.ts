/** Turkish texts of the "dnd" area: Ayarlar > Bildirimler içindeki "Oynarken sessiz" (src/main/quiet-play.ts). */
import type { AreaTranslation } from '../types'
import type { dnd as en } from '../en/dnd'

export const dnd = {
  'card.heading': 'Siz oynarken',
  'card.quiet': 'Oynarken sessiz',
  'card.quietDesc': 'Bir oyun açıkken Vizor’un bildirimleri ekrana çıkmaz, zilde bekler. Son oyununuzu kapattığınızda tek bir bildirim kaç tane geldiğini söyler.',
  'card.always': 'Oynarken de her zaman gösterilir: {list}.',
  'card.windows': 'Windows, siz oynarken diğer uygulamaları da susturabilir. Windows Ayarları › Sistem › Bildirimler’de "Rahatsız etmeyin modunu otomatik olarak aç" bölümünü açın ve "Oyun oynarken" seçeneğini işaretleyin. Vizor, Windows’un Rahatsız etmeyin modunu sizin yerinize açıp kapatmaz: Windows’ta bir uygulamanın bunu yapması için desteklenen bir yol yoktur.',
  'card.openWindows': 'Windows bildirim ayarlarını açın',
  'card.openWindowsRun': 'Windows bildirim ayarlarını açma',
  'summary.title': { one: 'Siz oynarken: {count} bildirim', other: 'Siz oynarken: {count} bildirim' },
  'summary.body': 'Vizor’daki zilde okumak için tıklayın.',
  'search.title': 'Oynarken sessiz',
  'search.kw': 'sessiz, rahatsız etmeyin, odak, sustur, bildirimleri kapat, oynarken, oyun, açılır bildirim'
} as const satisfies AreaTranslation<typeof en>
