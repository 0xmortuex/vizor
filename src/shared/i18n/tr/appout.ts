/** Turkish texts of the "appout" area: her uygulamanın kendi çıkış ve giriş aygıtı (src/main/appout/, Ses › Uygulama sesleri). */
import type { AreaTranslation } from '../types'
import type { appout as en } from '../en/appout'

export const appout = {
  // the card
  title: 'Her uygulamanın aygıtı',
  intro:
    'Her uygulamayı kendi aygıtına gönderin: Discord kulaklığınıza, oyun ve Spotify hoparlörlerinize. Bunu Windows kendisi yapar (Ayarlar › Ses › Ses düzeyi karıştırıcısı ile aynı ayar), bu yüzden sanal kablo gerekmez. Vizor bir uygulamayı yalnızca siz burada bir aygıt seçtiğinizde değiştirir.',
  loading: 'Uygulamalar ve aygıtlar okunuyor…',
  loadError: 'Uygulamaların aygıtları okunamadı',
  refreshError: 'Liste yeniden okunamadı',
  output: 'Çıkış',
  input: 'Giriş',
  outputOf: '{app} çıkış aygıtı',
  inputOf: '{app} giriş aygıtı',
  default: 'Varsayılan',
  notConnectedOption: 'Bağlı olmayan bir aygıt',
  playing: 'Çalıyor',
  quiet: 'Sessiz',
  changed: 'Vizor değiştirdi',
  noApps: 'Şu anda ses kullanan bir uygulama yok. Uygulamayı başlatın (ve bir şey çalmasına izin verin), ardından burada görünür.',
  resetAll: 'Tümünü varsayılana döndür',
  resetRun: 'Tüm uygulamaların aygıtı Varsayılan’a döndürülüyor',
  resetDone: { zero: 'Kendi aygıtı olan bir uygulama yoktu.', one: '{count} uygulama yeniden Varsayılan’da.', other: '{count} uygulama yeniden Varsayılan’da.' },
  resetProblems: { zero: 'Hiçbir uygulama geri alınamadı: {problems}', one: '{count} uygulama yeniden Varsayılan’da. Yapılamayanlar: {problems}', other: '{count} uygulama yeniden Varsayılan’da. Yapılamayanlar: {problems}' },
  setRun: 'Uygulamanın aygıtı değiştiriliyor',
  restartHint: '{app} eski aygıtta çalmaya devam ederse kapatıp yeniden açın. Birçok uygulama yalnızca başlarken aygıt değiştirir.',
  restartNote: 'Birçok uygulama (oyunlar, Discord, tarayıcılar) yeni aygıtı ancak yeniden başlatıldıktan sonra kullanır. Windows seçimi uygulama kapandıktan sonra da saklar.',
  safeMode: 'Güvenli mod',
  safeModeBody: 'Bunlar örnek uygulamalar ve aygıtlardır. Bu bilgisayarda hiçbir şey okunmaz veya değiştirilmez.',
  unsupported: 'Bu Windows sürümünde desteklenmiyor',
  fileProblem: 'Vizor’un uygulama aygıtları kaydı okunamadı',
  resetBroken: 'Bir kopyasını saklayıp baştan başlayın',
  resetBrokenRun: 'Uygulama aygıtları kaydı baştan başlatılıyor',
  gameActive: 'Bir oyun uygulamaları başka aygıtlara gönderiyor',
  gameActiveBody: '{games} çalışırken aygıtı onun kuralı seçer (aşağıda, her oyunun altında). Oyun kapanınca her şey geri alınır.',
  pending: 'Uygulamaların açılması bekleniyor',
  pendingBody: 'Bu uygulamalar, aygıtlarının geri alınması gerektiğinde kapalıydı: {apps}. Vizor, bir sonraki açılışlarında geri alır (o zaman bir kez daha yeniden başlatmanız gerekebilir).',
  debugLine: 'Windows derlemesi {build}, arayüz {variant}. Çıkışlar: {outputs}, girişler: {inputs}, tutulan kayıtlar: {changed}.',
  // a game's rule line
  'rule.output': 'Çıkış aygıtı',
  'rule.outputFor': 'Bu oyun çalışırken {app} çıkış aygıtı',
  'rule.missing': '{name} (bağlı değil)',
  'rule.problem': 'Çıkış aygıtları okunamadı: {problem}',
  // what the main process says
  recovered: { zero: 'Geri alınacak bir şey yoktu.', one: 'Vizor, son kapandığında bir oyunun değiştirdiği {count} uygulamanın aygıtını geri aldı.', other: 'Vizor, son kapandığında bir oyunun değiştirdiği {count} uygulamanın aygıtını geri aldı.' },
  recoveredWaiting: {
    zero: 'Bazı uygulamalar kapalıydı; aygıtları açıldıklarında geri alınır: {apps}.',
    one: 'Vizor {count} uygulamanın aygıtını geri aldı. Şunlar kapalıydı ve açıldıklarında geri alınır: {apps}.',
    other: 'Vizor {count} uygulamanın aygıtını geri aldı. Şunlar kapalıydı ve açıldıklarında geri alınır: {apps}.'
  },
  'err.windowsOnly': 'Her uygulamanın aygıtı yalnızca Windows’ta seçilebilir.',
  'err.tooOld': 'Bu Windows sürümünde desteklenmiyor (derleme {build}). Windows 10 sürüm 1803 (derleme 17134) veya sonrası gerekir.',
  'err.unsupportedBuild': 'Bu Windows sürümünde desteklenmiyor (derleme {build}): Windows uygulama başına aygıt ayarını sunmadı ({detail}).',
  'err.run': 'PowerShell uygulama aygıtlarını okuyamadı veya değiştiremedi: {error}',
  'err.badAnswer': 'PowerShell, Vizor’un okuyamadığı bir yanıt verdi ({error}).',
  'err.noAnswer': 'Windows bir neden belirtmedi.',
  'err.notConnected': 'O aygıt bağlı değil.',
  'err.notKept': 'Windows değişikliği korumadı.',
  'err.notRunning': 'Uygulama çalışmıyor.',
  'err.notRunningNamed': '{app} çalışmıyor. Önce açın (ve bir şey çalmasına izin verin).',
  'err.notConnectedNamed': '{app} için seçilen aygıt bağlı değil.',
  'err.protected': 'Bu uygulama hiçbir zaman değiştirilmez.',
  'err.read': 'Aygıtı okunamadı: {error}',
  'err.store': 'Bu sorun çözülene kadar hiçbir şey değiştirilmez: {error}',
  'err.couldNotSet': '{app}: {error}',
  'err.couldNotPutBack': '{app} geri alınamadı: {error}',
  'err.deviceMissing': '{app}, {device} aygıtına gönderilmedi: o aygıt bağlı değil.',
  'err.gameFailed': 'Oyunun kuralındaki hiçbir uygulama aygıtına gönderilemedi: {problems}',
  'err.gameSome': 'Oyunun kuralındaki bazı uygulamalar aygıtlarına gönderilemedi: {problems}',
  'err.recover': 'Bazı uygulama aygıtları geri alınamadı: {problems}',
  'err.recoverShort': 'Bir oyunun değiştirdiği uygulama aygıtlarının hepsi geri alınamadı: {problems}',
  'err.noRef': 'Bu satır hangi uygulamayı değiştirdiğini söylemiyor.',
  // Doctor's data files
  'files.label': 'Uygulama aygıtları (Vizor değiştirmeden önce her uygulamada ne vardı)',
  'files.changed': { zero: 'değişen uygulama yok', one: '{count} uygulama değişti', other: '{count} uygulama değişti' },
  'files.waiting': { zero: 'bekleyen yok', one: '{count} tanesi geri alınmayı bekliyor', other: '{count} tanesi geri alınmayı bekliyor' },
  // search
  'search.card': 'Her uygulamanın aygıtı (uygulama başına çıkış)',
  'search.reset': 'Tüm uygulama aygıtlarını varsayılana döndür',
  'search.kw':
    'çıkış aygıtı, giriş aygıtı, uygulama başına, uygulama aygıtı, ses aygıtı, kulaklık, hoparlör, discord, spotify, oyun, yönlendirme, ses yönlendirme, ses karıştırıcısı, uygulama ses düzeyi ve aygıt tercihleri, varsayılan aygıt, uygulama başına mikrofon, ses çıkışı'
} as const satisfies AreaTranslation<typeof en>
