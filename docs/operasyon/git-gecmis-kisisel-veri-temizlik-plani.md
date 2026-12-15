# Git geçmişindeki kişisel verilerin temizlik planı (taslak — UYGULANMADI)

Tarih: 15.12.2026 · Durum: yalnız plan. Geçmiş yeniden yazılmadı, depo görünürlüğü değiştirilmedi.
Bu belge kişisel verinin kendisini içermez; kalıplar yalnız türleriyle anılır. Gerçek değerlerin listesi
(değiştirme dosyası) depo DIŞINDA, yalnız temizliği yapacak kişinin bilgisayarında tutulmalıdır.

## 1. Durum

- Depo herkese açık (public); GitHub Pages sitesi de herkese açık.
- 15.12.2026 düzeltmesiyle (entegrasyon/tek-hat) güncel dosyalardan kaldırılanlar:
  - `docs/operasyon/canliya-gecis-plani.md`: silinen mükerrer müşterinin adı, plakası ve aracı.
  - `index.html`: iki hesabın e-posta adresi ve tam Auth UID'si (`YONETICI_KIMLIKLERI`); kimlik kontrolü artık
    sunucudaki UID→rol kaydıyla yapılıyor.
- Git geçmişinde hâlâ bulunanlar (tür → dosya):

| Tür | Dosyalar | Not |
|---|---|---|
| Müşteri adı / plaka / araç | `docs/operasyon/canliya-gecis-plani.md` | 1 commit (entegrasyon/tek-hat) |
| Kişisel e-posta (Gmail) | `index.html`, `tests/auth-identity.test.js` | PR #2 ve sonrası dallar |
| Tam Auth UID | `index.html`, `tests/auth-identity.test.js`, `docs/security/027d-55-…`, `tests/canli-oncesi/*.sh` | UID tek başına gizli değildir; kimliğe bağlanabildiği için kişisel veri sayılır |
| Kişi adı soyadı | `docs/security/027d-54-…` (2 dosya) | Güncel dosyalarda da duruyor |
| Şirket e-postası | `supabase/migrations/009_…`, testler, `docs/security/027d-55-…` | Şirket adresi; main'de zaten vardı. Kalıp kalmayacağı karar konusu |

- Etkilenen dallar: `entegrasyon/tek-hat`, `feature/role-002-session-check` (PR #2), `feature/role-security-postgres-ci`
  (PR #3), `deploy/role-001-session-check`, `fix/027d-uid-user-management`, `docs/akcan-guvenlik-durum-027d` ve
  bunlardan türeyen yedek dalları. GitHub ayrıca PR başvurularını (`refs/pull/N/head`) ve önbellek görünümlerini saklar.

## 2. Seçenekler

| Seçenek | Ne yapar | Artı | Eksi |
|---|---|---|---|
| A. Depoyu gizliye almak | Görünürlük: private | Hemen etkili, geçmişe dokunmaz | GitHub Pages ücretsiz planda gizli depodan yayın yapmaz (plan/ayar kontrolü gerekir); daha önce kopyalayanlarda veri kalır |
| B. Geçmişi yeniden yazmak | `git filter-repo --replace-text <depo-dışı-dosya>` ile tüm dallarda değerleri `[KALDIRILDI]` yapmak, zorla push | Depo açık kalabilir | Tüm commit kimlikleri değişir; açık PR'lar yeniden açılmalı; günlüklerdeki commit referansları eskir; GitHub Destek'ten önbellek/PR başvurularının temizlenmesi istenmeli |
| C. Temiz yeni depo | Temizlenmiş son hâlden yeni depo; eski depo gizliye alınıp arşivlenir | Geçmiş temiz başlar, eskisi kanıt olarak gizli kalır | Pages adresi, Actions secret'ları ve Supabase/GitHub bağlantıları yeniden kurulmalı |

## 3. Önerilen sıra (karar sonrası, ayrı onayla)

1. Karar: A, B veya C (öneri: önce A'nın Pages etkisini kontrol et; Pages açık kalmalıysa B).
2. Hazırlık: depo dışında, şifreli bir `git clone --mirror` yedeği (GitHub'a yüklenmez).
3. Değiştirme dosyası: gerçek değerler → `[KALDIRILDI]` (depo dışında).
4. B için: `git filter-repo --replace-text …` → tüm dallar ve etiketlerde `git grep` ile doğrulama (sonuç 0) →
   dalların zorla push'u → PR #2/#3 kapatılır, PR #4 temizlenmiş daldan yeniden açılır → GitHub Destek'e
   önbellek görünümleri ve `refs/pull/*` temizliği talebi.
5. Actions kayıtları: eski çalışmaların günlükleri gözden geçirilir; kişisel veri içeren çalışma kayıtları silinir.
6. Sonrasında: yerel kopyalar yeniden klonlanır; yedek iş akışı ve Pages yeniden doğrulanır.

## 4. Zamanlama notu

- Main'e merge'den ÖNCE yapılırsa yalnız yan dallar yeniden yazılır; main'in geçmişi temiz kalır.
- Merge'den SONRA yapılırsa main de zorla push gerektirir (Pages ve otomatik dağıtım yeniden tetiklenir).
- Bu planın hiçbir adımı onaysız uygulanmaz. Veri kaybı yoktur; kod ve veritabanı etkilenmez.
