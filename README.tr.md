# Vizor

[English](README.md) · **Türkçe**

## Oyununuz takılıyor mu? Vizor nedenini bulmanıza yardımcı olur

**Doktor › Takılma ve sürücüler** bölümünü açın, **Testi başlatın** düğmesine basın ve mümkünse oyunun takıldığı yerde oynamaya devam edin. Vizor 60 saniye boyunca (Gelişmiş düzeyde isterseniz 30) her sürücünün işlemcinizi ne kadar beklettiğini kaydeder. Ardından takılmaya yol açacak kadar uzun bekleten sürücüleri adıyla gösterir ve neler deneyebileceğinizi sıralar. Sorun sürücülerde değilse bunu da söyler; böylece nedeni başka yerde ararsınız.

![Vizor'da takılma testinin sonucu: bir Wi-Fi sürücüsü ve bir ekran kartı sürücüsü, yapılabileceklerle birlikte (ekran İngilizce)](docs/screenshots/stutter-result-warm-stone.png)

*Örnek verilerle hazırlanmış bir sonuçtur, gerçek bir bilgisayarın ölçümü değildir. Resim İngilizce; uygulamayı Türkçe kullanabilirsiniz.*

**[Windows 11 için Vizor'u indirin](https://github.com/0xmortuex/vizor/releases/latest)**. Kurulum dosyası henüz imzalı değil, bu yüzden Windows sizi uyarır; [Kurulum](#kurulum) bölümüne bakın.

Vizor ayrıca:

- arızalanan disk, az kalan disk alanı ve ekran kartı sürücüsü çökmeleri gibi başka sorunları denetler;
- seçtiğiniz arka plan uygulamalarını siz oynarken kapatır veya dondurur, yapacağı değişiklikler için önizleme sunar;
- oyunun üzerinde FPS, ping, yük ve sıcaklık gösterir; isterseniz nişangah da çizer;
- ses cızırtısına yol açan sürücüyü bulur, mikrofon gürültüsünü temizler; ses paneli ve ses değiştirici sunar;
- bir oyunun, Discord'un veya Roblox'un neden bağlanmadığını adım adım denetler ve bir çözüm önerir;
- Türkiye'de bazı sağlayıcı engellerinde Roblox ve Discord'a erişmenize yardımcı olabilir. Bunun için ayrıca indirilen Zapret'i kullanır. Her bağlantıda çalışmaz ve bazı antivirüs programları Zapret'i engeller. Sizinki de engelliyorsa korumanızı açık bırakın; Vizor'un geri kalanı Zapret olmadan da çalışır.

**Ücretsiz ve açık kaynak** ([GPL-3.0](LICENSE)). Hesap istemez, telemetri göndermez. Kurulumla gelen mikrofon, görüntü filtresi ve ses değiştirici motorları ayrı programlardır ve kaynak kodları açık değildir. Vizor güncellemeleri denetlemek (kapatabilirsiniz), en yeni NVIDIA sürücüsüne bakmak, ağ denetimleri ve indirmeler için internete bağlanır.

**Hile önleyiciler (anti-cheat):** Vizor oyunlara hiçbir şey enjekte etmez ve oyunların belleğini okumaz. Oyun içi gösterge ve nişangah ayrı pencerelerdir, hızlandırma oyunun Windows'taki önceliğini değiştirebilir, Tam NVIDIA görüntü filtresi ise ekranı yakalar. Her hile önleyicinin bunları kabul edeceğine kimse söz veremez; oyununuzun kurallarına bakın.

Vizor daha yüksek FPS sözü vermez. Takılma testi ve bazı özellikler yönetici yardımcısını gerektirir; onu bir kez, tek bir Windows onayıyla kurarsınız.

## Kurulum

Vizor, **64 bit Windows 11** üzerinde geliştirilir ve test edilir.

1. [Sürümler sayfasından](https://github.com/0xmortuex/vizor/releases/latest) `Vizor-Setup-<sürüm>.exe` dosyasını indirin.
2. Edge indirmeyi durdurursa indirilenler listesini açın, dosyanın üzerine gelin ve **… › Sakla** seçeneğini, ardından **Sil** düğmesinin yanındaki oktan **Yine de sakla** seçeneğini seçin.
3. Mavi "Windows kişisel bilgisayarınızı korudu" ekranı açılırsa **Ek bilgi › Yine de çalıştır** seçeneğini seçin.
4. Windows izin isterken yayımcıyı bilinmiyor olarak gösterir. Bu adımları yalnızca bu deponun sürümler sayfasından indirdiğiniz dosya için uygulayın.
5. Kurulum sihirbazında dili, görünümü ve oyunlarınızı seçin. Her adımı atlayabilirsiniz.

Diğer her şey için [İngilizce README'nin tamamını](README.md) okuyun.
