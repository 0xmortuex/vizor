# Değişiklik günlüğü

CHANGELOG.md dosyasının Türkçesi: aynı sürümler, aynı sırayla (en yenisi en üstte), her biri bir
`## <sürüm> - <tarih>` başlığıyla. Uygulama Türkçe kullanıldığında notları bu dosyadan gösterir. Burada
bulunmayan bir sürümün notları İngilizce gösterilir ve bu açıkça belirtilir.

## 2.4.37

Sekiz yeni özellik geldi; ayrıca Vizor artık kendini güncelleyebiliyor.

### Güncellemeler
- Vizor açılırken yeni bir sürüm olup olmadığına bakar ve bulursa arka planda indirir. Siz Yüklemek için yeniden başlat'a tıklamadan hiçbir şey yüklenmez. Otomatik denetimi Ayarlar › Güncellemeler bölümünden kapatabilirsiniz.
- Bir güncellemeden sonra Genel bakış sayfası o sürümdeki yenilikleri bir kez gösterir. Tüm değişiklikleri gör, her sürümün notlarını listeler.
- Sürüm notları artık Türkçe de okunabiliyor.

### Oyunlar
- Bu oyunu oynadığımda: Oyunlar sayfasında her oyun için çözünürlük, görünüm, göz koruma, nişangah ve hızlandırma seçin. Oyun başlayınca Vizor bunları açar, oyun kapanınca her şeyi eski haline getirir; uygulama çökmüş olsa bile. Gelişmiş düzeyde bir mikrofon hazır ayarı da ekleyebilirsiniz.
- Son oyun özeti: bir oyun kapandığında Genel bakış sayfası oynama süresini, ortalama FPS'yi, %1 low değerini ve ping'i gösterir. Hızlandırma açıksa, hızlandırmasız oynadığınız son oyunlara göre gerçekten işe yarayıp yaramadığını da söyler.

### Ağ
- Bağlantımı düzelt: neyin çalışmadığını seçin (Discord, Roblox, bir oyun ya da her şey). Vizor internetinizi, DNS'i ve ilgili sunucuları denetler, olası nedeni bulur ve tek bir çözüm önerir, ardından yeniden test eder. Siz düzeltme düğmesine basmadan hiçbir şey değişmez.

### Ses
- Ses değiştiricide ses hazır ayarları: Doğal, Robot, Telsiz, Kalın, Sincap ve Yankı / Mağara. Her birini kulaklığınızda önizleyebilirsiniz; önizleme görüşmeye asla gönderilmez.
- Oyun içi ses paneli: bir tuşu basılı tuttuğunuzda (varsayılan Ctrl+Shift+S; siz açana kadar kapalıdır) ses paneli pedleriniz oyunun üzerinde görünür. Bir pede tıklayın ya da rakamına basın. Kenarlıksız ve pencereli oyunlarda çalışır, özel tam ekranda çalışmaz.
- Ses aygıtı bağlantı kopmaları: Vizor, USB kulaklığınızın ya da başka bir ses cihazınızın bağlantısının ne sıklıkla koptuğunu sayar. Bu günde ikiden fazla olursa o cihaz için USB güç tasarrufunu kapatmayı önerir. Değişikliği Doktor › Geçmiş bölümünden geri alabilirsiniz.

### Nişangah
- Paylaşım kodları: bir arkadaşınızın gönderdiği nişangah kodunu yapıştırın, önizlemeye bakın, bir ad verin ve kitaplığınıza kaydedin. Tasarımcı artık Gelişmiş düzeyde; Temel düzeyde kayıtlı nişangahlarınızdan birini seçersiniz.

### Veri klasörü
- Vizor verilerini artık %APPDATA%\vizor klasöründe tutuyor. Game Control Center kullandıysanız verileriniz %APPDATA%\game-control-center klasöründen bir kez buraya kopyalanır ve her dosya denetlenir. Eski klasör korunur. Kopyalama başarısız olursa hiçbir şey silinmez ve Vizor eski klasörü kullanmaya devam eder; nedenini Doktor sayfası gösterir.
- Yönetici yardımcısını kullanıyorsanız, yeni klasörü kullanması için Ayarlar › Yönetici yardımcısı bölümünden bir kez yeniden kurun. Bunun gerektiğini Vizor size söyler.
- Sesli komutlardaki "hey gcc" uyandırma sözü artık "hey vizor".

## 2.4.36 - 2026-12-06

Game Control Center artık **Vizor**: Game Control Center araçları, yeniden tasarlanmış bir Windows 11
uygulamasında. Varsayılan tema Sıcak Taş, simge ise Visor V.

### Yeni görünüm
- Temel, Gelişmiş ve Hata ayıklama ayrıntı düzeyleri. Temel, başlamak için gerekenleri gösterir; Gelişmiş ince ayarları ve geçmişi ekler; Hata ayıklama günlükleri ve ham değerleri ekler.
- Gruplanmış gezinme (ya da dar bir şerit), ayarlar, sayfalar ve oyunlar için üst çubukta bir arama kutusu (Ctrl+K) ve yeni kurulumlar için bir kurulum sihirbazı.
- Her sayfa, daha anlaşılır Türkçe ve İngilizce metinlerle yeniden tasarlandı.
- Vizor'un temaları, yazı tipi, boyutu ve stili; koyu temalar için iki kontrast seçeneği. Mevcut profiller kayıtlı temalarını korur.

### Oyunlar ve hızlandırma
- Oyunlar artık açılabilen sade satırlar halinde. Hemen hızlandırın, Güvenli ya da Rekabetçi'yi seçin veya ince ayarları kendiniz belirleyin. Oyun kapalıysa hızlandırmanın neden kullanılamadığı açıklanır.
- Hızlı test: aynı oturumun bir bölümünde hızlandırma kapalı, bir bölümünde açık ölçülür ve sonuç tek cümleyle söylenir.
- Yalnızca okuyan kurulum denetimleri: yenileme hızı, RAM hızı, bellek bütünlüğü ve sabit diskte duran oyunlar.

### Ekran
- Gerilmiş boyutları ve NVIDIA özel çözünürlüklerini de içeren çözünürlük listesi.
- Göz koruma, görüntü filtreleri, önizlemeli hazır görünümler ve filtre profilleri.

### Ses
- Ses değiştirici ve seslendirme; Türkçe sesler (Microsoft Tolga) ve ses dili seçimi de dahil.
- Mikrofon, ses vermeyi bırakan bir akışı yeniden başlatır; örneğin kulaklığın USB alıcısı çıkarılıp yeniden takıldığında.

### Düzeltmeler ve cihazlar
- Yönetici yardımcısı, yoğun bir bilgisayarda da sorunsuz başlar.
- Daha fazla Compx kablosuz farenin pil durumu görünür.
- Oyun içi gösterge ve görev çubuğundaki pil şeridi artık "Could not read the language setting" (dil ayarı okunamadı) uyarısını göstermiyor.

### Game Control Center'dan yükseltme
- Vizor, Game Control Center'ın yanına ayrı bir uygulama olarak kurulur ve mevcut ayarlarınızı kullanmaya devam eder. Yükselttikten sonra, adı değişen yardımcı görevini kaydetmek için Ayarlar › Yönetici yardımcısı › Yönetici yardımcısını kur'u kullanın.
