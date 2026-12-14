# 027d-41 — Migration, trigger, policy ve RPC statik envanteri

**Tarih:** 9 Aralık 2026  
**Dal:** `docs/akcan-guvenlik-durum-027d`  
**Baz commit:** `23c5d81c56d18febc7d65780d4199c6b0335a905`  
**Durum:** GitHub kaynak dosyalarının salt-okunur incelemesi. SQL çalıştırılmadı; canlı/kopya Supabase'e bağlanılmadı.

## 1. Kapsam ve yöntem

Dal ağacı recursive olarak listelendi (128 yol; ağaç yanıtı truncated değildi). `supabase/migrations` altında 001–015 dosyaları, `supabase/geri_donus` altında 009–015 geri dönüş dosyaları görüldü. Özellikle 003, 006 ve 009–015 SQL dosyaları metin olarak okundu. Bu envanter kaynak kodda tanımlanan davranışı gösterir; herhangi bir migration'ın canlıda çalıştığını kanıtlamaz.

## 2. Güvenlik açısından önemli nesneler

| Kaynak | Nesne / etki | Statik gözlem | Geçişte dikkat |
|---|---|---|---|
| 003 | `public.akcan_rol()` | E-posta/JSONB eşleştirmesi; boş liste `yonetici` döndürür | Kritik fail-open tarihsel davranış; geri getirilmemeli |
| 003 | `docs` RLS policies | Rol fonksiyonu üzerinden select/insert/update/delete | Rol fonksiyonu semantiği değişirse tüm policy etkilenir |
| 006 | `public.akcan_simdi_esitle()` | `akcan_rol() = 'yok'` değilse BizimHesap push/pull/hareket çağırır | Rol kapsamı ürün kararı; mevcut erişim davranışı ayrıca test edilmeli |
| 009 | `public.akcan_rol()` | E-posta tabanlı JSONB listesi; kayıt yoksa `yok` | Fail-closed iyileştirmesi, ancak UID modeli değil |
| 010 | `akcan_bh_kilit_al`, `akcan_bh_yama` | service_role için EXECUTE; BizimHesap alan koruma trigger'ı | Service-role ACL ve server path bağımlılıkları |
| 011 | `akcan_bh_yetki_koru` | Belge iptal/silme ve yeniden gönderim trigger'ı | `akcan_rol()` rol kararına bağlı |
| 012 | `akcan_sayi`, `akcan_tahsilat_koru` | Tahsilat/ödeme değişikliklerini rol ve geçmişle sınırlar | JWT email/rol claim'leri audit içeriğinde yer alıyor |
| 013 | `akcan_belge_kimlik_koru` | col/id ve data.id eşitliğini trigger ile korur | Kullanıcı yönetimi geçişinden bağımsız belge bütünlüğü |
| 014 | `akcan_bh_belirsiz_koru` | Belirsiz BizimHesap işlemlerinde yönetici kararı | `akcan_rol()` bağımlılığı |
| 015 | `akcan_bh_ekleme_koru` | Yeni belgeye BizimHesap kimliği/para alanı taşınmasını engeller | INSERT/upsert davranışı ve trigger sırası regresyon ister |

## 3. Rol bağımlılığı zinciri

`akcan_rol()` yalnızca giriş ekranı için değildir. En azından 003 RLS politikaları, 006 `akcan_simdi_esitle()`, 011 belge yetkisi, 012 tahsilat yetkisi ve 014 belirsiz işlem kararı kaynaklarında rol kontrolü vardır. Dolayısıyla UID rol kaynağına geçiş, yalnızca kullanıcı yönetimi Edge Function'ını değiştirmek olarak ele alınamaz.

Önerilen geçiş envanteri:
1. `akcan_rol()` çağrılarını repo genelinde tekrar ara ve her çağrı bağlamını sınıflandır.
2. RLS policy, trigger ve SECURITY DEFINER fonksiyonlarını ayrı ayrı kaydet.
3. Her çağrı için gereken rol setini (anon/authenticated/usta/kasiyer/yonetici/service_role) ürün sahibiyle teyit et.
4. Yeni UID fonksiyonu eski fonksiyonun imzasını korusa bile davranış değişikliğinin tüm çağrılara etkisini test et.
5. Eski rol fonksiyonunu kaldırmadan önce istemci, Edge, trigger, policy ve cron/job bağımlılıklarını kapat.

## 4. Güvenlik notları

- 003'ün boş liste halinde herkesi yönetici sayan kodu kaynakta hâlâ mevcuttur; 009 aynı fonksiyonu fail-closed olarak yeniden tanımlar. Hangi migration'ın canlıda etkin olduğu bu kaynak incelemesinden anlaşılamaz.
- 009 içinde kurulum e-posta adresi sabit metin olarak yer alır. Bu adres UID doğrulaması değildir ve yeni UID modelinde sahiplik kanıtı olarak kullanılmamalıdır.
- 010–015 fonksiyonlarının çoğu SECURITY DEFINER ve sabit `search_path = public` kullanır; ACL ve fonksiyon sahibi katalogdan kontrol edilmeden yalnızca kaynak metinle tam yetki değerlendirmesi yapılamaz.
- 006'daki `akcan_simdi_esitle()` için EXECUTE grant bu dosyada açıkça tanımlanmamıştır; önceki 027d-32 yetki matrisiyle birlikte grant/revoke kaynakları yeniden eşleştirilmelidir.
- Bu çalışma gerçek trigger/policy/fonksiyon kataloglarını sorgulamadı.

## 5. Açık kanıtlar ve durdurma koşulları

| Kanıt | Durum |
|---|---|
| Repo migration dosya listesi 001–015 | Kaynak ağacında görüldü |
| Geri dönüş dosya listesi 009–015 | Kaynak ağacında görüldü |
| Canlı migration history/checksum | Doğrulanmadı |
| Canlı fonksiyon imzası/owner/ACL | Doğrulanmadı |
| Canlı trigger/policy listesi | Doğrulanmadı |
| UID fonksiyonunun tüm çağrı noktaları | Tam çağrı grafiği henüz çıkarılmadı |

Migration drift, canlı nesne kataloğu ve migration SQL/checksum kaynakları doğrulanmadan migration yazımı/uygulaması yapılmaz. İki mevcut yönetici UID'si doğrulanmadan rol kaynağı değiştirilmez.

## 6. Sonuç

Bu statik inceleme, `akcan_rol()` fonksiyonunun birden fazla DB koruma katmanının ortak yetki bağımlılığı olduğunu teyit eder. Bir sonraki güvenli adım rollback dosyalarının kaynak etkisini ve geri alınamaz/yan etkili alanlarını belgelemektir.

**Sınır:** SQL çalıştırılmadı, migration oluşturulmadı/uygulanmadı, Auth veya rol değiştirilmedi, Edge deploy edilmedi, canlı/kopya Supabase'e bağlanılmadı, main'e işlem yapılmadı.
