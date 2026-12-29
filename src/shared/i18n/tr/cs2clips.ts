/** Turkish texts of the "cs2clips" area: Ayarlar › CS2 öldürme klipleri, klip bildirimi ve özetteki öldürme klipleri. */
import type { AreaTranslation } from '../types'
import type { cs2clips as en } from '../en/cs2clips'

export const cs2clips = {
  title: 'CS2 öldürme klipleri',
  intro:
    'Counter-Strike 2’de birini öldürdüğünüzde Vizor kısa bir süre bekler ve OBS’e tekrar oynatma arabelleğini kaydettirir. CS2, öldürmelerinizi Valve’ın resmî Game State Integration özelliğiyle bildirir: CS2 klasöründe küçük bir ayar dosyası. Oyuna hiçbir şey enjekte edilmez ve oyunun belleği hiçbir zaman okunmaz.',
  'chip.on': 'Açık',
  'chip.off': 'Kapalı',

  'enable.title': 'Öldürmelerimin klibini al',
  'enable.desc': 'Yalnızca sizin öldürmeleriniz sayılır; öldükten sonra izlediğiniz oyuncularınki sayılmaz.',

  'status.title': 'Gerekenler',
  'status.cfgPresent': 'CS2 ayar dosyası kurulu.',
  'status.cfgAbsent': 'CS2 ayar dosyası kurulu değil.',
  'status.cfgChanged': 'CS2 klasöründe {name} adlı bir dosya var, ancak onu Vizor yazmadı (ya da dosya değiştirildi). Vizor ona dokunmaz.',
  'status.noCs2': 'Steam kitaplıklarınızda CS2 bulunamadı.',
  'status.findError': 'Vizor CS2’yi arayamadı: {error}',
  'status.obsConnected': 'OBS bağlı ve tekrar oynatma arabelleği çalışıyor.',
  'status.obsReplayOff': 'OBS bağlı, ancak tekrar oynatma arabelleği çalışmıyor. OBS’te başlatın (Tekrar Oynatma Arabelleğini Başlat).',
  'status.obsReplayNone': 'OBS bağlı, ancak tekrar oynatma arabelleği OBS › Ayarlar › Çıkış bölümünde kapalı.',
  'status.obsNotConnected': 'OBS bağlı değil. Ayarlar › OBS Studio bölümünden bağlayın.',
  'status.seen': 'CS2 oyun durumunu en son {time} saatinde gönderdi.',
  'status.notSeen': 'Vizor başladığından beri CS2 hiçbir şey göndermedi. Dosyayı kurduktan sonra CS2’yi başlatın (ya da yeniden başlatın).',
  'status.listening': '127.0.0.1:{port} dinleniyor (yalnızca bu bilgisayar).',
  'status.pending': { one: '{count} öldürme klibi bekliyor…', other: '{count} öldürme klibi bekliyor…' },

  install: 'CS2 dosyasını kur',
  reinstall: 'Yeniden kur',
  installRun: 'CS2 ayar dosyası kuruluyor',
  installDone: 'Kuruldu. Dosyayı okuması için CS2’yi bir kez yeniden başlatın.',
  remove: 'CS2 dosyasını kaldır',
  removeRun: 'CS2 ayar dosyası kaldırılıyor',
  removeDone: 'Kaldırıldı. Vizor yalnızca kendi yazdığı dosyayı sildi.',
  refresh: 'CS2’yi yeniden ara',
  refreshRun: 'CS2 aranıyor',
  restartNote: 'CS2 dosyayı açılırken okur: kurduktan sonra CS2’yi bir kez yeniden başlatın.',

  'delay.title': 'Öldürmeden sonra bekleme',
  'delay.desc': 'Klip, son öldürmenizden bu kadar sonra kaydedilir; böylece hemen sonrası da klipte olur. Bu süre içindeki öldürmeler tek klip olur.',
  'delay.label': 'Öldürmeden sonra bekleme',
  'delay.seconds': { one: '{count} saniye', other: '{count} saniye' },
  'delay.run': 'Bekleme süresi kaydediliyor',
  'multi.title': 'Yalnızca çoklu öldürmeler',
  'multi.desc': 'Yalnızca bekleme süresi içinde iki veya daha fazla öldürme olduğunda klip kaydedin.',
  'multi.run': 'Seçim kaydediliyor',
  'enable.run': 'CS2 klip anahtarı kaydediliyor',

  'recent.title': 'Son öldürme klipleri',
  'recent.none': 'Henüz öldürme klibi yok.',
  'recent.kills': { one: '{count} öldürme', other: '{count} öldürme' },
  'recent.noFile': 'OBS dosyanın adını bildirmedi',
  show: 'Klasörde göster',
  showAria: '{when} klibini klasöründe gösterin',
  showRun: 'Klibin klasörü açılıyor',

  safeMode: 'Güvenli mod: CS2 dosyası bellekte tutulur, hiçbir port açılmaz ve sahte bir CS2 istediğiniz öldürmeleri gönderir.',
  'test.one': 'Deneme öldürmesi gönder',
  'test.two': 'Çift öldürme gönder',
  'test.run': 'Deneme öldürmesi gönderiliyor',

  'toast.title': { one: 'CS2 klibi kaydedildi: {count} öldürme', other: 'CS2 klibi kaydedildi: {count} öldürme' },
  'toast.body': 'OBS, {map} haritasında tekrar oynatma arabelleğini kaydetti.',

  'recap.title': 'CS2 öldürme klipleri',
  'recap.list': { one: '{count} öldürme klibi', other: '{count} öldürme klibi' },

  brokenTitle: 'cs2clips.json okunamıyor',
  reset: 'Bir kopyasını sakla ve sıfırdan başla',
  resetRun: 'CS2 klipleri baştan başlatılıyor',

  'debug.title': 'Hata ayıklama',
  'debug.cfgPath': 'cfg dosyası',
  'debug.port': 'port',
  'debug.lastSeen': 'son gönderim',

  'err.broken': 'cs2clips.json okunamadığı için hiçbir şey değiştirilemez: {error}',
  'err.find': 'Vizor CS2’yi arayamadı: {error}',
  'err.noCs2': 'Steam kitaplıklarınızda CS2 bulunamadı, bu yüzden dosyanın gideceği bir yer yok. CS2’yi Steam ile kurun, ardından “CS2’yi yeniden ara” düğmesine tıklayın.',
  'err.notOurs': '{path} konumunda zaten bir dosya var ve onu Vizor yazmadı. Vizor onun üzerine yazmaz; Vizor’un dosyasını istiyorsanız onu kendiniz kaldırın ya da yeniden adlandırın.',
  'err.changed': '{path} konumundaki dosya Vizor yazdıktan sonra değiştirildi, bu yüzden Vizor onu silmez. Artık istemiyorsanız kendiniz silin.',
  'err.nothingInstalled': 'Vizor bir CS2 dosyası kurmadı, bu yüzden kaldırılacak bir şey yok.',
  'err.listen': 'Vizor {port} portunu dinleyemedi: {error}. Başka bir port seçmek için CS2 dosyasını kaldırıp yeniden kurun.',
  'err.saveFailed': { one: '{count} öldürmelik CS2 klibi kaydedilmedi: {error}', other: '{count} öldürmelik CS2 klibi kaydedilmedi: {error}' },
  'err.noteFailed': 'OBS CS2 klibini kaydetti, ancak Vizor bunu cs2clips.json dosyasına yazamadı: {error}',
  'err.noClip': 'Bu klip artık listede değil.',
  'err.noPath': 'OBS bu klibi nereye kaydettiğini bildirmedi.',
  'err.safeOnly': 'Deneme öldürmeleri yalnızca güvenli modda vardır.',
  'err.notListening': 'Önce “Öldürmelerimin klibini al” seçeneğini açın ve CS2 dosyasını kurun.',

  'files.label': 'CS2 öldürme klipleri (Ayarlar)',
  'files.summary': { one: '{count} öldürme klibi kaydedildi', other: '{count} öldürme klibi kaydedildi' },
  'files.on': 'açık',
  'files.off': 'kapalı',

  'search.card': 'CS2 öldürme klipleri',
  'search.delay': 'CS2 öldürmesinden sonra bekleme',
  'search.multi': 'Yalnızca CS2 çoklu öldürmeleri',
  'search.kw': 'cs2, counter-strike, csgo, öldürme, kill, klip, klipler, öne çıkan, çoklu öldürme, frag, gsi, game state integration, obs, tekrar oynatma arabelleği'
} as const satisfies AreaTranslation<typeof en>
