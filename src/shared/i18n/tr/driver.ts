/** Turkish texts of the "driver" area: exactly the keys of ../en/driver.ts. Style guide and glossary: docs/I18N.md. */
import type { AreaTranslation } from '../types'
import type { driver as en } from '../en/driver'

export const driver = {
  title: 'Ekran kartı sürücüsü',
  checkNow: 'Şimdi denetleyin',
  checkRun: 'Daha yeni bir ekran kartı sürücüsü olup olmadığını denetleyin',
  checking: 'Ekran kartı sürücünüz denetleniyor…',
  failedTitle: 'Ekran kartı sürücüsü denetimi çalışmadı',
  detectFailed: 'Ekran kartlarınız okunamadı',
  noGpu: 'Ekran kartı bulunamadı.',
  fake: 'Uydurma örnek veriler (güvenli mod). Bu bilgisayardan hiçbir şey okunmadı ve hiçbir şey gönderilmedi.',
  checkedAt: 'Denetlenme: {time}.',
  nextAt: 'Sonraki otomatik denetim: {time}.',
  open: 'İndirme sayfasını açın',
  openRun: 'Sürücü indirme sayfasını açın',

  'basic.update': '{vendor} sürücünüz {version} — daha yeni bir sürüm ({latest}) mevcut.',
  'basic.current': '{vendor} sürücünüz {version} en yeni sürüm.',
  'basic.newer': '{vendor} sürücünüz {version}, NVIDIA’nın listelediği en yeni sürümden ({latest}) daha yeni.',
  'basic.installed': '{vendor} sürücünüz: {version}.',
  'basic.unknown': '{name} sürücü sürümü okunamadı ({raw}). En yeni sürüm: {latest}.',
  'basic.manual': '{vendor} sürücünüz: {version}.',
  'basic.manualWhy': 'Vizor {vendor} sürücü güncellemelerini otomatik olarak denetleyemiyor. İndirme sayfası, kartınız için en yeni sürücüyü gösterir.',
  'basic.other': '{name}, {version} sürücüsünü kullanıyor. Vizor bu bağdaştırıcıyı otomatik olarak denetleyemiyor.',
  'basic.howTo': 'Vizor hiçbir zaman sürücü indirmez veya kurmaz. Düğme, NVIDIA’nın sayfasını tarayıcınızda açar.',

  'chip.update': 'Güncelleme var',
  'chip.current': 'Güncel',
  'chip.error': 'Denetlenemedi',
  'chip.pending': 'Henüz denetlenmedi',
  'chip.unknown': 'Sürüm bilinmiyor',
  'chip.manual': 'Otomatik denetlenemiyor',

  'err.title': 'Daha yeni bir sürücü olup olmadığı denetlenemedi',
  'err.offline': 'Vizor NVIDIA’ya ulaşamadı. İnternet bağlantınızı denetleyip yeniden deneyin. ({detail})',
  'err.http': 'NVIDIA sunucusu bir hatayla yanıt verdi. Daha sonra yeniden deneyin. ({detail})',
  'err.format': 'NVIDIA’nın yanıtı beklenen biçimde değildi. ({detail})',
  'err.noProduct': 'Kartınız NVIDIA’nın sürücü listesinde yok. ({detail})',
  'err.noRelease': 'NVIDIA, kartınız ve Windows sürümünüz için sürücü listelemiyor. ({detail})',

  'adv.track': 'Karşılaştırılacak sürücü',
  'adv.trackRun': 'Sürücü türünü değiştirin',
  'adv.trackHint': 'Game Ready sürücüleri en yeni oyunlar için hazırlanır. Studio sürücüleri yaratıcı uygulamalar için daha uzun süre test edilir. İkisi de NVIDIA’dan gelir.',
  'adv.gameReady': 'Game Ready',
  'adv.studio': 'Studio',
  'adv.allGpus': 'Tüm ekran kartları',
  'adv.card': 'Kart',
  'adv.installed': 'Yüklü',
  'adv.state': 'Durum',
  'adv.release': '{version} ({date})',
  'adv.none': 'Listelenmiyor',
  'adv.notChecked': 'Denetlenmiyor',

  'debug.sentTitle': 'Neler gönderilir',
  'debug.sent':
    'Yalnızca NVIDIA kartları için. 1) NVIDIA’nın ürün listesi, bu bilgisayar hakkında hiçbir bilgi gönderilmeden indirilir; kartınızın adı bu bilgisayarda eşleştirilir. 2) NVIDIA’nın sürücü sorgusuna ürün serisi kimliği (psid), ürün kimliği (pfid), Windows sürüm kimliği (57 = Windows 10, 135 = Windows 11), 1033 dil kodu ve sabit filtreler gönderilir. Seri numarası, aygıt kimliği, kullanıcı veya bilgisayar adı ve çerez gönderilmez. AMD, Intel ve diğer kartlar için hiçbir şey gönderilmez.',
  'debug.wmi': 'Windows’tan ham değerler (Win32_VideoController)',
  'debug.smiNotRun': 'Çalıştırılmadı (NVIDIA kartı yok veya nvidia-smi kurulu değil).',
  'debug.smiFailed': 'nvidia-smi başarısız oldu: {error}',
  'debug.requests': 'İstek adresleri',
  'debug.noRequests': 'Hiç istek yapılmadı.',
  'debug.response': '{name} için NVIDIA’nın yanıtı (başlangıcı)',
  'debug.ids': '"{product}" ile eşleşti: psid {psid}, pfid {pfid}, osID {os}',

  'broken.title': 'Sürücü denetimi dosyası okunamadı',
  'broken.reset': 'Bir kopyasını saklayıp baştan başlayın',

  'tile.label': 'Ekran kartı sürücüsü',
  'tile.value': '{latest} mevcut',
  'tile.hint': 'Sizdeki: {version}',
  'tile.aria': 'Ekran kartı sürücüsü: sizdeki {version}, {latest} mevcut. Doktor’u açın.',

  'files.label': 'Ekran kartı sürücüsü denetimi (son NVIDIA sorgusu)',
  'files.gameReady': 'Game Ready sürücüleriyle karşılaştırır',
  'files.studio': 'Studio sürücüleriyle karşılaştırır',
  'files.checked': 'Son denetim: {at} (UTC)',
  'files.never': 'Henüz denetlenmedi',

  'search.title': 'Daha yeni bir ekran kartı sürücüsü olup olmadığını denetleyin',
  'search.card': 'Ekran kartı sürücüsü',
  'search.kw': 'ekran kartı sürücüsü, gpu sürücüsü, sürücü güncelle, sürücü sürümü, nvidia, geforce, game ready, studio, amd, radeon, intel'
} satisfies AreaTranslation<typeof en>
