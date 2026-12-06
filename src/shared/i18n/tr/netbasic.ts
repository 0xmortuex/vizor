/** Turkish texts of the "netbasic" area: exactly the keys of ../en/netbasic.ts. Style guide and glossary: docs/I18N.md. */
import type { AreaTranslation } from '../types'
import type { netbasic as en } from '../en/netbasic'

export const netbasic = {
  sub: "Çalışmayan bir bağlantıyı düzeltin, internetinizin oyun için uygun olup olmadığını ve hangi DNS'i kullandığınızı görün. Ping grafikleri, kalite izleyici, DNS değiştirme, denetimler ve raporlar için Gelişmiş'e geçin.",
  'ping.title': 'Bağlantı',
  'ping.to': 'Bu sayfa açıkken {label} saniyede bir pingleniyor.',
  'status.waiting': 'Ölçülüyor',
  'status.offline': 'Bağlantı yok',
  'status.unstable': 'Dengesiz',
  'status.slow': 'Yavaş',
  'status.good': 'İyi',
  'statusText.waiting': 'İlk yanıtlar bekleniyor.',
  'statusText.offline': 'Hiçbir şey yanıt vermiyor. Kablonuzu veya Wi-Fi bağlantınızı denetleyin ya da modeminizi yeniden başlatın.',
  'statusText.unstable': 'Yanıtlar kayboluyor veya dalgalanıyor. Oyunlarda gecikme ya da takılma olabilir.',
  'statusText.slow': 'Bağlantınız çalışıyor ancak yanıtlar geç geliyor. Çevrim içi oyunlar gecikmeli hissedilebilir.',
  'statusText.good': 'Bağlantınız oyun oynamak için uygun.',
  'dns.title': 'DNS',
  'dns.using': 'Kullanılan: {providers}',
  'dns.automatic': "internet sağlayıcınızın DNS'i (otomatik)",
  'dns.custom': 'elle ayarlanmış DNS sunucuları',
  'dns.none': 'Bağlı bağdaştırıcılarda ayarlı DNS sunucusu yok.',
  'dns.changed': "Vizor DNS'inizi değiştirdi. Önceki ayarınıza dönmek için geri yükleyin.",
  'dns.readFailed': "Hangi DNS'in kullanıldığı okunamadı. Yeniden denemek için Yenile'ye basın.",
  'debug.adaptersAria': 'Her bağdaştırıcının ham DNS verisi',
  'debug.pingTitle': 'Ham ping istatistikleri',
  'search.ping': 'Bağlantı durumu (ping)',
  'search.pingKw': 'ping, bağlantı, internet, gecikme, lag, çevrim içi, çevrim dışı, durum, paket kaybı',
  'search.dns': 'Kullanılan DNS',
  'search.dnsKw': "dns, dns sunucusu, cloudflare, google, quad9, dns'i geri yükle, sağlayıcı"
} satisfies AreaTranslation<typeof en>
