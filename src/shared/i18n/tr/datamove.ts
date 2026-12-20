/** Turkish texts of the "datamove" area: exactly the keys of ../en/datamove.ts. Style guide and glossary: docs/I18N.md. */
import type { AreaTranslation } from '../types'
import type { datamove as en } from '../en/datamove'

export const datamove = {
  'notice.copiedTitle': 'Vizor veri klasörünü taşıdı',
  'notice.copiedBody': 'Ayarlarınız {legacy} klasöründen {dir} klasörüne kopyalandı ve her dosya denetlendi. Eski klasör korunuyor.',
  'notice.failedTitle': 'Vizor veri klasörünü taşıyamadı',
  'notice.failedBody': '{legacy} klasörü {dir} klasörüne kopyalanamadı: {error}. Hiçbir şey silinmedi. Vizor eski klasörü kullanmaya devam ediyor ve bir sonraki başlatmada yeniden deneyecek. Ayrıntılar Doktor sayfasında.',
  'doc.title': 'Veri klasörü',
  'doc.here': 'Vizor verilerini {dir} klasöründe tutuyor.',
  'doc.movedBefore': 'Vizor verilerini {dir} klasöründe tutuyor. Eski {legacy} klasörü daha önceki bir başlatmada buraya kopyalandı ve yeniden kopyalanmayacak.',
  'doc.copied': 'Verileriniz bu başlatmada eski {legacy} klasöründen {dir} klasörüne kopyalandı ({files} dosya, her biri denetlendi). Eski klasör korunuyor; daha sonra kendiniz silebilirsiniz.',
  'doc.copiedNoMarker': 'Verileriniz {legacy} klasöründen {dir} klasörüne kopyalandı, ancak eski klasörü kopyalanmış olarak işaretleyen not yazılamadı: {error}. data.json bir gün {dir} klasöründen kaldırılırsa Vizor eski klasörü yeniden kopyalar.',
  'doc.copiedNoMarkerTodo': 'Eski klasöre yazabildiğinizi denetleyin ya da artık gerekmiyorsa eski klasörü silin.',
  'doc.failed': 'Vizor verilerini {dir} klasöründen {target} klasörüne kopyalayamadı: {error}. Hiçbir şey silinmedi; Vizor şimdilik eski {dir} klasörünü kullanıyor.',
  'doc.failedTodo': 'Açıksa eski Game Control Center\'ı kapatın, ardından Vizor\'u yeniden başlatın: her başlatmada yeniden dener. Sorun sürerse Gelişmiş\'i açıp burada, Bu bilgisayar bölümünde bir tanılama raporu kaydedin.',
  'helper.oldDir': '"{task}" yönetici yardımcısı görevi hâlâ {taskDir} veri klasörünü kullanıyor, ancak Vizor artık verilerini {dir} klasöründe tutuyor. Yeni klasörü kullanması için yönetici yardımcısını yeniden kurun (Ayarlar › Yönetici yardımcısı › Yönetici yardımcısını kur, tek bir Windows onayı).',
  'helper.noDir': '"{task}" yönetici yardımcısı görevi bir veri klasörü belirtmiyor. Yönetici yardımcısını yeniden kurun (Ayarlar › Yönetici yardımcısı › Yönetici yardımcısını kur, tek bir Windows onayı).',
  'autostart.oldDir': 'Oturum açma görevi Bypass profillerinizi hâlâ {dir} yerine {taskDir} klasöründen okuyor. Yeni klasörü kullanması için otomatik başlatmayı kapatıp yeniden açın.'
} satisfies AreaTranslation<typeof en>
