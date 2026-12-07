/** Turkish texts of the "latbadge" area: oyun içi katmanın gecikme rozetleri (src/shared/present-mode.ts). */
import type { AreaTranslation } from '../types'
import type { latbadge as en } from '../en/latbadge'

export const latbadge = {
  // the overlay row
  'row.k': 'Sunum',
  'row.noData': 'henüz kare yok',
  'row.noDataLong': 'Sunum modu, katman oyun için FPS gösterdiğinde görünür.',
  // the modes
  'mode.independent-flip': 'Bağımsız flip',
  'mode.legacy-flip': 'Donanım eski flip',
  'mode.legacy-copy': 'Eski kopyalama',
  'mode.composed-flip': 'Birleştirilmiş flip',
  'mode.composed-copy': 'Kopyalama (GDI)',
  'mode.composed-other': 'Birleştirilmiş',
  'mode.unknown': 'Bilinmiyor',
  // plain-language explanations
  'explain.independent-flip': 'Oyun karelerini doğrudan ekrana veriyor. Windows ek gecikme eklemiyor. İstediğiniz durum budur.',
  'explain.legacy-flip': 'Oyun özel tam ekranda çalışıyor ve ekranı kendisi kullanıyor. Windows ek gecikme eklemiyor.',
  'explain.legacy-copy': 'Oyun, her kareyi ekrana kopyalayan eski bir özel tam ekran modunda çalışıyor. Windows birleştirme gecikmesi eklemiyor.',
  'explain.composed-flip':
    'Windows, oyunu ekrana ulaşmadan önce masaüstüyle birlikte çiziyor. Bu genellikle yaklaşık bir karelik gecikme ekler. Üstünde başka pencere veya katman olmadan kenarlıksız ya da tam ekran kullanırsanız oyun çoğu zaman bağımsız flip moduna geçer.',
  'explain.composed-copy':
    'Windows her kareyi ekrana ulaşmadan önce kopyalıyor. Bu gecikme ekler. Genellikle pencere modunda veya eski oyunlarda olur. Tam ekranı ya da kenarlıksız tam ekranı deneyin.',
  'explain.composed-other': 'Windows kareleri ekrana ulaşmadan önce masaüstüyle birleştiriyor. Bu genellikle gecikme ekler.',
  'explain.unknown': 'PresentMon karelerin ekrana nasıl ulaştığını belirleyemedi.',
  // the Overlay page
  'page.switch': 'Gecikme rozetleri',
  'page.switchDesc':
    'Oyunun karelerinin ekrana nasıl ulaştığını (sunum modu) gösterir; FPS ile aynı PresentMon kaydından okunur. Vizor yalnızca okur; oyuna hiçbir şey enjekte edilmez. Gelişmiş düzeyde varsayılan olarak açık, Temel düzeyde kapalıdır.',
  'card.title': 'Gecikme rozetleri',
  'card.now': 'Şu an: {mode}',
  'card.share': 'Son 2 saniyenin {percent} kadarında kullanıldı.',
  'card.off': 'Gecikme rozetleri kapalı. Sunum modunu burada görmek için “Neleri gösterir” bölümünden açın.',
  'card.none': 'Henüz sunum modu yok. Katman oyun için FPS gösterdiğinde görünür.',
  'card.reflexTitle': 'NVIDIA Reflex',
  'card.reflex':
    'Vizor bir Reflex rozeti göstermez. Vizor ile gelen PresentMon sürümü (2.6.0) Reflex gecikme işaretlerini yalnızca Vizor’un FPS için kullanmadığı eski bir CSV biçiminde verir; bu yüzden Vizor bunu güvenilir şekilde belirleyemez ve tahmin etmez.',
  'debug.raw': 'PresentMon değeri: {raw}',
  'debug.empty': '(boş)',
  'debug.detail': 'Grup: {kind}. 2 saniyelik penceredeki kareler: {frames}.',
  // search
  'search.title': 'Gecikme rozetleri',
  'search.kw': 'gecikme, sunum modu, flip, bağımsız flip, birleştirilmiş, tam ekran, kenarlıksız, özel tam ekran, giriş gecikmesi, reflex, rozet'
} as const satisfies AreaTranslation<typeof en>
