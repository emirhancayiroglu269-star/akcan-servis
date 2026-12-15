# 027d-40 — UID kullanıcı yönetimi uygulama öncesi izlenebilirlik ve doğrulama planı

**Tarih:** 9 Aralık 2026  
**Dal:** `docs/akcan-guvenlik-durum-027d`  
**Önceki doğrulanmış dal başı:** `850303a0462118517612e43309741caaeb052af3`  
**İlgili sözleşme:** 027d-33 (bu commit serisinde netleştirildi)  
**Durum:** Salt-okunur repo incelemesine dayalı plan; kod veya canlı sistem değişikliği değildir.

## 1. Amaç

027d-33 veri modeli ve Edge Function sözleşmesini, 027d-34 istemci envanteri ve 027d-39 kaynak kod bulgularıyla eşleyerek ilerideki kod çalışmasının kapsamını, bağımlılıklarını ve kabul kanıtlarını tanımlamak.

Bu belge uygulama yetkisi vermez. Çalışma kapsamında:
- Canlı veya kopya Supabase'e bağlanılmaz.
- SQL/migration çalıştırılmaz veya uygulanmaz.
- Auth kullanıcıları, roller, ayarlar ve secrets okunmaz/değiştirilmez.
- Edge Function deploy edilmez.
- `main` veya üretim dalına merge yapılmaz.
- Üretim davranışını değiştiren uygulama kodu bu dokümantasyon dalında düzenlenmez.
- İki mevcut yönetici hesabının korunması değişmez koşuldur.

## 2. İzlenebilirlik matrisi

| ID | Kaynak bulgusu / gereksinim | Tasarım kontrolü | Gelecekteki kanıt |
|---|---|---|---|
| R-01 | E-posta ile rol eşleştirme | Auth UID tek kimlik anahtarı; e-posta yalnızca snapshot | Aynı e-posta/farklı UID ve e-posta değişimi testleri |
| R-02 | createUser çakışmasında rol atama riski | Davet kabulü doğrulanmış oturum UID'si ve tek kullanımlık token ile | Auth mock + izole Auth kabul testi |
| R-03 | İlk 1.000 kullanıcıyı tarayarak silme | Hedef UID ile işlem; Auth liste taraması yok | 1.000 üzeri kullanıcı senaryosu ve UID hedef testi |
| R-04 | Auth/DB atomik değil | Disabled-first saga, operation_id ve uzlaştırma | Auth timeout/tekrar/çift çağrı testleri |
| R-05 | JSONB read-modify-write yarışı | Transaction, CAS, son yönetici kilidi | Eşzamanlı rol değiştirme testi |
| R-06 | Eski boş-liste fail-open davranışı | UID yok/aktif kayıt yoksa fail-closed | Boş, eksik, disabled, hatalı JWT testleri |
| R-07 | Geçici parola ve email_confirm=true | Parolasız davet; doğrulanmış e-posta ve oturum | UI payload ve davet kabul testi |
| R-08 | CORS wildcard | Teyitli origin allowlist | İzinli/izinsiz origin preflight testi |
| R-09 | Liste ve provider hata ayrıntısı sızıntısı | Minimum yanıt, sabit hata kodu | Yanıt şeması ve secret/PII taraması |
| R-10 | İki mevcut yönetici | Her iki UID ayrı doğrulanır; hiçbiri düşürülmez | İki ayrı oturumla kabul kanıtı |
| R-11 | Eski UI/Edge payload uyumu | E-posta tabanlı eski payload açıkça reddedilir | Eski-yeni istemci/Edge kombinasyon matrisi |
| R-12 | ERP günlük akışları | Kullanıcı/rol geçişi operasyonel modülleri bozmaz | Satış, tahsilat, iş emri, stok, kasa, BizimHesap regresyonu |

## 3. Gelecekteki değişiklik grupları

### Grup A — Veri modeli ve DB yetki sınırı
- `app_users`, `user_invites`, `user_admin_audit` tasarımını gerçek mevcut şema ve migration geçmişiyle uzlaştır.
- UID tabanlı fail-closed rol okuması tasarla.
- Yönetim RPC'lerinde actor UID'yi JWT'den al.
- CAS, idempotency, audit ve son yönetici kontrolünü aynı transaction'da uygula.
- PUBLIC/anon izinlerini kapat; SECURITY DEFINER varsa search_path, owner ve EXECUTE grant'lerini ayrı denetle.

**Blokaj:** Migration drift kanıtı tamamlanmadan migration dosyası uygulama veya canlıya gönderme yapılmaz.

### Grup B — Edge Function
- Ortak istek zarfı ve operation allowlist doğrula.
- Eski `islem` payload'larını reddet; sessiz e-posta fallback'i bırakma.
- Auth Admin çağrılarını yalnızca UID ve güvenilir sunucu bağlamıyla yürüt.
- Auth sonucu kullanıcıdan alınmaz; server-side operation kaydıyla uzlaştırılır.
- CORS allowlist, method/content-type/body-size sınırları ve güvenli hata kodları uygula.

### Grup C — İstemci
- `KULLANICI.eposta` ile rol/profil bulma bağımlılığını UID tabanlı profile taşı.
- `data-kulrol` ve `data-v` e-posta hedeflerini UID + version ile değiştir.
- Geçici parola alanını ve UI state'ini kaldır.
- Davet kabul ekranını ve kullanıcı durumlarını tanımla.
- Eski JSONB kullanıcı listesini yazan tüm yolları kapatmadan yeni kaynak tek başına etkinleştirilmez.
- UI görünürlüğü yetki kontrolü sayılmaz; DB/RPC backend sınırı esas alınır.

### Grup D — Test ve operasyon
- Unit, Edge mock, PGlite transaction ve izole Auth testleri ayrı katmanlarda.
- Eski/yeni istemci ve Edge kombinasyonları için rollout kapısı.
- İki mevcut yönetici için bağımsız test ve rollback kontrolü.
- ERP ve BizimHesap regresyonu.
- Gözlemlenebilirlik, audit, retry ve rollback tatbikatı.

## 4. Zorunlu test senaryoları

1. Anonim, UID'siz, süresi geçmiş JWT, disabled kullanıcı ve usta/kasiyer admin işlemi yapamaz.
2. İstemciden gönderilen sahte actor UID/role/status/version/audit alanları reddedilir veya kullanılmaz.
3. Aynı e-posta ile başka Auth UID rol devralamaz.
4. Davet token'ı yalnızca hedef e-posta doğrulanmış oturum UID'siyle bir kez kabul edilir.
5. Token expire, revoke, replay ve yanlış UID durumlarında rol atanmaz.
6. Aynı request_id + aynı payload idempotenttir; aynı request_id + farklı payload reddedilir.
7. Eski version ile rol/status değişikliği 409 üretir ve kayıt değişmez.
8. Eşzamanlı iki işlem son aktif yöneticiyi devre dışı bırakamaz.
9. Auth Admin timeout/5xx durumunda erişim disabled kalır ve güvenli retry yapılır.
10. Auth silme hedefi UID'dir; sayfa sınırı veya e-posta taraması bulunmaz.
11. Audit kaydı işlemle atomiktir; istemci audit'i değiştiremez.
12. İki mevcut yönetici ayrı ayrı giriş yapar ve yönetici yetkisini korur.
13. Satış, tahsilat, iş emri, stok, kasa ve BizimHesap testleri geçer.
14. CORS izinli origin'i kabul eder, bilinmeyen origin'i reddeder; JWT doğrulaması ayrıca zorunludur.
15. API yanıtları parola, token, JWT, secret, tam provider hata metni veya gereksiz PII içermez.

## 5. Geçiş kapıları

| Kapı | Gerekli kanıt | Başarısızlıkta karar |
|---|---|---|
| G0 — Kaynak | Repo, gerçek migration dosyaları, dependency ve trigger envanteri | Tasarımı revize et; migration yazma |
| G1 — İki yönetici | Her iki UID ve ayrı oturum testi | Eski yetki yolunu kaldırma |
| G2 — Yerel test | DB/Edge/UI testleri ve regresyon | İzole test aşamasına geçme |
| G3 — İzole ortam | Ayrı test projesi için açık izin ve Auth kabul kanıtı | Ortama bağlanma |
| G4 — Migration drift | Canlı geçmiş ile repo SQL/checksum birebir uzlaştırma | Canlı geçiş bloklu |
| G5 — Canlı hazırlık | Yedek, bakım penceresi, rollback, açık kapsam onayı | Deploy/migration yapma |
| G6 — Kabul ve merge | İki yönetici ve ERP regresyonu; PR diff incelemesi | Main merge yapma |

## 6. Açık kararlar

- Davet e-postası sağlayıcısı ve token geçerlilik süresi.
- Sahip hesabı tanımı ve kurtarma prosedürü.
- Auth hesabını silme yerine uzun süre disabled tutma politikası.
- Yönetici dışı rollerin kullanıcı yönetimi listeleme kapsamı.
- `akcan_simdi_esitle()` ve `akcan_stok_tuketim(integer)` rol kapsamı (027d-32).
- JSONB `ayarlar/kullanicilar` için salt-okunur uyumluluk süresi ve kaldırma tarihi.
- Üretim origin allowlist'inin teyidi.

## 7. Bu aşamada doğrulanmayanlar

- İki mevcut yöneticinin Auth UID'leri ve gerçek girişleri yeniden doğrulanmadı.
- Canlı migration geçmişi veya checksum'ları sorgulanmadı.
- İzole Supabase projesine bağlanılmadı.
- SQL, test suite, Edge Function veya UI çalıştırılmadı/değiştirilmedi.
- Bu doküman statik tasarım izlenebilirliğidir; uygulamanın güvenli olduğunu kanıtlamaz.

## 8. Sonuç ve sonraki adım

027d-33 sözleşmesi bu belgeyle izlenebilir gereksinimlere bağlandı. Sonraki güvenli çalışma, yalnızca repo içindeki migration/trigger/RPC bağımlılıklarının statik envanterini ve eksik kanıt listesini genişletmek olabilir. Kod uygulaması, izole projeye erişim veya canlı değişiklik gerektiren noktada ayrıca açık onay beklenmelidir.
