# 027d-32 — SECURITY DEFINER RPC kullanım ve EXECUTE izin matrisi

**Tarih:** 9 Aralık 2026  
**Canlı proje:** `akcan-servis` / `amtgrdyongsmkrfdmhgq`  
**Durum:** SALT-OKUNUR ANALİZ TAMAMLANDI / GRANT VE FONKSİYON DEĞİŞİKLİĞİ YOK

## 1. Amaç ve kapsam

027d-29 canlı denetiminde Supabase Advisor tarafından authenticated rolüne açık dört SECURITY DEFINER fonksiyonu işaretlendi. Bu görevde fonksiyonların gerçek gövdeleri, ACL'leri, frontend çağrı noktaları ve kullanım amaçları okundu.

İncelenen fonksiyonlar:
- `public.akcan_rol()`
- `public.akcan_simdi_esitle()`
- `public.akcan_stok_izleme_baslangic()`
- `public.akcan_stok_tuketim(gun_sayisi integer)`

Bu görevde:
- SQL/DDL/DML çalıştırılmadı.
- EXECUTE grant/revoke yapılmadı.
- Fonksiyon gövdeleri değiştirilmedi.
- Frontend veya Edge Function deploy edilmedi.

## 2. Canlı ortak güvenlik özellikleri

Dört fonksiyonun tamamı:
- Owner: `postgres`
- `SECURITY DEFINER`
- `search_path=public`
- `PUBLIC EXECUTE=false`
- `anon EXECUTE=false`
- `authenticated EXECUTE=true`
- `service_role EXECUTE=true`

Public şema ACL'si ayrıca incelendi:
- `CREATE` yalnızca `pg_database_owner` için.
- `anon`, `authenticated`, `service_role` için yalnızca `USAGE`; CREATE yok.
- Bu nedenle sıradan API kullanıcılarının public şemasına nesne oluşturarak bu fonksiyonların unqualified adlarını gölgelemesi bu katalog ACL'siyle mümkün görünmüyor.

Bununla birlikte Supabase'in güncel güvenlik rehberi SECURITY DEFINER fonksiyonlarında mümkünse `SECURITY INVOKER` tercih edilmesini; DEFINER gerekiyorsa boş `search_path = ''` ve tüm nesne adlarının schema-qualified yazılmasını; EXECUTE izinlerinin de ayrı daraltılmasını öneriyor. Kaynak: https://supabase.com/docs/guides/database/functions

Bu dört fonksiyonun her birinde SECURITY DEFINER kullanım gerekçesi farklıdır; hepsine aynı revoke işlemi uygulanmamalıdır.

## 3. Fonksiyon bazında kullanım ve izin matrisi

| Fonksiyon | Frontend çağrısı | Gerçek davranış | Mevcut izin | Değerlendirme |
|---|---|---|---|---|
| `akcan_rol()` | Açılışta rol yükleme; kullanıcı listesi realtime değişiminde yeniden sorgu | JWT e-postasını `ayarlar/kullanicilar` listesiyle eşleştirip rol döndürür | authenticated + service_role | RLS policy'leri için temel yetki fonksiyonu; authenticated erişimi gerekli |
| `akcan_simdi_esitle()` | `bhEsitle` UI eylemi | `akcan_rol()='yok'` ise hata; aksi halde bh-push, bh-pull, bh-hareket çağırır | authenticated + service_role | İşlem başlatan RPC; tekrar çağrı ve yetki kapsamı gözden geçirilmeli |
| `akcan_stok_izleme_baslangic()` | Stok tüketim verisi yüklenirken | Yetkili rol varsa `stok_son.ilk` minimum zamanını döndürür | authenticated + service_role | Sınırlı metadata; authenticated erişimi makul |
| `akcan_stok_tuketim(integer)` | Stok tüketim raporu yüklenirken | Seçilen gün aralığında tüm stok/depo için toplam çıkışı döndürür; rol `yok` değilse | authenticated + service_role | Veri kapsamı ve parametre sınırı gözden geçirilmeli |

### 3.1 `akcan_rol()`

**Neden SECURITY DEFINER?**
- `public.docs` RLS policy'leri bu fonksiyonu çağırıyor.
- Rol listesi de aynı `docs` tablosunda tutuluyor.
- Fonksiyonun tabloyu RLS döngüsüne girmeden okuyabilmesi için ayrıcalıklı yürütme tasarımı kullanılmış.
- Frontend de `sb.rpc("akcan_rol")` çağırıyor.

**Mevcut izin kararı:**
- authenticated EXECUTE gerekli; kaldırılması uygulama açılışındaki rol tespitini ve docs RLS policy'lerini bozabilir.
- anon/PUBLIC EXECUTE kapalı kalmalı.
- service_role erişimi server-side işlemler için kalabilir.
- Fonksiyonun mevcut empty-list admin fallback'i 027d-29'da kritik blocker olarak doğrulandı. Bu konu grant değil, fonksiyon mantığı düzeltmesidir; 027d-30 planında ele alındı.

**Güvenli hedef:**
- Fail-closed rol mantığı.
- UID tabanlı rol bağlama tamamlandığında e-posta eşleştirmesini kaldırmak.
- Mümkünse `search_path = ''` ve `public.docs`, `auth.jwt()` gibi schema-qualified nesneler.
- Public API yüzeyinde kalması gerekiyorsa yalnızca authenticated/service_role erişimi.

### 3.2 `akcan_simdi_esitle()`

Canlı fonksiyon:
- `akcan_rol()='yok'` için `yetkisiz` exception üretir.
- `bh_cagir('bh-push')`, `bh_cagir('bh-pull')`, `bh_cagir('bh-hareket')` çalıştırır.
- `bh_cagir(text)` için authenticated EXECUTE kapalıdır; `akcan_simdi_esitle` SECURITY DEFINER olarak sahibi postgres yetkisiyle helper'ı çağırır.

**Risk değerlendirmesi:**
- Fonksiyon parametresiz ve sabit üç işi tetikliyor; kullanıcı kontrollü URL veya SQL girdisi almıyor.
- Buna rağmen herhangi bir listedeki rol (yonetici/usta/kasiyer) `akcan_rol()='yok'` değilse tüm BizimHesap eşitlemesini başlatabiliyor.
- Tekrarlı çağrı gereksiz push/pull/hareket trafiği ve dış sistem yükü oluşturabilir.
- İşlem yan etkili olduğu için yalnızca UI'da butonu gizlemek yeterli güvenlik değildir.

**Önerilen hedef:**
- Kullanım gerçekten tüm roller için tasarlanmışsa authenticated erişimi korunabilir; fakat server-side rate limit/cooldown, eşzamanlılık kilidi ve audit log eklenmeli.
- Eşitleme yalnızca yöneticinin işi ise fonksiyon içinde `akcan_rol()='yonetici'` şartı uygulanmalı; sadece frontend kontrolüne güvenilmemeli.
- Hangi rolün eşitleme başlatabileceği ürün kararı olarak onaylanmadan revoke veya rol şartı değiştirilmemeli.

### 3.3 `akcan_stok_izleme_baslangic()`

Canlı fonksiyon `akcan_rol() <> 'yok'` ise `stok_son` tablosundaki en eski `ilk` zamanını döndürür.

**Risk değerlendirmesi:**
- Yalnızca tek timestamp döndürür; stok miktarı veya maliyet döndürmez.
- Uygulama bunu stok tüketim raporunun başlangıç zamanını göstermek için çağırıyor.
- authenticated erişimi işlevsel olarak gerekli ve veri kapsamı düşük.

**Önerilen hedef:**
- authenticated EXECUTE korunabilir.
- SECURITY DEFINER gerekçesi ve boş search_path hardening'i dokümante edilmeli.
- `akcan_rol()` fail-closed düzeltmesiyle birlikte bilinmeyen kullanıcıya NULL dönmesi doğrulanmalı.

### 3.4 `akcan_stok_tuketim(gun_sayisi integer)`

Canlı fonksiyon:
- `stok_cikis` üzerinden `stok_id`, `depo`, `sum(cikis)` döndürür.
- `akcan_rol() <> 'yok'` şartı uygular.
- `gun_sayisi` parametresini gün sınırı olarak kullanır.
- Frontend `TUK_GUN` değerini gönderir.

**Risk değerlendirmesi:**
- Herhangi bir yetkili rol bütün stok/depo tüketim toplamlarını alabilir; fonksiyon rol bazında satır/depo filtresi uygulamıyor.
- Parametre için 1–400 aralığına dair doğrulama yok. Negatif veya aşırı büyük değer sorgunun mantığını değiştirir. Veri temizliği 400 günden eski satırları silse de parametre sınırı yine açık olmalı.
- SECURITY DEFINER nedeniyle sorgu fonksiyon sahibi yetkisiyle çalışır; stok_cikis tablosundaki RLS tek başına fonksiyon çıktısını sınırlamaz.

**Önerilen hedef:**
- Ürün kararı: usta/kasiyer tüm depo tüketimini görebilmeli mi? Bu açıkça onaylanmalı.
- Gerekliyse authenticated erişimi korunabilir; rol bazlı depo/iş kapsamı gerekiyorsa fonksiyon içinde uygulanmalı.
- `gun_sayisi` için güvenli aralık (ör. 1–400) zorunlu kılınmalı; geçersiz değer açık hata döndürmeli.
- Dönen veri tüm stok/depo toplamlarını içerdiğinden, salt EXECUTE izni bu verinin kapsamını daraltmaz.

## 4. Önerilen izin matrisi (henüz uygulanmadı)

| Fonksiyon | PUBLIC | anon | authenticated | service_role | Önerilen işlem |
|---|---|---|---|---|---|
| `akcan_rol()` | Kapalı | Kapalı | Açık | Açık | Mevcut ACL korunur; fail-closed/UID mantığı düzeltilir |
| `akcan_simdi_esitle()` | Kapalı | Kapalı | Ürün kararı | Açık | Eşitleme rolü ve rate limit kararı alınır; revoke henüz yok |
| `akcan_stok_izleme_baslangic()` | Kapalı | Kapalı | Açık | Açık | Mevcut ACL korunur |
| `akcan_stok_tuketim(integer)` | Kapalı | Kapalı | Ürün kararı | Açık | Parametre sınırı ve tüm depo verisi görünürlüğü kararlaştırılır |

**Önemli:** Supabase Advisor'ın authenticated SECURITY DEFINER uyarısı tek başına güvenlik açığının kanıtı değildir. Kritik olan fonksiyonun sahibi yetkisiyle hangi veriyi döndürdüğü veya hangi yan etkiyi başlattığı ve bu erişimin ürün gereksinimi olup olmadığıdır. Supabase rehberi de EXECUTE izninin satır/veri kapsamı sağlamadığını, fonksiyon gövdesinin ayrıca kullanıcı sahipliğini/rolünü denetlemesi gerektiğini vurgular.

## 5. Ortak hardening önerileri

1. `search_path=public` sabitlenmiş ve public şemada CREATE yalnızca `pg_database_owner` rolüne verilmiş; sıradan authenticated/anon CREATE yetkisi yok. Bu olumlu mevcut kontrol.
2. Yine de SECURITY DEFINER fonksiyonları `search_path = ''` ve schema-qualified adlarla yeniden yazmak daha güçlü ve Supabase'in önerdiği hedeftir.
3. Her fonksiyon için `PUBLIC` ve `anon` EXECUTE kapalı kalmalı; yeni fonksiyonlar için default privilege politikası ayrıca denetlenmeli.
4. SECURITY DEFINER owner'ı postgres olduğu için RLS bypass etkisi tasarımda açıkça kabul edilmeli.
5. Trigger-only fonksiyonlar RPC olarak açılmamalı; mevcut trigger fonksiyonlarının revoke'ları korunmalı.
6. `akcan_simdi_esitle` gibi yan etkili fonksiyonlarda audit, rate limit ve sunucu tarafı rol kontrolü olmalı.
7. Değişiklikler tek toplu revoke ile değil, fonksiyon bazında test edilerek yapılmalı.

## 6. Test kabul kriterleri

- [ ] anon/PUBLIC dört fonksiyonu da çağıramaz.
- [ ] authenticated rol `akcan_rol()` ile yalnızca kendi rolünü alır.
- [ ] bilinmeyen kullanıcı/bozuk liste fail-closed olur.
- [ ] `akcan_simdi_esitle` sadece onaylanan rollerce tetiklenir; ardışık çağrılar rate limit veya kilit ile kontrol edilir.
- [ ] stok başlangıç fonksiyonu yalnızca izinli kullanıcıya timestamp döndürür.
- [ ] stok tüketim fonksiyonu yalnızca onaylı rol kapsamındaki depo/stok verisini döndürür.
- [ ] gün parametresi 1–400 dışındaysa reddedilir.
- [ ] günlük stok, satış, tahsilat ve BizimHesap iş akışları bozulmaz.
- [ ] gerçek canlı yazma testi yapılmadan önce kopya/test ortamında bütün testler geçer.

## 7. Sonuç ve sonraki aşama

- Dört fonksiyonun authenticated EXECUTE erişimi canlı katalogdan doğrulandı.
- PUBLIC ve anon erişimi kapalı.
- `akcan_rol` RLS ve frontend için gerekli.
- `akcan_simdi_esitle` yan etkili ve tüm kayıtlı rollere açık; rol kapsamı ve rate limit kararı gerekli.
- `akcan_stok_izleme_baslangic` sınırlı timestamp döndürüyor; authenticated erişim makul.
- `akcan_stok_tuketim` tüm stok/depo toplamlarını döndürüyor; rol kapsamı ve parametre doğrulaması gerekli.
- Dört fonksiyonda SECURITY DEFINER ve search_path hardening'i değerlendirilmeli; toplu revoke yapılmamalı.

**027d-32 sonucu: PER-FUNCTION PERMISSION REVIEW COMPLETE / NO LIVE CHANGES.**

Sonraki mantıklı iş: 027d-33 UID tabanlı kullanıcı yönetimi veri modeli ve Edge Function API sözleşmesi. 027d-30 fail-closed rol mantığı bu tasarımla birlikte uygulanabilir hale getirilmelidir.
