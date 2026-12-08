# 027d-24 — Güvenlik Çalışmaları Uygulama Hazırlık Planı

**Tarih:** 9 Aralık 2026  
**Durum:** Tasarım/uygulama öncesi kontrol listesi. SQL migration değildir.  
**Hedef dal:** `docs/akcan-guvenlik-durum-027d`

## 1. Bu aşamanın amacı

Bu aşamada 016–026 aralığındaki güvenlik çalışmalarını tahmin ederek SQL'e çevirmek yerine, mevcut kaynaklarla uyumlu ve uygulanabilir bir hazırlık planı oluşturulur. Gerçek migration dosyaları ve bağımlılıkları bulunmadan veritabanı kodu yazılmış veya uygulanmış sayılmaz.

## 2. Kaynakta doğrulanan başlangıç noktası

Bu belge hazırlanırken aşağıdaki dosyalar GitHub'daki `docs/akcan-guvenlik-durum-027d` dalından yeniden okundu:
- `supabase/migrations/009_guvenlik_yonetici.sql`
- `supabase/migrations/010_bh_kilit.sql`
- `supabase/migrations/014_bh_belirsiz.sql`
- `supabase/migrations/015_bh_ekleme_koruma.sql`
- `supabase/functions/kullanici-yonet/index.ts`

### Kaynaklardan görülen önemli teknik gerçekler

1. **009:** `akcan_rol()`, JWT e-postasını `docs(ayarlar/kullanicilar)` listesindeki e-posta ile eşleştiriyor. Boş/eksik listede rol `yok`. Sahip e-postası migration içinde başlangıç kaydı olarak yer alıyor.
2. **010:** `akcan_bh_kilit_al` ve `akcan_bh_yama` yalnızca `service_role` için EXECUTE alıyor. `akcan_bh_alan_koru` authenticated istemcinin belirli BizimHesap alanlarını değiştirmesini trigger ile engelliyor.
3. **014:** Belirsiz BizimHesap işlemleri için istemci tarafından yönetici kararı kontrol ediliyor. Karar, eski kayıttaki belirsiz işlem kimliği ve zamanıyla eşleştiriliyor; `gonder` kararı yalnızca durum `bulunamadi` olduğunda kabul ediliyor.
4. **015:** Yeni authenticated kayıtların BizimHesap kimlik/ödeme işaretleri taşıması engelleniyor; var olan kayıtlardaki upsert akışı UPDATE trigger korumalarına bırakılıyor.
5. **Mevcut kullanıcı yönetimi Edge Function:** Yönetici çağrısı `akcan_rol()` ile kontrol ediliyor; ancak ekleme sırasında Auth Admin API `already/registered/exists` hatası mevcut hesabı kabul edip e-posta kaydını izin listesine ekleyebiliyor. Bu kaynakta UID–e-posta onay eşleştirmesi görünmüyor. Dolayısıyla 025 UID bağlama tasarımıyla uyumlu kabul edilemez.

## 3. Migration envanteri ve belirsizlikler

| Aralık | Şu anki bilgi | Hazırlık kararı |
|---|---|---|
| 009–015 | GitHub güvenlik dalında mevcut ve kaynakları incelendi | Temel referans; tekrar yazma |
| 016 | Önceki denetim notlarında TRUNCATE koruması ve 019 ile trigger/function etkileşimi tartışıldı | Gerçek SQL ve geri dönüş dosyası bulunup etkileşim doğrulanmalı |
| 017–018 | Önceki notlarda rol/izin ve geçiş bağımlılıkları zikredildi; bu belgede kaynak içerikleri yok | Amaç, ACL ve bağımlılıkları gerçek dosyadan doğrulanana kadar tanımsız |
| 019 | Önceki notlarda sınırlı TRUNCATE/REFERENCES/TRIGGER/MAINTAIN ve default ACL kısıtları; CRUD ve function EXECUTE için genel çözüm olmadığı belirtildi | Kapsamı dar; tam ACL matrisi ve nesne sahipliği doğrulanmalı |
| 020–023 | Bu aşamada doğrulanmış kaynak veya yeterli içerik yok | İsim/içerik/bağımlılık uydurulmayacak |
| 024 | Önceki notlarda yalnızca belirli bir yerel/alternatif ağaçta (T) bulunduğu belirtildi | Kaynak ve bağımlılık bulunmadan taşınmayacak |
| 025 | UID–e-posta bağlama tasarımı ve atomik onay mekanizması önceki raporlarda tanımlandı; GitHub güvenlik dalında dosya görünmüyor | Tüm etkin kullanıcıların onaylı UID eşleştirmesi ve uyumlu Edge Function birlikte hazırlanmalı |
| 026 | Sahip/yönetici hiyerarşisi tasarımı önceki raporlarda tanımlandı; GitHub güvenlik dalında dosya görünmüyor | Mevcut iki yönetici ve acil kurtarma akışı doğrulanmadan uygulanmamalı |

Bu tablo, eksik dosyaların kesin olarak hiçbir yerde bulunmadığını değil, bu GitHub dalında doğrulanmadığını ifade eder.

## 4. Kod hazırlanırken zorunlu tasarım kapıları

### A. Kullanıcı kimliği ve yönetici hiyerarşisi (025–026)

- E-posta tek başına kimlik kanıtı sayılmamalı; Auth UID ile e-posta birlikte ve açık onayla eşleştirilmeli.
- Eşleştirme işlemi atomik olmalı; onaylanmış UID/e-posta çiftleri dışından otomatik bağlama yapılmamalı.
- Tüm etkin kullanıcılar envantere alınmalı; yalnızca yönetici hesaplarının eşleştirilmesi yeterli kabul edilmemeli.
- Benzersiz UID kısıtı, tekrar bağlama ve eşzamanlı istek davranışı gerçek SQL üzerinde incelenmeli.
- Sahip rolünü değiştirme yalnızca açıkça tanımlı sahip onayından geçmeli.
- Mevcut iki yönetici hesabının kilitlenmesini önleyen doğrulanmış geri dönüş/kurtarma planı bulunmalı.
- `kullanici-yonet` Edge Function, UID bağlama akışıyla aynı sürümde ve aynı sözleşmeyle yayıma hazır olmalı.
- Edge deploy başarısızken veritabanı migration'ının tek başına uygulanmasıyla oluşacak uyumsuz geçiş penceresi kapatılmalı.

### B. Yetki ve RPC sınırları

- Yetki yalnızca UI veya Edge Function kontrolüne bırakılmamalı; doğrudan RPC çağrıları ve tablo yazımları da incelenmeli.
- Rol değiştiren RPC'lerin `PUBLIC`, `anon`, `authenticated` ve `service_role` EXECUTE izinleri tek tek çıkarılmalı.
- `SECURITY DEFINER` fonksiyonlarında sabit `search_path`, tam nitelikli nesne adları, sahiplik ve EXECUTE izinleri kontrol edilmeli.
- Varsayılan ACL'ler nesne oluşturulmadan önce ve aynı transaction içinde tasarlanmalı.
- Mevcut uygulamanın authenticated CRUD bağımlılıkları tespit edilmeden genel CRUD revoke yapılmamalı.
- `service_role` ve Postgres sahipliği güçlü ayrıcalıklardır; RLS'nin bunları sınırladığı varsayılmamalı.

### C. BizimHesap geçiş uyumluluğu (010/014)

- 010'un kilit/yama RPC'leri yalnızca server-side servis kimliğiyle çağrılmalı.
- 014'ün belirsiz işlem kararı akışı, Edge Function sürümü ve UI sözleşmesiyle eşleştirilmeli.
- Zaman aşımı/yanıt kaybı gibi belirsiz sonuçlar otomatik tekrar gönderime dönüştürülmemeli.
- HTTP 200 tek başına fatura/tahsilat işleminin başarılı olduğu kanıtı sayılmamalı; işlem kimliği ve belge durumu doğrulanmalı.
- Edge Function eski/yeni sürüm geçişi sırasında aynı belge veya tahsilatın iki kez işlenmesini önleyen idempotency ve kilit koşulları korunmalı.

### D. Operasyon sürekliliği

- Satış, tahsilat, stok, servis emri, kasa ve BizimHesap günlük akışları için etki matrisi hazırlanmalı.
- Migration ve Edge deploy sırası birlikte planlanmalı; yarım kalmış geçişte günlük ERP işlemlerinin devam edip etmeyeceği kanıtlanmalı.
- Geri dönüş sırası gerçek migration içerikleriyle doğrulanmalı. 009, herkesi yönetici yapan eski davranışı geri getirebileceği için rutin rollback adayı değildir.
- 016 ve 019'un TRUNCATE trigger/function ilişkisi birlikte değerlendirilmeden ayrı rollback yapılmamalı.
- Geri dönüşün yalnızca SQL dosyasıyla mümkün olmadığı durumlar (Auth UID eşleşmeleri, Edge sürümü, secret/config) açıkça belirtilmeli.

## 5. Hazırlanması gereken kanıtlar

1. Her migration için tam SQL dosyası, SHA-256, dosya yolu, bağımlılık listesi.
2. Her rollback dosyası için karşılık geldiği migration ve geri dönüş etkisi.
3. Tablo/kolon/sequence/function/schema bazında ACL matrisi.
4. SECURITY DEFINER fonksiyon envanteri: owner, search_path, EXECUTE grant, çağıranlar.
5. Tüm etkin Auth kullanıcıları için onaylı UID–e-posta eşleştirme listesi (gizli değerler sohbet/GitHub raporunda açık edilmeden).
6. Edge Function sürüm ve uyumluluk matrisi (özellikle `kullanici-yonet`, `bh-push`, `bh-pull`).
7. Günlük operasyon senaryoları ve güvenli geçiş/geri dönüş planı.
8. İki mevcut yönetici için kilitlenme önleme ve kurtarma senaryosu.

## 6. Bu aşamada yapılmayanlar

- 016–026 SQL dosyaları üretilmedi; içerikleri doğrulanmadı.
- Rollback dosyaları üretilmedi.
- Test veya migration çalıştırılmadı.
- Supabase'e bağlanılmadı.
- Edge Function deploy edilmedi.
- `main` dalına birleştirme yapılmadı.

## 7. Sonraki somut adım

Önce yerel çalışma alanında 016–026 ve rollback dosyalarının bulunması, sonra bu dosyaların GitHub'daki dallarla birebir karşılaştırılması gerekir. Dosyalar bulunamazsa her migration için ayrı teknik tasarım ve test kanıtı hazırlanır; yalnızca önceki rapor başlıklarından SQL türetilmez.

**Kabul durumu: NOT READY.** Kaynak dosyalar, bağımlılıklar, UID eşleştirmeleri ve Edge uyumluluğu kanıtlanmadan canlı uygulamaya geçilmez.
