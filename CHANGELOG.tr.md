# Değişiklik günlüğü

CHANGELOG.md dosyasının Türkçesi: aynı sürümler, aynı sırayla (en yenisi en üstte), her biri bir
`## <sürüm> - <tarih>` başlığıyla. Uygulama Türkçe kullanıldığında notları bu dosyadan gösterir. Burada
bulunmayan bir sürümün notları İngilizce gösterilir ve bu açıkça belirtilir.

## 4.6.98 - 2026-12-29

Bu sürüm, bir hatanın nasıl giderileceğini hatanın göründüğü yerde, çoğu zaman tek düğmeyle gösterir.

### Hatalar

- Hatalar artık yardımla birlikte gelir: Vizor nedeni giderebiliyorsa bir düğme, gideremiyorsa kısa adımlar gösterilir. Bu, bildirimler ve zil için de geçerlidir.
- Bypass başlatılamadığında hata, eksik olanı sunar; örneğin **Zapret'i indir** veya **Yönetici yardımcısını kur**.
- **Yeniden dene**, az önce yaptığınız işlemi yineler; böylece düğmeyi yeniden aramanız gerekmez.
- Uygulama ses düzeyleri dosyası veya Hızlı bul dosyası bozulduğunda **Bir kopyasını sakla ve sıfırdan başla** düğmesi artık hatanın içindedir.
- Başka hiçbir şey işe yaramazsa hata sizi **Sorun bildir** düğmesine yönlendirir. Hiçbir şey kendiliğinden gönderilmez.

### Düzeltmeler

- Sıfırdan başlamak, sağlam bir ayar dosyasını yalnızca Vizor açılırken başka bir program kullandığı için artık kenara ayırmaz. Vizor önce dosyayı yeniden okur.
- Bir ayar dosyası daha yeni bir Vizor'dan geliyorsa hata artık **Güncellemeleri denetle** düğmesini sunar.
- Hata iletileri artık "Error invoking remote method" gibi teknik metinlerle başlamaz.

**Yüklemek için yeniden başlat** seçeneğine tıklayın veya 64 bit Windows 11 için **Vizor-Setup-4.6.98.exe** dosyasını indirin. Kurulum dosyası imzasız olduğu için Windows SmartScreen uyarı verebilir.

## 4.6.56 - 2026-12-26

Bu sürüm, kaldırmadan önce Vizor'un Windows değişikliklerinin geri alınıp alınmayacağını sorar, uygulamadan sorun bildirmenizi sağlar ve çok daha az bellek kullanır.

### Kaldırma

- Vizor'u kaldırırken artık önce size sorulur: **Önce geri al**, **Yine de kaldır** veya **İptal**. Güncellemeler bunu hiçbir zaman sormaz.
- **Önce geri al**, Ayarlar › Veri ve yedek bölümündeki yeni "Vizor'u kaldırmadan önce" kartını açar. Kart, hâlâ açık olan değişiklikleri listeler ve tek düğmeyle geri alır. Vizor'un geri alamadıkları, örneğin bir NVIDIA özel çözünürlüğü, nedeniyle birlikte gösterilir.
- Kaldırma programı artık Vizor'un düzgün kapanmasını bekler; böylece çalışan bir hızlandırma önce geri alınır. Ayrıca Vizor'un iki yönetici görevini, yönetici yardımcısının klasörünü ve Windows ile başlatma kaydını kaldırır. Ayarlarınız kalır.

### Sorun bildirme

- Ayarlar › Hakkında bölümündeki ve FPS yakalama ile DPC testi hatalarının yanındaki **Sorun bildir** düğmesi bir rapor kaydeder ve bir GitHub formu açar. Hiçbir şey kendiliğinden gönderilmez. Form herkese açıktır ve bir GitHub hesabı gerektirir.
- Rapor adınızı, klasörlerinizi ve adreslerinizi gizler. Oyun, program, sahne ve profil adları yine de görünebilir; bu yüzden göndermeden önce raporu okuyun.

### Performans

- Mikrofon, ses değiştirici ve görüntü filtresinin her biri öncekinin yaklaşık onda biri kadar bellek kullanır. 12 çekirdekli bir test bilgisayarında mikrofonun kullanımı 782 MB'den 75 MB'ye düştü.
- Bir mikrofon sessiz kaldığında Vizor artık yeniden başlatmalar arasında daha uzun, en çok 5 dakika bekler. Önceden her dakika yeniden başlatıyordu.

### Düzeltmeler

- Vizor'un imza ve dosya denetimleri, Vizor PowerShell 7'den başlatıldığında da artık çalışır.

**Yüklemek için yeniden başlat** seçeneğine tıklayın veya 64 bit Windows 11 için **Vizor-Setup-4.6.56.exe** dosyasını indirin. Kurulum dosyası imzasız olduğu için Windows SmartScreen uyarı verebilir.

## 4.5.97 - 2026-12-23

Bu sürüm, Vizor'un güncellemeden sonra gizli kalması sorununu giderir.

### Güncellemeler

- **Yüklemek için yeniden başlat** seçeneğinden sonra Vizor artık penceresini her zaman yeniden açar. Önceden, küçültülmüş başlatma açıksa tepside gizli kalıyor ve yeniden başlamamış gibi görünüyordu. Vizor'u kendiniz açtığınızda veya Windows ile başladığında ayarlarınız geçerli olmaya devam eder.

**Yüklemek için yeniden başlat** seçeneğine tıklayın veya 64 bit Windows 11 için **Vizor-Setup-4.5.97.exe** dosyasını indirin. Kurulum dosyası imzasız olduğu için Windows SmartScreen uyarı verebilir.

## 4.5.84 - 2026-12-22

Bu sürüm, yeni bir Vizor sürümünü yalnızca Ayarlar › Güncellemeler bölümünde değil, her sayfada bildirir.

### Güncellemeler

- Bir güncelleme indirildiğinde her sayfanın üstündeki bir çubuk size seçenekleri sunar: **Yüklemek için yeniden başlat**, **Yenilikler** (sürüm notlarını tarayıcınızda açar) veya **Daha sonra**. Daha sonra, çubuğu Vizor'un bir sonraki açılışına kadar gizler. Oyun çalışırken çubuk gösterilmez.
- Vizor artık açık kaldığı sürece 6 saatte bir de güncelleme arar, ancak oyun sırasında aramaz. Önceden yalnızca başlarken arıyordu. Otomatik güncellemeleri Ayarlar › Güncellemeler bölümünden kapatabilirsiniz.

**Yüklemek için yeniden başlat** seçeneğine tıklayın veya 64 bit Windows 11 için **Vizor-Setup-4.5.84.exe** dosyasını indirin. Kurulum dosyası imzasız olduğu için Windows SmartScreen uyarı verebilir.

## 4.5.63 - 2026-12-22

Bu sürüm, oyun oynarken neyin ters gittiğini gösteren beş yeni denetim ekler.

### Bypass

- Bypass sayfasındaki yeni **Test et** düğmesi, Bypass çalışırken Roblox ve Discord'un erişilebilir olup olmadığını denetler.

### Oturumlar

- Bir oyun, güncellemeden sonraki ilk oturumda çökerse veya yavaş çalışırsa Vizor o oturumu işaretler, size bir kez haber verir ve olası nedenin güncelleme olduğunu söyler. "Yavaş", oyunun her zamanki FPS değerinden en az %20 düşük demektir.
- Kumandanızın bağlantısı oyun sırasında kopup 2 dakika içinde geri gelirse oturum bunun kaç kez ve ne zaman olduğunu gösterir. Xbox uyumlu kumandalarla çalışır.
- Bir oturumdaki birden çok not artık kendi satırında gösteriliyor. Önceden ikincisi boş bir daireye dönüşebiliyordu.

### Doktor

- Bir ses veya ağ sürücüsü değiştiğinde Doktor bunu 14 gün boyunca gösterir; değişiklik "Ne değişti?" bölümünde de yer alır. Windows Update yalnızca Windows günlüğü bunu kanıtlıyorsa belirtilir. Bu sürümün ilk başlatılışında geçerli sürücüleriniz kaydedilir; değişiklikler bundan sonra gösterilir.
- Doktor, OneDrive çalışırken oyun veya kayıt klasörleri OneDrive içindeyse uyarır, çünkü oynarken eşitlenmeleri takılmaya yol açabilir.

**Kurmak için yeniden başlat** seçeneğine tıklayın veya 64 bit Windows 11 için **Vizor-Setup-4.5.63.exe** dosyasını indirin. Kurulum dosyası imzasız olduğu için Windows SmartScreen uyarı verebilir.

## 4.4.66 - 2026-12-20

Bu sürüm, yeni kurulmuş bir Windows 11 bilgisayarda çıkan sorunları ve birçok küçük eksiği giderir.

### İlk başlatma

- Mikrofon, ses değiştirici ve ekran filtresi motorlarına ilk başlatmada artık 5 dakikaya kadar süre tanınıyor, çünkü Windows önce dosyaları denetliyor. Önceden 30 saniye sonra hata veriyorlardı. Sonraki başlatmalar hızlıdır.
- Kurulum sihirbazı, hiçbir şey ayarlanmayan adımlar için "Atlandı" yazıyor.
- Windows yönetici onayını iptal ederseniz Vizor bunu artık bildiriyor ve hiçbir şey değiştirilmiyor.
- Ses aygıtı olmayan bir bilgisayarda artık yanlış VB-Audio Virtual Cable hatası gösterilmiyor.

### Yönetici yardımcısı ve Bypass

- Standart bir Windows hesabında Vizor, yönetici yardımcısının orada çalışamayacağını parola istenmeden önce açıklıyor. Vizor'un geri kalanı çalışır.
- Virüsten koruma programı indirilen Zapret dosyasını kaldırırsa Vizor artık diski suçlamak yerine bunu söylüyor. Korumanızı açık bırakın: virüsten koruma programının Zapret'i engellediği bir bilgisayarda Bypass kullanılamaz.
- Oturum açılışında başlatma Zapret dosyalarıyla artık eşleşmiyorsa Bypass sayfası onarım gerektiğini bildiriyor. Ayarlar › Yönetici yardımcısı bölümündeki "Yeniden kur" bunu onarır.

### Değişiklikleri geri alma

- Oyun hızlandırma, sahneler, uygulama ses düzeyleri ve sınırlayıcı, Vizor beklenmedik şekilde kapansa da geri alma kayıtlarını koruyor; kapatılıp yeniden açılan programları da tanıyor.
- Bir güncelleme kurulmadıysa (örneğin yönetici onayı reddedildiyse) Vizor bunu bir sonraki başlatmada bildiriyor.

### Temizlik

- Vizor kaldırıldığında artık yönetici görevleri, Windows ile başlatma kaydı ve kurulum dosyasının 223 MB'lık kopyası da siliniyor. Ayarlarınız kalır.
- Motorların geçici dosyaları Vizor başlarken temizleniyor.
- Eski Game Control Center kartı, eski uygulamadan kalan Windows görevlerini de bulup kaldırıyor.

**Kurmak için yeniden başlat** seçeneğine tıklayın veya 64 bit Windows 11 için **Vizor-Setup-4.4.66.exe** dosyasını indirin. Kurulum dosyası imzasız olduğu için Windows SmartScreen uyarı verebilir.

## 4.4.53 - 2026-12-20

### Zapret dosyalarını içe aktarma

- Kurulum sihirbazında, Bypass sayfasında ve ağ sorun gidericisinde **İncele ve içe aktar** düğmesi artık dosyaları indirme düğmesinin hemen altında gösteriyor. Temel modda kalabilirsiniz.
- Dosya adlarını, boyutlarını ve SHA-256 değerlerini kontrol edin, ardından kutuyu işaretleyip kopyalamayı onaylayın. Kontrol veya kopyalama başarısız olursa hata mesajı düğmelerin yanında görünür. Buradan tekrar deneyebilirsiniz.

**Kurmak için yeniden başlat** seçeneğine tıklayın veya 64 bit Windows 11 için **Vizor-Setup-4.4.53.exe** dosyasını indirin. Kurulum dosyası imzasız olduğu için Windows SmartScreen uyarı verebilir.

## 4.4.40 - 2026-12-20

### Güncellemeler

- Vizor kapanırken görev çubuğundaki pil göstergesi artık yeniden açılıp güncellemeyi engellemiyor.
- Kurulumun ilerleyişini küçük bir pencerede Türkçe veya İngilizce takip edebilirsiniz. Kurulum süresini kısaltmak için uygulama dosyaları artık ikinci kez kopyalanmıyor.

### Yönetici yardımcısı

- Vizor yardımcının yeniden kurulmasını isterse Ayarlar › Genel › Yönetici yardımcısı › Yeniden kur yolunu izleyin. Yardımcı bağlıyken de bu seçenek artık Temel modda görünüyor.
- Yeni ayarlar, Vizor'u yeniden başlatmadan bir sonraki istekte kullanılır. Kurulumdan önce çalışan bir bypass varsa durdurun.

**Kurmak için yeniden başlat** seçeneğine tıklayın. Mevcut sürümünüz takılırsa görev çubuğundaki pil göstergesini kapatın, sistem tepsisinden Vizor'dan çıkın ve **Vizor-Setup-4.4.40.exe** dosyasını çalıştırın (64 bit Windows 11). Güncellemeden sonra göstergeyi tekrar açabilirsiniz. Kurulum dosyası imzasız olduğu için Windows SmartScreen uyarı verebilir.

## 4.4.0 - 2026-12-17

Büyük bir güncelleme: Roblox ve Discord için tek bypass, çökme ve gecikme bulucular, oyun kaydı yedekleri ve daha güvenli bir yönetici yardımcısı.

### Roblox ve Discord
- Artık tek bir anahtar, "Roblox ve Discord için başlat", ve tek bir profil, "Roblox + Discord", ikisini birden kapsıyor. Ayrı yerleşik Discord profili kaldırıldı; onu kullanan oyunlar, sahneler ve oturum açılışında başlatma artık bu profili kullanıyor. Sizin oluşturduğunuz profiller korunur. Eski anahtarlarınız aktarılır ve eski ayar dosyaları yedek olarak saklanır.
- Discord Klipler: oynarken Discord'un klip kaydedicisi en az bir dakika boyunca bir işlemci çekirdeğinin %10'u veya daha fazlasını kullanırsa Vizor bunu her oyun için bir kez söyler ("Bir daha söyleme" bunu kapatır; Ayarlar › Bildirimler'den yeniden açabilirsiniz). Oturum, Oturumlar › Geçmiş'te "Discord Klipler" etiketi alır.

### Sorunları bulun
- Çökmeler: bir oyun çöktüğünde Vizor neyin bozulduğunu (oyun, grafik sürücüsü veya Windows) bir bildirimde, Oturumlar › Geçmiş'te ve Doktor › Çökmeler'de gösterir. 30 gün içinde oyunun kendi dosyalarında iki veya daha fazla çökme olursa "Oyun dosyalarını doğrula" görünür.
- Başlatma denetimi: başladıktan hemen sonra kapanan bir oyun eksik Microsoft çalışma zamanları için denetlenir ve Vizor kurulması gerekeni söyler.
- Bellek sızıntısı izleme: RAM'i veya grafik belleği sürekli artan bir oyun "Bellek sızıntısı" etiketi ve Oturumlar › Geçmiş'te bir satır alır.
- VRAM dolu: grafik belleği 30 saniye dolu kalırsa canlı çubukta bir etiket görünür ve oturuma bir not eklenir.
- Sürücü kararı: grafik sürücüsü değiştikten sonra Vizor her oyunu öncesi ve sonrasıyla karşılaştırır (Doktor satırı ve İçgörüler kartı). Sürücü değişikliğinden veya gölgelendirici temizliğinden sonraki ilk oturum ısınma sayılır.
- Aylara göre sıcaklıklar: yüksek yükte GPU ve CPU sıcaklıkları ay ay, Doktor'da toz denetimiyle.
- Ağ: "Günün saatine göre ping" her saat için olağan pinginizi gösterir. Wi-Fi'da ağ taramaları dördüncü bir gecikme nedeni olarak gösterilir ve "Oynarken taramayı durdur" oyun sırasında bunları durdurur.
- Doktor: fare ivmesi denetlenir; Kapat düğmesini Doktor › Geçmiş'ten geri alabilirsiniz. Yeni Windows Güvenliği satırları: gerçek zamanlı virüs koruması ve fidye yazılımı korumasının kaydetmesini engellediği oyunlar.

### Yeni
- Oyun kaydı yedeği: kayıtlarınız her oturumdan sonra kopyalanır (kurulum sihirbazı, Ayarlar veya oyun başına) ve geri yüklenebilir. Oyun ayar dosyaları da onlarla birlikte yedeklenir.
- Bu oyun öndeyken (oyunun sayfasında, hepsi varsayılan olarak kapalı): fareyi bu monitörde tut, Windows tuşunu kapat, Yapışkan Tuşlar penceresi çıkmasın. Alt+Tab yaptığınız veya oyun kapandığı anda her şey normale döner.
- Özetinizde Oturumlar sayfasında Hafta / Ay seçimi var.
- Doktor › Fare ve kumanda'da adım adım çubuk ve tetik testi var.
- Bir grafik sürücüsü güncellemesinden sonra tek bir bildirim Araçlar › Temizleyici'deki gölgelendirici önbelleklerini gösterir.

### Daha güvenli
- Yönetici yardımcısı yalnızca gerçek Vizor ile konuşur, yalnızca Vizor'un önerdiği DNS sunucularını ayarlar, bypass'ı yalnızca Program Files'taki denetlenmiş bir kopyadan çalıştırır ve sıradan bir programın değiştirebileceği bir kurulum klasörünü reddeder. Güncellemeden sonra yönetici yardımcısını yeniden kurun; bypass oturum açılışında başlıyorsa bunu bir kez kapatıp açın.
- Vizor.exe artık başka JavaScript çalıştırmak veya uzaktan hata ayıklama için açılmak üzere kullanılamaz.

### Düzeltildi
- Kayıt geri yükleme ve çekirdek park etme hata ayıklama satırı artık tarihleri yüzünden çökmüyor.
- Sürücü sürümleri çökme bulucuda NVIDIA'nın gösterdiği gibi (591.44) gösterilir.

### Kurulum veya yükseltme
2.4.37 veya daha yenisine sahipseniz Vizor bu güncellemeyi kendisi önerir: kurmak için Yeniden başlat'a tıklayın. Aksi halde aşağıdan **Vizor-Setup-4.4.0.exe** dosyasını indirin (64 bit Windows 11). Henüz kod imzalı değildir, bu yüzden SmartScreen uyarabilir: Ek bilgi › Yine de çalıştır.

## 4.0.27 - 2026-12-16

Dört yeni özellik: fare ve kumanda denetimi, gölgelendirici önbelleği temizliği, bir oyunun ayarlarını kodla paylaşma ve haftalık özet.

### Yeni
- Doktor › Fare ve kumanda: "Faremi test et" düğmesine basın ve fareyi 5 saniye boyunca pencerenin üzerinde hareket ettirin. Vizor raporlama hızını (Hz) ve ne kadar düzenli olduğunu gösterir; hız 500 Hz'in altındaysa Doktor uyarır. Bağlı Xbox uyumlu kumandalar listelenir; Windows bir kumandanın hızını bildirmediği için Vizor bunu ölçemez.
- Araçlar › Disk temizleyici artık daha fazla gölgelendirici önbelleğini temizleyebilir: NVIDIA'nın PerDriverVersion önbelleği, her Steam kitaplığındaki Steam gölgelendirici önbelleği ve NVIDIA'nın tüm sistem için tuttuğu önbellek (bunun için yönetici yardımcısı gerekir). Bir gölgelendirici önbelleğini her temizlediğinizde önce "Oyunların bunları yeniden oluşturacağını ve ilk başta takılma olabileceğini anlıyorum" kutusunu işaretlersiniz.
- Bir oyunun ayarlarını paylaşın: oyunun sayfasındaki Paylaş düğmesi; hızlandırma, ince ayarlar, oyun içi gösterge, gama, çözünürlük ve görüntü ayarlarını içeren bir kod verir. Dosya yollarınız, cihazlarınız, bypass, mikrofon ve kapatılan uygulamalar koda girmez. Oyunlar › Ayarları içe aktar, bir kodun neyi değiştireceğini gösterir; Uygula'ya basana kadar hiçbir şey değişmez.
- Haftanız: pazartesiden itibaren Genel bakış, geçen haftanın oyun süresini, ortalama FPS'ini ve takılma puanını bir önceki haftayla birlikte gösterir; Windows'un geri aldığı ve Vizor'un yeniden uyguladığı ince ayarların sayısını da. "Anladım" bunu gelecek pazartesiye kadar gizler; özet hafta boyunca Oturumlar sayfasında kalır. Haftada bir bildirim bunu haber verir, oyun oynarken asla.

### Kurulum veya yükseltme
2.4.37 veya daha yenisine sahipseniz Vizor bu güncellemeyi kendisi önerir: kurmak için Yeniden başlat'a tıklayın. Aksi halde aşağıdan **Vizor-Setup-4.0.27.exe** dosyasını indirin (64 bit Windows 11). Henüz kod imzalı değildir, bu yüzden SmartScreen uyarabilir: Ek bilgi › Yine de çalıştır.

## 3.9.20 - 2026-12-16

Kurulum sihirbazı için küçük bir düzeltme.

### Düzeltildi
- Kurulum sihirbazı, Görünümünüzü seçin: "Kış temaları" başlığı yeniden kendi satırında, açıklamasının üstünde.
- Aynı adım artık görünümü daha sonra Ayarlar › Görünüm'den değiştirebileceğinizi söylüyor; daha önce artık var olmayan bir yeri gösteriyordu.

### Kurulum veya yükseltme
2.4.37 veya daha yenisine sahipseniz Vizor bu güncellemeyi kendisi önerir: kurmak için Yeniden başlat'a tıklayın. Aksi halde aşağıdan **Vizor-Setup-3.9.20.exe** dosyasını indirin (64 bit Windows 11). Henüz kod imzalı değildir, bu yüzden SmartScreen uyarabilir: Ek bilgi › Yine de çalıştır.
## 3.8.99 - 2026-12-15

Araçlar sayfası için iki düzeltme.

### Düzeltildi
- Alan görüntüleyici: BitLocker ile kilitlenmiş bir sürücü artık tüm sürücü listesini "Unknown system error" hatasıyla durdurmuyor. Kilitli sürücü, siz kilidini açana kadar listede gösterilmez.
- Disk temizleyici: bir yükleyicinin Temp klasörünüzde bıraktığı bozuk bir uygulama paketi (.asar dosyası) artık taramayı "Invalid package" hatasıyla durdurmuyor. Artık diğer dosyalar gibi ele alınıyor.

### Kurulum veya yükseltme
2.4.37 veya daha yenisine sahipseniz Vizor bu güncellemeyi kendisi önerir: kurmak için Yeniden başlat'a tıklayın. Aksi halde aşağıdan **Vizor-Setup-3.8.99.exe** dosyasını indirin (64 bit Windows 11). Henüz kod imzalı değildir, bu yüzden SmartScreen uyarabilir: Ek bilgi › Yine de çalıştır.

## 3.8.86 - 2026-12-14

Yeniden tasarlanan Vizor: her sayfada canlı durum çubuğu, nadir seçenekleri katlanmış daha sade sayfalar, bas-başlat hızlandırma düğmesi ve oyununuzu neyin takılttığını bulan araçlar. Sürüm 2.4'ten 3.8'e atlıyor, çünkü Vizor'un sürümü ilk sürümden bu yana yapılan her değişikliği sayar ve bu güncellemede çok sayıda değişiklik var.

### Daha sade sayfalar
- Her sayfanın üstündeki canlı durum çubuğu çalışan oyunu, FPS'i, mikrofonunuzu, bypass'ı ve son Doktor sonucunu gösterir. Sayfasını açmak için bir parçaya tıklayın. Ayarlar › Görünüm › Canlı durum çubuğu'ndan Tam, Kompakt veya Gizli'yi seçin.
- Nadir seçenekler, bir bölümün sonundaki "Diğer seçenekler" altında, içindeki seçenek sayısıyla birlikte durur. Seçeneklerden birine bakılması gerektiğinde kendiliğinden açılır. Hangi seçeneklerin var olduğuna yine Temel ve Gelişmiş karar verir.
- Yan menüde renkli grup simgeleri var ve Doktor'un sonucu görünür.
- Ana sayfa, bilgisayarınızın ne kadar hazır olduğunu bir halka olarak, düzeltmeleri altında ve oyunlarınızı kısa satırlar olarak gösterir.
- Her oyunun kendi sayfası var (Oyunlar › oyun): üstte Oyna ve Hızlandır, kart olarak hızlandırma ön ayarları ve gerdirilmiş çözünürlüklerin önizlemesi.
- Ses'in tüm grupları için tek bir yan liste var. Doktor önce düzeltilecekleri, her birini ne yapmanız gerektiği ve bir düzeltme düğmesiyle listeler; yalnızca Vizor dışında düzeltilebilen bir denetim bunu belirtir. Geçen denetimler katlanır (Gelişmiş) ve geçmiş denetimler saklanır.
- Düzeltildi: kurulumun mikrofon adımını açmak artık Vizor'un başka yerlerindeki mikrofon düzeyi göstergelerini durdurmuyor.

### Yeni görünüm
- Her sayfanın yeni, daha düzenli bir yerleşimi var: üstte bir durum kartı, tek sütunda hizalanmış ayarlar, ayar başına tek kısa satır (ayrıntılar Daha fazla altında) ve uzun sayfalarda yan menüler.
- Ayarlar gruplara ayrıldı (Genel, Görünüm, Bildirimler, Başlangıç ve tepsi, Kısayol tuşları, Entegrasyonlar, Veri ve yedek, Güncellemeler, Hakkında). Arama yine her ayarı bulur ve grubunu açar.
- Oyun hızlandırma: hızlandırma açıkken yanan yuvarlak bir bas-başlat düğmesi.
- Yeni temalar: Kış, Yılbaşı ve Buz; Vizor penceresinin içine kar yağar (oyunların üstüne asla yağmaz, oynarken durur). Miktarını Ayarlar › Görünüm'den seçin.
- Genel bakış'taki hazırlık kartında Anladım düğmesi var: yeni veya daha kötü bir şey bulunana kadar gizli kalır.

### Daha hızlı
- Takılmaya neyin yol açtığını bul (Doktor sayfası): siz oynarken 30 veya 60 saniye kayıt alır ve işlemcinizi bekleten sürücüyü, örneğin Wi-Fi veya ekran kartı sürücünüzü, o tür sürücüye uygun bir çözümle birlikte adıyla gösterir. Yönetici yardımcısı gerekir.
- FPS'inizi ne sınırlıyor (Oyun içi gösterge sayfası): göstergedeki yeni satır oynarken İşlemci sınırlı, Ekran kartı sınırlı, Dengeli veya FPS sınırı gösterir.
- Oyundan sonra özet, maç boyunca FPS'inizi neyin sınırladığını ve o oyundaki son 10 oturumunuzla karşılaştırılan bir takılma puanını gösterir.
- Windows'un geri aldığı ayarlar (Doktor sayfası): Windows Update veya başka bir uygulama Vizor'un bir ayarını geri aldığında Vizor bunu fark eder ve yeniden uygulamayı önerir; isterseniz kendisi yeniden uygular.

### Ses
- Her uygulamanın cihazı (Ses › Uygulama ses düzeyleri): her uygulamayı kendi çıkışına gönderin, örneğin Discord'u kulaklığınıza, oyunu hoparlörlerinize; VB-Cable gerekmez. Bir oyunun kuralı, oyun çalışırken cihazları değiştirebilir; oyun kapanınca her şey eski haline döner.
- Modele göre kulaklık EQ'su (Ses › Uygulama ses düzeyleri): kulaklık modelinizi arayın, Vizor AutoEq projesinden bir düzeltme EQ'su uygulayarak sesi dengeler. Oyun EQ'su ile birlikte çalışır. Ücretsiz Equalizer APO gerekir.
- Ses cızırtısının nedenini bul (Ses › Uygulama ses düzeyleri): takılma bulucuyla aynı test, cızırtı ve patlamalar için açıklanır.
- Windows mikrofonunuzu uygulamalar için açamadığında Vizor artık bunu Ses sayfasında söyler, üzerindeki ses efekti eklentilerini (Voice Clarity veya Sonar gibi) adıyla gösterir ve ses ayarlarını açmayı ya da Windows sesini yeniden başlatmayı önerir.
- Ses değiştirici artık sanal kablonun kendi kayıt ucunu mikrofon olarak kullanarak başlamaz (bu bir döngü ve hata oluşturuyordu). Mikrofon hataları artık hata kodları yerine açık bir dille yazılır.

### Oyunlar ve ekran
- Otomatik hızlandırma (Oyun hızlandırma sayfası): bir oyun başladığında onu kendiliğinden hızlandırır, kapanınca her şeyi eski haline getirir. Siz açmadıkça kapalıdır.
- Bypass, Roblox (veya Bloxstrap, Fishstrap, Voidstrap, Corestrap) çalışırken kendiliğinden başlar ve kapandıktan sonra durur. Discord için de aynısı vardır ama kapalıdır. İkisini de Bypass sayfasından kapatabilirsiniz.
- Çözünürlük değişiklikleri artık 15 saniye içinde onaylamanızı ister; onaylamazsanız eski çözünürlük geri gelir, çökmeden sonra da. Tek tıkla gerdirilmiş boyutlar: 4:3, 5:4 ve 16:10.
- Vizor'un kısayol tuşları VALORANT çalışırken kapanır ve oyun kapanınca geri gelir. Bunu Ayarlar › Kısayol tuşları'ndan kapatabilirsiniz.
- Göz koruma kısayol tuşu (Ekran, Gelişmiş) ve ekran kartınızı, monitörlerinizi ve mikrofonlarınızı, hangi özelliklerin bilgisayarınızda çalıştığını gösteren Bu bilgisayar kartı (Doktor sayfası ve kurulum).
- Bazı özellikler aligorgu10'un Pivot uygulamasından esinlenmiştir. Teşekkürler!

### Kurulum veya yükseltme
2.4.37 veya daha yenisine sahipseniz Vizor bu güncellemeyi kendisi önerir: kurmak için Yeniden başlat'a tıklayın. Aksi halde aşağıdan **Vizor-Setup-3.8.86.exe** dosyasını indirin (64 bit Windows 11). Henüz kod imzalı değildir, bu yüzden SmartScreen uyarabilir: Ek bilgi › Yine de çalıştır.

## 2.4.41 - 2026-12-07

Görüşmenin iki ucunda da daha temiz sesler, bas-konuş ve bilgisayarınızın oyunları nasıl çalıştırdığı üzerinde daha fazla denetim.

### Ses
- Güçlü (YZ) gürültü bastırma: Ses › Ses değiştirici'de Gürültü bastırmayı Güçlü (YZ) olarak ayarlayarak Standart'tan daha fazla arka plan gürültüsünü giderebilirsiniz. Bir işlemci çekirdeğinin yaklaşık %20'sini kullanır ve yaklaşık 40 ms gecikme ekler (Standart: yaklaşık 10 ms). Varsayılan Standart olarak kalır.
- Takım arkadaşlarını temizle (Ses › Ses değiştirici): Discord'da duyduklarınızdan klavye tıklamalarını ve arka plan gürültüsünü giderir. İkinci bir sanal kablo gerekir (VB-Audio Hi-Fi Cable veya VB-Cable A+B); Vizor, Discord'da hangi çıkışı seçeceğiniz dahil adımları gösterir. Duyduklarınıza yaklaşık 30–60 ms ekler; gerçek gecikme kartta görünür.
- Bas-konuş (Ses › Mikrofon): mikrofonunuzu tüm uygulamalarda aynı anda açmak için bir tuşu veya kumanda düğmesini basılı tutun.
- Ses yüksekliği sınırlayıcı (Ses): seçtiğiniz uygulamalardan gelen ani yüksek sesleri kısar; isteğe bağlı bir üst ses sınırı vardır.
- Ayak sesleri için oyun EQ'su (Ses ve Oyunlar sayfasında oyun başına): oyunda önemli olan sesleri yükseltir. Ücretsiz Equalizer APO gerekir.
- Düzeltildi: Windows yeniden bağladıktan sonra sessizleşen bir kulaklık mikrofonu, Durdur ve Başlat'a basılana kadar sessiz kalıyordu. Vizor artık onu 10 saniye sonra, 30 saniye sonra yeniden ve ardından ses gelene kadar her dakika kendiliğinden yeniden başlatır. Yalnızca ses gelmezken yeniden başlatır; konuşmanızı asla kesmez.

### Oyunlar
- CS2 öldürme klipleri (Ayarlar, OBS'nin yanında): her öldürmenizin klibini OBS'nin tekrar arabelleğiyle kaydeder. CS2 ve tekrar arabelleği açık OBS gerekir.
- Nişan alırken nişangâhı gizle (Nişangah sayfası): nişan alma düğmesini basılı tuttuğunuz sürece Vizor'un nişangahını gizler.
- Gecikme rozetleri (Oyun içi gösterge sayfası): bir oyunun karelerinin doğrudan ekrana mı yoksa gecikme ekleyen Windows masaüstü birleştiricisi üzerinden mi gittiğini gösterir.
- Oyun başına NVIDIA sürücü ayarları (Oyunlar sayfası): bir oyun için düşük gecikme modu, FPS sınırı ve Resizable BAR. Yönetici yardımcısı gerekir.
- Oyun başına işlemci ayarları (Oyunlar sayfası): oyun çalışırken çekirdek park etme, hızlandırma modu ve enerji tercihi; ayarlarınız sonrasında geri gelir.

### Daha hızlı
- Oyun oynarken arka plan uygulamalarını hafif tut (Oyun hızlandırma sayfası): bir oyun çalışırken tarayıcı gibi seçtiğiniz uygulamaların işlemci kullanımını sınırlar. Sınır sonrasında, bir çökmeden sonra bile kaldırılır.
- Ön plan zamanlaması (Oyun hızlandırma sayfası): Windows'un işlemci zamanını oyunla nasıl paylaştığını seçin ve iki ayarı A/B testiyle karşılaştırın.
- Doktor sayfasında Kesme modu (MSI) (Gelişmiş): hangi aygıtların MSI modunu kullandığını görün ve ekran kartınız ile diğer aygıtlar için değiştirin; bir geri yükleme noktası ve bir geri alma dosyası oluşturulur. Yönetici yardımcısı ve yeniden başlatma gerekir.

### Yükleme veya güncelleme
2.4.37 veya daha yeni bir sürümünüz varsa Vizor bu güncellemeyi kendisi önerir: yüklemek için Yeniden başlat'a tıklayın. Aksi halde aşağıdan **Vizor-Setup-2.4.41.exe** dosyasını indirin (64 bit Windows 11). Henüz kod imzalı değil, bu yüzden SmartScreen uyarabilir: Ek bilgi › Yine de çalıştır.

## 2.4.40 - 2026-12-07

Görüşmelerde daha temiz ses, daha hafif bir Vizor ve indirmelerden kaynaklanan daha az ping sıçraması.

### Ses
- Gürültü engelleme: Ses › Ses değiştirici bölümünde Gürültü engelleme'yi açın; klavye tıklamaları, fan ve arka plan uğultusu sesiniz Discord'a ya da oyuna ulaşmadan önce temizlenir. Yaklaşık 10 ms gecikme ekler ve az işlemci kullanır. Gücü Gelişmiş düzeydedir. İkisi üst üste binmesin diye Discord'un kendi gürültü engellemesini kapatın.

### Oyunlar
- Hızlı panel için kumanda: Oyun içi gösterge sayfasında Kumanda kullanın ayarını açın, ardından oyunda Görünüm + Menü düğmelerini yarım saniye basılı tutun. Yön tuşları ya da sol çubuk gezinir, A bir kutucuğu çalıştırır, B kapatır. Xbox ve diğer XInput kumandalarıyla çalışır. Oyunlar bastığınız düğmeleri yine görür.
- Oynarken indirmeleri duraklat (Ağ sayfası, varsayılan olarak kapalı): oyun çalışırken Vizor, Windows Update ve Microsoft Store arka plan indirmelerini sınırlar ve sonrasında ayarınızı geri getirir; uygulama çökmüş olsa bile. Yönetici yardımcısı gerekir. Steam ve Epic için Vizor, indirmelerinin oyun sırasında sürüp sürmediğini ve bunun nereden değiştirileceğini gösterir.
- Oyun sırasında ping'iniz sıçradıysa ve ağ meşgulse özet, indirmeleri duraklatmayı önerir.

### Vex
- Ne oynadığımı Vex'e bildir (Ayarlar › Vex bağlantısı, varsayılan olarak kapalı): siz oynarken Vex Oyun modunu, OBS yayın yaparken Yayıncı modunu açar. Vex'teki Vizor bağlantısı ayarının da açık olması gerekir.

### Daha hızlı
- Vizor arka planda çalışırken yaklaşık %70–80 daha az işlemci kullanıyor: canlı ping artık her saniye yeni bir program başlatmıyor, Vizor gizliyken Genel bakış ping atmayı bırakıyor ve gösterge ekran kartını sürekli çalışan tek bir okuyucuyla okuyor.
- Hata ayıklama düzeyindeki Ayarlar, Vizor'un kendisinin ne kadar bellek ve işlemci kullandığını gösteriyor.

## 2.4.39 - 2026-12-07

Düzeltmeler ve daha güvenli öneriler.

### Oyunlar
- Valorant, League of Legends ve FACEIT oyuncuları: Vizor artık Bellek bütünlüğünü kapatmanızı önermiyor. Kapalıysa ve oyununuz buna ihtiyaç duyuyorsa Vizor bunu söyler ve tam Windows ayarını gösterir.
- Bir oyunun uygulama ses düzeyleri artık tek bir yerde: Ses › Uygulama ses düzeyleri. Oyun profili paneli aynı kuralı düzenler. 2.4.38'de bir oyun profiline kaydedilen ses düzeyleri bir kez oraya taşınır; oyunun zaten bir kuralı olduğu için biri atlanırsa Vizor size söyler.
- Vizor kaydedilenleri okuyamasa bile oyun özeti kaydedilir; özeti kaybetmek yerine neyin ters gittiğini söyler.

### OBS Studio
- Tekrar oynatma arabelleğinin süresi artık OBS hangi dilde olursa olsun, arabellek başladıktan sonra gösteriliyor.
- Bir kaydı duraklatmak artık REC noktasını gizlemiyor.
- Vizor'u OBS'in WebSocket oturum listesinden çıkarırsanız artık kendiliğinden yeniden bağlanmıyor.
- Tekrar oynatma arabelleği kapalı ya da çalışmıyorken daha açık iletiler.

### Kısayollar
- Gösterge, gama ve nişangah tuşları kaydedilirken artık Vizor'un diğer tüm tuşlarıyla karşılaştırılıyor.
- Tüm klavye kısayolları listesinde ses paneli göstergesinin tuşunu değiştirmek, kaydetmeden önce rakam tuşlarını da denetliyor.

### Düzeltmeler
- Hızlandırma ve Doktor sayfalarındaki durum etiketleri Türkçede artık kesilmiyor.
- Bir çalışma kartının paylaşım kodunu kopyalamak başarısız olursa artık bunu bildiriyor.

## 2.4.38 - 2026-12-07

Vizor artık OBS ile çalışıyor, oyun özeti oyunun neden takıldığını söylüyor ve hızlı panel düğmelerinizi oyunun üzerine getiriyor.

### OBS Studio
- Vizor'u zaten kullandığınız OBS'e bağlayın (Ayarlar › OBS Studio). OBS parolanız şifreli saklanır ve hiçbir yedeğe konmaz.
- Her oyun için: oyun başlayınca kaydı ya da tekrar oynatma arabelleğini başlatın ve bir sahneye geçin. Oyun kapanınca Vizor yalnızca kendi başlattığını durdurur ve sahnenizi geri getirir.
- Klip tuşu: tekrar oynatma arabelleğinizin son saniyelerini kaydeder. Oyun özeti kliplerinizi Klasörü aç düğmesiyle listeler.
- Oyun içi gösterge bir REC noktası ve düşen kareleri gösterebilir. Kodlayıcı yetişemediği için OBS kare düşürdüyse özet bunu söyler.

### Oyunlar
- Oyunu ne yavaşlattı: özet, FPS'nin ya da ping'in kötüleştiği en fazla 3 anı, Vizor'un o anda kaydettikleriyle birlikte gösterir (örneğin işlemciyi kullanan bir program ya da kendini yavaşlatan ekran kartı). Neden kaydedilmediyse bunu söyler ve neyi açmanız gerektiğini belirtir.
- Hızlı panel: oyunda Ctrl+Shift+Q'ya basın (Oyun içi gösterge sayfasında siz açana kadar kapalıdır); hızlandırma, nişangah, mikrofon, ses değiştirici, göz koruma, renk görme ve ekran filtresi için. Ok tuşları ve Enter ile çalışır; Alt+Tab paneli kapatır. Özel tam ekranda çalışmaz.
- Oyun profillerinde ses: her oyun için Windows çıkış aygıtını, ses değiştirici hazır ayarını ve uygulama ses düzeylerini (örneğin Discord %60) değiştirin. Oyun kapanınca her şey eski haline döner; uygulama çökmüş olsa bile.

### Bildirimler ve kısayollar
- Oynarken sessiz (Ayarlar › Bildirimler, varsayılan olarak kapalı): Vizor oyun sırasında açılır bildirimlerini bekletir ve sonrasında tek bir özet gösterir. Hile önleyici ve güvenlik uyarıları yine gösterilir. Windows'un kendi bildirimleri için kart, Windows'ta oyun oynarken Rahatsız etmeyin modunun nereden açılacağını gösterir.
- Vizor'un her kısayolunu doğrudan Tüm klavye kısayolları listesinden değiştirin. Tuşu başka bir Vizor işlemi kullanıyorsa Vizor almadan önce sorar.

### Düzeltmeler
- Windows DNS ayarlarınızı bildiremediğinde hata artık Vizor'un iç komut dosyasını göstermek yerine nedenini söylüyor.
- Birkaç ağ sayfasını hızla açmak artık DNS okumasının zaman aşımına uğramasına yol açmıyor: aynı anda yapılan okumalar artık tek bir denetimi paylaşıyor.
- Otomatik yedekleri kendiniz kapattıysanız Doktor artık uyarı göstermiyor.
- Güncelleyici artık GitHub'da yeni adıyla vizor deposunu kullanıyor.

## 2.4.37 - 2026-12-07

Büyük bir güncelleme: Vizor artık kendini güncelleyebiliyor, ayarlarınızı kendiliğinden yedekliyor, oyunlarınızı sizin için başlatıyor ve bilgisayarınızı tek tıkla iyileştiriyor.

### Güncellemeler
- Vizor açılırken yeni bir sürüm olup olmadığına bakar ve bulursa arka planda indirir. Siz Yüklemek için yeniden başlat'a tıklamadan hiçbir şey yüklenmez. Otomatik denetimi Ayarlar › Güncellemeler bölümünden kapatabilirsiniz.
- Bir güncellemeden sonra Genel bakış sayfası o sürümdeki yenilikleri bir kez gösterir. Tüm değişiklikleri gör, her sürümün notlarını listeler.
- Sürüm notları artık Türkçe de okunabiliyor.

### Oyunlar
- Bu oyunu oynadığımda: Oyunlar sayfasında her oyun için çözünürlük, görünüm, göz koruma, nişangah ve hızlandırma seçin. Oyun başlayınca Vizor bunları açar, oyun kapanınca her şeyi eski haline getirir; uygulama çökmüş olsa bile. Gelişmiş düzeyde bir mikrofon hazır ayarı da ekleyebilirsiniz.
- Vizor'dan oynayın: Oyunlar ve Kitaplık sayfalarındaki Oyna düğmesi önce oyunun profilini ve hızlandırmasını hazırlar, sonra oyunu Steam, Epic, Riot, Roblox ya da oyunun kendi programıyla başlatır. Oyunu kapattığınızda her şey bir kez eski haline döner.
- Son oyun özeti: bir oyun kapandığında Genel bakış sayfası oynama süresini, ortalama FPS'yi, %1 low değerini ve ping'i gösterir. Hızlandırma açıksa, hızlandırmasız oynadığınız son oyunlara göre gerçekten işe yarayıp yaramadığını da söyler.

### Ağ
- Bağlantımı düzelt: neyin çalışmadığını seçin (Discord, Roblox, bir oyun ya da her şey). Vizor internetinizi, DNS'i ve ilgili sunucuları denetler, olası nedeni bulur ve tek bir çözüm önerir, ardından yeniden test eder. Siz düzeltme düğmesine basmadan hiçbir şey değişmez.
- Ağ sayfası artık Temel düzeyde: Bağlantımı düzelt, sade bir değerlendirmeyle canlı ping ve hangi DNS'i kullandığınız.

### Ses
- Ses değiştiricide ses hazır ayarları: Doğal, Robot, Telsiz, Kalın, Sincap ve Yankı / Mağara. Her birini kulaklığınızda önizleyebilirsiniz; önizleme görüşmeye asla gönderilmez.
- Oyun içi ses paneli: bir tuşu basılı tuttuğunuzda (varsayılan Ctrl+Shift+S; siz açana kadar kapalıdır) ses paneli pedleriniz oyunun üzerinde görünür. Bir pede tıklayın ya da rakamına basın. Kenarlıksız ve pencereli oyunlarda çalışır, özel tam ekranda çalışmaz.
- Ses aygıtı bağlantı kopmaları: Vizor, USB kulaklığınızın ya da başka bir ses cihazınızın bağlantısının ne sıklıkla koptuğunu sayar. Bu günde ikiden fazla olursa o cihaz için USB güç tasarrufunu kapatmayı önerir. Değişikliği Doktor › Geçmiş bölümünden geri alabilirsiniz.
- Kulaklığınız yeniden bağlandıktan sonra mikrofonda Başlat'a basmak artık çalışıyor: Vizor önce cihazlarınızı yeniden arar ve bir hata koduyla durmak yerine eksik cihazın adını söyler.
- Ses değiştirici artık daha hızlı bir Windows ses yolu kullanıyor: mikrofondan görüşmeye yaklaşık 400 ms yerine yaklaşık 40–60 ms.

### Nişangah
- Paylaşım kodları: bir arkadaşınızın gönderdiği nişangah kodunu yapıştırın, önizlemeye bakın, bir ad verin ve kitaplığınıza kaydedin. Tam tasarımcı Gelişmiş düzeyde.
- Temel düzeyde kendiniz yapın: bir şekil seçin, ardından boyut, kalınlık ve rengi canlı önizlemeyle ayarlayın.

### Ekran
- Eski çözünürlüğünüze dönerken artık en yüksek yenileme hızı değil, tam olarak önceki yenileme hızınız geri gelir.
- NVIDIA özel bir çözünürlüğü reddettiğinde Vizor nedenini gösterir ve başka bir yenileme hızını denemenizi sağlar. Kendiliğinden asla yeniden denemez.
- Renk görme: döteranopi, protanopi ve tritanopi için hazır ayarlar ve Düşman görünürlüğü. Varsayılan olarak kapalıdır; Vizor kapanınca renkler eski haline döner.
- Oyun içi gösterge artık temanızın renklerini kullanıyor. Klasik seçeneği eski görünümü geri getirir.

### Bilgisayarınız
- Bilgisayarımı iyileştir: Genel bakış'taki tek bir düğme önce bir plan gösterir, yalnızca işaretlediklerinizi değiştirir ve her şeyi tek tıkla geri alır. Başlangıç uygulamaları listelenir ama sizin yerinize asla işaretlenmez.
- Asla dokunma: eklediğiniz programları İyileştir asla önermez ve hızlandırma asla kapatmaz.
- Ekran kartı sürücüsü denetimi: NVIDIA sürücünüzü ve daha yenisinin olup olmadığını görün, NVIDIA'nın sayfasına bağlantıyla. Vizor hiçbir şey yüklemez.
- Başlangıç seçenekleri: tepside gizli ya da pencere açık başlatın; isterseniz Windows'a giriş yaptıktan sonra 15–60 saniye bekletin.
- Eski Game Control Center ya da yönetici görevi hâlâ bilgisayarınızdaysa Vizor onu kaldırmayı önerir. Ayarlarınız korunur.

### Ayarlar ve güvenlik
- Ayarlarımı yedekle: her şeyi tek bir dosyaya kaydedin ve başka bir bilgisayarda geri yükleyin. Geri yükleme önce neyin değişeceğini gösterir, yazmadan önce her dosyayı denetler ve önce mevcut ayarlarınızı kaydeder.
- Otomatik yedekler: varsayılan olarak haftalık, oyun geçmişi dahil, son 5 yedek saklanır.
- Vizor artık eski dosyanın yerine koymadan önce her dosyayı diske yazmayı bitiriyor; böylece bir çökme ya da elektrik kesintisi artık bir dosyayı boş bırakamaz.
- Bildirimler: her türü Ayarlar'dan açıp kapatın. Bir bildirime tıklamak artık ilgili sayfayı açıyor.
- Tüm klavye kısayolları: Ayarlar'daki tek bir liste Vizor'un her kısayolunu gösterir ve başka bir program aynı tuşu kullanıyorsa uyarır.
- Hile önleyici engelleme listesi uyarısı artık yalnızca oyunlarınızdan biri buna ihtiyaç duyduğunda görünüyor ve hangi Windows ayarını değiştirmeniz gerektiğini tam olarak söylüyor.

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
