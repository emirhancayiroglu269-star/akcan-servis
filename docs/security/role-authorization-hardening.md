# FAZ 1 / GÖREV 2 — Rol Kayıtları ve Yetkilendirme Güvenliği

## Kapsam
Bu değişiklik rol yetkisini e-posta metninden ayırır ve Supabase Auth kullanıcı UID'sine bağlar. Rol kaynağı `private.akcan_user_roles` tablosudur. `docs/ayarlar/kullanicilar` listesi yalnızca yönetim ekranı için görünüm/ayna olarak tutulur.

## Güvenlik davranışı
- Kullanıcı listesi yoksa, boşsa, bozuksa veya UID eşlemesi belirsizse sistem yönetici üretmez; erişim reddedilir.
- İlk migration mevcut kullanıcı listesindeki her e-postayı tek bir Auth UID ile eşleştirmelidir. Sıfır veya birden fazla eşleşme varsa migration transaction'ı hata vererek durur.
- Rol tablosuna istemci rolleri doğrudan erişemez. Özel rol tablosunda ayrıca RLS etkindir ve doğrudan tablo ayrıcalıkları kapalıdır.
- Rol ekleme/değiştirme/silme yalnızca JWT rolü `service_role` olan sunucu tarafı RPC üzerinden yapılır.
- RPC, rol tablosunu ve kullanıcı listesi aynasını tek transaction içinde günceller.
- Kullanıcı çıkarıldığında Auth hesabı silinmez; uygulama rolü kaldırılır. Böylece geçmiş kayıtlar korunur ve sonraki rol kontrolleri `yok` döner.
- Son yönetici kaldırılamaz veya yetkisi düşürülemez.
- Rol yazma RPC işlemleri transaction kapsamındaki advisory lock ile sıralanır; eşzamanlı son-yönetici düşürme/kaldırma yarış koşulu engellenir.
- Kullanıcı yönetimi Edge Function çağıranı `auth.getUser()` ile doğrular ve yöneticilik kontrolünü sunucu tarafında yapar.
- Hassas public RPC'ler invoker wrapper olarak kalır; ayrıcalıklı worker'lar `private` şemasındadır.
- `docs` tablosundan anon erişimi kaldırılır; authenticated rolünden TRUNCATE, REFERENCES ve TRIGGER ayrıcalıkları kaldırılır. DML, RLS politikalarıyla sınırlandırılır.

## Uygulama sırası
1. Önce bu migration PR içinde incelenir ve test edilir.
2. Supabase staging/branch üzerinde uygulanır; canlıya doğrudan uygulanmaz.
3. Yönetici ve normal kullanıcı hesaplarıyla SELECT/INSERT/UPDATE/DELETE ve RPC negatif testleri yapılır.
4. Başarılı testlerden sonra canlı migration için ayrı onay alınır.
5. Supabase Auth ayarlarında Leaked Password Protection ayrıca etkinleştirilir; bu ayar SQL migration ile yönetilmez.

## Bilinçli sınırlar
- Bu PR canlı Supabase'e migration uygulamaz, Auth hesaplarını silmez/değiştirmez, Edge Function deploy etmez ve Pages deploy etmez.
- İlk yönetici kurulumunda mevcut Auth UID sahipliği doğrulanmış olmalıdır.
- Kullanıcı listesindeki mevcut kayıtlar Auth UID'ye tekil eşleşmezse migration başarısız olur; otomatik varsayılan yönetici oluşturmaz.
