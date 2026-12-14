# 027d-46 — Beş uygulama aşaması: canlı salt-okunur doğrulama ve engeller

**Tarih:** 9 Aralık 2026  
**Dal:** `docs/akcan-guvenlik-durum-027d`  
**Supabase projesi:** `akcan-servis` / `amtgrdyongsmkrfdmhgq`  
**Durum:** Canlı metadata/katalog ve kaynakların salt-okunur kontrolü. Üretim değişikliği yapılmadı.

## 1. Aşama 1 — Migration drift uzlaştırması

### Canlıda yeniden doğrulanan durum
- Proje `ACTIVE_HEALTHY`.
- Canlı migration history 12 kayıt içeriyor.
- Repo dalında 001–015 arası 15 migration dosyası var.
- `supabase_migrations.schema_migrations` alanları: `version`, `statements`, `name`, `created_by`, `idempotency_key`, `rollback`.
- 12 canlı migration kaydının her birinde `statements` dizisi tek öğeli; kayıtlı `rollback` dizisi boş/NULL.
- Canlı SQL içeriği dışarı çıkarılmadan, repo dosyalarıyla satır yorumları ve whitespace normalize edilerek karşılaştırıldı.

### Normalize edilmiş içerik karşılaştırması
| Canlı migration | Repo adayı | Sonuç |
|---|---|---|
| 20261117142119 / akcan_servis_init | 001_akcan_servis.sql | Eşleşmedi |
| 20261117180933 / akcan_bh_ekstre | 002_bh_hareket.sql | Eşleşmedi |
| 20261117193530 / akcan_bh_hareket_cron | 002_bh_hareket.sql | Eşleşmedi |
| 20261117195321 / akcan_roller | 003_roller.sql | Eşleşmedi |
| 20261117201944 / akcan_maliyet_koruma | 004_maliyet_koruma.sql | Eşleşmedi |
| 20261117202906 / akcan_alislar | 005_alislar.sql | Eşleşmedi; repo dosyası yorum ağırlıklı |
| 20261117203444 / akcan_fonksiyon_yetkileri | 006_fonksiyon_yetkileri.sql | Normalize eşleşti |
| 20261118053609 / akcan_yedek | 007_yedek.sql | Normalize eşleşti |
| 20261118053903 / akcan_stok_gunluk | 008_stok_cikis.sql | Eşleşmedi |
| 20261118070509 / akcan_stok_cikis | 008_stok_cikis.sql | Normalize eşleşti |

Bu karşılaştırma birebir orijinal migration/checksum kanıtı değildir. Normalize eşleşme yalnızca saklanan statement metninin bu repo dosyasıyla yorum/boşluk farkları çıkarıldıktan sonra aynı olduğunu gösterir; migration'ın güvenli veya doğru uygulandığını tek başına kanıtlamaz. Eşleşmeyen satırlar için SQL kaynağı ve köken kanıtı bulunmalıdır.

### Canlı rol ve trigger durumu
- Canlı `public.akcan_rol()` gövdesi 003'teki e-posta/JSONB modelini ve boş liste halinde `yonetici` fallback'ini kullanıyor.
- 009 fail-closed davranışı canlı fonksiyonda görünmüyor.
- Canlı `docs` trigger'ları: `akcan_maliyet_ayir`, `bh_push_tetikle`, `docs_touch`.
- 009–015 güvenlik migration'larının beklenen yeni trigger/fonksiyonları canlı katalogda görünmüyor.
- 009–015'in canlı history kayıtlarında bulunmaması ve katalogda beklenen nesnelerin bulunmaması birlikte değerlendirildi; bu dosyalar canlıya uygulanmış kabul edilmemelidir.

**Karar:** Aşama 1 kısmi. Tam SQL/checksum ve release kaynağı bulunmadan migration history repair, `db push`, migration uygulama veya DDL yok.

## 2. Aşama 2 — İki mevcut yönetici hesabı

Salt-okunur aggregate kontrolünde:
- Uygulama kullanıcı listesinde 2 yönetici kaydı bulundu.
- 2 ayrı e-posta kaydı, Auth tarafında 2 ayrı UID ile eşleşti.
- İki Auth hesabının da e-postası doğrulanmış.
- İki hesap için de aktif ban veya silinmiş hesap işareti bulunmadı.

Kimlik bilgileri, e-postalar ve UID'ler bu rapora yazılmadı.

**Eksik kanıt:** İki hesabın her biriyle ayrı oturum açma ve yönetici erişim kabul testi yapılmadı. Bu test kullanıcıların kendi oturumlarıyla, ayrı ayrı doğrulanmalıdır. Aggregate UID eşleşmesi login testinin yerine geçmez.

**Karar:** Aşama 2 kısmi; iki hesabın UID bağlantısı doğrulandı, ayrı oturum testi bekliyor.

## 3. Aşama 3 — İzole test ortamı

- Supabase projesinde mevcut development branch listesi boş döndü.
- Canlı veritabanına test fixture'ı yazılmadı.
- Sentetik kullanıcılarla davet, UID bağlama, CAS, son yönetici, Auth Admin hata/timeout ve rollback testi çalıştırılmadı.
- GitHub workflow dosyasında `npm test` adımı var; fakat bu oturumda yeni bir workflow dispatch başlatılamadı.
- GitHub Actions'taki son görülebilen başarılı workflow 28 Kasım 2026 tarihli `main` commit'ine ait. Bu, mevcut güvenlik dalı için test kanıtı değildir.
- Yerel test çalıştırması için çalışma ortamında repo clone işlemi ağ çözümlemesi nedeniyle başarısız oldu.

**Karar:** Aşama 3 bekliyor. Yeni Supabase branch oluşturma saatlik maliyet doğurabilir; fiyatı kullanıcıya gösterilip onaylanmadan oluşturulmayacak. Üretim projesinde test yapılmayacak.

## 4. Aşama 4 — Edge / istemci uyumluluğu

Canlı Edge Function `kullanici-yonet`:
- Durum ACTIVE, sürüm 1, JWT doğrulaması açık.
- E-posta üzerinden hedef seçiyor.
- Geçici parola kabul ediyor ve kullanıcıyı `email_confirm: true` ile oluşturuyor.
- Auth hesabı zaten varsa e-posta çakışmasını güvenli UID davetine dönüştürmeden izin listesine ekleme riski taşıyor.
- Kullanıcı çıkarırken ilk 1.000 Auth hesabını e-posta ile tarıyor.
- CORS `*` kullanıyor.
- Yanıtta kullanıcı listesini döndürüyor.

İstemci envanterinde de eski `islem/eposta/sifre` payload'ları ve `data.liste` yanıt beklentisi kayıtlı. Hedef UID API sözleşmesiyle uyumlu değil.

**Karar:** Aşama 4 başarısız/uyumsuz. Yeni istemci ve Edge Function birlikte tasarlanmalı ve sürümlenmeli. Canlı Edge deploy yapılmadı.

## 5. Aşama 5 — ERP regresyonu ve güvenlik kontrolleri

### Güncel Supabase güvenlik bulguları
- 4 adet SECURITY DEFINER fonksiyonu authenticated kullanıcılar tarafından çalıştırılabilir olarak raporlandı: `akcan_rol()`, `akcan_simdi_esitle()`, `akcan_stok_izleme_baslangic()`, `akcan_stok_tuketim(integer)`.
- Auth leaked-password protection kapalı uyarısı mevcut.
- `pg_net` public şemasında.
- RLS açık fakat policy bulunmayan 4 tablo raporlandı: `akcan_gizli`, `bh_ekstre`, `stok_cikis`, `stok_son`. Bunların erişim yolu/grant durumu ayrıca doğrulanmalıdır; bu bulgu tek başına anon erişimi kanıtlamaz.

Bu uyarılar için bu çalışmada değişiklik yapılmadı. Özellikle BizimHesap ve stok RPC'lerinin rol kapsamı ürün/operasyon kararı olmadan daraltılmamalı veya genişletilmemelidir.

### Regresyon kanıtı
- Repo test komutu `node tests/run.js`.
- GitHub Actions workflow'u main push'unda sayfa sözdizimi kontrolü ve npm test çalıştırıyor.
- 28 Kasım 2026 tarihli main workflow'unda `kontrol`, `veritabani` ve `fonksiyonlar` işleri başarılı görünüyordu.
- Bu tarihsel sonuç, mevcut güvenlik dalında veya güncel canlı sistemde tüm testlerin geçtiği anlamına gelmez.
- Satış, tahsilat, iş emri, stok, kasa, maliyet gizliliği ve BizimHesap akışları için bu oturumda yeni regresyon testi çalıştırılmadı.

**Karar:** Aşama 5 bekliyor; güncel, izole ve kanıtlı test koşusu gerekli.

## 6. Beş aşamanın toplam kararı

| Aşama | Durum | Kapanış için gereken |
|---|---|---|
| 1. Migration drift | Kısmi / bloklu | Eksik SQL ve release kaynakları; birebir hash/köken eşlemesi |
| 2. İki yönetici | Kısmi | İki ayrı gerçek oturum ve rol kabul testi |
| 3. İzole test | Bekliyor | Maliyeti onaylanmış izole Supabase veya yerel Supabase |
| 4. Edge / UI uyumu | Uyumsuz | UID API + istemci geçişi + sentetik testler |
| 5. ERP regresyonu | Bekliyor | Güncel test koşusu ve günlük iş akışları kabulü |

## 7. Güvenlik sınırları ve sonraki adım

Bu incelemede yalnızca Supabase metadata/katalog SELECT kontrolleri ve GitHub kaynak okumaları yapıldı.

- Canlı SQL/DDL/DML değişikliği yapılmadı.
- Migration uygulanmadı veya history değiştirilmedi.
- Auth kullanıcıları/rolleri değiştirilmedi.
- Edge Function deploy edilmedi.
- Secret değerleri okunmadı.
- Main'e merge veya production release yapılmadı.

**Bir sonraki güvenli adım:** Migration kaynaklarının ekip/CI arşivinden temini ve izole test ortamının maliyet onayı. Bunlar tamamlanmadan UID rol geçişi veya 009–015 toplu uygulaması yapılmamalıdır.
