/** Turkish texts of the "screen" area: exactly the keys of ../en/screen.ts. Wording follows Vizor where it had one. */
import type { AreaTranslation } from '../types'
import type { screen as en } from '../en/screen'

export const screen = {
  // pages/Screen.tsx
  title: 'Ekran',
  sub: 'Çözünürlük, göz koruma ve görüntü filtresi, Vizor’dan.',
  loading: 'Ekran okunuyor',
  loadFailed: 'Ekran okunamadı',
  resetBroken: 'screen.json dosyasını yeniden başlat',

  // resolution card
  'res.title': 'Ekran çözünürlüğü',
  'res.sub': 'Yıldızlı olanlar en üstte durur. Ekranınızdan dar bir boyut ekranı dolduracak şekilde gerilir.',
  'res.now': 'Şu an {width} × {height}, {hz} Hz',
  'res.apply': 'Uygula',
  'res.inUse': 'Kullanımda',
  'res.goBack': 'Geri dön',
  'res.goBackTo': '{size} çözünürlüğüne geri dön',
  'res.star': '{size} en üstte dursun',
  'res.unstar': '{size} artık en üstte durmasın',
  'res.remove': '{size} sil',
  'res.removeConfirm': '{size} listeden silinsin mi?',
  'res.custom': 'Özel',
  'res.stretched': 'gerilmiş',
  'res.notListed': 'Windows listesinde yok',
  'res.maxHz': '{hz} Hz’e kadar',
  'res.addTitle': 'Çözünürlük ekle',
  'res.width': 'Genişlik',
  'res.height': 'Yükseklik',
  'res.add': 'Ekle',
  'res.addHint': 'Genişlik 8’in katına yuvarlanır. Windows’un listelemediği bir boyut, uygulandığında NVIDIA özel çözünürlüğü olarak eklenir.',
  'res.noNvidia': 'NVIDIA sürücüsü yanıt vermedi; yalnızca Windows’un listelediği boyutlar kullanılabilir.',
  'res.safeMode': 'Güvenli mod: ekran değiştirilmez, örnek bir ekran gösterilir.',
  'res.applying': 'Çözünürlüğü değiştir',
  'res.saving': 'Çözünürlük listesini kaydet',

  // errors from the main process
  'res.unreadable': 'Ekran modları okunamadı: {error}',
  'res.outOfRange': 'Çözünürlük 640 × 480 ile 7680 × 4320 arasında olmalı.',
  'res.already': '{size} zaten listede.',
  'res.full': 'Listede en fazla {max} çözünürlük olabilir.',
  'res.notListedNoNvidia': 'Windows bu ekran için {size} boyutunu listelemiyor ve NVIDIA sürücüsü olmadan eklenemez.',
  'res.stillMissing': '{size} NVIDIA ile eklendi ama Windows hâlâ listelemiyor.',
  'res.failed': 'Windows {size} çözünürlüğüne geçmedi (kod {code}).',
  'res.noPrevious': 'Geri dönülecek eski çözünürlük yok.',
  'nv.unavailable': 'NVIDIA sürücüsü yanıt vermedi.',
  'nv.noDisplay': 'NVIDIA sürücüsü ana ekranı tanımıyor.',
  'nv.missingFunction': 'Bu NVIDIA sürücüsünde {id} işlevi yok.',
  'nv.timing': 'NVIDIA bu boyut için bu yenileme hızında zamanlama hesaplayamadı (kod {code}).',
  'nv.tryFailed': 'NVIDIA özel çözünürlüğü kabul etmedi (kod {code}).',
  // doctor/data-files.ts
  'files.label': 'Ekran: çözünürlük listesi',
  'files.defaults': 'Varsayılan çözünürlük listesi',
  'files.list': 'Listedeki çözünürlükler: {count}',
  'nv.saveFailed': 'NVIDIA özel çözünürlüğü kaydedemedi (kod {code}).'
} as const satisfies AreaTranslation<typeof en>
