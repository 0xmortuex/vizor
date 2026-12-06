/** Turkish texts of the "updates" area: exactly the keys of ../en/updates.ts. Style guide and glossary: docs/I18N.md. */
import type { AreaTranslation } from '../types'
import type { updates as en } from '../en/updates'

export const updates = {
  'card.title': 'Güncellemeler',
  'card.current': 'Kullandığınız sürüm: {version}.',

  'phase.safeMode': 'Güvenli modda güncelleme aranmaz ve hiçbir şey yüklenmez.',
  'phase.notPackaged': 'Güncellemeler yalnızca yüklü uygulamada çalışır.',
  'phase.idle': 'Vizor başladığından beri henüz denetlenmedi.',
  'phase.checking': 'Güncelleme aranıyor...',
  'phase.downloading': 'Sürüm {version} arka planda indiriliyor: {percent}',
  'phase.current': 'En yeni sürümü kullanıyorsunuz.',
  'phase.readyTitle': 'Güncelleme hazır — yüklemek için yeniden başlatın',
  'phase.readyText': 'Sürüm {version} indirildi ve denetlendi. Windows bir kez yönetici izni ister; Vizor kapanır, güncellenir ve yeniden başlar.',

  'error.title': 'Güncelleme yapılamadı',
  'error.kind.offline': 'İnternet bağlantısı yok veya GitHub\'a ulaşılamadı. Bağlantınızı denetleyip yeniden deneyin.',
  'error.kind.rate-limit': 'GitHub şu anda istekleri sınırlıyor. Bir saat sonra yeniden deneyin.',
  'error.kind.checksum': 'İndirilen yükleyici yayımlanan sağlama toplamıyla eşleşmediği için yüklenmedi. Daha sonra yeniden deneyin.',
  'error.kind.signature': 'İndirilen yükleyici Vizor\'un yayıncısı tarafından imzalanmadığı için yüklenmedi.',
  'error.kind.no-release': 'GitHub\'da bu güncelleme kanalı için henüz bir sürüm yok.',
  'error.kind.install': 'Yükleyici başlatılamadı. Bunun yerine yükleyiciyi GitHub\'daki sürümler sayfasından indirebilirsiniz.',
  'error.kind.other': 'Güncelleyici bir sorun bildirdi:',
  'error.when': 'Zaman: {time}.',
  'error.safeMode': 'Güvenli mod ağa bağlanmaz ve hiçbir şey yüklemez.',
  'error.notPackaged': 'Güncellemeler yalnızca yüklü uygulamada çalışır, geliştirme çalıştırmasında çalışmaz.',
  'error.notReady': 'Yüklemeye hazır, indirilmiş bir güncelleme yok.',
  'error.installNotStarted': 'Güncelleme yükleyicisi başlatılamadı.',

  'button.check': 'Güncellemeleri denetle',
  'button.install': 'Yüklemek için yeniden başlat',
  'button.changes': 'Tüm değişiklikleri gör',
  'run.check': 'Güncellemeleri denetle',
  'run.install': 'Güncellemeyi yükle',
  'run.save': 'Güncelleme ayarlarını kaydet',

  'auto.title': 'Otomatik denetle',
  'auto.desc': 'Vizor her başladığında güncelleme arar ve arka planda indirir. Siz Yüklemek için yeniden başlat\'a tıklayana kadar hiçbir şey yüklenmez.',
  'channel.title': 'Güncelleme kanalı',
  'channel.desc': 'Beta, herkese yayımlanmadan önce deneme sürümlerini de sunar.',
  'channel.stable': 'Kararlı',
  'channel.beta': 'Beta',

  'debug.phase': 'Güncelleyici durumu',
  'debug.lastCheck': 'Son denetim',
  'debug.never': 'Hiç',
  'debug.feed': 'Kaynak',
  'debug.errorCode': 'Hata kodu',
  'debug.errorRaw': 'Ham hata',
  'debug.none': 'Yok',

  'broken.title': 'updates.json okunamadı',
  'broken.reset': 'Bir kopyasını sakla ve sıfırdan başla',
  'broken.resetRun': 'updates.json dosyasını sıfırla',
  'broken.resetDone': 'Bir kopya saklandı ve güncelleme ayarları sıfırdan başlıyor.',

  'changes.title': 'Tüm değişiklikler',
  'changes.close': 'Kapat',
  'changes.version': 'Sürüm {version}',
  'changes.versionDate': 'Sürüm {version}, {date}',
  'changes.empty': 'Bu sürümle birlikte gelen sürüm notu yok.',
  'changes.englishOnly': 'Bu sürümün notları yalnızca İngilizce.',

  'whatsNew.title': 'Vizor {version} sürümündeki yenilikler',
  'whatsNew.dismiss': 'Kapat',
  'whatsNew.dismissLabel': 'Sürüm {version} yeniliklerini kapat',
  'whatsNew.dismissRun': 'Yenilikleri kapat',
  'whatsNew.seeAll': 'Tüm değişiklikleri gör',
  'whatsNew.missing': 'Bu sürümün değişiklik günlüğünde bir girdisi yok.',

  'search.updates': 'Güncellemeler',
  'search.check': 'Güncellemeleri denetle',
  'search.auto': 'Güncellemeleri otomatik denetle',
  'search.channel': 'Güncelleme kanalı',
  'kw.updates': 'güncelleme, güncellemeler, yeni sürüm, yükseltme, indir, yükle, sürüm, sürüm notları, değişiklik günlüğü, yenilikler',
  'kw.check': 'güncellemeleri denetle, şimdi güncelle, yeni sürüm, yükselt',
  'kw.auto': 'otomatik güncelleme, başlangıçta denetle, güncellemeleri kapat',
  'kw.channel': 'beta, kararlı, kanal, ön sürüm, deneme sürümü',

  'doctor.label': 'Güncellemeler: otomatik denetim ve yenilikler kartı',
  'doctor.autoOn': 'Otomatik denetliyor',
  'doctor.autoOff': 'Otomatik denetim kapalı',
  'doctor.channel': 'Kanal: {channel}'
} satisfies AreaTranslation<typeof en>
