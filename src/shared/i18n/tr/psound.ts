/** Turkish texts of the "psound" area: sayfa düzeninde Ses sayfası (pages/Audio, 2.4.43). */
import type { AreaTranslation } from '../types'
import type { psound as en } from '../en/psound'

export const psound = {
  pageSub: 'Mikrofonunuz, sesleriniz, ses değiştirici ve her uygulamanın ses düzeyi.',
  'mic.sec.voice': 'Sesiniz',
  'mic.sec.voiceSub': 'Bir ses seçin, ardından kullanacağı cihazları.',
  'mic.sec.ptt': 'Bas-konuş',
  'mic.sec.pttSub': 'Bir tuşu basılı tutana kadar mikrofonunuz her yerde kapalı kalır.',
  'mic.sec.check': 'Kontrol',
  'mic.sec.checkSub': 'Sesinizi dinleyin ve oyun başına bir ön ayar seçin.',
  'mic.sec.engine': 'Motor',
  'mic.sec.engineSub': 'Başlangıç, Mic Boost’tan içe aktarma ve motor dosyası.',
  'sb.sec.sounds': 'Sesleriniz',
  'sb.sec.soundsSub': 'Sesler hem görüşmeye hem kulaklığınıza çalar.',
  'sb.sec.overlay': 'Oyun içi katman',
  'sb.sec.overlaySub': 'Ses düğmeleriniz oyunun üzerinde.',
  'mixer.nav': 'Uygulama ses düzeyi grupları',
  'mixer.view.volumes': 'Ses düzeyleri',
  'mixer.view.volumesSub': 'Her uygulamanın ses düzeyi ve oyun başına bir kural.',
  'mixer.view.devices': 'Cihazlar',
  'mixer.view.devicesSub': 'Her uygulamayı kendi çıkış cihazına gönderin.',
  'mixer.view.limiter': 'Sınırlayıcı',
  'mixer.view.limiterSub': 'Ani yüksek sesleri kısar.',
  'mixer.view.eq': 'Ekolayzer',
  'mixer.view.eqSub': 'Oyun EQ ön ayarları ve kulaklığınız için bir düzeltme.',
  'mixer.view.crackle': 'Cızırtı',
  'mixer.view.crackleSub': 'Cızırtı ve patlamaların arkasındaki sürücüyü bulun.',
  // planc step 4: Ses sayfasının yan listesi
  'view.microphoneSub': 'Sesiniz, cihazları ve bas-konuş.',
  'view.voicefxSub': 'Sesinize efektler ve metin okuma.',
  'view.soundboardSub': 'Seslerinizi görüşmeye çalın.',
  'view.appDevices': 'Uygulama cihazları',
  'view.routingSub': 'Sesinizin ve seslerinizin nereye gittiği.',
  'view.hotkeysSub': 'Mikrofon ve sesleriniz için tuşlar.',
  'vfx.sec.changer': 'Ses değiştirici',
  'vfx.sec.changerSub': 'VB-Cable ile mikrofonunuza efektler ve daha temiz takım arkadaşları.',
  'vfx.sec.tts': 'Metin okuma',
  'vfx.sec.ttsSub': 'Yazın, görüşmedekiler duysun.'
} satisfies AreaTranslation<typeof en>
