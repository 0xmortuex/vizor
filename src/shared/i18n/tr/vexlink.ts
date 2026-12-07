/** Turkish texts of the "vexlink" area: Ayarlar › Vex bağlantısı ("Ne oynadığımı Vex'e bildir"), dosyası ve hataları. */
import type { AreaTranslation } from '../types'
import type { vexlink as en } from '../en/vexlink'

export const vexlink = {
  title: 'Vex bağlantısı',
  toggle: 'Ne oynadığımı Vex’e bildir',
  desc: 'Vizor oyunlarınızdan birinin çalıştığını gördüğünde Vex kendi Oyun modunu açar. OBS yayın yaparken Vex kendi Yayıncı modunu açar. İkisi bittiğinde Vex bunları eski haline getirir. Vizor yalnızca Vex’in okuduğu küçük bir dosya yazar; Vex’te kendi “Vizor bağlantısı” ayarınızın da açık olması gerekir.',
  safeMode: 'Güvenli mod: dosya yazılmaz, bu yüzden bu bilgisayardaki Vex bu deneme çalışmasına tepki vermez. Yazılacak olan aşağıda gösterilir.',
  off: 'Kapalı: Vex’e hiçbir şey bildirilmez.',
  starting: 'Başlatılıyor…',
  nothing: 'Vex’e bildirilen: çalışan oyun yok.',
  game: 'Vex’e bildirilen: {game} çalışıyor.',
  streaming: 'OBS yayın yapıyor: Vex kendi Yayıncı modunu açar.',
  recording: 'OBS kayıt yapıyor.',
  scene: 'Sahne: {name}',
  writtenAt: 'En son {time} saatinde yazıldı.',
  wouldWriteAt: 'En son {time} saatinde bakıldı (güvenli modda yazılmaz).',
  notSeen: 'Vizor verilerini başka bir klasörde tutuyor, bu yüzden Vex bu dosyayı görmez. Vex yalnızca {path} dosyasını okur.',
  errorTitle: 'Vex için dosya yazılamadı',
  loadError: 'Vex bağlantısı ayarı okunamadı. Bu düzeltilene kadar kapalı kalır.',
  reset: 'Bir kopyasını saklayıp baştan başlayın',
  resetRun: 'Vex bağlantısı ayarını sıfırla',
  resetDone: 'Vex bağlantısı ayarı sıfırlandı. Eski dosya saklandı.',
  save: 'Vex bağlantısını kaydet',
  'debug.file': 'Yazıldığı yer',
  'debug.vexReads': 'Vex’in okuduğu yer',
  'debug.content': 'Son dosya',

  'err.write': '{path} yazılamadı: {error}',
  'err.input': 'Vizor’un Vex’e bildireceği bilgi Vex dosya biçimine uymuyor ({problem}).',
  'err.clipsDir': 'Klip klasörü tam bir yol olmalıdır.',
  'err.tooBig': 'Dosya {bytes} bayt olurdu; bu, Vex’in okuduğu {max} bayttan fazla.',

  'files.label': 'Ayarlar › Vex bağlantısı (anahtar)',
  'files.bridgeLabel': 'Vex bağlantısı dosyası (Vizor’un şu anda Vex’e bildirdiği)',
  'files.on': 'Açık',
  'files.off': 'Kapalı',
  'files.game': 'Oyun: {game}',
  'files.noGame': 'Çalışan oyun yok',

  'search.title': 'Ne oynadığımı Vex’e bildir',
  'search.kw': 'vex, tarayıcı, oyun modu, yayıncı modu, yayın, bağlantı, köprü, vex’e bildir, vizor bağlantısı'
} as const satisfies AreaTranslation<typeof en>
