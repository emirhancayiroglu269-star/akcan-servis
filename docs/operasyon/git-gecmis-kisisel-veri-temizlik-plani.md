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
- 15.12.2026 ikinci düzeltme turunda (entegrasyon/tek-hat) ayrıca: `docs/security/027d-54-…` (2 dosya) kişi adları
  çıkarıldı; `027d-55` içindeki tam UID kısaltıldı ve şirket e-postası çıkarıldı; `tests/canli-oncesi/*.sh` içindeki
  gerçek UID'ler yapay değerlerle değiştirildi. Güncel ağaçta kalan tek kimlik bilgisi şirket e-postasıdır
  (canlıda uygulanmış `009_…` migration'ı ve onu test eden dosyalar; işlevsel, değiştirilmedi).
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

## 1b. Etkilenen commit'ler (15.12.2026 tespiti; değerler yazılmadı)

| Commit | Tarih | Tür | İçeren uzak dallar |
|---|---|---|---|
| 788cd14 | 09.12 | tam UID | docs/akcan-guvenlik-durum-027d, entegrasyon/tek-hat |
| a832f05 | 09.12 | tam UID (belge) | docs/akcan-guvenlik-durum-027d, entegrasyon/tek-hat |
| 860e01c | 09.12 | tam UID | deploy/role-001-session-check |
| **7aa87fb** | 09.12 | tam UID + şirket e-postası (`index.html`) | **main (şu anki HEAD, yayındaki site)**, entegrasyon/tek-hat, feature/role-002-session-check, feature/role-authorization-hardening, feature/role-security-postgres-ci, yedek/harici-sifreli-yedek |
| d29deb9 | 09.12 | kişisel e-posta + tam UID | entegrasyon/tek-hat, feature/role-002-session-check, feature/role-authorization-hardening, feature/role-security-postgres-ci |
| f8ea372 | 09.12 | kişisel e-posta + tam UID (test) | aynı dört dal |
| 50557f3 | 09.12 | kişi adı | docs/akcan-guvenlik-durum-027d, entegrasyon/tek-hat |
| 7531dc8 | 09.12 | kişi adı | docs/akcan-guvenlik-durum-027d, entegrasyon/tek-hat |
| 7e72820 | 15.12 | tam UID (test) | entegrasyon/tek-hat |
| dc53dbb | 15.12 | tam UID (test) | entegrasyon/tek-hat |
| aab4153 | 15.12 | tam UID (test) | entegrasyon/tek-hat |
| 396c388 | 15.12 | müşteri adı/plaka/araç | entegrasyon/tek-hat |
| 085948e | 15.12 | (kaldırma commit'i; farkında eski değerler görünür) | entegrasyon/tek-hat |

Ayrıca: PR #2, #3 ve #4'ün GitHub'daki PR başvuruları (`refs/pull/N/head`) ve farklar (diff) görünümleri.

## 1c. Main ve entegrasyon dalına etkisi

- **Main:** HEAD (`7aa87fb`) etkilenen commit'tir; yayındaki `index.html`'de ROLE-001'in tam UID'si ve şirket e-postası
  şu an herkese açıktır. Entegrasyonun merge'i bunu GÜNCEL dosyada düzeltir, geçmişte bırakır. Tam temizlik main'in de
  yeniden yazılmasını gerektirir (main'e zorla push → Pages ve `guncelleme.yml` yeniden tetiklenir).
- **Entegrasyon:** 198+ commit'in kimlikleri değişir. PR #4 yeniden açılmalı; günlüklerde ve raporlarda geçen commit
  kimlikleri (ör. aab4153, CI çalışma kayıtları) eskir — eski→yeni kimlik eşlemesi `filter-repo`'nun `commit-map`
  dosyasından alınıp depo dışında saklanmalı.
- **Yedek dalları ve yan dallar:** aynı yeniden yazımdan geçer ya da (gerekli değilse) silinir; silme ayrı onay ister.
- **Kod ve veritabanı:** etkilenmez. Canlı veritabanı, Edge Function'lar ve şifreli yedek artifact'leri değişmez.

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

## 3b. Yedekleme ve geri dönüş planı (yeniden yazım için)

1. **Önce tam ayna yedek:** `git clone --mirror` (tüm dallar, etiketler, `refs/pull/*`) → `git bundle create akcan-oncesi.bundle --all`
   → AES-256 ile şifrelenir; depo DIŞINDA iki ayrı yerde saklanır (GitHub'a yüklenmez). SHA-256 özeti kaydedilir.
2. **Geri yükleme provası:** bundle yeni bir klasöre klonlanır; dal sayısı, `git fsck` ve HEAD'ler kontrol edilir.
3. **Yeniden yazım ayrı bir kopyada** yapılır; sonuç doğrulanır: tüm dallarda `git grep` ile kişisel değer sayısı 0,
   `npm test` ve CI yeşil, ağaç içerikleri (kişisel değerler hariç) önceki hâlle aynı (`git diff` yalnız değiştirilen satırlar).
4. **Zorla push** yalnız doğrulama sonrası ve ayrı onayla; önce yan dallar, en son main.
5. **Geri dönüş:** sorun çıkarsa şifreli bundle'dan eski dallar aynı adlarla geri zorla push edilir (eski commit kimlikleri
   birebir geri gelir). Bu, kişisel veriyi de geri getireceği için yalnız işlevsel sorunda kullanılır.
6. Sonrasında yerel kopyalar yeniden klonlanır; Pages, `guncelleme.yml`, `yedek.yml` ve PR CI'ı yeniden doğrulanır;
   GitHub Destek'ten önbellek görünümleri ve PR başvurularının temizlenmesi istenir.

## 4. Zamanlama notu

- Main'e merge'den ÖNCE yapılırsa yalnız yan dallar yeniden yazılır; main'in geçmişi temiz kalır.
- Merge'den SONRA yapılırsa main de zorla push gerektirir (Pages ve otomatik dağıtım yeniden tetiklenir).
- Bu planın hiçbir adımı onaysız uygulanmaz. Veri kaybı yoktur; kod ve veritabanı etkilenmez.
