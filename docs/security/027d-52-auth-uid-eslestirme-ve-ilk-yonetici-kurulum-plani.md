# 027d-52 – Mevcut kullanıcıların Auth UID eşleştirmesi ve ilk yönetici kurulum planı

**Durum:** Tasarım ve doğrulama planı. Uygulama/migrasyon değildir.  
**Hedef dal:** `docs/akcan-guvenlik-durum-027d`  
**Ön koşul:** 027d-51 UID rol ve RLS hedef mimarisi.

## 1. Amaç ve güvenlik sınırı

Mevcut `docs.ayarlar.kullanicilar` e-posta tabanlı rol kayıtlarını, doğrulanmış Supabase Auth kullanıcılarının değişmez `auth.users.id` değerleriyle ilişkilendirmek; ilk yöneticiyi normal kayıt akışından ayrı ve denetlenebilir biçimde kurmak.

Bu belge yalnızca plan tanımlar. Canlı Supabase'e bağlanmaz; SQL, migration, Auth kullanıcı değişikliği, rol ataması, Edge Function deploy'u veya uygulama deploy'u yapmaz.

## 2. Mevcut durumdan bilinenler

- Mevcut rol kaynağı `docs` tablosundaki `ayarlar/kullanicilar` kaydıdır ve rol anahtarı e-posta alanıdır.
- Hedef mimari `public.akcan_kullanici_rolleri.user_id` alanını `auth.users.id` ile ilişkilendirir.
- Önceki salt-okunur canlı kontrol notlarında iki yönetici rol kaydının iki ayrı Auth kullanıcısıyla e-posta üzerinden eşleştiği belirtilmiştir. Bu bulgu, hesap sahipliğinin ve doğru ilk yönetici seçiminin doğrulandığı anlamına gelmez.
- Kullanıcıların ayrı ayrı giriş yapabildiği, e-posta değişikliği/tekrar kullanımı gibi uç durumlar ve Auth listesinin tamamının kapsandığı henüz kanıtlanmış değildir.
- E-posta eşleşmesi tek başına UID'ye rol taşımak için yeterli kanıt değildir.

## 3. Eşleştirme envanteri – salt okunur

Uygulama öncesinde aşağıdaki envanter yalnızca yetkili, salt-okunur erişimle çıkarılmalıdır:

1. `ayarlar/kullanicilar` içindeki her aktif/pasif rol kaydını ayrı satır olarak say.
2. Supabase Auth kullanıcılarını sayfalama tamamlanana kadar listele; ilk 1.000 kayıtla sınırlı kalma.
3. E-posta karşılaştırmasını normalize edilmiş biçimde (trim + küçük harf) yalnızca aday bulmak için kullan.
4. Auth UID, doğrulanmış e-posta durumu, Auth hesabının aktif/engelli durumu ve mevcut rol kaydını ilişkilendir.
5. E-posta eşleşmesi olan her satırı aşağıdaki durumlardan biriyle sınıflandır.
6. Eşleştirme çıktısında gerçek e-posta ve UID'leri genel GitHub dokümanına koyma. Ayrı, erişimi kısıtlı bir çalışma kaydı kullan; rapora yalnızca sayılar ve anonim durum kodları yaz.

### Eşleştirme durumları

| Durum | Anlamı | Yapılacak işlem |
|---|---|---|
| `MATCH_CANDIDATE` | Bir rol e-postası bir Auth hesabıyla eşleşiyor | Henüz rol atama; hesap sahibi doğrulansın |
| `VERIFIED` | Hesap sahibi kontrollü doğrulama yaptı ve UID teyit edildi | Onaylı eşleştirme listesine alınabilir |
| `NO_AUTH_USER` | Rol kaydı var, Auth hesabı bulunamadı | Rolü taşımadan beklet; davet/hesap süreci ayrıca yürütülsün |
| `NO_ROLE_ENTRY` | Auth hesabı var, rol kaydı yok | Varsayılan rol `yok`; yetki verilmez |
| `DUPLICATE_EMAIL` | Birden fazla kayıt/çakışma var | Otomatik eşleştirme durdurulur |
| `AMBIGUOUS_IDENTITY` | Hesap sahibi veya kayıt ilişkisi kesin değil | İnsan doğrulaması olmadan ilerlenmez |
| `DISABLED_OR_UNVERIFIED` | Auth hesabı doğrulanmamış veya kullanıma kapalı | Yetki verilmez |
| `LEGACY_ROLE_INVALID` | Eski rol izin verilen değerlerden biri değil | Yetki verilmez; manuel inceleme |

## 4. Hesap sahibinin doğrulanması

Her yönetici ve personel hesabı için:

- Kişi, kendi kontrolündeki mevcut hesapla normal giriş yaparak hesabın kendisine ait olduğunu kanıtlar.
- Uygulama oturumundan alınan Auth UID, sunucu tarafında doğrulanan kullanıcı kimliğiyle aynı olmalıdır.
- Kullanıcıdan parola, erişim token'ı veya MFA kodu istenip kayda alınmaz.
- Yalnızca e-posta yazılı teyidi, yönetici rolü vermek için yeterli değildir.
- Başkasına ait olabilecek, paylaşılan veya eski personel e-postaları otomatik taşınmaz.
- Personel ayrılmışsa veya hesabın sahipliği belirsizse rol taşınmaz; hesap/oturum kapatma kararı ayrı süreçte alınır.

## 5. İlk yönetici kurulum planı

İlk yönetici oluşturma, normal kayıt ve kullanıcı yönetimi ekranından ayrı, tek seferlik bir kurulum prosedürü olmalıdır.

### Önerilen akış

1. İşletme sahibi/atanmış yetkili, ilk yönetici olacak kişinin kimliğini ve mevcut Auth hesabını bağımsız kanaldan doğrular.
2. Yetkili kişi mevcut Auth hesabıyla giriş yapar; sunucu tarafı doğrulanmış UID alınır. İstemciden gönderilen e-posta veya rol alanı kimlik kanıtı sayılmaz.
3. Kurulum işlemi yalnızca önceden tanımlı, tek seferlik ve dar kapsamlı bootstrap mekanizması üzerinden yürütülür.
4. Bootstrap koşulu, yönetici rol tablosunda henüz aktif yönetici bulunmaması ve hedef UID'nin doğrulanmış Auth hesabı olmasıdır.
5. İşlem atomik olmalıdır: eşzamanlı iki kurulum talebinden yalnızca biri başarılı olabilir. Veritabanı kilidi/tekillik kuralı ve transaction ile yarış durumu engellenir.
6. İlk yönetici kaydı `user_id`, `rol='yonetici'`, `aktif=true`, `created_by` ve zaman damgası ile yazılır. İlk kayıt için `created_by` alanının nasıl temsil edileceği (ör. kontrollü bootstrap aktörü) şema tasarımında açıkça kararlaştırılır; sahte UID yazılmaz.
7. Bootstrap tamamlandığında tek kullanımlık izin/anahtar veya geçici prosedür derhal kapatılır. Normal kayıt hiçbir koşulda yönetici rolü veremez.
8. İşlem sonucu, hedef UID'nin yönetici rolü aldığını ve başka bir hesabın rolünün değişmediğini salt-okunur sorguyla doğrulanır.
9. İkinci bir yetkili, kurulum kaydını ve audit izini gözden geçirir.

### Bootstrap için kabul edilmeyecek yöntemler

- İlk giriş yapan kişiyi otomatik yönetici yapmak.
- Kayıt formundan `rol=yonetici` kabul etmek.
- E-posta adresini sabit kodlayarak rol vermek.
- İstemciden gelen UID/rol değerine güvenmek.
- Boş rol listesinde tüm kullanıcıları yönetici saymak.
- Herkese açık veya tekrar kullanılabilir bir bootstrap endpoint'i bırakmak.
- Service-role anahtarını tarayıcıya veya mobil istemciye koymak.

## 6. Eski rollerin UID'ye taşınması

1. Önce mevcut rol kayıtlarının değiştirilmeyen bir yedeği ve anonim sayım raporu alınır.
2. Onaylı eşleştirme tablosu hazırlanır: eski kayıt referansı, doğrulanmış Auth UID, eski rol, hedef rol, doğrulama durumu, onaylayan kişi ve tarih.
3. Yalnızca `VERIFIED` durumundaki kayıtlar için taslak dönüşüm hazırlanır.
4. Geçersiz rol, çakışma, eşleşmeyen kullanıcı ve doğrulanmamış hesaplar otomatik olarak `yok` kalır; sessizce yöneticiye yükseltilmez.
5. İlk yönetici ayrı bootstrap prosedürüyle kurulur; eski e-posta listesinden otomatik olarak seçilmez.
6. UID rol tablosuna geçiş ancak test ortamında RLS ve rol testleri tamamlandıktan ve ayrı canlı değişiklik onayı alındıktan sonra yapılabilir.
7. Geçiş boyunca eski ve yeni yetki kaynakları aynı anda belirsiz biçimde etkin tutulmaz. Kesin geçiş/geri dönüş sırası ayrıca yazılır.

## 7. Test ve kabul ölçütleri

- Auth hesabı olmayan eski rol kaydı hiçbir yetki kazanmaz.
- Rol kaydı olmayan Auth hesabı `yok` kalır.
- E-posta eşleşmesi olup hesap sahibi doğrulanmayan kullanıcıya rol atanmaz.
- Aynı e-posta veya birden fazla aday UID varsa otomatik eşleştirme durur.
- Normal kayıtla yönetici olunamaz.
- İki eşzamanlı bootstrap isteği iki yönetici kurulumunu kontrolsüz biçimde oluşturamaz.
- Bootstrap tamamlandıktan sonra tekrar çalıştırma reddedilir.
- İstemcinin rol/UID sahteciliği yetki sağlamaz.
- Devre dışı bırakılan kullanıcının erişimi sunucu tarafında kesilir.
- E-posta değişikliği rolü başka hesaba taşımaz.
- Son aktif yöneticinin silinmesi/devre dışı bırakılması engellenir.
- Doğrudan API/RLS testleri anon, rolü olmayan kullanıcı, usta, kasiyer ve yönetici oturumlarıyla yapılır.

## 8. Uygulamaya geçmeden önce gerekli kararlar

- İlk yönetici olacak kişinin mevcut Auth hesabı ve hesap sahipliği hangi bağımsız yöntemle doğrulanacak?
- İşletme adına ilk yönetici atamasını onaylayacak yetkili kim?
- Mevcut personel hesaplarından hangileri aktif ve halen ilgili kişilerin kontrolünde?
- Eski rol kayıtlarından hangileri geçerli; ayrılmış personel veya ortak e-posta hesabı var mı?
- Bootstrap sonrası acil yönetici kurtarma prosedürü kim tarafından ve hangi denetimle yürütülecek?

Bu soruların yanıtları olmadan gerçek e-posta/UID eşleştirme listesi yayımlanmaz ve hiçbir role yazma işlemi yapılmaz.

## 9. Bu aşamanın tamamlanma koşulu

- Auth kullanıcılarının tam sayfalı envanteri ve eski rol kayıtlarının sayımı alınmış olmalı.
- Her rol kaydı bir eşleştirme durumuyla sınıflandırılmış olmalı.
- Yönetici hesaplarının sahipliği bağımsız olarak doğrulanmış olmalı.
- İlk yönetici seçimi ve onayı kayıt altına alınmış olmalı.
- Bootstrap prosedürü tek kullanımlı, atomik, denetlenebilir ve test edilmiş olmalı.
- RLS/UID rol testleri başarılı olmalı.
- Canlı değişiklikler için ayrıca açık onay alınmış olmalı.

**Mevcut işlem sonucu:** Bu belge mimari/operasyon planıdır. Auth kullanıcı listesi yeniden sorgulanmadı; UID eşleştirmesi yapılmadı; yönetici atanmadı; SQL veya migration çalıştırılmadı; Supabase ve production deploy'a dokunulmadı.
