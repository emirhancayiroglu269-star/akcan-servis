# 027d-27 — Kullanıcı yönetimi ve rol bağımlılıkları kaynak envanteri

**Tarih:** 9 Aralık 2026  
**Kaynak dalı/commit:** `docs/akcan-guvenlik-durum-027d` / `4abd64c6f963e8d5d84705c24b79cc50fbc9c1f4`  
**Durum:** GitHub kaynaklarında statik envanter. Canlı Supabase kataloğu veya runtime doğrulaması değildir.

## 1. İncelenen kaynak kapsamı

Dalın Git tree envanterinde `index.html`, Supabase Edge Function kaynakları, migration 001–015, geri dönüş dosyaları ve kontrol SQL'i bulundu. Bu aşamada doğrudan okunan temel dosyalar:
- `index.html`
- `supabase/migrations/003_roller.sql`
- `supabase/migrations/004_maliyet_koruma.sql`
- `supabase/migrations/006_fonksiyon_yetkileri.sql`
- `supabase/migrations/009_guvenlik_yonetici.sql`
- `supabase/migrations/011_bh_yetki.sql`
- `supabase/migrations/012_tahsilat_yetki.sql`
- `supabase/migrations/013_belge_kimlik_koruma.sql`
- `supabase/migrations/014_bh_belirsiz.sql`
- `supabase/migrations/015_bh_ekleme_koruma.sql`
- `supabase/functions/kullanici-yonet/index.ts`
- `supabase/functions/parca-tani/index.ts`
- `supabase/functions/yedek/index.ts`
- Diğer Edge Function kaynaklarının rol kontrolü ve servis erişimi açısından başlık/çağrı taraması.

Not: Bu çalışma canlı veritabanında mevcut policy/fonksiyonların gerçekten kurulu olduğunu kanıtlamaz. Migration dosyalarının repoda bulunması, canlıya uygulanmış oldukları anlamına gelmez.

## 2. Rol kontrolü ve kullanıcı listesi bağımlılık haritası

| Kaynak | Rol/kullanıcı bağımlılığı | Kaynakta görülen davranış |
|---|---|---|
| `003_roller.sql` | `akcan_rol()` | Eski davranış: kullanıcı listesi boşsa yönetici; doluysa JWT e-postasına göre rol |
| `009_guvenlik_yonetici.sql` | `akcan_rol()`, `docs(ayarlar/kullanicilar)` | Boş liste fallback'ini kaldırır; listede eşleşme yoksa `yok`; e-posta tabanlı |
| `004_maliyet_koruma.sql` | `akcan_rol()` | Maliyet kayıtlarını yalnızca yöneticiye açan RLS; stok alış maliyetini ayrı koleksiyona taşır |
| `006_fonksiyon_yetkileri.sql` | `akcan_rol()` | `akcan_simdi_esitle()` çağrısında rolü kontrol eder |
| `011_bh_yetki.sql` | `akcan_rol()` | Belge iptali ve yeniden gönderim isteği için yönetici rolü |
| `012_tahsilat_yetki.sql` | `akcan_rol()` | Tahsilat/ödeme silme, iptal ve düzeltme için yönetici; geçmişe e-posta/rol yazar |
| `014_bh_belirsiz.sql` | `akcan_rol()` | Belirsiz BizimHesap işlemi kararını yöneticiyle sınırlar; geçmişe e-posta/rol yazar |
| `index.html` | `akcan_rol()`, `AY.kullanicilar` | İlk girişte rol RPC; kullanıcı adı e-posta ile listeden bulunur; realtime kullanıcı listesi değişince rol yeniden okunur |
| `kullanici-yonet/index.ts` | `akcan_rol()`, `docs(ayarlar/kullanicilar)` | Yönetici kontrolü; e-posta ile ekle/rol değiştir/çıkar; mevcut listede Auth UID yok |
| `parca-tani/index.ts` | `akcan_rol()` | Giriş yapmış ve rolü `yok` olmayan kullanıcıya parça tanıma izni |
| `yedek/index.ts` | `akcan_rol()` | Sistem içi istek değilse yalnızca yönetici |
| `bh-push/index.ts` | `akcan_rol()` doğrudan taramada görünmedi | BizimHesap sunucu akışı; kilit/yama RPC'lerini service_role ile çağırıyor |
| `bh-pull/index.ts` | `akcan_bh_yama` | BizimHesap sunucu akışı; servis RPC çağrısı |
| `teklif/index.ts` | `akcan_rol()` yok | Teklif token'ı ile dış erişim; service_role istemcisiyle teklif onayı yazıyor |
| `randevu/index.ts` | `akcan_rol()` yok | Dış randevu talep endpoint'i; service_role istemcisiyle kayıt yazıyor |

## 3. Frontend kullanıcı yönetimi çağrı zinciri

### Oturum açma ve rol yükleme

1. `index.html` e-posta/şifre ile `signInWithPassword` çağırır.
2. `verileriYukle()` paralel olarak `sb.rpc("akcan_rol")` ve `sb.auth.getUser()` çağırır.
3. Rol `yok` ise program kullanıcıya yetki verilmediğini gösterir.
4. Yetkili kullanıcı için `docs` tablosunun tamamı sayfalı olarak okunur; `ayarlar/kullanicilar` kaydı da bu genel okuma içindedir.
5. Kullanıcı adı, `AY.kullanicilar.liste` içinde oturum e-postası eşleştirilerek bulunur.
6. Realtime `docs` kanalında `ayarlar/kullanicilar` değişikliği gelince `akcan_rol()` tekrar çağrılır; rol değişirse arayüz güncellenir veya yetkisizse sayfa yenilenir.

### Kullanıcı listesi ve işlemler

- Kullanıcı ekranı `AY.kullanicilar.liste` verisini render eder.
- Kullanıcı satırındaki rol select'i hedefi e-posta ile tanımlar: `data-kulrol`.
- Yeni kullanıcı formu e-posta, ad, rol ve geçici şifre alır.
- `kulIslem()` yalnızca `sb.functions.invoke("kullanici-yonet", { body })` çağırır.
- Yeni kullanıcı: `{islem:"ekle", eposta, ad, rol, sifre}`.
- Rol değişikliği: `{islem:"rol", eposta, rol}`.
- Kullanıcı çıkarma: `{islem:"cikar", eposta}`.
- Başarılı yanıttaki `data.liste` frontend'de `AY.kullanicilar` olarak tutulur.

### UI ile DB arasında tespit edilen uyumsuzluk

`index.html` kullanıcı ekranındaki boş liste açıklaması hâlâ "şu an giriş yapan herkes yönetici sayılıyor" ve "ilk kullanıcıyı eklediğinizde siz otomatik yönetici olursunuz" diyor. Ancak 009 migration dosyasındaki yeni `akcan_rol()` boş/eksik listede `yok` döndürüyor ve sahip kaydını migration içinde seed ediyor.

Bu, kaynak düzeyinde eski UI metninin yeni güvenlik davranışıyla çeliştiğini gösterir. UI metni tek başına yetki açığı değildir; ancak operatöre yanlış kurulum talimatı verir ve güvenli kurtarma akışı gibi algılanabilir. Metin, kullanıcı yönetimi akışı güvenli biçimde yenilenirken düzeltilmelidir.

## 4. RLS ve veritabanı bağımlılıkları

### `003_roller.sql`

- `akcan_rol()` SECURITY DEFINER, `search_path=public`.
- `PUBLIC` ve `anon` EXECUTE revoke; `authenticated` EXECUTE grant.
- `docs` SELECT: `akcan_rol() <> 'yok'`.
- `docs` INSERT/UPDATE: kullanıcı yetkili olmalı; `ayarlar` yazımı yöneticiye sınırlı.
- `docs` DELETE: yöneticiye sınırlı.

### `004_maliyet_koruma.sql`

- `maliyet` kayıtları SELECT/INSERT/UPDATE policy'lerinde yöneticiye ayrılmış.
- `akcan_maliyet_yetkili()` service_role/postgres gibi iç rolleri özel ele alır, normal kullanıcı için `akcan_rol() = 'yonetici'` ister.
- `akcan_maliyet_ayir` trigger'ı stok alış fiyatını `maliyet` koleksiyonuna taşır ve satış kalemlerinden alış alanını kaldırır.
- `006` maliyet trigger/helper EXECUTE izinlerini kullanıcı rollerinden kaldırır.

### Rol değişikliğinin etkilediği kayıtlar

- `ayarlar/kullanicilar` yalnızca kullanıcı ekranı verisi değildir; RLS, maliyet koruması, belge iptal/tahsilat kuralları, belirsiz BizimHesap kararları ve Edge Function erişim kararları bu rol fonksiyonuna bağlıdır.
- Bu nedenle `akcan_rol()` imzası, dönüş değerleri veya veri modeli değişirse bağımlı tüm policy/trigger/fonksiyonlar aynı geçişte test edilmelidir.
- UID modeline geçişte sadece Edge Function'ı değiştirmek yeterli değildir; RLS ve trigger'ların çağırdığı `akcan_rol()` de aynı kimlik kaynağına geçmelidir.

## 5. Ek güvenlik ve operasyon notları

1. **Tüm docs okuma:** Frontend yetkili kullanıcı girişinde `docs` tablosunu koleksiyon bazlı değil, tek sayfalı döngüyle geniş kapsamlı okuyor. Kullanıcı listesi ve maliyet koleksiyonu için RLS ayrımı kritik. Mevcut canlı policy doğrulanmadan veri görünürlüğü hakkında canlı hüküm verilmez.
2. **Kullanıcı listesi realtime:** Kullanıcı listesi güncellenince frontend rolü yeniden sorguluyor; fakat bu davranış client-side oturum/arayüz güncellemesidir. DB policy'lerinin yerine geçmez.
3. **Kullanıcı yönetimi endpoint'i:** Yönetici rol kontrolü `akcan_rol()` ile yapılıyor; liste `getDoc/putDoc` üzerinden service_role istemcisiyle okunup yazılıyor. DB atomik RPC'si veya version/CAS kontrolü mevcut kaynakta görünmüyor.
4. **Parça tanıma:** `parca-tani` kendi anon-key client'ıyla gelen Authorization başlığı üzerinden rol RPC'si çağırıyor; rol `yok` veya RPC hatasında reddediyor.
5. **Yedek:** `yedek` endpoint'i kendi Authorization başlığı üzerinden `akcan_rol()` kontrolü yapıyor; ayrıca sistem içi çağrı yolu bulunuyor. Bu sistem içi yolun secret/çağrı zinciri 027d-6 notlarında ayrı risk olarak ele alınmıştı; burada yeni bir doğrulama yapılmadı.
6. **Dış teklif onayı:** `teklif` endpoint'i oturum/rol istemiyor; tahmin edilmesi güç teklif token'ı ile onay/red kaydı yapıyor. Bu kullanıcı rol yönetimi bağımlılığı değil, ayrı bir dış erişim yüzeyidir. Service_role kullandığı için DB RLS bu endpoint'in yetki kontrolü yerine geçmez.
7. **Dış randevu:** `randevu` endpoint'i oturum/rol istemeyen müşteri başvuru akışıdır. Kullanıcı rol değişikliğiyle karıştırılmamalı; rate limit ve atomiklik ayrı incelenmelidir.

## 6. Kaynak taramasında görülen önemli fonksiyon çağrıları

- Frontend: `sb.rpc("akcan_rol")` — oturum açılışı ve kullanıcı listesi realtime değişiminde.
- Frontend: `sb.functions.invoke("kullanici-yonet")` — kullanıcı ekleme/rol değiştirme/çıkarma için tek çağrı noktası.
- Frontend: `sb.rpc("akcan_simdi_esitle")` — eşitleme; SQL fonksiyonu `akcan_rol()` ile rol kontrolü yapar.
- Edge: `parca-tani` → `akcan_rol()`.
- Edge: `yedek` → `akcan_rol()`.
- SQL trigger/helper: `akcan_maliyet_yetkili`, `akcan_bh_yetki_koru`, `akcan_tahsilat_koru`, `akcan_bh_belirsiz_koru` → `akcan_rol()`.

Bu envanter, tüm dinamik SQL veya canlı Postgres bağımlılıklarının tam katalog dökümü değildir. Canlı `pg_depend`, pg_proc, pg_policy ve ACL envanteri ayrıca alınmalıdır.

## 7. Uygulama öncesi engeller

- Mevcut iki yöneticinin Auth UID'si kaynak koddan belirlenemez; Auth envanterinden doğrulanmalıdır.
- `akcan_rol()` çağıran tüm canlı nesneler ve RLS policy'leri GitHub kaynak taramasıyla kesinleşmez.
- `docs` tablo RLS/grant/unique constraint ve trigger sırası canlı katalogdan doğrulanmadı.
- `kullanici-yonet` endpoint'inin canlı deploy sürümü doğrulanmadı.
- UI'daki eski ilk-yönetici açıklaması yeni akışla uyumsuz.
- 025/026 tasarımına geçişte mevcut kullanıcı listesi ve Auth UID'leri arasında onaylı eşleştirme kanıtı gerekir.

## 8. Bu aşamada yapılmayanlar

- Kod, SQL veya UI değiştirilmedi.
- Test çalıştırılmadı.
- Supabase'e bağlanılmadı; canlı Auth kullanıcıları/UID'leri okunmadı.
- Edge Function deploy edilmedi.
- `main` dalına merge yapılmadı.

**Sonuç: SOURCE INVENTORY COMPLETE / LIVE DEPENDENCY AUDIT PENDING.**

Bir sonraki aşama: **027d-28 — güvenli UID geçişi için salt-okunur canlı katalog ve kullanıcı envanteri kontrol listesi.** Bu aşamada bağlantı veya veri okuma işlemi de ayrıca onay gerektirir; mevcut sınırlar korunur.
