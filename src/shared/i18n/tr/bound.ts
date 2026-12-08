/** Turkish texts of the "bound" area: katmanın CPU/GPU sınırı rozeti ve özetteki sınır zaman çizelgesi ile takılma puanı (src/shared/bound.ts). */
import type { AreaTranslation } from '../types'
import type { bound as en } from '../en/bound'

export const bound = {
  // the overlay row
  'row.k': 'Sınır',
  'state.cpu': 'CPU sınırlı',
  'state.gpu': 'GPU sınırlı',
  'state.balanced': 'Dengeli',
  'state.cap': 'FPS sınırı',
  'explain.cpu': 'Ekran kartı her karede işlemciyi bekliyor. İşlemciyi zorlayan ayarları (görüş mesafesi, kalabalık yoğunluğu, fizik) düşürün veya arka plandaki uygulamaları kapatın. Daha hızlı bir ekran kartı FPS’yi artırmaz.',
  'explain.gpu': 'Ekran kartı karenin neredeyse tamamında meşgul. Çözünürlüğü, işleme ölçeğini veya ağır efektleri (gölgeler, ışın izleme) düşürün ya da DLSS/FSR’yi açın. Daha hızlı bir işlemci FPS’yi artırmaz.',
  'explain.balanced': 'Şu anda ne işlemci ne de ekran kartı oyunu açıkça yavaşlatıyor.',
  'explain.cap': 'Bir kare sınırlayıcı veya V-Sync kare hızını tutuyor: işlemcinin de ekran kartının da boş zamanı var. Daha fazla FPS istiyorsanız sınırı yükseltin veya kaldırın.',
  // the Overlay page
  'page.switch': 'CPU / GPU sınırı rozeti',
  'page.switchDesc':
    'FPS’yi işlemcinin mi, ekran kartının mı yoksa bir kare sınırının mı kısıtladığını gösterir. FPS ile aynı PresentMon kaydından okunur (ekran kartının her karede ne kadar meşgul olduğu). Oyuna hiçbir şey enjekte edilmez. Gelişmiş modda varsayılan olarak açık, Temel modda kapalıdır.',
  'card.title': 'FPS’nizi ne sınırlıyor',
  'card.now': 'Şu an: {state}',
  'card.gpuShare': 'Ekran kartı son 2 saniyede her karenin {percent} kadarında meşguldü.',
  'card.cpuShare': 'Oyunun işlemci işi her karenin {percent} kadarını aldı.',
  'card.off': 'Rozet kapalı. Burada görmek için “Neler gösterilir” altında “CPU / GPU sınırı rozeti”ni açın.',
  'card.none': 'Henüz bir şey yok. Rozet, katman bir oyun için FPS gösterdiğinde görünür.',
  'card.collecting': 'İlk kareler okunuyor…',
  'card.unsupported':
    'PresentMon bu oyun için ekran kartının her karede ne kadar meşgul olduğunu bildirmiyor, bu yüzden Vizor FPS’yi neyin sınırladığını belirleyemez. Tahmin yerine hiçbir şey gösterilmez.',
  'card.how':
    'Nasıl karar verilir: ekran kartı her karenin en az %90’ında meşgulse hızı o belirler (GPU sınırlı). Her karenin dörtte birinden fazlasında boşta kalıyorsa hızı işlemci belirler (CPU sınırlı); kare süreleri bir sınırda sabitse veya işlemci de bekliyorsa bu FPS sınırıdır. Arada kalan durum dengelidir. Rozet, yeni bir durum yaklaşık 2 saniye sürdükten sonra değişir.',
  'debug.raw': 'GPU meşguliyet payı {gpu}, CPU meşguliyet payı {cpu}, {fps} FPS, 2 saniyelik pencerede {frames} kare.',
  'debug.na': 'bildirilmedi',
  // the recap
  'recap.title': 'FPS’nizi ne sınırladı',
  'recap.stripAria': 'Oturumun baştan sona zaman çizelgesi: {summary}',
  'recap.share': '{state} {percent}',
  'recap.runTitle': '{state}, {from}. dakikadan {to}. dakikaya',
  'recap.noReading': 'Okuma yok',
  'recap.verdict.mostly-cpu': 'Çoğunlukla CPU sınırlı: görüş mesafesi veya kalabalık yoğunluğu gibi işlemciyi zorlayan ayarları düşürün ya da arka plandaki uygulamaları kapatın. Daha hızlı bir ekran kartı işe yaramaz.',
  'recap.verdict.mostly-gpu': 'Çoğunlukla GPU sınırlı: çözünürlüğü, işleme ölçeğini veya gölgeler ve ışın izleme gibi ağır efektleri düşürün ya da DLSS/FSR’yi açın. Daha hızlı bir işlemci işe yaramaz.',
  'recap.verdict.mostly-cap': 'Çoğunlukla bir kare sınırı veya V-Sync tuttu: bilgisayarınızın boş zamanı vardı. Daha fazla FPS istiyorsanız sınırı yükseltin.',
  'recap.verdict.mostly-balanced': 'Çoğunlukla dengeli: ne işlemci ne de ekran kartı oyunu açıkça yavaşlattı.',
  'recap.verdict.mixed': 'Oyun boyunca değişti: FPS’yi zamanın çoğunda tek bir parça sınırlamadı.',
  'recap.verdict.too-short': 'FPS’yi neyin sınırladığını söylemek için çok az kayıt var (en az bir dakikalık kare gerekir).',
  'recap.verdict.no-gpu-busy': 'PresentMon ekran kartının ne kadar meşgul olduğunu bildirmedi, bu yüzden Vizor FPS’yi neyin sınırladığını belirleyemedi.',
  'recap.verdict.no-frames': 'Bu oyunda kare kaydedilmedi, bu yüzden söylenecek bir şey yok. Kareleri katmanın FPS kaydı toplar.',
  'recap.stutter.title': 'Takılma puanı',
  'recap.stutter.value': '{score} / 100',
  'recap.stutter.first': 'Bu oyun için ilk takılma puanı. Sonraki oyunlar bununla karşılaştırılır.',
  'recap.stutter.compare': 'Bu oyundaki son {of} oturumunuzun {n} tanesinden daha akıcı.',
  'recap.stutter.compareOneBetter': 'Bu oyundaki son oturumunuzdan daha akıcı.',
  'recap.stutter.compareOneNot': 'Bu oyundaki son oturumunuzdan daha akıcı değil.',
  'recap.stutter.missing.too-short': 'Takılma puanı yok: oyunun en az bir dakika ve 1000 kare sürmesi gerekir.',
  'recap.stutter.missing.no-lows': 'Takılma puanı yok: oturumun %1 düşük değeri yok.',
  'recap.stutter.missing.no-frames': 'Takılma puanı yok: kare kaydedilmedi.',
  'recap.stutter.detail': 'Dakikada {perMin} takılma. %1 düşük, ortalama FPS’nin {ratio} kadarı.',
  'recap.stutter.how':
    'Nasıl sayılır: takılma, olağan kare süresinin (kendisinden önceki 120 karenin ortancası) iki katından uzun ve en az 4 ms daha uzun süren bir karedir. Dakikadaki her takılma 3 puan düşürür (en fazla 60). Ortalama FPS’nin %90’ının altındaki bir %1 düşük en fazla 40 puan düşürür (%30 veya altında 40 puanın tamamı). 100 tamamen akıcı demektir.',
  'recap.spark.title': 'Takılma puanı, son oturumlar',
  'recap.spark.aria': 'Bu oyunun son oturumlarının takılma puanları, en eskiden başlayarak: {list}. Bu oturum: {score}.',
  'recap.spark.this': 'Bu oturum',
  'recap.debug': 'Saniye: CPU {cpu}, GPU {gpu}, dengeli {balanced}, sınır {cap}, okuma yok {none}. GPU meşguliyeti: {gpuBusy}. Şerit: {strip}',
  // search
  'search.badge': 'CPU / GPU sınırı rozeti',
  'search.card': 'FPS’nizi ne sınırlıyor',
  'search.recap': 'Oyun özeti: FPS’nizi ne sınırladı, takılma puanı',
  'search.kw': 'cpu sınırlı, gpu sınırlı, darboğaz, sınır, kare sınırı, v-sync, takılma, takılma puanı, akıcı, gpu meşguliyeti, presentmon'
} as const satisfies AreaTranslation<typeof en>
