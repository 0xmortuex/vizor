/** Turkish texts of the "notifprefs" area: exactly the keys of ../en/notifprefs.ts. Style guide and glossary: docs/I18N.md. */
import type { AreaTranslation } from '../types'
import type { notifprefs as en } from '../en/notifprefs'

export const notifprefs = {
  'card.title': 'Bildirimler',
  'card.intro': 'Vizor\'un hangi Windows bildirimlerini göstereceğini seçin.',
  'card.bell': 'Burada kapattığınız bildirimler Vizor\'un üst kısmındaki zile yine gelir; hiçbir şey kaybolmaz.',
  'card.all': 'Windows bildirimlerini göster',
  'card.allDesc': 'Kapalıyken Vizor hiçbirini göstermez. Aşağıdaki anahtarlar, bunu yeniden açtığınızda kullanılmak üzere ayarlarını korur.',
  'card.allOff': 'Windows bildirimleri kapalı. Hepsi yine zile gelir.',
  'card.save': 'Bildirim ayarlarını kaydet',
  'card.example': 'Örnek göster',
  'card.exampleAria': 'Örnek göster: {kind}',
  'card.exampleRun': 'Örnek bildirim göster',
  'card.exampleDone': 'Örnek gösterildi. Ekranınızın köşesine bakın.',
  'card.lost': 'Kapalıyken şunu öğrenemezsiniz: {what}.',
  'card.kindId': 'tür kimliği: {id}',
  'card.safeModeNote': 'Güvenli mod Windows bildirimi göstermez; bu yüzden örnekler kapalı.',
  'safeMode': 'Güvenli mod Windows bildirimi göstermez; bu yüzden örnek gösterilmedi.',
  'group.games': 'Oyunlar',
  'group.display': 'Ekran',
  'group.network': 'Ağ ve Bypass',
  'group.anticheat': 'Hile önleyici',
  'group.devices': 'Cihazlar ve sağlık',
  'kind.boost-ready.title': 'Hızlandırma hazır',
  'kind.boost-ready.desc': 'Bir oyun başladı ve hızlandırması Uygula\'ya basmanızı bekliyor.',
  'kind.profile.title': 'Oyun profili uygulandı',
  'kind.profile.desc': 'Bir oyun başladı ve Vizor oyun profilini uyguladı.',
  'kind.scene.title': 'Sahne uygulandı',
  'kind.scene.desc': 'Bir oyun başladı ve Vizor sahnesini uyguladı.',
  'kind.weak-game.title': 'Ortak adla tanınan oyun',
  'kind.weak-game.desc': 'Başka oyunların da kullandığı bir ada sahip bir program oyununuz olarak sayıldı.',
  'kind.recap.title': 'Oyun özeti',
  'kind.recap.desc': 'Oyundan sonra: nasıl geçtiği, birkaç sayıyla.',
  'kind.refresh-failed.title': 'Yenileme hızı değiştirilemedi',
  'kind.refresh-failed.desc': 'Oyunun ekran yenileme hızı ayarlanamadı.',
  'kind.crosshair-failed.title': 'Nişangâh gösterilemedi',
  'kind.crosshair-failed.desc': 'Nişangâh, oyun başladığında veya kısayol tuşuyla gösterilemedi.',
  'kind.bypass-failed.title': 'Bypass başlamadı',
  'kind.bypass-failed.desc': 'Bypass bir oyun için başlatılamadı.',
  'kind.bypass-failed.lost': 'Bypass\'ın başlamadığını, yani engellenen sitelerin ve sunucuların engelli kaldığını',
  'kind.bypass-stopped.title': 'Bypass oyundan önce durduruldu',
  'kind.bypass-stopped.desc': 'Bir oyunun hile önleyicisi izin vermediği için Vizor, Bypass\'ı durdurdu.',
  'kind.bypass-stopped.lost': 'Vizor\'un bir oyunun hile önleyicisi için Bypass\'ı durdurduğunu',
  'kind.gate.title': 'Hile önleyici uyarısı',
  'kind.gate.desc': 'Hile önleyicili bir oyun başladı ve Vizor yapacağı bir şeyi atladı ya da bu konuda uyardı.',
  'kind.gate.lost': 'Vizor\'un bir oyunun hile önleyicisi yüzünden bir şeyi atladığını ya da uyardığını',
  'kind.risky-skipped.title': 'Riskli işlemler atlandı',
  'kind.risky-skipped.desc': 'Bu oyun oturumu için riskli işlemleri atlamayı seçtiniz.',
  'kind.drivers.title': 'Göz atmaya değer sürücüler',
  'kind.drivers.desc': 'Bir oyunun çekirdek düzeyindeki hile önleyicisinin itiraz edebileceği sürücüler bulundu.',
  'kind.battery.title': 'Pil azaldı',
  'kind.battery.desc': 'Kablosuz bir cihazın pili azaldı (Pil sayfasında açtıysanız dolduğunda da).',
  'kind.auto-backup.title': 'Otomatik yedekleme başarısız',
  'kind.auto-backup.desc': 'Otomatik bir ayar yedeği alınamadı ya da hasarlı bir dosya yedeğe alınmadı.',
  'kind.kill-clip.title': 'CS2 öldürme klibi kaydedildi', // cs2clips
  'kind.kill-clip.desc': 'OBS, CS2’de kendi öldürmenizin klibini kaydetti (Ayarlar › CS2 öldürme klipleri).', // cs2clips
  'kind.drift.title': 'Windows bir ayarı geri aldı', // drift
  'kind.drift.desc': 'Windows (çoğu zaman bir güncelleme) veya başka bir uygulama, Vizor’un yaptığı bir ayarı geri aldı ya da Vizor onu sizin için yeniden uyguladı.', // drift
  'kind.bypass-auto.title': 'Roblox veya Discord için bypass başlatıldı ya da durduruldu', // dashwarn
  'kind.bypass-auto.desc': 'Roblox (veya Discord) açıldığı için bypass başlatıldı ya da kapandıktan sonra durduruldu (Bypass › Otomatik başlat).', // dashwarn
  'kind.weekly.title': 'Haftalık özet', // weekly
  'kind.weekly.desc': 'Pazartesileri: geçen haftanın oynama süresi, FPS ve takılma. Hiçbir oyun çalışmıyorken gösterilir.', // weekly
  'kind.shader-driver.title': 'Yeni ekran kartı sürücüsü', // shaderdriver
  'kind.shader-driver.desc': 'Ekran kartı sürücüsü güncellendikten sonra bir kez: eski gölgelendirici önbellekleri Araçlar › Disk temizleyici’de temizlenebilir. Hiçbir oyun çalışmıyorken gösterilir.', // shaderdriver
  'kind.crash.title': 'Oyun çöktü', // crash
  'kind.crash.desc': 'Bir oyun çöktükten hemen sonra: Windows’un çökme kaydına göre neyin hata verdiği. Ayrıntılar Oturumlar › Geçmiş’teki oturumda kalır.', // crash
  'kind.shader-warmup.title': 'Gölgelendiriciler yeniden oluşturuluyor', // warmup
  'kind.shader-warmup.desc': 'Bir oyun, gölgelendirici temizliğinden veya ekran kartı sürücüsü güncellemesinden sonra ilk kez açıldığında: birkaç dakika biraz takılma bekleyin.', // warmup
  'kind.start-fail.title': 'Oyun açılır açılmaz kapandı', // startfail
  'kind.start-fail.desc': 'Bir oyun, ihtiyaç duyduğu bir Microsoft dosyası (Visual C++, DirectX) yüklü olmadığı için açılır açılmaz kapandığında. Yükle, Microsoft’un indirme sayfasını açar.', // startfail
  'kind.discord-clips.title': 'Discord Klipler bir oyunu kaydediyor', // clips
  'kind.discord-clips.desc': 'Her oyun için bir kez: Discord’un Klipler kaydedicisi oynarken çok işlemci kullanır ve takılmaya yol açabilir. Kapatmak Discord’dan yapılır.', // clips
  'ex.boost-ready.title': 'Örnek oyun başladı: hızlandırma hazır',
  'ex.boost-ready.body': 'Bu bir örnektir. Oyunu hızlandırmak için Vizor\'u açıp Uygula\'ya basın.',
  'ex.profile.title': 'Örnek oyun: profil uygulandı',
  'ex.profile.body': 'Bu bir örnektir. Vizor bu oyunun profilini uyguladı.',
  'ex.scene.title': 'Örnek oyun: sahne uygulandı',
  'ex.scene.body': 'Bu bir örnektir. Vizor bu oyunun sahnesini uyguladı.',
  'ex.weak-game.title': 'Örnek oyun: ortak adla tanındı',
  'ex.weak-game.body': 'Bu bir örnektir. Ortak ada sahip bir program oyun olarak sayıldı. Kendiliğinden hiçbir şey uygulanmadı.',
  'ex.recap.title': 'Örnek oyun: özet',
  'ex.recap.body': 'Bu bir örnektir. 1 sa 20 dk oynandı, ortalama 144 fps, ping 32 ms.',
  'ex.refresh-failed.title': 'Örnek oyun: yenileme hızı değiştirilemedi',
  'ex.refresh-failed.body': 'Bu bir örnektir. Yenileme hızı ayarlanamadı.',
  'ex.crosshair-failed.title': 'Örnek oyun: nişangâh gösterilemedi',
  'ex.crosshair-failed.body': 'Bu bir örnektir. Nişangâh gösterilemedi.',
  'ex.bypass-failed.title': 'Örnek oyun: Bypass başlamadı',
  'ex.bypass-failed.body': 'Bu bir örnektir. Bypass başlatılamadı.',
  'ex.bypass-stopped.title': 'Örnek oyun: Bypass durduruldu',
  'ex.bypass-stopped.body': 'Bu bir örnektir. Oyunun hile önleyicisi izin vermediği için Vizor, Bypass\'ı durdurdu.',
  'ex.gate.title': 'Örnek oyun: hile önleyici uyarısı',
  'ex.gate.body': 'Bu bir örnektir. Vizor, oyunun hile önleyicisi yüzünden bir işlemi atladı.',
  'ex.risky-skipped.title': 'Örnek oyun: riskli işlemler atlandı',
  'ex.risky-skipped.body': 'Bu bir örnektir. Riskli işlemler bu oturum için atlanıyor.',
  'ex.drivers.title': 'Örnek oyun: göz atmaya değer sürücüler',
  'ex.drivers.body': 'Bu bir örnektir. Oyunun hile önleyicisinin itiraz edebileceği bir sürücü bulundu.',
  'ex.battery.title': 'Örnek fare: pil azaldı',
  'ex.battery.body': 'Bu bir örnektir. %15 kaldı.',
  'ex.auto-backup.title': 'Otomatik yedekleme başarısız',
  'ex.auto-backup.body': 'Bu bir örnektir. Yedek klasörüne yazılamadı.',
  'ex.kill-clip.title': 'CS2 klibi kaydedildi: 2 öldürme', // cs2clips
  'ex.kill-clip.body': 'Bu bir örnektir. OBS, de_mirage haritasında tekrar oynatma arabelleğini kaydetti.', // cs2clips
  'ex.drift.title': 'Windows, Vizor’un 2 ayarını geri aldı', // drift
  'ex.drift.body': 'Bu bir örnektir. Bunları yeniden uygulamak veya olduğu gibi bırakmak için Doktor’u açın.', // drift
  'ex.bypass-auto.title': 'Roblox açıldığı için bypass başlatıldı', // dashwarn
  'ex.bypass-auto.body': 'Bu bir örnektir. Roblox kapandıktan sonra kendiliğinden durur.', // dashwarn
  'ex.weekly.title': 'Oyun haftanızın özeti hazır', // weekly
  'ex.weekly.body': 'Bu bir örnektir. Geçen hafta 11 sa 20 dk oynandı.', // weekly
  'ex.shader-driver.title': 'Ekran kartı sürücüsü 591.44 sürümüne güncellendi', // shaderdriver
  'ex.shader-driver.body': 'Bu bir örnektir. Eski gölgelendirici önbellekleri artık kullanılmıyor. Disk temizleyicide gözden geçirmek ister misiniz?', // shaderdriver
  'ex.crash.title': 'Örnek oyun çöktü', // crash
  'ex.crash.body': 'Bu bir örnektir. Hata nvwgf2umx.dll içinde oluştu. Olası neden: NVIDIA ekran kartı sürücüsü.', // crash
  'ex.shader-warmup.title': 'Gölgelendiriciler yeniden oluşturuluyor', // warmup
  'ex.shader-warmup.body': 'Bu bir örnektir. Gölgelendirici temizliğinden sonraki ilk açılış: birkaç dakika biraz takılma bekleyin.', // warmup
  'ex.start-fail.title': 'Örnek oyun açılır açılmaz kapandı', // startfail
  'ex.start-fail.body': 'Bu bir örnektir. Visual C++ 2015–2022 (32 bit) gerekiyor ve yüklü değil.', // startfail
  'ex.discord-clips.title': 'Discord Klipler, Örnek oyunu kaydediyor', // clips
  'ex.discord-clips.body': 'Bu bir örnektir. Bir işlemci çekirdeğinin %56 kadarını kullanıyor ve takılmaya yol açabilir. Kapatmak için: Discord › Ayarlar › Klipler.', // clips
  'search.title': 'Bildirimler',
  'search.kw': 'bildirimler, bildirim, uyarılar, açılır pencere, sessiz, bildirimleri kapat, zil'
} satisfies AreaTranslation<typeof en>
