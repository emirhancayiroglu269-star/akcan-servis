# Canlıya geçiş planı — entegrasyon/tek-hat

Durum: **hazırlandı, canlıya UYGULANMADI.** Her adım ayrı onaya bağlıdır.

## 0. Bu daldaki değişiklikler

| Öğe | Açıklama |
|---|---|
| Dal birleştirme | `feature/role-security-postgres-ci` (UID rol, maliyet ayrımı) + `docs/akcan-guvenlik-durum-027d` (009–015 BizimHesap/tahsilat korumaları) tek hatta |
| Numara çakışması | `009_uid_role_authorization` → `016`, `010_stok_tuketim_yonetici_only` → `017` |
| 016 veri düzeltmesi | Stok kartındaki güncel alış fiyatı, eski maliyet kaydının üstüne yazılır (canlıda 6 kartta maliyet kaydı eski, 2'sinde 0; 16 kartta hiç yok). Düzeltme olmadan 016 bu 6 güncel fiyatı kaybettiriyordu (zincir provasında kanıtlandı). |
| 018_canli_uyum | Canlıda kayıt dışı duran `docs_stok_maliyet_koru` tetikleyicisini kaldırır |
| Baseline | `supabase/baseline/2026-12-15_canli_sema.sql`: canlının bugünkü gerçek hali |
| Zincir provası | `tests/canli-oncesi/zincir.sh`: baseline → 009…018 → rol/maliyet/RPC kontrolleri → tekrar çalıştırma → 018 geri dönüş |
| Yedek | `.github/workflows/yedek.yml` + `scripts/yedek/*`: şifreli harici yedek ve her seferinde PostgreSQL 17'ye geri yükleme provası |

## 1. Ön koşullar (canlıya dokunmadan)

1. GitHub secret'ları: `AKCAN_YEDEK_DB_URL`, `AKCAN_YEDEK_SIFRE` (yedek.yml başındaki açıklama).
2. Salt okunur yedek rolü (`supabase/yonetim/yedek_okuyucu_rolu.sql`): **ayrı onay**.
3. `Yedek` iş akışı elle çalıştırılır; iki iş de yeşil olmalı (yedek + geri yükleme provası).
4. Yedek dosyası ayrıca bilgisayara ve ikinci bir bulut klasörüne indirilir.
5. Staging Supabase projesi (ayrı onay): yedek geri yüklenir, 009–018 uygulanır, uygulama staging'e bağlanıp elle denenir.

## 2. Uygulama sırası (canlı, bakım penceresinde)

Arka plan işleri migration sırasında çakışmasın diye bh-push/pull/hareket cron'ları 2–3 dakika durdurulur (yalnız `active=false`; silinmez).

1. Taze yedek (`Yedek` iş akışı) → yeşil.
2. `supabase/kontrol/dogrulama.sql` çalıştırılır, çıktı saklanır (ÖNCE).
3. 009 → 015 sırayla (her biri sonrası dogrulama.sql parmak izi karşılaştırması).
4. 016 (tek transaction; kullanıcı listesindeki her e-posta tek doğrulanmış Auth hesabına eşleşmezse kendiliğinden durur).
5. 017, 018.
6. Migration geçmişi kaydı: `supabase_migrations.schema_migrations`'a 009–018 eklenir.
7. Edge Function'lar: `bh-push`, `bh-pull`, `kullanici-yonet` yeni sürüm.
8. Site: dal `main`'e birleştirilir (GitHub Pages yayınlar). **Uyarı:** `main`'e birleştirme, `guncelleme.yml` ile değişen fonksiyonları kendiliğinden dağıtır; bu yüzden birleştirme 3–6'dan SONRA yapılır.
9. Cron'lar yeniden açılır; giriş, stok, satış ekranı, BizimHesap eşitlemesi kontrol edilir; dogrulama.sql (SONRA) karşılaştırılır.

## 3. Geri dönüş

* 016 hata verirse transaction kendiliğinden geri alınır; veri değişmez.
* 009–015: `supabase/geri_donus/0xx_geri.sql`, ters sırayla (015 → 009).
* 018: `supabase/geri_donus/018_geri.sql`.
* 016 sonrası tam geri dönüş: **veri kaybı riski** taşıdığı için kör geri alınmaz; adım 1'deki yedekten staging'e geri yüklenip karar verilir.
* Site: GitHub'da önceki commit'e geri dönülür (Pages yeniden yayınlar).

## 4. Bilinen açık konular

* `bh_push_tetikle` Vault'tan URL okuyor; canlıda Vault boş → anlık gönderim hiç tetiklenmiyor, gönderim 5 dakikalık cron ile oluyor. Anlık gönderimin açılması ayrı karar (mükerrer belge korumaları 010/014/015 ile birlikte).
* Sızdırılmış parola koruması ve yönetici MFA Supabase panelinden açılır (SQL ile yapılamaz).
* `pg_net` public şemada: Supabase'in desteklediği yol eklentiyi kaldırıp `extensions` şemasına yeniden kurmak; cron ve tetikleyiciler buna bağlı olduğu için staging'de denenmeden yapılmaz.
* `bh-test` fonksiyonu canlıda aktif ve depoda yalnız 2 satır; kaldırılması ayrı onay.
* Depo herkese açık: yedekler bu yüzden yalnız şifreli yüklenir.

## 5. Doğrulama kayıtları

### 15.12.2026 01:30–01:45 (salt okunur, canlıya yazılmadı)

| Kontrol | Sonuç | Kanıt |
|---|---|---|
| Birim/arayüz/pglite testleri | 38/38 geçti | `npm test` |
| Zincir provası (PostgreSQL 17.6, yerel) | BAŞARILI: baseline → 009…018, usta/kasiyer maliyet kapalı, tüketim RPC reddi, 018 geri dönüş + yeniden uygulama | `tests/canli-oncesi/zincir.sh` |
| 016 güvenlik durdurması | Kullanıcı listesindeki e-posta doğrulanmış Auth hesabına eşleşmeyince 016 hiçbir şey değiştirmeden durdu (beklenen) | elle prova |
| Canlı şema = baseline | Fonksiyon gövdeleri (md5), SECURITY DEFINER, EXECUTE yetkileri, tetikleyiciler, RLS politikaları, sütunlar ve tablo yetkileri **birebir aynı** | `supabase/kontrol/canli_baseline_parmakizi.sql` (canlı + yerel diff) |
| Yedek al → şifrele → geri yükle → karşılaştır | BAŞARILI (8 manifest satırı birebir); `akcan_gizli` içeriği yedekte yok; bozulmuş dosya reddedildi | `scripts/yedek/al.sh` + `dogrula.sh`, yerel PostgreSQL 16 (bu ortamda pg_dump 17 kurulamadı; PG17 provası CI'da `yedek.yml` içinde) |
| Canlı `bh-test` | Kod yalnız 410 "kapalı" döndürüyor; güvenlik riski değil, kaldırılması canlı değişikliği → onay paketinde | `get_edge_function` |
| Canlı `kullanici-yonet` | v1, e-posta tabanlı eski sürüm (16. migration sonrası yeni sürümle değişecek) | `get_edge_function` |

### Bekleyen onaylar / engeller
1. `yedek.yml`'nin `main`'e alınması (dal: `yedek/harici-sifreli-yedek`; yalnız yedek dosyaları, uygulama/fonksiyon değişmez).
2. Canlıda salt okunur yedek rolü (`supabase/yonetim/yedek_okuyucu_rolu.sql`, parolayı kullanıcı belirler).
3. GitHub secret'ları `AKCAN_YEDEK_DB_URL`, `AKCAN_YEDEK_SIFRE` (kullanıcı girer).
4. Ücretsiz staging Supabase projesi `akcan-servis-staging` (eu-central-1).

### 15.12.2026 01:35–02:10 canlı salt okunur güvenlik testleri (`BEGIN TRANSACTION READ ONLY`; hiçbir kayıt yazılmadı)

| Test | Sonuç |
|---|---|
| anon → docs okuma | Reddedildi (izin yok) ✔ |
| anon → `akcan_rol()` RPC | Reddedildi ✔ |
| Listede olmayan giriş yapmış kullanıcı | Rol `yok`, 0 kayıt görüyor, `stok_son`'a erişemiyor, `akcan_stok_tuketim` "Yetkisiz" ✔ |
| Yönetici hesabı | 13.970 kaydın tamamı, 5.281 maliyet, tüketim raporu çalışıyor ✔ |
| **Kasiyer hesabı (gerçek, 15.12 00:41'de rolü uygulamadan kasiyer yapıldı)** | **AÇIK: 176 stok kartında alış fiyatı, 90 tedarikçi, 714 gider, 200 carinin bakiyesi (`ayarlar/bhhareket`), kasa kapanışı görünüyor.** Maliyet koleksiyonu ve kullanıcı listesi kapalı. |
| `akcan_stok_tuketim`, `akcan_stok_izleme_baslangic`, `akcan_simdi_esitle` | İçlerinde rol kontrolü var (önceki denetimde "ustaya açık" denmişti; düzeltme: tüketim raporu yalnız yöneticiye çalışıyor). Kalan risk: SECURITY DEFINER'lar `public`'te ve `authenticated` EXECUTE yetkili → 016 bunları `private`'a taşıyor. |

Rol değişikliğinin kaynağı (loglar): 21:40:59 UTC yönetici hesabıyla giriş (Mac/Safari, GitHub Pages sitesi) → 21:41:13 ve 21:41:15 `kullanici-yonet` çağrıları → `ayarlar/kullanicilar` 21:41:15'te güncellendi. Uygulamanın kendi kullanıcı yönetimi ekranından yapılmış meşru bir işlem.

### 016 ön koşulu ve veri etkisi (canlı, salt okunur ölçüm)
* Kullanıcı listesi: 2 kayıt, ikisi de tek bir doğrulanmış Auth hesabına eşleşiyor → 016 durmaz. Roller: yönetici + kasiyer.
* Stok kartlarında alış fiyatı: 176 (hepsi sayısal). Maliyet kaydıyla aynı: 154; farklı: 6 (2'sinde maliyet 0); maliyet kaydı yok: 16.
* 016'nın veri değişikliği: 176 kartın `alis` alanı `maliyet` koleksiyonuna taşınır (154 aynı değer, 6 güncellenir, 16 yeni kayıt), stok kartlarından `alis` silinir. Stok adedi, satış fiyatı ve diğer alanlar değişmez. Fiş maliyet snapshot'ları (5) değişmez.

### 019_rol_gizlilik_ek (yeni)
016'nın izin listesinde iki açık kalıyordu: `ayarlar/bhhareket` (cari bakiyeler) usta/kasiyere, `kasakapanis` kasiyere açıktı. 019 bunları yalnız yöneticiye açar; arayüzde kasiyer menüsünden "Kasa" kaldırıldı. Veri değiştirmez. Zincir provasında doğrulandı; geri dönüş betiği `supabase/geri_donus/019_geri.sql`.

### Açık kalan (ayrı tasarım gerekir)
* `musteriler.devir` (34 caride açılış bakiyesi) usta/kasiyere görünür. Kapatmak için alanın korumalı koleksiyona taşınması + bh-pull ve arayüz değişikliği gerekir.

### 15.12.2026 01:40–02:00 son güvenlik kontrolü

**020_cari_devir_gizlilik (yeni).** Müşteri açılış bakiyesi (`devir`) yalnız yöneticiye açık `carigizli` koleksiyonuna taşınır.
Müşteri kaydına devir yazılırsa tetikleyici ayırır: yönetici/bh-pull yazdıysa kaydedilir, usta/kasiyer yazdıysa yok sayılır. Müşteri silinince carigizli kaydı da silinir.
Arayüz (`devirUygula`) ve bh-pull, alış fiyatındaki desenle değeri geri birleştirir (bh-pull her 5 dakikada boşuna 202 müşteri yazmasın diye).
Zincir provası: 202 müşterinin devri (sıfır, eksi ve alanı olmayan dahil) önce/sonra birebir; kasiyerin yazdığı 999999 yok sayıldı, gerçek değer korundu; usta/kasiyer carigizli okuyamıyor/yazamıyor; yönetici okuyor/güncelliyor; geri dönüş devirleri müşteri kayıtlarına geri yazıyor.
Canlı ölçüm: 202 müşteride devir alanı var (hepsi sayısal), 34'ü sıfırdan farklı.

**016 maliyet taşıma: kart kart doğrulama yöntemi** (`supabase/kontrol/016_maliyet_dogrulama.sql`).
016'nın kendi kuralıyla (maliyet := mevcut maliyet kaydı || {alis: stok kartındaki alış}) beklenen maliyet koleksiyonu hesaplanır ve parmak izi alınır; 016 sonrası gerçek koleksiyonun izi aynı olmalıdır. Tek kartta 0,01 TL fark izi bozar (yerel negatif testte kanıtlandı).
Canlı ÖNCE ölçümü (15.12.2026 01:40, salt okunur): beklenen 5.297 kayıt, iz `0fa648e459f60e6a6c0582e2ee001c4a`. **bh-pull alış fiyatı güncellerse bu iz değişir: ölçüm bakım penceresinde cron durdurulduktan sonra TEKRARLANIR.**
Değeri değişecek / yeni oluşacak 22 kart sohbet raporunda kod ve adıyla listelendi (gerçek fiyatlar herkese açık depoya yazılmaz).

**019 canlı veri üzerinde doğrulandı** (politika ifadesi rol adıyla canlı verinin üzerinde değerlendirildi): 016 sonrası usta/kasiyer cari bakiye belgesini, kasiyer kasa kapanışını görüyordu; 019 sonrası ikisi de 0. Kasiyer satışları (5) ve kasa adlarını görmeye devam ediyor. Devirli 34 müşteri 019'da hâlâ görünür → 020 ile kapanır.

**PostgreSQL 17 geri yükleme.** `al.sh` ile alınan şifreli yedek, PostgreSQL **17.6** sunucusuna `dogrula.sh` ile geri yüklendi: 13 manifest satırı (5.292 stok, 5.281 maliyet, 2.263 hareket, 10.488 stok_son…) birebir; yanlış parola reddedildi; gizli değer yedekte yok.
Sınır: bu ortamda pg_dump/pg_restore 17 kurulamadığı için dump PostgreSQL 16 araçlarıyla alındı. **pg_dump 17 → pg_restore 17 → postgres:17 yolunun kesin kanıtı, `yedek.yml`'nin canlıdan aldığı ilk gerçek yedektir; o yeşil olmadan canlı değişiklik yapılmaz.**

### 15.12.2026 09:21 — Rol kararı (kullanıcı onayı)
016 için rol listesi onaylandı ve değiştirilmeyecek: akc***@gmail.com → **yönetici**, emi***@gmail.com → **kasiyer** (UID tablosuna kalıcı kasiyer).
Bu onay YALNIZ rol listesinin doğruluğu içindir; 009–020 uygulaması, cron durdurma, Edge Function dağıtımı ve main birleştirme ayrı ayrı onaya bağlıdır.
Bakım penceresinde her kritik aşamadan önce sonuç bildirilir ve onay beklenir.

Doğrulama (09:22, salt okunur): 2/2 kayıt tek bir doğrulanmış Auth hesabına eşleşiyor (UID önekleri feabf446…, cd49cd84…), yinelenen e-posta 0, liste son güncelleme 14.12 21:41 UTC.
**016'dan hemen önce bu kontrol tekrarlanır; sonuç 2/2 değilse veya roller farklıysa işlem durur ve kullanıcıya sorulur.**

## Canlı uygulama günlüğü — 009–015 (15.12.2026, bakım penceresi)

Onay: kullanıcı, 09:41 (TR). Kapsam yalnız 009–015; 016–020, Edge Function, main merge, site yayını ve cron açma kapsam dışı.
Yöntem: her dosya `apply_migration` ile ayrı migration; başına `set lock_timeout = '5s';` eklendi, gövde `entegrasyon/tek-hat` @ 6c7c142 ile birebir. Her adımdan sonra salt okunur şema izi ölçüldü.

| Saat (UTC) | Adım | Migration kaydı | Şema izi | Nesneler | Sonuç |
|---|---|---|---|---|---|
| 06:41:31 | Ön kontrol | 12 kayıt | 6323e5f772317b6da38696a600fdd9be | 9 fn / 3 tg / 4 pol | ✅ beklenen |
| 06:41:41 | 009_guvenlik_yonetici | 20261215064141 | e04d1f2f52c449ec242e8ab1c57e7953 | 9 / 3 / 4 | ✅ (kullanıcı listesi değişmedi, 2 kayıt) |
| 06:42:14 | 010_bh_kilit | 20261215064214 | 6fd007bb0b377adf69b9eeecd08ddefe | 12 / 4 / 4 | ✅ |
| 06:42:46 | 011_bh_yetki | 20261215064246 | 2a37d54bd2162d67c87f158de3be76a8 | 13 / 5 / 4 | ✅ |
| 06:44:11 | 012_tahsilat_yetki | 20261215064411 | 339c2b4633d0c9139175638bc2b25fd7 | 15 / 6 / 4 | ✅ |
| 06:44:37 | 013_belge_kimlik_koruma | 20261215064437 | 097472a5c2084160e7520a245c3490d0 | 16 / 7 / 4 | ✅ (öncesinde data.id≠id: 0) |
| 06:45:23 | 014_bh_belirsiz | 20261215064523 | ce5e578e685e47fe38a157ff97de661f | 17 / 8 / 4 | ✅ |
| 06:45:53 | 015_bh_ekleme_koruma | 20261215064553 | 99bb6fe0480034f82ab358d9f9684c77 | 18 / 9 / 4 | ✅ |

Son durum (06:46:16 UTC): migration kaydı 19; docs 13969, müşteri 201, stok 5292, maliyet 5281 (önceyle aynı); son yazma 06:30:06 (değişmedi); cron aktif 0; kilit bekleyen 0. Hata, kilit zaman aşımı, beklenmeyen nesne yok.
Geri dönüş (gerekirse, ayrı onayla): geri_donus/015→009 ters sırayla; iz 6323e5f7… olmalı; migration kayıtlarının silinmesi ayrı canlı yazmadır.
Sıradaki: 016 — ayrı onay bekleniyor.

## Canlı uygulama günlüğü — 016 (15.12.2026)

Onay: kullanıcı, 09:47 (TR). Kapsam yalnız 016.
Ön kontrol (06:47:54 UTC, salt okunur): UID/rol 2/2 (akc*** → yonetici feabf446, emi*** → kasiyer cd49cd84; her biri tek Auth UID; yinelenen 0); şema izi 99bb6fe0…; maliyet ÖNCE 5281 / 218343bf6bec33698c910527e44343f3; BEKLENEN 5297 / 0fa648e459f60e6a6c0582e2ee001c4a; 176 kart: 154 aynı, 6 farklı, 16 maliyet kaydı yok (6 kartta alış 0); kalemde alış olan belge 0.
Ek kontrol: bh_push_tetikle stok güncellemesinde yalnız kaynak≠BizimHesap için istek atar; alışlı 176 kartın 176'sı BizimHesap kaynaklı → dış istek yok; net kuyruğu 0.
Uygulama: 06:49:16 UTC, `apply_migration` 016_uid_role_authorization (dosyanın kendi begin/commit'i ile tek işlem; begin sonrası `set local lock_timeout = '5s'`).
Sonuç (06:49:30 UTC): şema izi 30828d017f09cb8c0d59636f22eb7d75 (25 fn / 11 tg / 4 pol) ✅; private.akcan_user_roles 2 kayıt (feabf446 yonetici, cd49cd84 kasiyer) ✅; kullanıcı listesine uid eklendi ✅; maliyet 5297 / 0fa648e459f60e6a6c0582e2ee001c4a = BEKLENEN ✅; stokta kalan alış 0 ✅; kalemde alış 0 ✅; fiş maliyet kaydı 5 (değişmedi); docs 13985 (+16 yeni maliyet), müşteri 201, stok 5292; yazılan: ayarlar 1, maliyet 176, stok 176; net kuyruğu 0; cron aktif 0; kilit 0. Migration kaydı 20.
Bekleyen (ayrı onay): supabase/yonetim/yedek_okuyucu_yetki_yenile.sql (yedek rolünün private şema/yeni tablo okuma yetkisi); 017–020.

## Yedek rolü yetki yenileme (15.12.2026, 016 sonrası)

Onay: kullanıcı, 09:50 (TR). Uygulanan: supabase/yonetim/yedek_okuyucu_yetki_yenile.sql (aynen; execute_sql, migration kaydı yok), 06:51 UTC.
Etki: `grant usage on schema private` + `grant select on all tables in schema private` → private'ta tek tablo var: akcan_user_roles. Sonuç ACL: akcan_user_roles {postgres=arwdDxtm, akcan_yedek_okuyucu=r}; private şema {…, akcan_yedek_okuyucu=U}. Şema izi değişmedi (30828d01…), veri değişmedi.
Test: SET ROLE yapılamadı (postgres'in bu role geçme yetkisi yok; işlem yazmadan geri alındı). Bunun yerine has_*_privilege ile tüm nesneler tarandı (rol süper değil, üyeliği yok → sonuç gerçek erişimle aynı).
- Okunabilen (uygulama verisi): public.docs, bh_ekstre, stok_son, stok_cikis, private.akcan_user_roles, supabase_migrations.schema_migrations, cron.job; fonksiyon: akcan_yedek.auth_kullanicilar.
- Reddedilen: public.akcan_gizli (tüm yetkiler false), auth.users doğrudan, vault.secrets, public/private tablolarına INSERT/UPDATE/DELETE/TRUNCATE, hiçbir şemada CREATE, veritabanında CREATE.
BULGU (önceden var, bugünkü değişiklikten bağımsız; Supabase eklenti varsayılanı, sahibi supabase_admin): PUBLIC'e verilmiş yetkiler nedeniyle rol (ve anon/authenticated) net.http_request_queue/_http_response'a yazabilir ve net.http_post çalıştırabilir; cron.job_run_details'ten silebilir (BYPASSRLS ile tüm satırlar). postgres bu PUBLIC yetkilerini geri alamaz (net için grant option yok). Oturum varsayılanı salt okunur ama rol bunu kapatabilir. Risk yalnızca AKCAN_YEDEK_DB_URL sızarsa doğar; akcan_gizli/vault okunamadığı için Edge Function sırrı ele geçirilemez. Karar kullanıcıda.

## Yedek rolü gerçek bağlantı testi + taze şifreli yedek (15.12.2026, 016 sonrası)

Onay: kullanıcı, 09:53 (TR). yedek/harici-sifreli-yedek dalına commit 4d361e8 (yalnız okuyan/denetleyen eklemeler): scripts/yedek/yetki_testi.sh (yeni; yazma denemeleri `where false` + ROLLBACK, TRUNCATE yalnız has_table_privilege ile), manifest.sql'e `tablo:private.akcan_user_roles`, dogrula.sh'e rol tablosu tanım+veri zorunluluğu, yedek.yml'e yetki testi adımı. Yerel PG17'de denendi; kasıtlı UPDATE yetkisi verilince test BAŞARISIZ verdi (olumsuz kontrol).
Actions run 49483408968 (head 4d361e8, push, 1. deneme) — iki iş de başarılı (06:55:40–06:57:19 UTC).
- Ön kontrol (gerçek AKCAN_YEDEK_DB_URL): kullanici=akcan_yedek_okuyucu, salt_okunur=on, PG 17.12, docs_yazabilir=false, gizli_okuyabilir=false → ON KONTROL TAMAM.
- Yetki testi: okuma docs 13985, private.akcan_user_roles 2, migrations 20, auth_kullanicilar 2; varsayılan oturumda yazma 25006; docs ve rol tablosuna ekle/güncelle/sil, public/private'ta tablo oluşturma, akcan_gizli, auth.users, vault.secrets → 42501; TRUNCATE/REFERENCES/TRIGGER hepsi false → YETKI TESTI TAMAM.
- Yedek: akcan-yedek-2026-12-15_09-56.tar.gz.gpg, şifreli sha256 6ee5b4e6033d1261bfcf76d703b6b7310f614b077160d4613fb36d22c2173055, dump_sha256 f0815282…; AES-256 OK; şifre çözme OK; akcan_gizli yok; auth 5 alan; rol_tablosu=OK (tanım + veri, 2 kayıt); pg_dump 17.12 → PostgreSQL 17.12; GERİ YÜKLEME BAŞARILI: 18 manifest satırı birebir (maliyet 5297, müşteri 201, stok 5292). Artifact 16851559850 (1.399.241 B, son 2027-03-15).
- Log taraması: bağlantı adresi/parola yok.
- Canlı sonrası: veri değişmedi (son yazma 06:49:16), net ve cron.job_run_details ACL'leri DEĞİŞTİRİLMEDİ. Yedek rolünün 2 bağlantısı Supavisor havuzunda boşta (DISCARD ALL, açık işlem yok).
Not: entegrasyon/tek-hat'taki scripts/yedek kopyalarına bu üç değişiklik henüz taşınmadı (main merge öncesi eşitlenmeli).

## Canlı uygulama günlüğü — 017 (15.12.2026)

Onay: kullanıcı, 09:59 (TR). Kapsam yalnız 017.
Ön kontrol (06:59:28 UTC): iz 30828d01… (25/11/4), son migration 016; UID/rol 2/2 (feabf446 yonetici, cd49cd84 kasiyer; her biri tek Auth hesabı; kullanıcı listesiyle uyumlu); maliyet 5297, stokta alış 0; dosya sha256 064dcf40… = CI aab4153; bekleyen kilit 0, docs kilidi 0, aktif/uzun işlem 0; cron aktif 0.
Uygulama: 06:59:43 UTC, `apply_migration` 017_stok_tuketim_yonetici_only, begin/commit içinde, `set local lock_timeout = '5s'`.
Sonuç (06:59:44 UTC): iz 9c0ab265d2070a4ddb02bda7a4fedd9e ✅ (25/11/4); migration 21; private.akcan_stok_tuketim ACL {postgres, authenticated, service_role}; veri değişmedi (docs 13985, son yazma 06:49:16).
Davranış testi (salt okunur işlem, kimliğe bürünerek): yönetici → rapor açıldı (335 satır); kasiyer → 42501 Yetkisiz; rol kaydı olmayan UID → 42501; anon → 42501.
Geri dönüş: 017'nin ayrı betiği yok (tasarım gereği; 016_geri private fonksiyonu kaldırır). Yalnız 017'yi geri almak gerekirse 016'daki private.akcan_stok_tuketim tanımı yeniden uygulanır (ayrı onayla).

## Canlı uygulama günlüğü — 018 (15.12.2026)

Onay: kullanıcı, 10:00 (TR). Kapsam yalnız 018.
Ön kontrol (07:01:06 UTC): iz 9c0ab265… (25/11/4), son migration 017; dosya sha256 f71ce744… = CI aab4153; kilit/aktif işlem 0; maliyet 5297 / 0fa648e4…; eski fonksiyona tek bağımlı nesne kendi tetikleyicisi.
Uygulama: 07:01:29 UTC, `apply_migration` 018_canli_uyum, begin/commit, `set local lock_timeout = '5s'`.
Sonuç (07:01:30 UTC): iz 9e438dd4d8fcba207a82fa3398372b85 ✅ (24/10/4); docs_stok_maliyet_koru tetikleyicisi ve akcan_stok_maliyet_koru() kaldırıldı ✅; kalan 10 tetikleyicinin tanım izleri öncekiyle birebir ✅; maliyet 5297 / 0fa648e4… değişmedi ✅; stokta alış 0; docs 13985, son yazma 06:49:16; migration 22 (009–018).

## Canlı uygulama günlüğü — 019 (15.12.2026)

Onay: kullanıcı, 10:02 (TR). Kapsam yalnız 019.
Ön kontrol (07:02:37 UTC): iz 9e438dd4… (24/10/4), son migration 018; UID/rol 2/2, liste uyumlu; dosya sha256 af40678c… = CI aab4153; kilit/aktif işlem 0; kasakapanis 1 kayıt, iz (veri+updated_at) 52809f05…; bhhareket iz ecec0e89…. Erişim ÖNCE: yönetici ve kasiyer kasakapanis=1, bhhareket=1; yetkisiz 0.
Uygulama: 07:02:55 UTC, `apply_migration` 019_rol_gizlilik_ek, begin/commit, `set local lock_timeout = '5s'`.
Erişim SONRA (kimliğe bürünerek; tüm blok kasıtlı hatayla geri alındı):
- Yönetici: kasakapanis okuma 1, güncelleme 1 satır, ekleme izinli; bhhareket 1; satış 5; müşteri 201.
- Kasiyer: kasakapanis okuma 0, güncelleme 0 satır, ekleme 42501; bhhareket 0; satış 5 ve müşteri 201 (değişmedi).
- Yetkisiz UID: hepsi 0, ekleme 42501.
Sonuç (07:03:23 UTC): iz 88c3b2ee12998d9b5b6337f4e721cf70 ✅ (24/10/4); migration 23; kasakapanis 1 kayıt, iz 52809f05… değişmedi ✅; bhhareket değişmedi; test kaydı kalmadı (0); "yonetici siler" politikası değişmedi; docs 13985, son yazma 06:49:16.

## 020 öncesi devir ölçümü (15.12.2026, salt okunur; 020 UYGULANMADI)

Onay: kullanıcı, 10:04 (TR). Ölçüm 07:04:41 UTC.
- Müşteri 201 (beklenen 202 DEĞİL: 09:19:28'de F853E65C… elle silindi — kullanıcı onaylı birleştirme). Devir alanı 201/201, hepsi sayı; sıfırdan farklı 34; toplam 503.605,63 (pozitif 770.182,39, negatif −266.576,76); devir izi f1eb069bbb64e39a5beca988390a7cf4; müşteri tam iz 65c220925a87a9eb7a9ca1f226ef1f0c; carigizli mevcut 0.
- Beklenen 020 sonrası: carigizli 201 / bfb9b5eeffc9fe2ceb8d35e0014ff56f; 201 müşteri belgesinden devir kaldırılır, devirsiz iz 30e86d2d73f37ccf447e0871e03c01a2; devir kalan 0. bh_push tetiklenecek müşteri 0, vault adresi yok.
- Geri dönüş: 020_geri ifadeleri canlı veride simüle edildi → müşteri izi 65c22092… (önceyle özdeş). Yerel PG17'de 009–019 + 201 yapay müşteri (34 sıfır-dışı) ile 020 → 020_geri: veri birebir döndü; carigizli silinmez (tasarım); updated_at geri dönmez.
- Birleştirme bulgusu: silinen F853E65C… BizimHesap carisi; 3 bhhareket kaydı (13.500 / 13.000 / 500) ve ayarlar/bhhareket bakiye listesi hâlâ ona işaret ediyor (bakiye 0). Kalan 029EB216… de BizimHesap kaynaklı, devir 0, 1 araç bağlı. BizimHesap'ta cari durduğu sürece bh-pull bu müşteriyi yeniden oluşturabilir (202'ye dönüş).

## Canlı uygulama günlüğü — 020 (15.12.2026)

Onay: kullanıcı, 10:06 (TR). Beklenen müşteri sayısı 201 (kullanıcı onaylı mükerrer silme nedeniyle).
Ön kontrol (07:06:30 UTC): iz 88c3b2ee… ✅; devir izi f1eb069b… ✅; müşteri 201 ✅; müşteri tam iz 65c22092…; toplam devir 503.605,63; carigizli 0; kilit/aktif işlem 0; dosya sha256 00126350… = CI aab4153.
Uygulama: 07:06:49 UTC, `apply_migration` 020_cari_devir_gizlilik, begin/commit, `set local lock_timeout = '5s'`; içteki birebir eşleşme denetimi geçti.
Sonuç (07:07:02 UTC): iz 41d7d539df49cc8c7e835973aec91f0a ✅ (26/12/4); migration 24 (009–020 tamam); carigizli 201 / bfb9b5eeffc9fe2ceb8d35e0014ff56f ✅; taşınan devir izi f1eb069b… = kaynak ✅, toplam 503.605,63 = kaynak ✅, sıfır-dışı 34 = kaynak ✅; müşteride devir kalan 0 ✅; müşteri devirsiz iz 30e86d2d… = beklenen ✅; eşleşmeyen 0/0; yazılan carigizli 201 + musteriler 201; docs 14186; net kuyruğu 0; cron 0.
Erişim (kimliğe bürünerek, salt okunur): yönetici carigizli 201 (toplam 503.605,63); kasiyer 0 (müşteri 201 görür, devirsiz); yetkisiz 0; anon 42501.

### TAKİP KONUSU — silinen mükerrer müşteri (açık)
- Silinen kayıt: F853E65C55DB4A43ABD128B0D7BAB09D (mükerrer müşteri kaydı; kişisel bilgiler gizlilik nedeniyle bu belgeden çıkarıldı), 15.12.2026 09:19:28 TR, kullanıcı onaylı birleştirme. Kalan kayıt: 029EB216… (aynı müşteri; aracı bu kayda bağlı, devir 0).
- Silinen kimlik BizimHesap carisi. Hâlâ ona işaret edenler: bhhareket 441BCCC01233… (13.500), 8E5302CF9FF6… (13.000), 13998FACCF21… (500) ve ayarlar/bhhareket bakiye listesi (bakiye 0).
- Risk: BizimHesap'ta cari durdukça bh-pull bu müşteriyi yeniden oluşturabilir (201 → 202). Karar ve BizimHesap'ta birleştirme kullanıcıda; programda değişiklik yapılmadı.

## Edge Function dağıtım öncesi inceleme (15.12.2026, salt okunur; DAĞITIM YAPILMADI)

Onay: kullanıcı, 10:08 (TR).
Canlı (list_edge_functions, ~07:09 UTC) — 09:15 yedeğiyle aynı sürüm ve ezbr_sha256:
- bh-pull v8, verify_jwt=false, ezbr 25ac864e… (= main 9372ce2; yedek: canli-fonksiyon-yedek/bh-pull/)
- bh-push v6, verify_jwt=false, ezbr 73cd6203… (yedek: canli-fonksiyon-yedek/bh-push/index.ts, paketlenmiş tek dosya)
- kullanici-yonet v1, verify_jwt=true, ezbr ce4a739c… (yeniden çekildi, yedekle aynı)
Yeni (entegrasyon/tek-hat): config.toml verify_jwt aynı (false/false/true). main..entegrasyon farkında yalnız bu üç fonksiyon değişiyor (_shared/bh.ts değişmiyor; bh-hareket main'de zaten güncel).
- bh-pull: 2 fark — (1) faturalı işareti tam belge yazımı yerine akcan_bh_yama ile (010; yalnız bhFaturali); (2) müşteri karşılaştırmasında carigizli.devir geri birleştirilir → değişmeyen müşteri yazılmaz. Alış fiyatı için aynı birleştirme (maliyet) v8'de de var. Eski v8 020 sonrası her çalışmada 201 müşteriyi yeniden yazar.
- bh-push: tam belge putDoc yerine akcan_bh_kilit_al (atomik, 150 sn) + akcan_bh_yama (yalnız BH alanları, sürüm denetimli); niyet kaydı (bhYarim), belirsiz işlemler (bhBelirsiz, 014), faturalaşma kontrolü; devir/alis okumuyor.
- kullanici-yonet: e-posta listesi yerine auth UID + akcan_yonetici_rol_guncelle (service_role, advisory kilit, son yönetici koruması); davet e-postası + zorunlu ilk şifre; çıkarmada Auth hesabı silinmez; liste UID'siz ise 409 ile durur.
Canlı uyum: akcan_bh_yama/kilit_al/rol_guncelle yalnız service_role; iki hesapta ilk şifre bayrağı yok, e-posta doğrulanmış; rolü olmayan Auth hesabı 0; kullanıcı listesinde iki kayıtta da uid var.
Mükerrer: son bh-pull (06:30 UTC) BizimHesap'tan 200 müşteri aldı; F853… silindikten sonraki çalışmalar 0 müşteri yazdı → cari BizimHesap listesinde görünmüyor, yeniden oluşturma riski düşük (takip konusu açık kalır).
Not: guncelleme.yml, SUPABASE_ACCESS_TOKEN varsa main'e merge'de bu üç fonksiyonu otomatik dağıtır (aynı kod; zararsız ama sürüm artar).

## Edge Function dağıtımı (15.12.2026) — DURAKLATILDI

Onay: kullanıcı, 10:11 (TR). Sıra: bh-pull → bh-push → kullanici-yonet.
Ön kontrol (07:11:54 UTC): iz 41d7d539… ✅; canlı bh-pull v8 / bh-push v6 / kullanici-yonet v1, ezbr yedekle aynı ✅; yedek dosyaları mevcut, esbuild sözdizimi OK ✅; UID/rol 2/2 ✅; cron 0.
bh-pull: 07:13:13 UTC dağıtıldı → v9, ACTIVE, verify_jwt=false, ezbr 24559d9a…; get_edge_function ile geri okunan iki dosya (bh-pull/index.ts, _shared/bh.ts) depodaki kodla aynı.
DURMA NEDENİ: kimliksiz istek (401) testi yapılamadı — çalışma alanının ağı supabase.co'ya izin vermiyor (proxy 403); veritabanından pg_net ile GET denemesi otomatik güvenlik denetimince engellendi. Koşul gereği bh-push ve kullanici-yonet'e geçilmedi; geri dönüş yapılmadı.
Durum: bh-pull v9 canlıda; bh-push v6 ve kullanici-yonet v1 değişmedi; cron kapalı olduğu için bh-pull çağrılmıyor.
- 10:20 TR: kullanıcı tarayıcıdan kimliksiz GET ile bh-pull v9'u denedi → `{"error":"yetkisiz"}` (401) ✅. bh-pull v9 canlıda bırakıldı.

### bh-push dağıtım öncesi kontrol (07:20 UTC, salt okunur; dağıtılmadı)
- Canlı: bh-push v6, ezbr 73cd6203… (yedekle aynı), verify_jwt=false; bh-pull v9; kullanici-yonet v1.
- Şema izi 41d7d539… ✅; akcan_bh_kilit_al ve akcan_bh_yama mevcut, yalnız service_role çalıştırabilir ✅.
- İlk taramada işlenecek kayıt: 0 (stok, müşteri, iş emri, satış, alış, tedarikçi hepsi 0). bhKilit/bhYarim/bhUyari/bhHata/bhBelirsiz/bhYenidenGonder dolu kayıt 0; bhGuid'li belge 1, faturalı belge 2.
- Cron 5/5 kapalı; net kuyruğu 0; son yazma 07:06:49 UTC (020).

### bh-push dağıtımı (15.12.2026)
Onay: kullanıcı, 10:21 (TR).
Ön kontrol (07:21:51 UTC): bh-push v6 (ezbr 73cd6203…) ✅; şema izi 41d7d539… ✅; cron 0.
Dağıtım: 07:24:46 UTC, bh-push + _shared/bh.ts birlikte → v7, ACTIVE, verify_jwt=false, ezbr 70bfeac6…. get_edge_function ile geri okunan iki dosya depodaki kodla (entegrasyon/tek-hat, bh-push sha256 22532af7…) aynı.
Sonra (07:25 UTC): bh-pull v9 ve kullanici-yonet v1 değişmedi; docs 14186, son yazma 07:06:49 (değişmedi), cron 0, net kuyruğu 0, bhKilit 0.
Bekleyen: kullanıcının tarayıcıdan kimliksiz GET testi (beklenen {"error":"yetkisiz"}, HTTP 401).
- 10:27 TR: kullanıcı tarayıcıdan kimliksiz GET ile bh-push v7 → `{"error":"yetkisiz"}` (401) ✅.

### kullanici-yonet dağıtım öncesi kontrol (07:28 UTC; dağıtılmadı)
- Canlı: kullanici-yonet v1, ezbr ce4a739c… (yedekle aynı), verify_jwt=true; bh-pull v9, bh-push v7 değişmedi.
- Yeni kod: 175 satır, sha256 d94ca60b…, CI aab4153 ile aynı, sözdizimi OK; bağımlılık _shared/bh.ts (sb); config.toml verify_jwt=true.
- Şema izi 41d7d539… ✅; public.akcan_rol (invoker) → private.akcan_rol (definer); authenticated private USAGE ✅; akcan_yonetici_rol_guncelle yalnız service_role ✅.
- Kullanıcı listesi: 2 kayıt, ikisinde de uid ve e-posta var, rol tablosuyla uyumlu; Auth: 2 hesap, e-posta doğrulanmış, ilk şifre bayrağı yok, e-postalar listeyle aynı.
- Veritabanı davranış testi (tümü kasıtlı hatayla geri alındı; sonra kullanicilar ve rol tablosu güncelleme zamanı 06:49:16, değişmedi): akcan_rol UID'den yonetici/kasiyer ✅; authenticated doğrudan rol fonksiyonu 42501 ✅; son yöneticiyi düşürme ve çıkarma "En az bir yönetici kalmalı." ✅; UID–e-posta uyuşmazlığı 42501 ✅; kasiyer rolünü aynen yazma çalışıyor, uid korunuyor ✅.

### kullanici-yonet dağıtımı (15.12.2026)
Onay: kullanıcı, 10:38 (TR).
Ön kontrol (07:38:28 UTC): kullanici-yonet v1 (ezbr ce4a739c…) ✅; şema izi 41d7d539… ✅; cron 0; bh-pull v9, bh-push v7.
Dağıtım: 07:39:25 UTC, kullanici-yonet + _shared/bh.ts → v2, ACTIVE, verify_jwt=true, ezbr 1b5c53f2…. Geri okunan iki dosya depodaki kodla (sha256 d94ca60b…) aynı.
Sonra (07:39:31 UTC): veri değişmedi (docs 14186, son yazma 07:06:49; kullanıcı listesi ve rol tablosu 06:49:16, feabf446 yönetici / cd49cd84 kasiyer); Auth hesabı 2 (davet gönderilmedi); cron 0; net kuyruğu 0.
Bekleyen: kullanıcının tarayıcıdan kimliksiz testi (beklenen HTTP 401, ağ geçidi kimlik hatası).
- 10:40 TR: kullanıcı tarayıcıdan kimliksiz GET ile kullanici-yonet v2 → HTTP 401, `UNAUTHORIZED_NO_AUTH_HEADER` / `Missing authorization header` (ağ geçidi) ✅.
