# 027d-47 — Migration farkları ve kaynak uzlaştırma

**Tarih:** 9 Aralık 2026  
**Dal:** `docs/akcan-guvenlik-durum-027d`  
**Kapsam:** GitHub migration/rollback kaynaklarının statik incelenmesi ve 027d-46 canlı salt-okunur karşılaştırma bulgularının ayrıştırılması.  
**Durum:** Kaynak uzlaştırma raporu; SQL çalıştırılmadı, canlıya bağlanılmadı.

## 1. Güvenlik sınırı

Bu çalışma yalnızca GitHub'daki kaynak dosyaları okur ve belgelendirir. Canlı Supabase migration history tekrar sorgulanmadı. SQL, DDL veya DML çalıştırılmadı; migration history değiştirilmedi; Auth, Edge Function, secrets, main veya deploy işlemi yapılmadı.

**Karar:** Farklılıkları gizlemek için mevcut migration dosyaları yeniden yazılmayacak. Eksik SQL tahmin edilerek oluşturulmayacak. Migration geçmişine elle kayıt eklenmeyecek veya silinmeyecek.

## 2. Canlı geçmiş ile repo adaylarının karşılaştırması

027d-46 raporundaki önceki salt-okunur incelemede canlı migration history 12 kayıt olarak raporlandı. Aşağıdaki tablo, orada açıkça eşleştirilen kayıtları tekrar düzenler. Önceki tabloda 10 eşleştirme satırı bulunduğundan 12 kaydın tamamının bire bir kaynak eşlemesi yapılmış sayılmaz; kalan kayıt(lar) için ayrıca kanıt gerekir.

| Canlı history version / name | Repo adayı | Önceki normalize karşılaştırma | Kaynak incelemesi / karar |
|---|---|---|---|
| 20261117142119 / akcan_servis_init | 001_akcan_servis.sql | Farklı | Dosya; extension, docs tablosu, RLS, realtime, trigger ve BizimHesap fonksiyonlarını içeriyor. Canlıdaki statement'ın orijinal metni/checksum'ı olmadan farkın nedeni belirlenemez. |
| 20261117180933 / akcan_bh_ekstre | 002_bh_hareket.sql | Farklı | Repo dosyası tablo, RLS, revoke, cron ve eşitleme fonksiyonu içeriyor. Bu canlı kaydın dosyanın hangi bölümüne karşılık geldiği kanıtlanmadı. |
| 20261117193530 / akcan_bh_hareket_cron | 002_bh_hareket.sql | Farklı | Aynı repo dosyasına ikinci ayrı canlı kayıt bağlanmış. Tek dosya/iki canlı migration ilişkisinin orijinal release kaynağı bulunmalı. |
| 20261117195321 / akcan_roller | 003_roller.sql | Farklı | Repo kaynağında boş liste herkesi `yonetici` sayıyor. Bu fail-open davranıştır. Canlı fonksiyon da 027d-46'da eski davranışta görülmüştür. |
| 20261117201944 / akcan_maliyet_koruma | 004_maliyet_koruma.sql | Farklı | Maliyet kayıtlarını ayıran trigger ve RLS değişiklikleri var; yorumlarda veri taşıma adımları yalnızca örnek/yorum olarak duruyor. Uygulanan SQL'in tam sürümü bulunmalı. |
| 20261117202906 / akcan_alislar | 005_alislar.sql | Farklı | **Kritik kaynak eksiği:** Repo dosyası yalnızca açıklama satırları içeriyor; çalıştırılabilir SQL yok. Canlı history'deki uygulanmış statement'ın kaynağı bulunmadan eşleme yapılamaz. |
| 20261117203444 / akcan_fonksiyon_yetkileri | 006_fonksiyon_yetkileri.sql | Normalize eşleşti | Metin normalizasyonunda eşleşme raporlanmış. Bu, checksum/provenance kanıtı veya canlı ACL doğrulaması değildir. |
| 20261118053609 / akcan_yedek | 007_yedek.sql | Normalize eşleşti | Bucket ve cron işi içeriyor. Normalize eşleşme tek başına canlı nesnelerin doğru/aktif olduğunu kanıtlamaz. |
| 20261118053903 / akcan_stok_gunluk | 008_stok_cikis.sql | Farklı | Repo dosyası eski `stok_gunluk` nesnesini kaldırıp `stok_son`/`stok_cikis` yapısını kuruyor. Canlıdaki eski kayıtla güncel dosya aynı migration kabul edilmemeli. |
| 20261118070509 / akcan_stok_cikis | 008_stok_cikis.sql | Normalize eşleşti | Son stok çıkış kaydıyla normalize eşleşme raporlanmış. Önceki stok migration'ıyla ilişkisi ve cron geçmişi ayrıca doğrulanmalı. |

### Açık sayım farkı

- Canlı history: 12 kayıt olarak raporlandı.
- Önceki karşılaştırma tablosu: 10 satır.
- Bu raporda iki kaydın isim/sürüm/içerik bilgisi uydurulmadı. Tam 12 satırlık history dökümü ve her satırın statement/checksum kanıtı gereklidir.

## 3. 001–008 kaynaklarının statik bulguları

### 001 — Temel belge deposu
- `docs` tablosu, authenticated erişim politikaları, realtime publication ve updated_at trigger'ı kurar.
- `bh_push_tetikle`, `bh_cagir`, `akcan_simdi_esitle` fonksiyonları BizimHesap senkronizasyonunun temelini oluşturur.
- `SECURITY DEFINER`, sabit search_path ve EXECUTE izinleri geçişte önemlidir.
- Canlıdaki statement metniyle repo dosyası eşleşmediği için bu dosya canlıya tekrar uygulanamaz.

### 002 — BizimHesap hareketleri
- `bh_ekstre` tablosunu ve RLS/revoke kurallarını tanımlar.
- Cron zamanlaması ve `akcan_simdi_esitle()` fonksiyonunun yeni sürümünü içerir.
- Canlıda iki ayrı history kaydıyla tek repo dosyasının eşleşmesi, orijinal dosya bölünmesi/release kaynağı bulunmadan çözülemez.

### 003 — Roller
- `akcan_rol()` e-posta üzerinden JSONB kullanıcı listesi arar.
- Liste boşsa `yonetici` döndürür. Bu fail-open güvenlik davranışıdır.
- RLS select/insert/update/delete politikaları bu fonksiyona bağlıdır.
- 003'ün bu davranışı hiçbir rollback veya yeniden uygulama ile geri getirilmemelidir.

### 004 — Maliyet koruması
- Stok kayıtlarından alış maliyetini ayrı `maliyet` kayıtlarına taşımayı ve satış anındaki maliyet snapshot'ını hedefler.
- Maliyet alanlarını normal belge JSONB'sinden temizleyen trigger ve yönetici RLS kontrolleri içerir.
- Yorum satırlarında veri taşıma adımları var; bunlar çalıştırılmış veri dönüşümü kanıtı değildir.

### 005 — Alışlar
- Mevcut GitHub dosyası çalıştırılabilir SQL içermiyor.
- Buna rağmen canlı geçmişte `akcan_alislar` adlı uygulanmış kayıt raporlanmış.
- **Bloke:** Orijinal SQL, commit, CI release paketi veya güvenilir yedek bulunmadan bu migration yeniden oluşturulmayacak.

### 006 — Fonksiyon yetkileri
- `akcan_maliyet_ayir` ve `akcan_maliyet_yetkili` için revoke içerir.
- `akcan_simdi_esitle()` fonksiyonunu rol kontrolü ekleyerek yeniden tanımlar.
- Normalize eşleşme raporlanmış olsa da canlı function owner/ACL katalog kanıtı ayrı gereklidir.

### 007 — Yedek
- Private `yedekler` Storage bucket'ını ekler.
- Gece yedek cron işini planlar.
- Normalize eşleşme, bucket policy veya yedeklerin geri yüklenebilir olduğunu kanıtlamaz.

### 008 — Stok çıkış
- Eski `stok_gunluk` yapısını kaldırır; `stok_son` ve `stok_cikis` tablolarını kurar.
- Stok düşüşlerini günlük tüketim olarak kaydeden SECURITY DEFINER fonksiyonları ve cron işi içerir.
- İlk canlı stok migration kaydıyla son migration dosyası aynı şey değildir. İki history satırının sırası ve eski fonksiyon/cron kalıntıları katalogdan kontrol edilmelidir.

## 4. 009–015: repo kaynakları bulundu, canlıda uygulanmış sayılmaz

Önceki canlı history sayımında bu dosyalar için uygulanmış kayıt gösterilmedi. Bu nedenle aşağıdaki içerikler yalnızca GitHub kaynak tasarımıdır; canlı davranışı değildir.

| Migration | Kaynakta tanımlanan değişiklik | Önemli risk / kabul koşulu |
|---|---|---|
| 009 `guvenlik_yonetici` | Boş liste fail-open davranışını kaldırır; kayıt yoksa `yok` döndürür | Kurulum e-postası sabit yazılmıştır; UID doğrulaması değildir. Önce mevcut iki yöneticinin UID eşlemesi ve erişimi korunmalıdır. |
| 010 `bh_kilit` | BizimHesap gönderim kilidi, sınırlı yama RPC'si ve sunucu alanı koruma trigger'ı | RPC'ler service_role ile sınırlandırılmıştır; yeni Edge kodunun bu RPC imzalarıyla uyumu doğrulanmalı. |
| 011 `bh_yetki` | Belge iptali, silme ve yeniden gönderim kontrolleri | 009 rol fonksiyonuna bağlı; faturalı belgelerin operasyon akışı ayrıca kabul edilmeli. |
| 012 `tahsilat_yetki` | Tahsilat/ödeme değişiklikleri ve geçmiş/audit koruması | Trigger yalnızca UPDATE tanımlıyor; INSERT/upsert akışı ve eski satır eşleşmesi sentetik testlerle sınanmalı. |
| 013 `belge_kimlik_koruma` | col/id değişimini ve data.id tutarlılığını engeller | Sistem yazan tüm Edge/RPC/trigger akışlarının id eşitliğini koruduğu doğrulanmalı. |
| 014 `bh_belirsiz` | Belirsiz BizimHesap işlemlerinde sunucu alanı ve yönetici kararı koruması | 009 rol fonksiyonuna ve bh-push istemci/sunucu sözleşmesine bağlı. |
| 015 `bh_ekleme_koruma` | Yeni kayıtta BizimHesap'a ait alanların istemci tarafından taşınmasını engeller | Upsert'in BEFORE INSERT ve BEFORE UPDATE tetik sırası sentetik fixture ile test edilmeli. |

## 5. Geri dönüş dosyaları: statik kırmızı çizgiler

- `009_geri.sql`, 003'ün boş listede herkesi yönetici yapan fail-open davranışını geri getirir. **Kabul edilemez; çalıştırılmamalıdır.**
- 010–015 geri dönüşleri koruma trigger/fonksiyonlarını kaldırır. Kod sürümü geri alınmadan DB koruması kaldırılırsa yeni istemci/sunucu davranışı güvensiz kalabilir.
- 012 geri dönüşü tahsilat silme/düzeltme korumasını kaldırır.
- 013 geri dönüşü belge col/id bütünlüğünü kaldırır.
- 014 geri dönüşü belirsiz BizimHesap işlemlerinin istemciden değiştirilebilmesi riskini yeniden açar.
- 015 geri dönüşü yeni kayıtta BizimHesap kimlik/tahsilat alanı enjeksiyonunu yeniden açar.
- Geri dönüş dosyalarının varlığı, canlı drift'i düzeltmez ve migration history değiştirme yetkisi vermez.

## 6. Çözüm planı — birer birer

1. **Kanıt toplama:** 12 canlı history satırının tam version/name/statement/checksum dökümü güvenli biçimde alınmalı; iki eksik eşleştirme açıklanmalı.
2. **Orijinal kaynak bulma:** Özellikle 001–005 ve ilk 008 kaydı için uygulanan orijinal SQL, CI artefact, release commit veya güvenilir yedek bulunmalı.
3. **Birebir eşleme:** Her canlı statement için orijinal dosya hash'i, repo commit'i, statement sırası ve uygulama tarihi eşleştirilmeli.
4. **Yeni migration zinciri:** 009–015'in bağımlılık ve trigger sırası test edilerek, eski dosyaları değiştirmeden ayrı ileri migration taslağı hazırlanmalı.
5. **Rollback doğrulaması:** 009 rollback reddedilmeli; 010–015 rollback'leri sadece sentetik testlerde ve sürüm eşlemesiyle değerlendirilmeli.
6. **Kabul:** Migration drift raporu, tüm 12 satır eşleştirilmeden ve iki yönetici UID erişimi korunmadan kapanmaz.

## 7. Durdurma koşulları

Aşağıdakiler tamamlanmadan migration uygulanmaz veya history onarılmaz:
- Canlı history'nin tüm 12 satırına ait orijinal SQL/checksum kanıtı;
- 005 ve ilk 008 için kaynak kökeni;
- 009–015 trigger/fonksiyon/RLS bağımlılıklarının test kanıtı;
- iki mevcut yönetici hesabının UID ve ayrı oturum doğrulaması;
- Edge Function ve istemci sürüm uyumluluğu;
- izole sentetik veritabanında ileri/geri geçiş provası.

**Sonuç:** Aşama 1 halen bloklu. Repo kaynakları statik olarak sınıflandırıldı; canlı ile tam uzlaştırma yapılmadı. Güvenli bir sonraki adım, eksik orijinal SQL ve 12 satırlık history kanıtını bulmaktır.

