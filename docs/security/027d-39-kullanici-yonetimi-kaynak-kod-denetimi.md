# 027d-39 — Kullanıcı yönetimi ve rol güvenliği kaynak kodu denetimi

**Tarih:** 9 Aralık 2026  
**Dal:** `docs/akcan-guvenlik-durum-027d`  
**Baz alınan commit:** `bf248049b2e2a5fbd0c6c5b99733f419f9e8cf81`  
**Durum:** Salt-okunur GitHub kaynak kodu incelemesi; canlı runtime doğrulaması değildir.

## 1. Kapsam ve yöntem

İncelenen dosyalar:
- `supabase/functions/kullanici-yonet/index.ts`
- `supabase/migrations/003_roller.sql`
- `supabase/migrations/009_guvenlik_yonetici.sql`
- `index.html` (istemci bağımlılıkları için 027d-34 envanteriyle birlikte)
- `tests/t31-sql-guvenlik.test.js`
- `tests/t34-bh-yetki-sql.test.js`
- `tests/t37-tahsilat-yetki-sql.test.js`
- `package.json`

Bu aşamada kaynak dosyaları değişmedi. Supabase, Auth, Edge Function, migration, deploy veya main dalına işlem yapılmadı.

## 2. Bulgular

### F-39-01 — E-posta çakışmasında UID sahipliği doğrulanmadan rol atama
**Önem:** Kritik  
**Kaynak:** `supabase/functions/kullanici-yonet/index.ts`, `islem === "ekle"`

Mevcut akış `sb.auth.admin.createUser()` çağrısında `already`, `registered` veya `exists` metinlerini içeren hataları özel olarak hata saymıyor. Ardından yalnızca e-posta adresini `ayarlar/kullanicilar` listesine ekliyor.

Bunun sonucu: Bu e-posta ile daha önceden var olan Auth hesabının aynı davet talebine ait olduğu kanıtlanmadan, mevcut hesaba uygulama rolü verilebilir. E-posta adresi UID sahipliğinin kanıtı değildir.

**Gerekli düzeltme:**
- Eski `ekle + geçici parola` yolu kapatılmalı.
- Auth Admin tarafından oluşturulan davet/kayıt işlemi UID ile izlenmeli.
- Davet, yalnızca doğrulanmış e-posta ve oturumdaki UID ile tek kullanımlık token kabul edildiğinde tamamlanmalı.
- Mevcut e-posta çakışması rol atamak yerine güvenli, genel bir hata/inceleme durumu üretmeli.
- E-posta eşleşmesi üzerinden otomatik hesap sahipliği çıkarımı yapılmamalı.

### F-39-02 — Kullanıcı çıkarma e-posta taraması ve ilk 1.000 kayıtla sınırlı
**Önem:** Yüksek  
**Kaynak:** `supabase/functions/kullanici-yonet/index.ts`, `islem === "cikar"`

Kod `auth.admin.listUsers({ page: 1, perPage: 1000 })` çağrısı yapıp e-posta eşleşmesi arıyor. Hedef 1.000 kayıt dışında kalırsa Auth hesabı bulunamayabilir. Silme işlemi e-posta ile hedef seçiyor; UID doğrudan hedef kimliği değil.

Ayrıca `deleteUser()` hatası kontrol edilmiyor. DB rol listesi güncellemesi daha sonra yapıldığı için Auth ve uygulama rol kaydı arasında tutarsız durum oluşabilir.

**Gerekli düzeltme:**
- Hedef kullanıcı `target_uid` ile seçilmeli.
- İşlem Auth kullanıcılarını sayfa sayfa taramamalı.
- Önce DB tarafında erişim `disabled/pending_removal` durumuna alınmalı.
- Auth Admin işlemi UID ile yürütülmeli; başarısızlıkta uzlaştırma/yeniden deneme kaydı kalmalı.
- Sonuç, işlem durumunu ve denetim kimliğini içermeli.

### F-39-03 — Rol kaynağı e-posta tabanlı JSONB liste
**Önem:** Kritik  
**Kaynak:** `supabase/migrations/003_roller.sql`, canlı inceleme 027d-29, istemci envanteri 027d-34

`akcan_rol()` JWT e-postasını `docs/ayarlar/kullanicilar` JSONB listesiyle eşleştiriyor. Bu, e-posta değişikliği ve aynı e-posta çevresindeki hesap sahipliği durumlarını kimlik seviyesinde güvenli biçimde çözmez.

003 ayrıca kullanıcı listesi yok/boş olduğunda `yonetici` döndürür. 009 bu davranışı kaldıran fail-closed fonksiyonu tanımlar. 027d-29 canlı denetiminde canlı fonksiyonun 003 davranışında kaldığı ve boş liste fallback'inin hâlâ bulunduğu raporlanmıştır. Bu bulgu kod deposu ile canlı ortamın aynı sürümde olmadığını da gösterir.

**Gerekli düzeltme:**
- Tek rol kaynağı UID tabanlı `app_users` olmalı.
- Rol fonksiyonu JWT `sub` değerini kullanmalı; e-posta fallback'i olmamalı.
- Kayıt yok, devre dışı, UID yok veya beklenmeyen rol durumlarında sonuç `yok` olmalı.
- Eski JSONB liste geçiş döneminde çift yazılabilir rol kaynağına dönüşmemeli.

### F-39-04 — Kullanıcı yönetimi JSONB üzerinde kilitsiz read-modify-write
**Önem:** Yüksek  
**Kaynak:** `supabase/functions/kullanici-yonet/index.ts`

İstek önce `getDoc("ayarlar", "kullanicilar")` ile listeyi okuyor, bellekte değiştiriyor ve sonra `putDoc()` ile tamamını yazıyor. Eşzamanlı iki yönetici işlemi aynı eski listeyi okuyup birbirinin değişikliğini ezebilir. Son yönetici kontrolü de bu eşzamanlılık nedeniyle yarış koşuluna açıktır.

**Gerekli düzeltme:**
- Rol ve durum değişiklikleri tek DB transaction/RPC içinde yapılmalı.
- `expected_version` veya eşdeğer compare-and-swap kontrolü zorunlu olmalı.
- Son aktif yönetici koruması transaction içinde kilitli/atomik uygulanmalı.
- Idempotency anahtarı ve audit kaydı kullanılmalı.

### F-39-05 — Geçici parola ile kullanıcı oluşturma
**Önem:** Yüksek  
**Kaynak:** `supabase/functions/kullanici-yonet/index.ts`, `index.html` envanteri 027d-34

Edge Function en az 8 karakterlik geçici parola kabul ediyor ve `createUser({ email, password, email_confirm: true })` çağırıyor. İstemci tarafındaki kullanıcı formu da geçici parola alanı taşıyor. `email_confirm: true` e-posta doğrulamasını bu oluşturma akışında atlar.

**Gerekli düzeltme:**
- Geçici parola API alanı ve UI kontrolü kaldırılmalı.
- E-posta daveti ve kullanıcının kendi oturumuyla daveti kabul etmesi kullanılmalı.
- E-posta doğrulaması tamamlanmadan davet UID'ye bağlanmamalı.
- Token yalnızca hash olarak saklanmalı; tek kullanımlı ve kısa ömürlü olmalı.

### F-39-06 — CORS tüm origin'lere açık
**Önem:** Orta  
**Kaynak:** `supabase/functions/kullanici-yonet/index.ts`

CORS yanıtı `Access-Control-Allow-Origin: *` döndürüyor. Fonksiyon ayrıca JWT kullanıcı ve yönetici rolü kontrolü yaptığı için wildcard CORS tek başına yetki atlatma kanıtı değildir; ancak yönetim endpoint'i için gereksiz geniş tarayıcı erişim yüzeyi oluşturur.

**Gerekli düzeltme:**
- Üretim uygulamasının teyit edilmiş origin listesi kullanılmalı.
- OPTIONS ve gerçek isteklerde aynı origin politikası uygulanmalı.
- CORS hiçbir zaman JWT/rol doğrulamasının yerine geçmemeli.

### F-39-07 — Hata ve işlem yanıtı fazla veri döndürüyor
**Önem:** Orta  
**Kaynak:** `supabase/functions/kullanici-yonet/index.ts`

Başarılı yanıt tüm `liste` nesnesini döndürüyor; hata yanıtında sağlayıcı hata metni doğrudan istemciye taşınabiliyor. Bu, minimum veri ilkesiyle uyumlu değil ve sağlayıcı iç detaylarını UI'ya sızdırabilir.

**Gerekli düzeltme:**
- Sabit hata kodları ve güvenli kullanıcı mesajları döndürülmeli.
- Başarılı yanıt yalnızca işlem kimliği, durum ve gerekli minimum UID/rol/version alanlarını içermeli.
- E-posta ve UID loglarda maskelenmeli; secret veya sağlayıcı hata gövdesi istemciye verilmemeli.

## 3. Önceliklendirme

| Öncelik | Bulgu | Gerekçe |
|---|---|---|
| P0 | F-39-01 | E-posta çakışmasında yanlış UID'ye rol verilmesi riski |
| P0 | F-39-03 | Canlı fail-open rol fonksiyonu ve e-posta kimliği |
| P1 | F-39-02 | Kullanıcı çıkarma hedefleme ve Auth/DB tutarsızlığı |
| P1 | F-39-04 | Eşzamanlı işlemlerde rol kaybı/son yönetici yarışı |
| P1 | F-39-05 | Geçici parola ve doğrulama atlama |
| P2 | F-39-06 | Gereğinden geniş CORS |
| P2 | F-39-07 | Veri minimizasyonu ve hata sızıntısı |

## 4. Mevcut test altyapısının değerlendirmesi

`package.json` yalnızca `node tests/run.js` test komutunu tanımlıyor. Depodaki PGlite testleri 009–015 SQL politikalarının önemli bir bölümünü bellekteki PostgreSQL uyumlu motor üzerinde doğruluyor; açıklamalarında canlı veritabanına bağlanmadıkları açıkça belirtilmiş.

Bu testler mevcut `kullanici-yonet` Edge Function'ın Auth Admin davranışını, UID davet akışını, eşzamanlı istekleri veya gerçek Supabase Auth yaşam döngüsünü doğrulamıyor.

Yeni test katmanları:
1. Saf fonksiyon birim testleri: payload doğrulama, rol allowlist, durum geçişleri.
2. Edge Function mock testleri: create/invite, UID hedefli silme, Auth API hata ve timeout senaryoları.
3. PGlite transaction testleri: CAS, son yönetici, idempotency ve audit.
4. İzole Supabase kabul testleri: gerçek Auth UID/davet/e-posta doğrulama akışı. Bu aşama için ayrı test ortamı ve açık izin gerekir.
5. ERP regresyonu: satış, tahsilat, iş emri, stok, kasa ve BizimHesap.

## 5. Kod düzeltme kapsamı ve güvenli dal stratejisi

Önerilen sonraki kod değişikliği grupları:
- **A:** UID tabanlı DB şeması, rol fonksiyonu ve atomik RPC.
- **B:** `kullanici-yonet` Edge Function yeni UID/davet sözleşmesi.
- **C:** `index.html` istemci geçişi; geçici parola ve e-posta hedefli işlemlerin kaldırılması.
- **D:** Edge/DB/istemci testleri ve ERP regresyonu.

Bu değişiklikler mevcut dokümantasyon dalında değil, ondan türetilmiş ayrı bir kod dalında yapılmalı. Kod dalı canlı Supabase'e bağlanmamalı. Migration dosyaları yalnızca taslak olarak hazırlanmalı; canlı migration drift kanıtı tamamlanmadan uygulanmamalı.

## 6. Açık engeller ve onay kapıları

- Canlı migration SQL/checksum uzlaştırması tamamlanmadı.
- İki mevcut yönetici için UID eşleşmesi salt-okunur envanterde görülmüş olsa da iki hesapla ayrı ayrı giriş/rol kabul testi yapılmadı.
- Kopya Supabase projesine bağlanma izni yok.
- Canlı Supabase'e yazma, Auth/rol değişikliği, migration uygulama, Edge deploy ve main merge izni yok.
- `akcan_simdi_esitle()` ve `akcan_stok_tuketim(integer)` rol kapsamı ürün kararı olarak açık kalıyor (027d-32).

## 7. Sonuç

Kaynak kod incelemesi, kullanıcı yönetimi akışının yalnızca UID'ye çevrilmesinin yeterli olmayacağını gösteriyor. DB rol kaynağı, Edge Function, istemci, davet kabulü, Auth Admin hata yönetimi, transaction/CAS ve testler tek bir kontrollü değişiklik seti olarak ele alınmalı.

**027d-39 sonucu:** Kod düzeltmesi gerektiren P0/P1 bulguları belirlendi. Bir sonraki adım, ayrı kod dalı oluşturup A grubundan başlayarak yerel/izole test edilebilir düzeltmeleri hazırlamaktır. Bu aşama canlıya uygulama izni değildir.
