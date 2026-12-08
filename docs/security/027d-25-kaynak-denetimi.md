# 027d-25 — 009–015 ve kullanıcı yönetimi kaynak denetimi

**Tarih:** 9 Aralık 2026  
**Dal:** `docs/akcan-guvenlik-durum-027d`  
**Durum:** Statik kaynak incelemesi; canlı doğrulama veya güvenlik testi değildir.

## 1. İncelenen gerçek kaynaklar

Bu not, bu dalda yeniden okunan aşağıdaki dosyaların içeriğine dayanır:

- `supabase/migrations/009_guvenlik_yonetici.sql`
- `supabase/migrations/010_bh_kilit.sql`
- `supabase/migrations/014_bh_belirsiz.sql`
- `supabase/migrations/015_bh_ekleme_koruma.sql`
- `supabase/functions/kullanici-yonet/index.ts`
- `supabase/functions/_shared/bh.ts`

011–013 dosyalarının tam içeriği bu incelemede alınamadı; bu nedenle o migration'lar hakkında kaynak doğrulanmış hüküm verilmez.

## 2. Doğrudan kaynakta görülen bulgular

### B25-01 — Yönetici yetkisi e-posta listesine bağlı, Auth UID bağlaması yok
**Kanıt:** 009 içindeki `akcan_rol()`, `auth.jwt()->>'email'` değerini `docs(ayarlar/kullanicilar)` içindeki e-posta ile karşılaştırıyor. UID eşleştirmesi veya Auth kullanıcısının değişmez kimliği bu fonksiyonda kontrol edilmiyor.

**Etki:** Yetki kararı e-posta iddiasına bağlı kalıyor. 025 UID–e-posta tasarımına geçiş tamamlanmadan bu fonksiyonun güvenli UID tabanlı yetki kontrolü sağladığı söylenemez.

**Gerekli kanıt/çözüm:** 025 veri modeli, tüm etkin kullanıcıların onaylı UID eşleştirmesi, e-posta değişimi/yeniden bağlama ve mevcut iki yönetici için kurtarma testi. Yeni fonksiyon ve geçiş tamamlanmadan 009 değiştirilmemeli.

### B25-02 — Kullanıcı yönetimi Edge Function mevcut Auth hesabını e-posta hatasından sonra listeye alabiliyor
**Kanıt:** `kullanici-yonet/index.ts` içindeki `ekle` akışı `createUser` hata mesajı `already|registered|exists` ile eşleştiğinde işlemi başarısız saymıyor; e-postayı yönetici listesine eklemeye devam ediyor. Kaynakta Auth UID'sinin alınması ve onaylı UID ile eşleştirilmesi yok.

**Etki:** Mevcut Auth hesabının gerçekten hedeflenen kişi/UID olduğu doğrulanmadan rol listesine eklenme ihtimali doğar. Bu davranış 025 UID bağlama gereksinimiyle uyumlu değil.

**Gerekli çözüm:** E-posta zaten kayıtlıysa mevcut hesabı UID ile bulup ayrı, doğrulanmış ve atomik bir bağlama/onay adımından geçirmeli; yalnızca hata metnine bakarak izin listesine eklememeli. Bu değişiklik 025 şeması ve geçiş planı ile birlikte hazırlanmalı.

### B25-03 — Kullanıcı yönetimi listesi güncellemesi kontrol edilmeden yazılıyor
**Kanıt:** Edge Function `getDoc` ile listeyi okuyor, bellekte değiştiriyor, ardından `putDoc` ile upsert yapıyor. Bu akışta sürüm/CAS koşulu, satır kilidi veya tek transaction içinde kontrol+değişiklik görünmüyor.

**Etki:** Eşzamanlı iki yönetici işlemi birbirinin değişikliğini ezebilir (lost update). Örneğin bir yönetici rol değiştirirken diğeri kullanıcı eklerse son yazan önceki güncellemeyi kaybettirebilir.

**Gerekli çözüm:** Yetki kontrolü ve liste değişikliğini tek atomik DB RPC/transaction içine taşı; beklenen sürüm veya satır kilidi kullan; eşzamanlı iki yönetici testi ekle. Bu aşamada RPC SQL'i yazılmadı.

### B25-04 — Kullanıcı silme işlemi ile liste güncellemesi atomik değil
**Kanıt:** `cikar` önce Auth Admin API ile kullanıcı arıyor/siliyor, sonra fonksiyon sonunda `putDoc` ile listeyi kaydediyor. Hata/timeout halinde Auth hesabı silinmiş ama yetki listesi güncellenmemiş olabilir veya tersi yönde kısmi durum oluşabilir.

**Etki:** Auth hesabı ve uygulama rol listesi arasında tutarsızlık ve kurtarma ihtiyacı.

**Gerekli çözüm:** Silme/askıya alma için aşamalı durum makinesi (istek → doğrulama → Auth işlemi → DB tamamlandı) ve tekrar çalıştırılabilir idempotent işlem tasarlanmalı. DB transaction ile Auth Admin API tek atomik işlem olamayacağı için telafi/uzlaştırma adımı açıkça tanımlanmalı.

### B25-05 — Kullanıcı silme araması ilk 1000 Auth hesabıyla sınırlı
**Kanıt:** `listUsers({ page: 1, perPage: 1000 })` çağrısı yalnızca ilk sayfayı istiyor; sayfalama döngüsü yok.

**Etki:** Hedef kullanıcı ilk 1000 kayıt dışında ise Auth hesabı bulunamayabilir; fonksiyon yine de rol listesini güncelleyebilir.

**Gerekli çözüm:** UID ile hedefleme ve/veya tüm sayfaları güvenli sayfalama ile tarama. UID bağlama tasarımı tercih edilmeli; e-posta üzerinden ilk sayfa araması yeterli değil.

### B25-06 — İlk yöneticiye otomatik yükseltme davranışı Edge Function içinde hâlâ mevcut
**Kanıt:** `liste` boşsa fonksiyon çağıranı `yonetici` olarak listeye ekliyor. 009 migration da başlangıçta sahip e-postasını ekliyor; ancak Edge Function içindeki boş-liste dalı ayrıca duruyor.

**Etki:** Bu davranışın hangi kurulum/onarım senaryosunda çalışabileceği ve 009 sonrası erişim politikasıyla uyumu açık değil. Boş liste normal durumda oluşmamalı; oluşursa güvenli kurtarma mekanizması olarak tasarlanmış sayılmaz.

**Gerekli çözüm:** İlk sahip bootstrap'i tek seferlik, kontrollü ve kanıtlanmış kurulum mekanizmasına taşı; normal kullanıcı yönetimi endpoint'inden otomatik ilk-yönetici üretimini kaldır. 009'daki sahip seed'i ve mevcut hesapların durumu birlikte doğrulanmalı.

### B25-07 — Ortak BizimHesap secret kontrolü düz metin eşitliği ve süreç içi cache kullanıyor
**Kanıt:** `_shared/bh.ts` içindeki `yetkili()` secret değerini `akcan_gizli` tablosundan ilk kullanımda alıp `_secret` değişkeninde saklıyor; gelen header ile `g === _secret` karşılaştırması yapıyor.

**Etki:** Secret döndürülürse çalışan Edge instance'larında cache yenilenene kadar eski değer geçerli kalabilir. Karşılaştırma sabit-zamanlı değildir. Bu tespit tek başına uzaktan sömürü kanıtı değildir; secret'ın nasıl dağıtıldığı ve ilgili endpoint'lerin erişilebilirliği ayrıca incelenmelidir.

**Gerekli çözüm:** Fonksiyon bazlı secret ayrımı/rotasyon tasarımı; cache geçerlilik ve iptal süresi; sabit-zamanlı karşılaştırma imkânı Edge runtime'da doğrulanmalı. Secret değerleri log veya rapora yazılmamalı.

## 3. Migration seviyesinde korumaların sınırı

### 010
- Kilit ve yama RPC'leri `service_role` EXECUTE ile sınırlandırılmış.
- Alan koruma trigger'ı yalnızca `UPDATE` için tanımlı.
- Bu migration kendi başına yeni kayıt `INSERT` koruması sağlamaz; 015'in ayrı INSERT trigger'ı bu boşluğu hedefliyor.
- Trigger yalnızca JWT rolü `authenticated` olan isteklerde ve listelenen koleksiyonlarda müdahale ediyor. Diğer rollerin/iş yollarının güvenliği ACL ve servis mimarisiyle ayrıca doğrulanmalı.

### 014
- Belirsiz BizimHesap alanlarını ve yönetici kararını trigger içinde koruyor.
- Yönetici kararı `akcan_rol()` sonucuna bağlı; dolayısıyla 009'un e-posta temelli kimlik sınırı 014 için de geçerli.
- Kararların işlem kimliği ve zamanla eşleştirilmesi olumlu bir kontrol; ancak UI/Edge ve doğrudan tablo yazımı senaryoları test edilmeden uçtan uca koruma iddia edilmemeli.

### 015
- Gerçek yeni kayıtta BizimHesap kimlik/para alanlarının dolu gelmesini reddediyor; boş değerleri temizliyor.
- Var olan kayıt için upsert INSERT aşamasında erken dönüyor ve UPDATE aşamasındaki 010/011/012 korumalarına güveniyor.
- `exists` kontrolü ile gerçek INSERT arasında eşzamanlılık penceresi bulunup bulunmadığı, tablo unique constraint'i ve eşzamanlı upsert davranışıyla test edilmelidir. Bu kaynak tek başına yarışın istismar edilebildiğini kanıtlamaz.

## 4. Öncelikli doğrulama/test matrisi

| Test | Beklenen sonuç | Şu anki kanıt |
|---|---|---|
| Mevcut e-posta ile Auth hesabı zaten kayıtlıyken kullanıcı ekleme | UID doğrulaması olmadan rol listesine eklenmemeli | Mevcut Edge kodu hata metnini kabul ediyor |
| Aynı anda iki yönetici kullanıcı listesi değiştirir | İki değişiklik de korunmalı veya biri açık çakışma hatası almalı | Mevcut akışta atomiklik görünmüyor |
| Kullanıcı silme, Auth API başarılı ama DB yazımı başarısız | Telafi/uzlaştırma yapılmalı; kısmi durum görünür olmalı | Mevcut akışta telafi yok |
| Hedef Auth kullanıcısı 1000'den sonraki sayfada | UID ile bulunmalı veya güvenli hata verilmeli | Mevcut kod ilk sayfayla sınırlı |
| Yönetici listesi boş | Normal endpoint çağrısı yeni yönetici üretmemeli | Mevcut Edge kodu çağıranı otomatik ekliyor |
| 014 doğrudan docs UPDATE ile kötü niyetli karar | DB katmanı reddetmeli | Trigger kaynakta var; çalıştırılmış test kanıtı yok |
| 015 yeni kayıtta dolu bhGuid | INSERT reddedilmeli | Trigger kaynakta var; çalıştırılmış test kanıtı yok |
| 015 upsert ve eşzamanlı aynı anahtarlı insert | Veri/koruma kuralları tutarlı kalmalı | Test kanıtı yok |
| Secret rotasyonu sırasında eski Edge instance | Belirlenen kısa geçiş penceresinden sonra eski secret reddedilmeli | Cache invalidation kanıtı yok |

## 5. Bu aşamada yapılmayanlar

- SQL veya Edge Function kodu değiştirilmedi.
- 011–013 içerikleri doğrulanamadı.
- Migration, test, Supabase sorgusu veya deploy çalıştırılmadı.
- Auth kullanıcıları/rolleri değiştirilmedi.
- `main` dalına merge yapılmadı.

## 6. Sonuç ve sonraki adım

**Durum: NOT READY.** En yüksek öncelik 025 UID bağlama modeliyle `kullanici-yonet` Edge Function'ı aynı geçiş sözleşmesine taşımak; ardından atomik kullanıcı yönetimi ve 010/014/015 doğrudan yazım testlerini hazırlamaktır.

Bir sonraki aşama önerisi: **027d-26 — kullanıcı yönetimi için UID tabanlı atomik işlem tasarımı ve geçiş/test sözleşmesi.** Bu aşama da önce tasarım ve test kaynağı olarak hazırlanmalı; SQL ve deploy ayrı onaya tabi olmalıdır.
