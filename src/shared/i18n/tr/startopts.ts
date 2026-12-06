/** Turkish texts of the "startopts" area: Ayarlar › Başlangıç, oturum açıldıktan sonraki bekleme simgesi, oturum açma öğesi hataları. */
import type { AreaTranslation } from '../types'
import type { startopts as en } from '../en/startopts'

export const startopts = {
  title: 'Başlangıç',
  withWindows: 'Windows ile başlat',
  withWindowsDesc: 'Windows’ta oturum açtığınızda Vizor başlar.',
  safeMode: 'Güvenli mod: Windows ile başlatma değiştirilmez.',
  loginWindow: 'Vizor Windows ile başladığında',
  loginWindowDesc: 'Yalnızca oturum açılışındaki başlatma için.',
  'loginWindow.tray': 'Tepside gizli',
  'loginWindow.window': 'Pencereyi aç',
  delay: 'Başlamadan önce bekle',
  delayDesc: 'Oturum açtıktan sonra Vizor, işlerine (oyun algılama, motorlar, ağ denetimleri, mikrofon) başlamadan önce bu kadar bekler; böylece Windows daha erken hazır olur. Tepsi simgesi kalan süreyi gösterir ve Şimdi başlat seçeneği sunar.',
  'delay.off': 'Kapalı',
  'delay.seconds': '{seconds} sn',
  manualMinimised: 'Vizor’u kendim açtığımda küçültülmüş aç',
  manualMinimisedDesc: 'Vizor’u Başlat menüsünden veya bir kısayoldan açtığınızda pencere tepside kalır. Windows ile başlatma yukarıdaki seçeneğe uyar.',
  save: 'Başlangıç seçeneklerini kaydet',
  loadError: 'Başlangıç seçenekleri okunamadı. Bu düzeltilene kadar Vizor beklemeden ve tepside gizli başlar.',
  reset: 'Bir kopyasını sakla ve sıfırdan başla',
  resetRun: 'Başlangıç seçeneklerini sıfırla',
  resetDone: 'Başlangıç seçenekleri sıfırlandı. Eski dosya saklandı.',

  'tray.startingIn': '{seconds} sn içinde başlıyor',
  'tray.startNow': 'Şimdi başlat',
  'tray.open': '{app} uygulamasını aç',
  'tray.quit': 'Çıkış',

  'loginItem.failed': 'Windows, Windows ile başlatma değişikliğini kabul etmedi: {error}',
  'loginItem.refusedOn': 'Windows, Windows ile başlatmayı açmadı. Bu bilgisayardaki bir ilke veya güvenlik programı bunu engelliyor olabilir.',
  'loginItem.refusedOff': 'Windows, Windows ile başlatmayı kapatmadı. Bu bilgisayardaki bir ilke veya güvenlik programı bunu engelliyor olabilir; Görev Yöneticisi › Başlangıç uygulamaları bölümünden de kapatabilirsiniz.',

  'files.label': 'Ayarlar › Başlangıç (Vizor’un oturum açılışında nasıl açılacağı, başlamadan önceki bekleme)',

  'search.withWindows': 'Windows ile başlat',
  'search.loginWindow': 'Vizor’un oturum açılışında nasıl açılacağı',
  'search.delay': 'Oturum açtıktan sonra başlamadan önce bekle',
  'search.kw': 'başlangıç, windows ile başlat, oturum açma, giriş, açılış, tepsi, gizli, gecikme, bekle, yavaş açılış, küçültülmüş'
} as const satisfies AreaTranslation<typeof en>
