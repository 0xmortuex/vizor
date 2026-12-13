/** Turkish texts of the "phealth" area (same keys as en/phealth.ts). */
import type { AreaTranslation } from '../types'
import type { phealth as en } from '../en/phealth'

export const phealth: AreaTranslation<typeof en> = {
  // Doctor
  'doc.sub': 'Bu bilgisayarın ve Vizor’un oyuna hazır olup olmadığını denetler. Yalnızca okur.',
  'doc.heroLabel': 'Sağlık sonucu',
  'doc.eyebrow': 'Bilgisayar sağlığı',
  'doc.nav': 'Doktor grupları',
  'doc.view.checks': 'Denetimler',
  'doc.view.checksSub': 'Önce sorunlar. Gelişmiş düzey geçenleri de listeler.',
  'doc.view.audio': 'Ses cihazları',
  'doc.view.audioSub': 'Bağlantısı kopan kulaklıklar ve Windows’un açmadığı mikrofonlar.',
  'doc.view.stutter': 'Takılma ve sürücüler',
  'doc.view.stutterSub': 'Takılmaya yol açan sürücüyü bulun, ekran kartı sürücünüzü denetleyin.',
  'doc.view.pc': 'Bu bilgisayar',
  'doc.view.pcSub': 'Donanımınız ve hangi özelliklerin çalıştığı.',
  'doc.view.backup': 'Yedek',
  'doc.view.backupSub': 'Vizor ayarlarınız, oyunlarınız ve seslerinizle tek bir dosya.',
  'doc.view.history': 'Geçmiş',
  'doc.view.historySub': 'Geçmiş denetimler ve Vizor’un bir değişiklikten önce aldığı geri yükleme noktaları.',
  'doc.allGood': 'Düzeltilecek bir şey yok. Gelişmiş düzey tüm denetimleri listeler.',

  // Battery
  'bat.sub': 'Kablosuz kulaklığınız ve fareniz: düzey, kalan süre ve düşük pil uyarısı.',
  'bat.heroLabel': 'Pil durumu',
  'bat.eyebrow': 'Kablosuz cihazlar',
  'bat.allOff': 'Şu anda açık cihaz yok',
  'bat.sec.devices': 'Cihazlar',
  'bat.sec.devicesSub': 'Her cihazın düzeyi ve ne kadar dayandığı.',
  'bat.sec.notices': 'Bildirimler',
  'bat.sec.noticesSub': 'Vizor’un neyi okuduğu ve size ne zaman haber verdiği.',
  'bat.readDesc': 'Yalnızca okur: cihazda hiçbir şey değiştirilmez.',
  'bat.taskbarDesc': 'Saatin yanında her cihaz için bir simge.',

  // Tools
  'tools.sub': 'Gereksiz dosyalar, disk alanı, bellek, başlangıç uygulamaları ve Güvenli Çalıştır.',
  'tools.nav': 'Araçlar',
  'tools.view.cleanerSub': 'Seçtiğiniz geçici dosyaları ve önbellekleri silin.',
  'tools.view.spaceSub': 'Bir sürücüyü hangi klasörlerin doldurduğunu görün.',
  'tools.view.memorySub': 'Belleğinizi şu anda ne kullanıyor.',
  'tools.view.startupSub': 'Windows ile neyin başlayacağını seçin.',
  'tools.view.saferunSub': 'Bilinmeyen bir dosyayı Windows Sandbox içinde deneyin.',
  'tools.view.launchers': 'Yüklü araçlar',
  'tools.view.launchersSub': 'Bu bilgisayarda bulunan üretici araçlarını açın.',

  // Sessions
  'sess.sub': 'Oyunlarınızın her çalışması ve her şeyin geri alınıp alınmadığı.',
  'sess.heroLabel': 'Oyun süresi',
  'sess.eyebrow': 'Bu hafta',
  'sess.nav': 'Oturum grupları',
  'sess.view.overview': 'Oyun süresi',
  'sess.view.overviewSub': 'Oyun başına süre ve oyun günlüğünüz.',
  'sess.view.history': 'Geçmiş',
  'sess.view.historySub': 'Her oturum ve o sırada açık olanlar.',
  'sess.view.insights': 'İçgörüler',
  'sess.view.insightsSub': 'Oyunlarınızı neyin yavaşlattığı ve neyin değiştiği.',
  'sess.view.timeline': 'Zaman çizelgesi',
  'sess.view.timelineSub': 'Bu bilgisayarda olanlar, sırasıyla.',
  'sess.view.lag': 'Gecikme algılama',
  'sess.view.lagSub': 'Vizor’un bir anı ne zaman gecikme sayacağı.',

  // Gamma light
  'gamma.sub': 'Karanlık oyunlarda gölgeleri aydınlatır. Kendi gamanız her zaman geri yüklenir.',
  'gamma.heroLabel': 'Gama aydınlatma durumu',
  'gamma.eyebrow': 'Etkin eğri',
  'gamma.sec.presets': 'Hazır ayarlar',
  'gamma.sec.presetsSub': 'Hemen kullanmak için birine tıklayın.',
  'gamma.sec.tune': 'İnce ayar',
  'gamma.sec.tuneSub': 'Kendi eğriniz ve kısayol tuşu.',

  // Library
  'lib.sub': 'Her oyun için herkese açık kaynaklardan hazır öneriler.',
  'lib.sec.catalog': 'Katalog',
  'lib.sec.catalogSub': 'Ada göre arayın ya da türe göre süzün.'
}
