# 027d-34 — Kullanıcı yönetimi istemci bağımlılıkları ve UID geçiş envanteri

**Tarih:** 9 Aralık 2026  
**Dal:** `docs/akcan-guvenlik-durum-027d`  
**Durum:** GitHub kaynak kodu statik incelemesi; canlı runtime doğrulaması değildir.  
**İncelenen kaynak:** `index.html`, `supabase/functions/kullanici-yonet/index.ts`, `docs/security/027d-27-kullanici-rol-bagimlilik-envanteri.md`.

## 1. İstemci kimlik/rol akışı

`index.html` kaynak satırları:
- Giriş `sb.auth.signInWithPassword({email,password})` ile yapılır.
- `verileriYukle()`, `sb.rpc("akcan_rol")` ve `sb.auth.getUser()` çağrılarını paralel yapar.
- `ROL=rl||"yok"` atanır; `yok` ise yetki verilmemiş ekranı gösterilir.
- Kullanıcı adı `AY.kullanicilar.liste` içinde oturum e-postası eşleştirilerek bulunur.
- `docs` tablosu sayfalar halinde okunur; `ayarlar/kullanicilar` bu genel veri akışının parçasıdır.
- Realtime `docs` kanalında kullanıcı listesi değişince `akcan_rol()` yeniden çağrılır; rol değişikliği algılanırsa arayüz güncellenir veya yetkisiz oturum yenilenir.

**Geçiş etkisi:** UID modeli geldiğinde istemcinin kullanıcı profili e-posta aramasıyla bulunmamalıdır. Auth oturum UID'si ile `app_users.auth_uid` eşleşmelidir. E-posta sadece görünüm/iletişim snapshot'ı olabilir.

## 2. Kullanıcı yönetimi ekranı

Kaynakta `kullaniciHTML()`:
- Liste `AY.kullanicilar.liste` üzerinden render edilir.
- Rol select hedefi `data-kulrol` içinde e-posta taşır.
- Çıkarma butonu `data-v` içinde e-posta taşır.
- Yeni kullanıcı formu ad, e-posta, rol ve geçici şifre alır.
- Geçici şifre input'u `type=password` değil, düz metin input olarak tanımlanmıştır (autocomplete new-password).
- Boş liste açıklaması “şu an giriş yapan herkes yönetici sayılıyor” der; bu metin 009 migration'daki fail-closed davranışla çelişir.

**Düzeltme gereği:** Yeni davet akışında geçici parola toplama/kullanıcıya iletme kaldırılmalı; e-posta daveti + oturumda tek kullanımlık token kabulü kullanılmalı. Boş liste metni fail-closed davranışı ve güvenli yönetici kurtarma prosedürünü açıklamalı; “herkes yönetici” ifadesi kaldırılmalı.

## 3. İstemci -> Edge API çağrıları

Mevcut `kulIslem(govde)` yalnızca `sb.functions.invoke("kullanici-yonet",{body:govde})` çağırır; başarılı yanıtta `data.liste` alıp `AY.kullanicilar` olarak cache'ler.

Mevcut payload'lar:
- Ekle: `{islem:"ekle", eposta, ad, rol, sifre}`
- Rol: `{islem:"rol", eposta, rol}`
- Çıkar: `{islem:"cikar", eposta}`

Yeni sözleşmeye geçişte:
- `operation` allowlist'i kullanılmalı.
- Rol değiştir/devre dışı bırak için `target_uid` + `expected_version` gerekir.
- Actor UID hiçbir payload'a konmamalı; JWT sub'dan belirlenmeli.
- Davet için e-posta ve rol gönderilir; geçici parola gönderilmez.
- Yanıt `data.liste` döndürmek yerine işlem sonucu, maskelenmiş UID, status/role/version döndürür.
- UI state, DB'nin tüm kullanıcı kayıtlarının kopyası gibi değil, yalnızca gerekli alanların görünüm modeli gibi tutulur.

## 4. Yetki bağımlılıkları

| İstemci/DB bileşeni | Bugünkü bağ | UID geçişi |
|---|---|---|
| İlk giriş | `akcan_rol()` + `auth.getUser()` | UID ile app_users active rolü |
| Kullanıcı adı | JSONB listede e-posta eşleşmesi | UID ile profil kaydı |
| Kullanıcı listesi | `AY.kullanicilar.liste` | Yöneticiye özel, minimum alanlı liste API/RPC |
| Rol değiştirme | E-posta payload | target UID + CAS version |
| Kullanıcı çıkarma | E-posta payload ve Auth taraması | UID ile staged disable/removal |
| Realtime rol yenileme | JSONB kullanıcı kaydı değişince rol RPC | app_users rol/status değişikliği için güvenli invalidation/yeniden okuma |
| CSS görünürlük | `ROL`, `izin()`, `YON()` | UI yalnızca kolaylık; DB RLS/RPC yetkisi asıl sınır |
| Edge Function | `kullanici-yonet` e-posta tabanlı | Yeni sözleşme ve UID hedefi |

## 5. Kritik uyumluluk ve veri geçiş riskleri

1. **JSONB tek kaynak değilmiş gibi bırakılmamalı.** `docs/ayarlar/kullanicilar` şu an kullanıcı listesi, isim ve rol görünümünün kaynağı. Yeni model devreye girdiğinde iki ayrı yazılabilir rol kaynağı oluşmamalı.
2. **RLS/policy bağımlılıkları:** `akcan_rol()` çok sayıda policy/trigger/fonksiyon tarafından çağrılır. İmza aynı kalsa bile dönüş davranışı ve UID kaynağı değişirse tüm bağımlılıklar birlikte test edilmelidir.
3. **Realtime:** Eski istemci JSONB değişikliğini dinler. Yeni model için rol/status değişiminde oturumun erişimini hızlıca yenileyecek bir mekanizma gerekir. Realtime mesajı tek başına yetki kanıtı değildir.
4. **Eski istemci uyumluluğu:** Eski payload'ı kabul eden Edge Function, yeni UID modelinin yanından e-posta ile işlem yapmaya devam ederse güvenli geçişi baypas eder. Geçiş penceresi açıkça sınırlandırılmalı; eski operasyonlar kapatılmalı veya reddedilmelidir.
5. **Cache:** `AY.kullanicilar` ve `KULLANICI` state'i eski e-posta/JSONB yapısına bağlıdır. Yeni UID profil state'i yüklenmeden kullanıcı yönetimi UI'sı render edilmemeli.
6. **Hata durumları:** `kulIslem` hata metnini doğrudan toast'a taşır. Yeni API yalnızca sabit güvenli hata kodları döndürmeli; sağlayıcı iç mesajları UI'ya aktarılmamalıdır.
7. **Parola hijyeni:** Eski form geçici şifreyi state'e alıyor ve input'u metin türünde. Yeni davet akışında parola alanı kaldırılmalı; varsa istemci log/cache temizliği ayrıca doğrulanmalıdır.
8. **Boş liste açıklaması:** Kaynak UI metni fail-open izlenimi veriyor. Bu metin yalnızca UI düzeltmesiyle değil, gerçek yönetici kurtarma süreciyle birlikte ele alınmalıdır.

## 6. Önerilen istemci geçiş adımları

1. UID tabanlı `getCurrentAppUser()` yardımcı fonksiyonunu ekle; UID yoksa fail closed.
2. Profil/rol sorgusunu UID ile yap; e-posta fallback'i ekleme.
3. Kullanıcı ekranını yeni minimum alanlı yönetici liste sözleşmesine bağla.
4. Geçici şifre alanı yerine davet e-postası akışını koy.
5. Rol değiştir ve devre dışı bırak işlemlerine UID + expected_version bağla.
6. Eski JSONB cache yazımını kaldır; tek yazılabilir kaynak seç.
7. Realtime olayında güvenli profil/rol yeniden sorgulaması yap; istemci olayıyla rol yükseltme yapma.
8. Eski Edge payload'larının reddedildiğini test et.
9. İki mevcut yönetici ile UI kabul testlerini ve tüm ERP regresyonlarını çalıştır.

## 7. Test kontrol listesi

- [ ] UID'siz oturum uygulama rolü alamaz.
- [ ] E-posta değişikliği aynı UID profilini korur.
- [ ] Aynı e-posta farklı UID'ye rol kazandırmaz.
- [ ] Kullanıcı ekranı yalnızca aktif yöneticide görünür; backend de aynı şekilde reddeder.
- [ ] Eski e-posta tabanlı payload'lar reddedilir.
- [ ] Yeni davet akışı geçici parola toplamaz.
- [ ] Rol değişiminde stale version 409 üretir.
- [ ] Realtime rol iptali sonrası eski UI yetki varmış gibi işlem yapamaz; DB işlemleri zaten reddedilir.
- [ ] İki mevcut yönetici ayrı ayrı yönetici erişimini sürdürür.
- [ ] Satış, tahsilat, iş emri, stok, kasa ve BizimHesap akışları çalışır.

## 8. Sonraki aşama

**027d-35 — İzole test matrisi ve prova planı:** yeni UID modeli, davet token'ı, son yönetici koruması, CAS, Auth Admin API hata/yeniden deneme ve günlük ERP regresyonu için test vakaları ve beklenen sonuçlar.

## 9. Sınırlar

Bu belge statik kaynak incelemesidir. Kod, SQL, migration, Supabase, Auth, Edge Function, deploy veya main dalı değiştirilmedi. Canlı değişiklikler için ayrıca açık onay gerekir.
