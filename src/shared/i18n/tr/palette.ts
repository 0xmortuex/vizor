/** Turkish texts of the "palette" area: exactly the keys of ../en/palette.ts. Style guide and glossary: docs/I18N.md. */
import type { AreaTranslation } from '../types'
import type { palette as en } from '../en/palette'

export const palette = {
  // The sentence interpreter only understands English, so the example stays in English.
  reading: 'Cümleniz okunuyor...',
  'keywords.dashboard': 'ana sayfa, hazır, durum, pano',
  'keywords.games': 'oyun ekle, profiller',
  'keywords.library': 'hazır ayarlar, öneriler, katalog',
  'keywords.bypass': 'engel aşma, erişim engeli, dpi',
  'keywords.boost': 'hız, uygulamaları kapat, öncelik, güç planı, performans',
  'keywords.network': 'gecikme, paket kaybı, bağlantı, internet',
  'keywords.overlay': 'kare hızı, istatistik, overlay',
  'keywords.crosshair': 'nişan, artı, imleç',
  'keywords.gamma': 'parlaklık, karanlık oyunlar, karşıtlık, kontrast',
  'keywords.audio': 'mikrofon, ses, gürültü, giriş, sesler, ses klipleri, kısayol sesleri',
  'keywords.battery': 'kulaklık, fare, şarj, kablosuz, düşük pil',
  'keywords.screen': 'çözünürlük, gerilmiş, özel çözünürlük, nvidia, göz koruma, mavi ışık, filtre, canlılık, keskinlik, vizor',
  'keywords.tools': 'temizle, gereksiz dosyalar, disk, alan, bellek, başlatıcılar',
  'keywords.doctor': 'kontrol, sorunlar, yedek, geri yükle, tanılama, düzelt',
  'keywords.sessions': 'geçmiş, oyun süresi, çökme',
  'keywords.settings': 'tema, kısayol tuşları, yönetici yardımcısı, zapret klasörü, basit, gelişmiş, mod, dil'
} satisfies AreaTranslation<typeof en>
