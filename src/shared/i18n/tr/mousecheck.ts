/** Turkish texts of the "mousecheck" area: exactly the keys of ../en/mousecheck.ts. Style guide and glossary: docs/I18N.md. */
import type { AreaTranslation } from '../types'
import type { mousecheck as en } from '../en/mousecheck'

export const mousecheck = {
  'view.label': 'Fare ve kumanda',
  'view.sub': 'Farenizin raporlama hızını test edin ve bağlı kumandaları görün.',

  'ui.mouseTitle': 'Fare',
  'ui.lastTest': 'Son test: {at}',
  'ui.notTested': 'Henüz test edilmedi',
  'ui.hz': '{hz} Hz',
  'ui.steady': 'istikrarlı · ±{jitter} ms',
  'ui.uneven': 'düzensiz · ±{jitter} ms',
  'ui.test': 'Faremi test et',
  'ui.hint': 'Düğmeye basın, sonra fareyi 5 saniye boyunca bu pencerenin üzerinde daireler çizerek hareket ettirin.',
  'ui.moving': 'Fareyi bu pencerenin üzerinde daireler çizerek hareket ettirmeye devam edin…',
  'ui.tooLittle': 'Çok az hareket kaydedildi. Yeniden test edin ve 5 saniyenin tamamında fareyi bu pencerenin üzerinde hareket ettirin.',
  'ui.unsupported': 'Bu pencere farenin ham raporlarını okuyamıyor, bu yüzden test çalışamıyor.',
  'ui.lowNote': "500 Hz'in altında. Farenizin kendi yazılımında 1000 Hz seçin, sonra yeniden test edin.",
  'ui.padsTitle': 'Kumandalar',
  'ui.padSlot': '{slot}. yuvadaki kumanda',
  'ui.connected': 'bağlı',
  'ui.noPads': 'Bağlı Xbox uyumlu kumanda yok.',
  'ui.padNote': "Vizor bir kumandanın raporlama hızını ölçemez: Windows'un kumanda arayüzü (XInput) bunu bildirmez. Yalnızca Xbox uyumlu kumandalar listelenir.",
  'ui.padsRefresh': 'Yeniden denetle',
  'ui.padsError': 'Kumandalar okunamadı: {error}',

  'doc.title': 'Fare raporlama hızı',
  'doc.notTested': 'Fareniz henüz test edilmedi. Doktor › Fare ve kumanda bölümü bunu 5 saniyede ölçer.',
  'doc.ok': 'Fareniz {hz} Hz ile çalışıyor ({at} tarihinde test edildi).',
  'doc.low': 'Fareniz {hz} Hz ile çalışıyor ({at} tarihinde test edildi). 500 Hz altında işaretçi hızlı oyunlarda daha büyük adımlarla hareket eder.',
  'doc.lowTodo': 'Farenizin kendi yazılımında raporlama hızını (polling rate) 1000 Hz yapın, sonra Doktor › Fare ve kumanda bölümünde yeniden test edin.',
  'doc.loadError': 'Kaydedilen fare testi okunamadı: {error}',
  'doc.loadErrorTodo': "Vizor'u kapatın, Vizor veri klasöründeki mouse-check.json dosyasını silin, sonra farenizi yeniden test edin.",

  'files.label': 'Fare testi',
  'files.last': 'Son test: {hz} Hz',
  'files.none': 'Henüz test edilmedi',

  'search.title': 'Faremi test et (raporlama hızı)',
  'search.kw': 'fare, raporlama hızı, yoklama hızı, hz, titreşim, kumanda, oyun kumandası, gamepad'
} as const satisfies AreaTranslation<typeof en>
