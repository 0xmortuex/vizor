/** Turkish texts of the "pplay" area: the page layout (2.4.43) on the Games, Network and Bypass pages. */
import type { AreaTranslation } from '../types'
import type { pplay as en } from '../en/pplay'

export const pplay = {
  // Games
  'games.hero.label': 'Şu an oynanan',
  'games.hero.eyebrow': 'Şu an oynanan',
  'games.hero.none': 'Çalışan oyun yok',
  'games.hero.noneText': 'Aşağıdan bir oyunda Oyna’ya basın veya oyunu her zamanki gibi başlatın.',
  'games.hero.running': '{name} çalışıyor',
  'games.hero.runningText': 'Hızlandırmak veya Vizor’un yaptıklarını değiştirmek için aşağıdan açın.',
  'games.hero.boosted': 'Hızlandırıldı',
  'games.sec.list': 'Oyunlarınız',
  'games.sec.listSub': 'Hızlandırma, başlangıç seçenekleri ve profil için bir oyunu açın.',
  'games.opt.boost': 'Hızlandırma',
  'games.opt.boostSub': 'Oyun çalışırken Vizor’un bu bilgisayarı ne kadar ayarladığı.',
  'games.opt.start': 'Oyun başladığında',
  'games.opt.startSub': 'Bypass ve katman, bir sonraki başlatmadan itibaren.',
  // planc step 3: the game page
  'games.openAria': '{name} oyununu açın',
  'games.opt.this': 'Bu oyun',
  'games.opt.thisSub': 'Yalnızca bu oyun için hile önleyici, nişangah ve diğerleri.',
  'games.opt.tweaksShow': 'Anahtarları gösterin',
  'games.opt.tweaksHide': 'Anahtarları gizleyin',

  // Network
  'net.sub': 'Bağlantıyı onarın, ping’inize bakın ve DNS’inizi görün.',
  'net.subAdv': 'Bağlantıyı onarın, sonra ping, DNS ve raporlara inin.',
  'net.sec.status': 'Bağlantınız',
  'net.sec.statusSub': 'Canlı ping ve bu bilgisayarın kullandığı DNS.',
  'net.sec.play': 'Oynarken',
  'net.sec.playSub': 'İndirmelerin ping’inizi yemesini önleyin.',
  'net.nav': 'Ağ araçları',
  'net.view.ping.sub': 'Ping, titreme ve kayıp; bu açıkken saniyede bir.',
  'net.view.quality.sub': 'Gecikme, titreme ve kayıp hakkında sürekli bir değerlendirme.',
  'net.view.dns.sub': 'DNS sunucularını görün, değiştirin ve karşılaştırın.',
  'net.view.doctor.sub': 'Modem, internet, DNS ve HTTPS için salt okunur kontroller.',
  'net.view.isp.sub': 'İnternet sağlayıcınız için tarihli bir rapor.',
  'net.view.wifi.sub': 'Wi-Fi ile oynuyorsanız sinyal, kanal ve kalabalık.',

  // Bypass
  'bypass.sub': 'Discord ve Roblox’u geçiren Zapret profilleri.',
  'bypass.hero.label': 'Bypass durumu',
  'bypass.hero.eyebrow': 'Seçili profil',
  'bypass.hero.none': 'Henüz profil yok',
  'bypass.sec.autoSub': 'Bypass’ı Roblox veya Discord ile başlatır ve durdurur.',
  'bypass.sec.profiles': 'Profiller',
  'bypass.sec.profilesSub': 'Her profilin çalıştığı winws argümanları.',
  'bypass.sec.zapretSub': 'Zapret dosyaları, host listeleri ve oturum açılışında başlatma, Vizor içinde.'
} satisfies AreaTranslation<typeof en>
