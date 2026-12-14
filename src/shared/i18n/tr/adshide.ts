/** Turkish texts of the "adshide" area: Nişangah sayfasındaki "Nişan alırken gizle" (src/main/crosshair/ads-hide.ts). */
import type { AreaTranslation } from '../types'
import type { adshide as en } from '../en/adshide'

export const adshide = {
  'card.title': 'Nişan alırken gizle',
  'card.enable': 'Nişan alırken nişangahı gizle',
  'card.enableDesc': 'Bir fare tuşunu basılı tuttuğunuzda, örneğin dürbünle nişan alırken, nişangah kaybolur ve dürbünün üstünde durmaz. Vizor yalnızca tuşun basılı olup olmadığını okur; tıklamalarınız oyuna değişmeden gider.',
  'card.button': 'Tuş',
  'card.aimButton': 'Nişan tuşu',
  'card.buttonHint': 'Oyunda nişan almak için kullandığınız tuş.',
  'button.right': 'Sağ fare tuşu',
  'button.middle': 'Orta fare tuşu (tekerlek tıklaması)',
  'button.x1': 'Yan tuş 4 (geri)',
  'button.x2': 'Yan tuş 5 (ileri)',
  'card.mode': 'Nasıl çalışır',
  'card.modeLabel': 'Gizleme biçimi',
  'mode.hold': 'Basılı tut',
  'mode.toggle': 'Aç/kapat',
  'card.modeHold': 'Tuş basılıyken gizlenir, bıraktığınızda geri gelir.',
  'card.modeToggle': 'Bir tıklama gizler, sonraki tıklama yeniden gösterir. Nişan almanın aç/kapat olduğu oyunlar için.',
  'card.delay': 'Gizlemeden önce bekleme (ms)',
  'card.delayHint': '0 ile 300 arası. Bastıktan sonra bu kadar bekler, böylece kısa bir tıklama nişangahı yanıp söndürmez. 0 hemen gizler.',
  'card.saveAction': 'Nişan alırken gizle ayarlarını kaydet',
  'card.watching': 'Tuş izleniyor',
  'card.idle': 'Nişangah ekranda olunca başlar',
  'card.off': 'Kapalı',
  'err.read': 'Nişan alırken gizle durdu: fare tuşu okunamadı ({error}). Nişangah görünür kalıyor. Yeniden denemek için nişangahı tekrar gösterin.',
  'search.title': 'Nişan alırken nişangahı gizle',
  'search.kw': 'nişan alma, dürbün, yakınlaştırma, sağ tık, fare tuşu, nişangahı gizle, basılı tut, aç kapat, keskin nişancı'
} satisfies AreaTranslation<typeof en>
