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
