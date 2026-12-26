/** Turkish texts of the "uninstall" area: "Vizor’u kaldırmadan önce" (Ayarlar › Veri ve yedek). */
import type { AreaTranslation } from '../types'
import type { uninstall as en } from '../en/uninstall'

export const uninstall = {
  title: 'Vizor’u kaldırmadan önce',
  stillOn: '{count} değişiklik hâlâ açık. Bunları burada geri alın; Vizor kaldırıldıktan sonra geri alamaz.',
  reading: 'Hâlâ açık olanlar okunuyor',
  readFailed: 'Hâlâ açık olanlar okunamadı',
  retry: 'Yeniden dene',
  backTo: 'Geri döneceği değer: {before}',
  restart: 'Yeniden başlatma gerekir',
  helper: 'Yönetici yardımcısı bağlı değil',
  helperHint: 'Bunu geri almak için yönetici yardımcısı gerekir ve yardımcı şu an bağlı değil. Kuruluysa Vizor onu başlatır (Ayarlar › Genel).',
  undoAll: { one: '{count} değişikliği geri al', other: '{count} değişikliğin tümünü geri al' },
  back: 'Geri alındı',
  failed: 'Geri alınamadı',
  stays: '{count} değişiklik olduğu gibi kalır',
  ready: 'Vizor’u artık kaldırabilirsiniz',
  readyText: 'Vizor ile yapılan değişikliklerin hiçbiri artık açık değil.',
  readyStays: 'Vizor’un geri alabileceği bir şey kalmadı. Aşağıdaki liste nelerin neden kaldığını gösterir.',
  openApps: 'Yüklü uygulamaları aç',
  openAppsRun: 'Windows’ta yüklü uygulamalar açılıyor',

  footeq: 'Oyun EQ: Vizor’un Equalizer APO’daki satırı',
  hpeq: 'Kulaklık EQ: Vizor’un Equalizer APO’daki satırı',
  bypass: 'Bypass, Windows’ta oturum açtığınızda başlar',
  cs2clips: 'CS2 öldürme klipleri: Vizor’un CS2 klasöründeki ayar dosyası',
  cs2clipsNoRecord: 'Vizor’da {path} dosyasını yazdığına dair bir kayıt yok, bu yüzden onu silmez. İstemiyorsanız kendiniz silin.',
  nvidia: 'NVIDIA özel çözünürlüğü {size}',
  nvidiaHow: 'Vizor bunu kaldıramaz. NVIDIA Denetim Masası › Çözünürlüğü değiştir › Özelleştir bölümünden silebilirsiniz.',
  unread: 'Vizor bunun hâlâ açık olup olmadığını okuyamadı.',
  noEffect: 'Vizor bunu hatasız geri aldı, ancak değişiklik hâlâ açık. Yeniden deneyin ya da kendiniz geri alın.',
  noAnswer: 'Vizor bu değişiklik için bir sonuç almadı.',

  kw: 'kaldır, vizor’u kaldır, vizor’u sil, programı kaldır, hepsini geri al, tümünü geri al, temizle, kalıntı'
} as const satisfies AreaTranslation<typeof en>
