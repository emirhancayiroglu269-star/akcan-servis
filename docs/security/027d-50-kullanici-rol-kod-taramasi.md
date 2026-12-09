# 027d-50 — Kullanıcı/rol uygulama kodu taraması

Dal: `docs/akcan-guvenlik-durum-027d`  
Tarama kapsamı: `index.html`, `supabase/functions/kullanici-yonet/index.ts`, `supabase/functions/_shared/bh.ts`, `supabase/config.toml`, `tests/*`, `supabase/migrations/003_roller.sql` ve `009_guvenlik_yonetici.sql`.

Bu çalışma GitHub kaynak kodunun salt okunur incelenmesidir. Canlı Supabase'e erişilmedi; SQL, Auth veya Edge Function işlemi yapılmadı.

## Önemli kaynak notu

Uygulamanın güncel tarama dalındaki `index.html` dosyası ile `main` dalındaki dosya farklı blob SHA'larına sahip. Bu rapor, uygulama akışını incelemek için çalışma dalındaki daha yeni `index.html` dosyasını; ortak kullanıcı yönetimi Edge Function ve yardımcı dosyaları için iki dalda aynı olan dosyaları; test envanteri için `main` dalındaki testleri kullandı. Bu rapor bir canlı sürüm/deploy doğrulaması değildir.

## 1. Kimlik doğrulama akışı

Frontend:
- Bulut modunda Supabase istemcisi publishable/anon anahtarıyla oluşturuluyor.
- Oturum yoksa e-posta/şifre giriş ekranı gösteriliyor.
- Giriş `signInWithPassword` ile yapılıyor.
- Giriş sonrası `akcan_rol` RPC ve `auth.getUser()` birlikte çağrılıyor.
- Rol `yok` ise kullanıcı uygulama verilerini yükleyemiyor.
- Kullanıcı adı, rol listesindeki e-posta ile eşleştirilerek bulunuyor.
- Kullanıcı listesi ve rol değişikliği sonrası RPC yeniden çağrılıyor.

UID kullanımı:
- Frontend kimliği kullanıcı nesnesinden alabilecek durumda olsa da rol eşleştirmesinde `user.id/auth.uid()` kullanılmıyor.
- Rol ve kullanıcı adı hâlâ e-posta alanına bağlanmış.

## 2. Kullanıcı yönetimi ekranı

`index.html` içindeki kullanıcı ekranı:
- Roller: `yonetici`, `usta`, `kasiyer`.
- Kullanıcı ekleme: e-posta, ad, rol ve geçici şifre.
- Rol değiştirme: e-posta anahtarıyla.
- Kullanıcı çıkarma: e-posta anahtarıyla.
- Mevcut kullanıcının rol seçimi ekranda devre dışı bırakılıyor.
- Ekrandaki açıklama, usta ve kasiyer rollerinin bazı finansal alanları göremediğini söylüyor.

Ekrandaki gizleme ve disabled kontrolleri güvenlik sınırı değildir; API/RLS aynı yetkiyi sunucu tarafında zorunlu kılmalıdır.

## 3. Kullanıcı yönetimi Edge Function

Dosya: `supabase/functions/kullanici-yonet/index.ts`

Olumlu kontroller:
- `config.toml` içinde bu fonksiyon için `verify_jwt = true`.
- Fonksiyon, gelen Authorization başlığıyla kullanıcı oturumunu doğruluyor.
- `akcan_rol` RPC sonucunun `yonetici` olmasını şart koşuyor.
- Rol değerlerini allowlist ile sınırlıyor.
- Kendini listeden çıkarma ve kendini yönetici dışı role düşürme işlemlerini engelliyor.
- Son yönetici kaydının kaldırılmasını engelliyor.
- Auth admin işlemleri yalnızca Edge Function içinde service-role istemcisiyle yapılıyor; service-role anahtarı tarayıcıya konulmuyor.

Riskler ve düzeltme ihtiyaçları:
1. **E-posta anahtarı:** Kimlik doğrulaması ve rol listesi eşleşmesi e-posta ile yapılıyor. Kullanıcı yönetimi UID tabanına geçirilmeli.
2. **İlk yönetici çelişkisi:** Fonksiyon, kullanıcı listesi boşsa işlemi yapan kişiyi yönetici listeye eklemeye çalışıyor. Ancak 009'un fail-closed `akcan_rol()` sürümünde liste boşken çağıran kişinin rolü `yok` olacağı için fonksiyon bu kod satırına ulaşamıyor. İlk yönetici kurulumu ayrı, güvenilir ve doğrulanmış bir bootstrap süreci olmalı.
3. **Var olan Auth kullanıcısı:** `createUser` hatası already/registered/exists ise fonksiyon devam edip e-posta listesine rol ekliyor. Var olan hesabın hangi UID'ye ait olduğu açıkça doğrulanmadan yalnızca e-posta üzerinden yetki verilmemeli.
4. **Kullanıcı silme sırası:** Auth kullanıcısı silindikten sonra rol listesi `putDoc` ile yazılıyor. Yazma başarısız olursa Auth hesabı silinmiş fakat rol listesi eski kalmış olabilir. Silme ve yetki kaldırma işlemi tutarlı, tekrar çalıştırılabilir ve hata durumları telafi edilebilir tasarlanmalı.
5. **Silme sonucunun kontrolü:** `deleteUser` çağrısının hata sonucu kontrol edilmiyor. Başarısız silme durumunda fonksiyon yine de devam edebilir.
6. **Kullanıcı sayfalama:** Auth kullanıcıları yalnızca ilk sayfa, en fazla 1000 kayıt içinden e-posta ile aranıyor. UID ile doğrudan hedefleme ve kontrollü hata davranışı tercih edilmeli.
7. **Rol değiştirme sonrası:** Endpoint rol listesini güncelliyor; istemci de RPC ile rolü yeniden sorguluyor. Bu davranış korunmalı, ancak sunucu tarafındaki RLS izinleri de aynı anda ve atomik geçişle güncellenmeli.

## 4. RLS ve gerçek veri erişimi — en kritik bulgu

`003_roller.sql` politikalarına göre:
- `yetkili okur`: rolü `yok` olmayan her authenticated kullanıcı `docs` tablosundaki kayıtları okuyabilir.
- `yetkili ekler`: rolü `yok` olmayan kullanıcı `ayarlar` dışındaki tüm `docs` kayıtlarını ekleyebilir.
- `yetkili gunceller`: rolü `yok` olmayan kullanıcı `ayarlar` dışındaki tüm `docs` kayıtlarını güncelleyebilir.
- `yonetici siler`: silme yalnızca yöneticiye açık.

Bu şu anlama gelir: frontend'de usta/kasiyer için alış maliyeti, kâr, müşteri bakiyesi veya rapor ekranlarını gizlemek tek başına bunları korumaz. Bu rollerin oturumlarıyla doğrudan Supabase Data API üzerinden `docs` sorgulanırsa aynı tablo politikası kapsamındaki veriler okunabilir; ayrıca ayarlar dışındaki kayıtlar güncellenebilir. Bu, migration kaynağındaki politika tanımından çıkan bir risk değerlendirmesidir; canlıda belirli bir kullanıcının bunu denediği veya başarılı olduğu iddiası değildir.

**P0/P1 tasarım gereği:** Finansal ve hassas kayıtlar rol bazlı olarak sunucu tarafında ayrıştırılmalı. Tek bir `docs` tablosunda JSONB saklanmaya devam edilecekse en azından tablo/kolon/kayıt düzeyinde ayrıntılı RLS ve güvenli RPC katmanı tasarlanmalı; tercihen hassas finansal veriler ayrı tablolara ayrılmalı. Usta/kasiyer için yalnızca ekran gizleme yeterli kabul edilmemeli.

## 5. Frontend rol modeli

- `ROL_GORUNUM` ile usta ve kasiyerin görebileceği sekmeler listeleniyor.
- `izin()`, `YON()`, CSS sınıfları (`yon-only`, `usta-yok`) arayüzü düzenliyor.
- Usta/kasiyer kısıtları tarayıcı kodunda uygulanıyor; bu kod değiştirilebilir olduğundan sunucu tarafı RLS/Edge Function doğrulamasının yerine geçmez.
- `ROL` başlangıç değeri `yonetici`. Supabase yapılandırması yoksa uygulama yerel modda çalışıyor. Yerel modda bu varsayılan, yerel deneme arayüzünün davranışıdır; bulut yetkilendirme kanıtı olarak kullanılmamalı ve gerçek veri için güvenli çok kullanıcılı mod sayılmamalıdır.

## 6. Test kapsamı

- `tests/t9.test.js` usta/kasiyer/yönetici için sekme görünürlüğünü ve rapor sekmesine yönlendirmeyi test ediyor.
- Diğer mevcut tarayıcı testlerinde rol/Auth/RLS entegrasyon senaryosu tespit edilmedi.
- Testler jsdom üzerinde arayüz davranışına odaklı. Auth JWT doğrulaması, Edge Function yetkisi, doğrudan Data API sorgusu veya RLS izinleri için test değildir.
- Bu tarama sırasında test komutları çalıştırılmadı; sonuçların geçtiği iddia edilmiyor.

## 7. Hedef UID mimarisi ve geçiş önerisi

1. Auth UID rol kaydının birincil anahtarı olmalı.
2. Rol kaydı `uid`, `rol`, `ad`, `durum`, `olusturma/guncelleme` gibi alanlarla doğrulanmış ve benzersiz olmalı. E-posta sadece iletişim/gösterim alanı olarak kalmalı.
3. İlk yönetici, e-posta sabitleyen migration veya normal kullanıcı çağrısıyla değil; güvenilir kurulum adımıyla UID üzerinden atanmalı.
4. Kullanıcı ekleme fonksiyonu önce Auth kullanıcı kimliğini oluşturmalı/çözmeli, ardından UID rol kaydını yazmalı. Var olan hesaplarda kullanıcı UID'si doğrulanmalı.
5. Rol değişimi ve erişim iptali UID üzerinden yapılmalı. Auth hesabını fiziksel silmek yerine gerektiğinde ban/deactivate ve uygulama erişimini kapatma tercihleri ayrı değerlendirilmelidir.
6. RLS politikaları rol bazlı gerçek veri sınırlarını uygulamalı. Usta/kasiyer için maliyet, kâr, finansal rapor ve müşteri bakiyeleri sunucu tarafında korunmalı.
7. Yönetici kendisini kilitlememeli; en az bir etkin yönetici kalması kuralı yarış koşullarına karşı veritabanında güvenceye alınmalı.
8. Geçiş öncesi mevcut e-posta kayıtları güvenilir Auth UID'leriyle eşleştirilmeli; belirsiz kayıtlar otomatik bağlanmamalı.
9. Test ortamında anon, yetkisiz authenticated, usta, kasiyer ve yönetici kimlikleriyle SELECT/INSERT/UPDATE/DELETE ve Edge Function testleri yapılmalı.

## 8. Önceliklendirilmiş bulgular

| Öncelik | Bulgu | Gerekli karar |
|---|---|---|
| P0 | 003 boş kullanıcı listesinde herkesi yönetici yapıyor | Fail-closed davranış |
| P0 | 003 tüm yetkili rollere tüm docs kayıtlarını okutuyor | Sunucu tarafında hassas veri ayrımı |
| P0 | 003 usta/kasiyere ayarlar dışındaki tüm docs kayıtlarını güncelleme izni veriyor | Tablo/kayıt bazlı yazma izinleri |
| P1 | Rol eşleşmesi e-posta tabanlı | UID tabanlı rol modeli |
| P1 | 009 fail-closed olduğunda Edge Function ilk kullanıcı bootstrap kodu erişilemez | Ayrı güvenli ilk yönetici kurulumu |
| P1 | Mevcut Auth hesabı e-posta üzerinden rol listesine eklenebiliyor | UID sahipliği doğrulaması |
| P1 | Auth silme ve rol kaydı güncelleme atomik değil; silme hatası kontrol edilmiyor | Tutarlı/tekrar çalıştırılabilir erişim iptali |
| P1 | UI testleri RLS/Auth sınırlarını test etmiyor | Entegrasyon ve RLS test matrisi |

## Sonuç

Kullanıcı/rol kod taraması tamamlandı. UID'ye geçiş gerekli; fakat en önemli düzeltme yalnızca e-posta yerine UID kullanmak değildir. Mevcut `docs` RLS politikaları usta/kasiyer rollerine ekranlarda gizlenen hassas verileri sunucu tarafında da kısıtlamıyor. Bu nedenle yeni rol mimarisi ile veri erişim politikaları tek bir güvenlik işi olarak tasarlanmalıdır.

Sonraki adım: mevcut `docs` koleksiyonlarını hassasiyet ve rol bazında sınıflandırmak; ardından UID rol tablosu + güvenli bootstrap + RLS tasarımını test edilebilir yeni migration olarak hazırlamak. Canlıya uygulama ayrı onay gerektirir.
