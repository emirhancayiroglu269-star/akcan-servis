# 027d-35 — UID kullanıcı yönetimi izole test matrisi ve prova planı

**Tarih:** 9 Aralık 2026  
**Dal:** `docs/akcan-guvenlik-durum-027d`  
**Durum:** Test tasarımı; test çalıştırması veya canlı değişiklik değildir.  
**İlgili belgeler:** 027d-26, 027d-27, 027d-29–34.

## 1. Test ortamı şartları

- Yalnızca ayrı, izole Supabase test projesi veya tamamen yerel Supabase kullanılmalıdır.
- Kullanıcı verileri sentetik olmalı; canlı iki yönetici hesabı testte silinmemeli/değiştirilmemelidir.
- Gerçek BizimHesap, e-posta, ödeme, SMS veya üretim entegrasyonları çağrılmamalı; test doubles/mocks kullanılmalıdır.
- Auth Admin API çağrıları taklit edilebilir olmalı: success, already exists, timeout, 5xx, user not found.
- Her test öncesi DB başlangıç fixture'ı ve her test sonrası temizleme/rollback planı bulunmalıdır.
- Testler gerçek production migration geçmişine uygulanmamalıdır.
- SQL/RPC ve Edge Function aynı commit/versiyon eşleşmesiyle test edilmelidir.

## 2. Sentetik kullanıcı fixture'ları

| Fixture | Auth durumu | Uygulama durumu | Beklenen yetki |
|---|---|---|---|
| A1 | confirmed | active / yonetici | Yönetici |
| A2 | confirmed | active / yonetici | Yönetici |
| U1 | confirmed | active / usta | Usta |
| K1 | confirmed | active / kasiyer | Kasiyer |
| D1 | confirmed | disabled | Yok |
| P1 | confirmed | davet pending, UID bağlanmamış | Yok |
| X1 | Auth hesabı yok | kayıt yok | Yok |
| N1 | unconfirmed | davet bekliyor | Yok |

A1/A2, canlıdaki mevcut yöneticilerin kopyası değildir; yalnızca iki-yönetici davranışını simüle eden sentetik fixture'lardır.

## 3. Kimlik ve davet testleri

| ID | Senaryo | İşlem | Beklenen sonuç |
|---|---|---|---|
| ID-01 | Geçerli davet | Doğru token + doğrulanmış e-posta + oturum UID | Tek transaction ile UID bağlanır ve active olur |
| ID-02 | Token tekrar kullanımı | Aynı token ikinci kez | 410 INVITE_USED; veri değişmez |
| ID-03 | Süresi dolmuş token | expires_at geçmiş | 410 INVITE_EXPIRED |
| ID-04 | İptal edilmiş token | revoked_at dolu | Reddedilir; veri değişmez |
| ID-05 | Yanlış e-posta | Token e-postası ile doğrulanmış Auth e-postası farklı | Reddedilir |
| ID-06 | Başka UID | Aynı e-posta ile farklı Auth UID | Rol devredilmez; davet açıkça doğru UID ile kabul edilmelidir |
| ID-07 | Auth hesabı zaten var | createUser already exists | Rol ataması yok; mevcut kullanıcı kendi oturumuyla daveti kabul eder |
| ID-08 | UID çakışması | UID başka app_users kaydına bağlı | UNIQUE ihlali/409; ikinci kayıt oluşmaz |
| ID-09 | E-posta değişikliği | Aynı Auth UID e-postasını değiştirir | UID ve rol sabit kalır; snapshot kontrollü güncellenir |
| ID-10 | Unconfirmed kullanıcı | E-posta doğrulanmamış | Davet kabul edilmez |

## 4. Yetkilendirme testleri

| ID | Actor | İşlem | Beklenen sonuç |
|---|---|---|---|
| AUTH-01 | Anonim | Herhangi bir admin RPC | 401/403 |
| AUTH-02 | Usta | Kullanıcı daveti/rol değişikliği | 403 |
| AUTH-03 | Kasiyer | Kullanıcı kaldırma | 403 |
| AUTH-04 | Disabled | Yönetim endpoint'i | 403 |
| AUTH-05 | Aktif yönetici | İzinli rol işlemi | Başarılı |
| AUTH-06 | Geçersiz JWT | Yönetim endpoint'i | 401 |
| AUTH-07 | Sahte actor_uid body | Başka UID adına işlem | Actor JWT sub olarak kalır; body etkisiz |
| AUTH-08 | Başka tenant/şirket UID'si | Hedef erişimi | Kapsam dışıysa reddedilir |

## 5. Son yönetici ve sahip koruması

| ID | Senaryo | Beklenen sonuç |
|---|---|---|
| ADM-01 | Tek aktif yönetici kendi rolünü düşürür | Reddedilir |
| ADM-02 | Tek aktif yönetici devre dışı bırakılır | Reddedilir |
| ADM-03 | İki yönetici varken birinin rolü düşürülür | İzin politikasına göre kabul edilebilir; en az bir aktif yönetici kalır |
| ADM-04 | İki yönetici aynı anda birbirini devre dışı bırakır | Transaction kilidi/constraint sayesinde en az bir aktif yönetici kalır |
| ADM-05 | Sahip hesabı sıradan RPC ile kaldırılır | Reddedilir |
| ADM-06 | Sahip kurtarma prosedürü | Ayrı, denetimli ve açık onaylı akış dışında reddedilir |
| ADM-07 | Son yönetici kontrolünde eşzamanlı istek | Race condition ile yönetici sayısı sıfıra düşmez |

## 6. CAS, idempotency ve transaction testleri

- Aynı expected_version ile iki eşzamanlı rol değişimi: yalnızca biri başarılı, diğeri 409.
- Eski version ile istek: hiçbir alan değişmez.
- Aynı idempotency key + aynı payload: aynı operation sonucu; ikinci değişiklik yok.
- Aynı idempotency key + farklı payload: reddedilir.
- RPC ortasında DB hata/rollback: kullanıcı kaydı ve audit birlikte geri alınır.
- Audit insert hatası: rol değişikliği audit olmadan commit edilmez.
- İstemciden version/status/audit alanı enjekte edilmesi: reddedilir veya yok sayılır; sunucu alanları korunur.

## 7. Auth Admin API saga testleri

| ID | Auth API simülasyonu | DB beklenen durum | Retry davranışı |
|---|---|---|---|
| SAGA-01 | UID delete success | pending_removal -> removed | Aynı operation tekrar güvenli |
| SAGA-02 | UID zaten yok | removed/uzlaştırılmış | Hata gibi değil idempotent tamamlanır |
| SAGA-03 | Timeout | disabled + auth_action_failed | Aynı operation_id ile retry |
| SAGA-04 | 5xx | disabled + auth_action_failed | Erişim kapalı kalır |
| SAGA-05 | DB finalize hatası | Auth sonucu operasyon kaydında bekler | Reconcile tamamlar |
| SAGA-06 | Aynı anda iki removal | Tek operasyon kazanır | İkinci çağrı aynı sonucu görür |
| SAGA-07 | Yanlış UID hedefi | Başka hesap silinmez | E-posta araması yok |

## 8. Edge Function API testleri

- Geçersiz JSON / bilinmeyen operation / eksik alan: 400.
- Geçersiz bearer token: 401.
- Yetkisiz rol: 403.
- UID bulunamadı: 404.
- expected_version çatışması / son yönetici / idempotency çakışması: 409.
- Süresi dolmuş veya kullanılmış davet: 410.
- Auth sağlayıcı hatası: 502/503 ve güvenli hata kodu.
- CORS izinli origin: uygun Access-Control-Allow-Origin.
- CORS izin dışı origin: izin başlığı verilmez.
- Yanıtta parola, token, JWT, secret, tam Auth hata gövdesi ve toplu kullanıcı listesi bulunmaz.
- Eski `islem/eposta/sifre` payload'ları geçiş tamamlandıktan sonra reddedilir.

## 9. İstemci ve ERP regresyon testleri

- Oturum UID'si ile app_users profili yüklenir; e-posta fallback yoktur.
- UID bulunmaz/disabled ise arayüz yetkisiz kalır.
- Kullanıcı yönetim ekranı yalnızca aktif yöneticiye görünür; backend de her istekte doğrular.
- Davet formunda geçici parola alanı yoktur.
- Rol değişikliği stale version ile UI'da anlaşılır conflict gösterir.
- Realtime rol/status değişimi sonrasında UI profili yeniden yükler; UI state yetki kaynağı olmaz.
- İki yönetici ayrı ayrı giriş yapar ve yönetici ekranını kullanır.
- Satış, tahsilat, iş emri, stok, kasa, maliyet gizliliği ve BizimHesap push/pull/hareket testleri.
- Cron ve yedek işleri etkilenmez.
- Mevcut kullanıcıların iş kayıtları, belgeleri ve geçmiş audit kayıtları kaybolmaz.

## 10. Kabul / durdurma kriterleri

**Kabul için zorunlu:**
- Tüm ID/AUTH/ADM/CAS/SAGA/API kritik testleri geçmeli.
- İki yönetici hesabı ayrı ayrı yönetici erişimini korumalı.
- Hiçbir yol e-posta eşleşmesinden otomatik rol yükseltmemeli.
- Son aktif yönetici koruması eşzamanlı testte de geçmeli.
- Günlük ERP ve BizimHesap regresyonları geçmeli.
- Migration öncesi/sonrası veri sayımı ve rollback provası kaydedilmeli.

**Anında durdur:**
- İki yönetici UID'sinden biri doğrulanamıyorsa.
- Eski/yeni rol kaynakları arasında çelişki varsa.
- Canlı migration geçmişi ile repo migration drift'i çözülmemişse.
- Auth Admin API işlemi yanlış UID'ye gidebiliyorsa.
- Audit kaydı veya idempotency bozuluyorsa.
- Üretim entegrasyonu test sırasında tetikleniyorsa.
- Rollback son aktif yöneticiyi veya ERP verisini kaybettirebiliyorsa.

## 11. Sınırlar ve sonraki aşama

Bu belge test planıdır; test çalıştırılmadı, kod/SQL/migration/Edge/DB değiştirilmedi. Canlı Supabase veya kopya proje kullanılmadı.

**027d-36:** Migration/Edge dağıtım, geçiş sıralaması ve geri dönüş runbook'u. Önce 027d-31'de kaydedilen migration drift çözülmeli; `supabase db push` veya doğrudan migration uygulaması yapılmamalıdır. Canlı uygulama için ayrıca açık onay gerekir.
