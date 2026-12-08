# 027d-31 — Canlı migration geçmişi ile repo şema drift eşlemesi

**Tarih:** 9 Aralık 2026  
**Canlı proje:** `akcan-servis` / `amtgrdyongsmkrfdmhgq`  
**Repo dalı:** `docs/akcan-guvenlik-durum-027d`  
**Durum:** SALT-OKUNUR EŞLEŞTİRME TAMAMLANDI / TAM MIGRATION CHECKSUM EŞLEŞMESİ YOK

## 1. Kapsam ve yöntem

Canlı Supabase migration listesi (12 kayıt), public şema katalog envanteri, fonksiyonlar, trigger'lar, tablolar, extension'lar ve cron görevleri; GitHub dalındaki `supabase/migrations/001`–`015` kaynak dosyalarıyla karşılaştırıldı.

Yöntem:
- Canlı migration listesi metadata'sı okundu.
- Canlı katalogdan tablo/fonksiyon/trigger/policy/extension/cron adları okundu.
- Repo migration dosyaları okundu.
- Canlı migration SQL checksum veya tam SQL içeriği elde edilemedi. Bu nedenle dosya adına göre bire bir uygulandı sonucu çıkarılmadı.
- Sadece katalogda gözlenen nesneler ve fonksiyon gövdeleri üzerinden eşleştirme yapıldı.

Hiçbir migration uygulanmadı, migration history değiştirilmedi, SQL/DDL/DML çalıştırılmadı.

## 2. Canlı migration history

Canlı Supabase 12 kayıt döndürüyor:

| Sıra | Version | Canlı migration adı |
|---:|---|---|
| 1 | 20261117142119 | `akcan_servis_init` |
| 2 | 20261117142138 | `akcan_gizli_ayarlar` |
| 3 | 20261117142352 | `akcan_cron` |
| 4 | 20261117180933 | `akcan_bh_ekstre` |
| 5 | 20261117193530 | `akcan_bh_hareket_cron` |
| 6 | 20261117195321 | `akcan_roller` |
| 7 | 20261117201944 | `akcan_maliyet_koruma` |
| 8 | 20261117202906 | `akcan_alislar` |
| 9 | 20261117203444 | `akcan_fonksiyon_yetkileri` |
| 10 | 20261118053609 | `akcan_yedek` |
| 11 | 20261118053903 | `akcan_stok_gunluk` |
| 12 | 20261118070509 | `akcan_stok_cikis` |

## 3. Canlı katalog parmak izi

Canlıda görülen public tablolar:
- `docs`
- `akcan_gizli`
- `bh_ekstre`
- `stok_son`
- `stok_cikis`

Canlı public fonksiyonlar:
- `docs_touch()`
- `bh_push_tetikle()`
- `bh_cagir(text)`
- `akcan_rol()`
- `akcan_maliyet_yetkili()`
- `akcan_maliyet_ayir()`
- `akcan_simdi_esitle()`
- `akcan_stok_izle()`
- `akcan_stok_tuketim(integer)`
- `akcan_stok_izleme_baslangic()`

Canlı docs trigger'ları:
- `docs_touch`
- `bh_push_tetikle`
- `akcan_maliyet_ayir`

Aktif cron görevleri:
- `akcan-bh-hareket` — 5 dakikalık hareket çekme
- `akcan-bh-pull` — 5 dakikalık BizimHesap çekme
- `akcan-bh-push` — 5 dakikalık BizimHesap gönderme
- `akcan-stok-izle` — saatlik stok tüketim izleme
- `akcan-yedek` — günlük yedek çağrısı

Canlı extension listesinde `pg_net`, `pg_cron`, `supabase_vault`, `pgcrypto`, `uuid-ossp`, `pg_stat_statements` ve `plpgsql` kurulu.

## 4. Eşleştirme tablosu

| Canlı history adı | Repo kaynağı / nesne izi | Sonuç | Güven |
|---|---|---|---|
| `akcan_servis_init` | `001_akcan_servis.sql`: docs, docs_touch, bh_push_tetikle, bh_cagir, ilk eşitleme fonksiyonu, pg_net/pg_cron | Başlangıç şemasıyla güçlü eşleşme; canlıdaki ek cron görevleri bu dosyada tam görünmüyor | Yüksek (çekirdek nesneler) |
| `akcan_gizli_ayarlar` | Canlı `akcan_gizli` tablosu mevcut; 001–015 dosyalarında bu tabloyu oluşturan açık CREATE TABLE bulunamadı | Repo kaynağı eksik veya ayrı manuel migration | Düşük / açıklanmalı |
| `akcan_cron` | Canlı push/pull cron görevleri mevcut; 001 dosyasında bu iki cron schedule satırı yok | Ayrı SQL veya dosyada olmayan kurulum adımı | Orta |
| `akcan_bh_ekstre` | `002_bh_hareket.sql`: `bh_ekstre` tablosu, RLS, erişim revoke | Nesne ve amaç eşleşiyor | Yüksek |
| `akcan_bh_hareket_cron` | `002_bh_hareket.sql`: `akcan-bh-hareket` cron ve hareket senkronu | Cron ve amaç eşleşiyor | Yüksek |
| `akcan_roller` | `003_roller.sql`: `akcan_rol()`, docs RLS policies | Canlı `akcan_rol()` gövdesi 003'ün empty-list admin fallback'iyle aynı | Çok yüksek |
| `akcan_maliyet_koruma` | `004_maliyet_koruma.sql`: `akcan_maliyet_yetkili`, `akcan_maliyet_ayir`, maliyet policy'leri | Fonksiyonlar, trigger ve docs policy koşulları eşleşiyor | Yüksek |
| `akcan_alislar` | `005_alislar.sql` yalnızca açıklama yorumları içeriyor; canlı docs policy'leri alislar/tedarikciler ayrımını uyguluyor | Amaç eşleşiyor; çalıştırılabilir repo SQL'i bu dosyada yok | Orta / kaynak eksik |
| `akcan_fonksiyon_yetkileri` | `006_fonksiyon_yetkileri.sql`: `akcan_simdi_esitle` role check ve maliyet helper revoke | Canlı `akcan_simdi_esitle()` gövdesi 006 ile aynı | Çok yüksek |
| `akcan_yedek` | `007_yedek.sql`: private `yedekler` bucket ve günlük cron | Canlı `akcan-yedek` cron var; bucket metadata'sı bu denetimde ayrıca doğrulanmadı | Orta |
| `akcan_stok_gunluk` | `008_stok_cikis.sql`: stok geçmişi hazırlığı, stok_son, stok_cikis ve tüketim fonksiyonları | Aynı stok izleme alanıyla ilişkili; `stok_gunluk` tablosu canlıda yok | Orta |
| `akcan_stok_cikis` | `008_stok_cikis.sql`: `stok_cikis`, `akcan_stok_izle`, tüketim fonksiyonları ve saatlik cron | Canlı nesne/cron parmak izi eşleşiyor | Yüksek |

## 5. Repo migration dosyaları 009–015: canlıda uygulanma durumu

Canlı katalog, bu migration'ların eklediği nesneleri göstermiyor:

| Repo dosyası | Beklenen nesne/değişiklik | Canlı kanıt | Sonuç |
|---|---|---|---|
| `009_guvenlik_yonetici.sql` | Empty-list fallback kaldırılmış `akcan_rol()` | Canlı fonksiyon hâlâ boş/eksik listede `yonetici` döndürüyor | **Uygulanmamış / canlıda 003 davranışı** |
| `010_bh_kilit.sql` | `akcan_bh_kilit_al`, `akcan_bh_yama`, `akcan_bh_alan_koru` trigger'ı | Fonksiyonlar ve trigger yok | Uygulanmamış görünüyor |
| `011_bh_yetki.sql` | `akcan_bh_yetki_koru` trigger'ı | Fonksiyon ve trigger yok | Uygulanmamış görünüyor |
| `012_tahsilat_yetki.sql` | `akcan_sayi`, `akcan_tahsilat_koru` trigger'ı | Fonksiyon ve trigger yok | Uygulanmamış görünüyor |
| `013_belge_kimlik_koruma.sql` | `akcan_belge_kimlik_koru` trigger'ı | Fonksiyon ve trigger yok | Uygulanmamış görünüyor |
| `014_bh_belirsiz.sql` | `akcan_bh_belirsiz_koru` trigger'ı | Fonksiyon ve trigger yok | Uygulanmamış görünüyor |
| `015_bh_ekleme_koruma.sql` | `akcan_bh_ekleme_koru` trigger'ı | Fonksiyon ve trigger yok | Uygulanmamış görünüyor |

Bu sonuç katalogda nesne yokluğuna dayanır; migration history'de 009–015 isimleri de bulunmuyor. İki kanıt birbirini destekliyor.

## 6. Kritik drift ve çözülmemiş eşlemeler

### D31-01 — Canlı rol fonksiyonu 003 davranışında (CRITICAL)
Canlı `akcan_rol()` tanımı 003 ile eşleşiyor, 009 ile eşleşmiyor. 009'un sahibi seed'i ve fail-closed fonksiyon değişikliği canlıda görünmüyor. Bu, 027d-29'da doğrulanan herkese yönetici fallback riskini açıklıyor.

### D31-02 — 009–015 canlıya uygulanmamış (HIGH)
BizimHesap kilidi, iptal/tahsilat korumaları, belge kimlik koruması, belirsiz işlem ve yeni kayıt korumaları canlı katalogda yok. Bu migration'lar canlıya körlemesine uygulanmamalı; önkoşul ve rollback dosyaları tek tek incelenmeli.

### D31-03 — `akcan_gizli_ayarlar` kaynak izi eksik (MEDIUM)
Canlı `akcan_gizli` tablosu var, ancak repo migration dosyalarında oluşturma kaynağı bulunamadı. Canlı tablo policy'siz ve yalnızca postgres/service_role grant'leri görünür. Tablo yapısı, içerik ve secret değerleri bu raporda okunmadı. Tabloyu silme/taşıma veya yeniden oluşturma yok.

### D31-04 — `akcan_alislar` repo migration dosyası yalnızca yorum içeriyor (MEDIUM)
Canlı policy'ler alış/tedarikçi erişim ayrımını içeriyor; ancak repo dosyası tek başına bu SQL değişikliğini yeniden üretmiyor. Gerçek SQL kaynağı ve geri dönüş adımı bulunmalı.

### D31-05 — Migration history ve repo dosyaları bire bir değil (HIGH)
12 canlı migration kaydı ile 15 repo dosyası aynı sürümleme sisteminde bire bir eşlenemiyor. Canlı history kayıtları timestamp tabanlı; repo dosyaları sıralı isim tabanlı. Tam SQL/checksum arşivi olmadan `supabase db push`, migration repair veya history update güvenli değil.

## 7. Güvenli sonraki adım

1. 009–015 için her migration'ın önkoşulunu, rollback dosyasını ve canlı nesne farkını ayrı ayrı doğrula.
2. `akcan_gizli_ayarlar`, `akcan_cron`, `akcan_alislar` SQL kaynaklarını repo dışı kurulum kayıtlarından veya ekip arşivinden bul.
3. Canlı history kayıtlarının SQL metinlerini ve checksum'larını resmi yedek/CI kayıtlarından elde et; migration tablosunu elle düzenleme.
4. Test/kopya projede migration'ları birleştirme ve yeniden oynatma provası yap.
5. Canlıya migration uygulama için ayrı onay iste.

**Sonuç: 12 canlı history kaydı ↔ 15 repo dosyası eşlemesi katalog kanıtlarıyla sınıflandırıldı. 009–015'in canlıda olmadığı güçlü biçimde doğrulandı. Tam bire bir migration/checksum eşlemesi için orijinal SQL kayıtları eksik.**
