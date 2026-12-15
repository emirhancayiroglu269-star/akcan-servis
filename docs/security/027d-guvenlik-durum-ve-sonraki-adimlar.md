# AKCAN ERP 360° — Güvenlik Durumu ve Sonraki Adımlar

**Tarih:** 9 Aralık 2026  
**Kapsam:** Yalnızca GitHub kaynak kodu ve daha önce kaydedilmiş inceleme bulguları  
**Durum:** Belgelendirme kaydı — migration uygulaması veya canlı sistem değişikliği değildir.

## 1. Çalışmanın sınırları

Bu belge, GitHub'da görülen kaynak dosyalar ile önceki salt-okunur incelemelerin sonuçlarını ayırır. Canlı Supabase durumu bu çalışma sırasında doğrulanmamıştır.

Bu çalışma kapsamında:
- Supabase projesine bağlanılmadı.
- SQL veya migration çalıştırılmadı.
- Edge Function deploy edilmedi.
- `main` dalına commit/merge yapılmadı.
- Uygulama dosyaları veya veritabanı şeması değiştirilmedi.

## 2. GitHub'da gözlenen durum

İncelenen depo: `emirhancayiroglu269-star/akcan-servis`

İncelenen güvenlik dalı: `duzeltme/guvenlik-bizimhesap`  
İnceleme sırasında görülen dal başı: `1cad463631d6522d3670f9ea1f0505eb2e4513c7`

İncelenen dalda `supabase/migrations` altında 001–015 dosyaları ve `supabase/geri_donus` altında 009–015 geri dönüş dosyaları görüldü. Aynı dalda `supabase/functions/kullanici-yonet/index.ts` dosyası da incelendi.

İncelenen `main` dalında 001–008 migration dosyaları görüldü.

**Önemli sınırlama:** 016–026 dosyaları, kontrol edilen GitHub dal ağaçlarında bulunamadı. Bu bulgu, dosyaların Claude'un veya geliştiricinin yerel çalışma alanında hiç bulunmadığını kanıtlamaz. Yerel çalışma alanı bu incelemede erişilebilir değildi.

## 3. 009–015 migration dosyalarına ilişkin kaynak inceleme özeti

| Migration | Kaynakta gözlenen koruma | İnceleme notu |
|---|---|---|
| 009 | Herkesi yönetici yapan boş liste geri dönüşü kaldırılıyor; izin listesi/kimlik bulunmadığında rol yok kabul ediliyor | Olumlu; canlıya uygulanmış olduğu doğrulanmadı |
| 010 | Belge bazlı kilit ve BizimHesap alanlarının sınırlı güncellenmesi | Olumlu; RPC yetki ve argüman sınırları ayrıca denetlenmeli |
| 011 | Belge iptali/silme/yeniden gönderme koşullarına trigger korumaları | Olumlu; çağrı yollarının tamamı ayrıca incelenmeli |
| 012 | Tahsilat kayıtlarının değiştirilmesi/silinmesi için korumalar ve denetim izi | Olumlu; rol ve doğrudan RPC erişimi ayrıca doğrulanmalı |
| 013 | Belge kimliği ve kolon eşleşmesinin korunması | Olumlu |
| 014 | Belirsiz BizimHesap işlemlerinde yönetici kararı ve işlem-zamanı eşleştirmesi | Olumlu; eski/yeni Edge uyumu ayrıca doğrulanmalı |
| 015 | Yeni kullanıcı kayıtlarının BizimHesap kimlik/ödeme işaretlerini kendiliğinden taşımasının engellenmesi | Olumlu |

Bu tablo statik kaynak incelemesidir; test sonucu veya canlı güvenlik garantisi değildir.

## 4. Kullanıcı yönetimi için açık uyumluluk riski

İncelenen `supabase/functions/kullanici-yonet/index.ts` sürümünde:
- Çağıranın oturumu doğrulanıyor ve yönetici rolü kontrol ediliyor.
- Kullanıcı ekleme akışında e-posta üzerinden mevcut Auth hesabı bulunduğunda bu hesap kabul edilip izin listesine eklenebiliyor.
- Bu akışta mevcut Auth UID ile onaylı UID–e-posta eşleşmesinin zorunlu olduğu gösterilemedi.

Bu nedenle bu Edge Function sürümü, önceki tasarım notlarında tarif edilen 025 UID–e-posta bağlama yaklaşımıyla uyumlu kabul edilmemelidir. 025 ve 026 dosyaları/uyumlu Edge sürümü bulunup kaynak üzerinden doğrulanana kadar kullanıcı yönetimi güvenli olarak işaretlenmemelidir.

## 5. 016–026 için önceki tasarım notlarının durumu

Önceki çalışma raporlarında 016–026 aralığında ek veritabanı korumaları, kimlik eşleştirme ve yönetici hiyerarşisi tasarımları tartışılmıştır. Ancak bu belgede bu migration'ların gerçek SQL kaynakları mevcut değildir.

Bu nedenle:
- 016–026 uygulanmış veya GitHub'a kaydedilmiş gibi gösterilmemelidir.
- İçerikleri tahmin edilerek yeniden oluşturulmamalıdır.
- Yerel çalışma alanındaki dosyalar bulunmalı ve içerik/hash karşılaştırması yapılmalıdır.
- 025 için tüm etkin kullanıcıların UID–e-posta eşleştirmesi ve kullanıcı yönetimi Edge geçiş planı doğrulanmalıdır.
- 026 için mevcut iki yönetici hesabını kilitlemeyecek sahip/yönetici rol geçişi kanıtlanmalıdır.

Önceki raporlarda geçen olası migration sırası bir uygulama talimatı değildir. Bağımlılıklar ve rollback etkileşimleri gerçek SQL üzerinden yeniden doğrulanmalıdır.

## 6. Açık işler ve kabul koşulları

1. Yerel çalışma alanındaki 016–026 ve geri dönüş dosyalarını bulmak.
2. Yerel dosyaları GitHub dallarıyla yol, içerik ve hash bazında karşılaştırmak.
3. 025 kimlik eşleştirmesinin tüm etkin kullanıcıları kapsadığını doğrulamak.
4. 025/026 ile uyumlu `kullanici-yonet` Edge Function kaynağını doğrulamak.
5. 010 ve 014 değişikliklerinin BizimHesap Edge akışlarıyla uyumluluğunu doğrulamak.
6. Günlük satış, tahsilat, stok, servis emri ve BizimHesap süreçlerinin kesintiye uğramayacağı geçiş planını hazırlamak.
7. Migration ve rollback sırasını gerçek dosyalar üzerinden incelemek; 009'un eski herkesi-yönetici davranışını geri getirebilecek şekilde geri alınmamasını sağlamak.
8. Kod değişikliklerini ayrı bir dalda incelemeye açmak; `main` birleştirmesini ayrı onaya bırakmak.

## 7. Güvenlik ve operasyon kararı

**Şu anki karar: UYGULAMAYA HAZIR DEĞİL — kaynak ve uyumluluk doğrulaması bekleniyor.**

Mevcut iki yönetici hesabı korunmalı. Günlük ERP operasyonları devam etmeli. Canlı Supabase, migration, deploy, Auth rol değişikliği veya kullanıcı hesabı işlemi için ayrıca açık ve kapsamı belirli onay alınmalıdır.

---
Bu belge, önceki inceleme bulgularının izlenebilir kaydıdır; bağımsız güvenlik denetimi, canlı ortam doğrulaması veya migration onayı yerine geçmez.


## 8. 9 Aralık 2026 sabah kontrolü — 027d-33/40

**Kontrol edilen dal:** `docs/akcan-guvenlik-durum-027d`  
**Kontrol öncesi HEAD:** `850303a0462118517612e43309741caaeb052af3`  
**Bu kontrolün son HEAD'i:** `f15ab027a7e0caa06c192fcf4302fcf0be3336cf`

Bu çalışmada:
- 027d-33 UID kullanıcı modeli ve Edge Function API sözleşmesi yeniden okundu; operation bazlı alanlar, güvenli yanıt zarfı, davet/UID sahipliği, iki yönetici koruması, eski payload reddi ve doğrulama sınırları eklendi.
- 027d-40 uygulama öncesi izlenebilirlik planı eklendi; kaynak bulguları, gereksinimler, gelecekteki kanıtlar, testler ve geçiş kapıları eşleştirildi.
- 027d-33 ve 027d-40 GitHub dalından tekrar okunarak doğrulandı.

**Bu çalışma sırasında yapılmayanlar:** Canlı veya kopya Supabase'e bağlanılmadı; Auth envanteri/secrets okunmadı; SQL/migration çalıştırılmadı veya uygulanmadı; Edge Function deploy edilmedi; uygulama kaynak kodu değiştirilmedi; `main` dalına işlem yapılmadı.

**Açık engeller:** Migration drift ve checksum kanıtı tamamlanmadı. İki mevcut yöneticinin UID ve ayrı giriş testleri bu çalışmada yeniden doğrulanmadı. Davet sağlayıcısı/token ömrü, sahip-kurtarma politikası, CORS origin listesi ve bazı RPC rol kapsamları karara bağlanmadı.

**Sonraki güvenli adım:** Yalnızca dokümantasyon dalında migration/trigger/RPC bağımlılıklarının statik envanterini ve eksik kanıt listesini tamamlamak. Kod uygulaması, izole Supabase bağlantısı, canlı değişiklik, deploy veya merge için ayrıca açık ve kapsamı belirli onay gerekir.


## 9. 9 Aralık 2026 — 027d-41/45 dokümantasyon devamı

**Önceki HEAD:** `23c5d81c56d18febc7d65780d4199c6b0335a905`

Bu dalda beş yeni dokümantasyon çalışması oluşturuldu:
- **027d-41:** 001–015 migration kaynak ağacı ve 003/006/009–015 rol, policy, trigger, RPC bağımlılık envanteri.
- **027d-42:** 009–015 rollback dosyalarının kaynak/etki eşlemesi ve geri dönüşteki kırmızı çizgiler.
- **027d-43:** İki mevcut yöneticinin UID, doğrulanmış e-posta, ayrı oturum ve erişim devamlılığı için bağımsız kanıt kontrol listesi.
- **027d-44:** Eski/yeni istemci ve Edge Function kombinasyon matrisi; sessiz e-posta fallback'ini yasaklayan sürüm geçiş kapısı.
- **027d-45:** Açık teknik engeller, kullanıcı onayı gerektiren işlemler ve dokümantasyon kapanış kararı.

GitHub dal ağacı 128 yol olarak alındı ve recursive tree yanıtı truncated değildi. 001–015 migration ve 009–015 geri dönüş dosya yolları görüldü. 003, 006, 009–015 SQL kaynakları ve kullanıcı yönetimi Edge Function metni okundu. Bu gözlem yalnızca repository kaynakları içindir; canlı migration history, checksum, katalog, Auth veya iki yönetici oturumu doğrulanmadı.

**Yeni doküman commit'leri:** 027d-41 `ec642c1c`; 027d-42 `f425e994`; 027d-43 `09867514`; 027d-44 `568acb80`; 027d-45 `02a40115`.

**Sınırlar korundu:** Canlı/kopya Supabase'e bağlanılmadı; SQL/migration çalıştırılmadı veya uygulanmadı; Auth/rol/ayar değiştirilmedi; Edge deploy edilmedi; secrets okunmadı; uygulama kodu değiştirilmedi; main'e merge yapılmadı.

**Açık engeller:** Canlı migration SQL/checksum uzlaştırması, gerçek DB katalog doğrulaması, rollback içeriklerinin tam analizi, iki yöneticinin ayrı UID/oturum kanıtları ve UID modeli uygulama testleri bekliyor. Yerel çalışma ağacının temizliği GitHub uzak deposundan doğrulanamaz.


## 10. 9 Aralık 2026 — Beş uygulama aşaması canlı salt-okunur doğrulama

**Yeni kayıt:** 027d-46 — Beş uygulama aşaması: canlı salt-okunur doğrulama ve engeller.

Canlı `akcan-servis` projesi salt-okunur olarak yeniden kontrol edildi:
- Proje `ACTIVE_HEALTHY`; 12 migration kaydı, repo dalında 15 migration dosyası.
- Migration history saklanan statement metinleri ile 001–008 repo adayları normalize edilmiş içerik bazında karşılaştırıldı. 006, 007 ve 008'in 20261118070509 kaydı eşleşti; diğer karşılaştırmalar eşleşmedi. Bu, tam SQL/checksum köken kanıtı değildir.
- Canlı `akcan_rol()` hâlâ 003'teki e-posta/JSONB ve boş liste `yonetici` fallback davranışında.
- Kullanıcı listesinde 2 yönetici girdisi, Auth'ta 2 farklı UID eşleşmesi bulundu. İki hesap da e-posta doğrulanmış, banlı değil ve silinmiş değil. İki ayrı gerçek oturum testi yapılmadı.
- Canlı `kullanici-yonet` Edge Function ACTIVE v1; eski e-posta/geçici parola API sözleşmesini kullanıyor. Yeni UID sözleşmesiyle uyumlu değil.
- Supabase development branch listesi boş; bu nedenle izole Supabase kabul testi çalıştırılmadı.
- Supabase güvenlik kontrollerinde SECURITY DEFINER erişimi, leaked-password protection, public pg_net ve policy'siz RLS tabloları uyarıları görüldü.
- Son görülebilen GitHub Actions başarılı koşusu 28 Kasım 2026 tarihli main commit'ine ait; güncel güvenlik dalı için test kanıtı sayılmaz.

**Aşama kararı:** 1 ve 2 kısmi; 3 ve 5 bekliyor; 4 eski Edge/istemci sözleşmesi nedeniyle uyumsuz. Ayrıntı ve kanıt 027d-46 belgesinde.

**Yapılmayanlar:** Canlı SQL/DDL/DML, migration, Auth/rol değişikliği, Edge deploy, secrets erişimi, main merge/release yok. Migration history değiştirilmedi.

**Sonraki güvenli adım:** Eksik migration SQL/release kaynaklarını edinmek ve izole test ortamı maliyetini kullanıcıya onaylatmak. Bunlar tamamlanmadan UID geçişi veya 009–015 toplu uygulaması yapılmayacak.
