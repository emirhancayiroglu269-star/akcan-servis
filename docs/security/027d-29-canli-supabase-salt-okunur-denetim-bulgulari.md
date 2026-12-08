# 027d-29 — Canlı Supabase salt-okunur denetim bulguları

**Tarih:** 9 Aralık 2026  
**Hedef:** `akcan-servis` / `amtgrdyongsmkrfdmhgq`  
**Dal:** `docs/akcan-guvenlik-durum-027d`  
**Önceki aşama:** 027d-28 — Salt-okunur katalog ve kullanıcı envanteri denetim planı  
**Durum:** CANLI SALT-OKUNUR DENETİM TAMAMLANDI / GÜVENLİ UYGULAMA İÇİN BLOCKER VAR

## 1. Yürütme kapsamı

Kullanıcının açık onayıyla yalnızca canlı Supabase projesinde salt-okunur proje metadata'sı ve SELECT tabanlı katalog sorguları çalıştırıldı.

Yapılanlar:
- Proje adı, ref, durum ve PostgreSQL sürümü okundu.
- Migration listesi, public tablo şemaları/satır sayıları, extension listesi ve Edge Function metadata'sı okundu.
- Supabase security issues/linter bulguları okundu.
- PostgreSQL catalog üzerinden fonksiyon ACL/owner/security-definer/search_path, RLS policy, trigger ve tablo grant envanteri okundu.
- Auth kullanıcı sayısı, maskelenmiş e-posta, UID öneki ve e-posta doğrulama/ban/silme durumu okundu.
- `ayarlar/kullanicilar` uygulama kayıtları Auth kullanıcılarıyla e-posta üzerinden salt-okunur karşılaştırıldı; rapora tam e-posta veya tam UID alınmadı.
- Canlı `kullanici-yonet` Edge Function kaynak kodu okundu ve GitHub dalındaki kaynakla davranışsal olarak karşılaştırıldı.

Yapılmayanlar:
- Hiçbir INSERT/UPDATE/DELETE/DDL çalıştırılmadı.
- Migration uygulanmadı; Edge Function deploy edilmedi.
- Auth kullanıcıları, roller, şifreler veya oturumlar değiştirilmedi.
- Secret değerleri okunmadı.
- Main branch veya canlı kod değiştirilmedi.

## 2. Proje ve migration envanteri

### Proje durumu

| Alan | Canlı değer |
|---|---|
| Proje | `akcan-servis` |
| Project ref | `amtgrdyongsmkrfdmhgq` |
| Durum | `ACTIVE_HEALTHY` |
| Bölge | `eu-central-1` |
| PostgreSQL | 17.12 |

### Migration history

Canlı Supabase migration API'si **12 kayıt** döndürdü:

1. `20261117142119` — `akcan_servis_init`
2. `20261117142138` — `akcan_gizli_ayarlar`
3. `20261117142352` — `akcan_cron`
4. `20261117180933` — `akcan_bh_ekstre`
5. `20261117193530` — `akcan_bh_hareket_cron`
6. `20261117195321` — `akcan_roller`
7. `20261117201944` — `akcan_maliyet_koruma`
8. `20261117202906` — `akcan_alislar`
9. `20261117203444` — `akcan_fonksiyon_yetkileri`
10. `20261118053609` — `akcan_yedek`
11. `20261118053903` — `akcan_stok_gunluk`
12. `20261118070509` — `akcan_stok_cikis`

GitHub inceleme dalında `001`–`015` olmak üzere **15 migration dosyası** mevcut. Canlı migration history'deki 12 kayıt ile repo dosyaları bire bir aynı adlandırma/sürüm biçiminde değil. Bunların bazıları birden fazla dosyayı birleştiriyor olabilir; yalnızca adlara bakarak hangi dosyanın uygulanmış olduğu söylenemez.

**Bulgu M29-01 — Migration eşlemesi açıklanmadı (BLOCKER).**  
Canlı 12 kayıt ile repo 15 dosya arasında güvenilir eşleme hazırlanmalı. Migration history'yi elle değiştirme, `db push`, migration tekrar uygulama veya otomatik drift düzeltmesi yapılmamalı.

## 3. Public tablo, RLS, policy ve grant bulguları

Canlı public şemasında 5 tablo bulundu; hepsinde RLS etkin:

| Tablo | Satır sayısı | RLS | Policy sayısı |
|---|---:|---|---:|
| `docs` | 13.860 | Açık | 4 |
| `akcan_gizli` | 2 | Açık | 0 |
| `bh_ekstre` | 189 | Açık | 0 |
| `stok_son` | 10.454 | Açık | 0 |
| `stok_cikis` | 328 | Açık | 0 |

- Dört policy yalnızca `public.docs` tablosunda: SELECT, INSERT, UPDATE, DELETE.
- `akcan_gizli`, `bh_ekstre`, `stok_son`, `stok_cikis` tablolarında policy yok.
- Bu dört tablo için katalogda doğrudan tablo grant'leri `postgres` ve `service_role` için görünüyor; anon/authenticated grant'i görünmedi. RLS + policy yokluğu birlikte, bu rollerin doğrudan satır erişimini varsayılan olarak engeller.
- `docs` için anon ve authenticated rollerine tablo düzeyinde SELECT/INSERT/UPDATE/DELETE dahil grant'ler var. Ancak mevcut dört policy yalnızca authenticated rolüne tanımlı; anon için eşleşen policy yok. RLS etkin olduğundan grant tek başına satır erişimi vermez. Yine de gereksiz anon grant'leri ayrı bir daraltma adayıdır; bu aşamada değiştirilmedi.
- Hiçbir public tablonun FORCE ROW LEVEL SECURITY ayarı açık görünmedi. Tablo sahibi/postgres gibi bypass yetkili roller için bu durum beklenen bir Postgres özelliği olabilir; servis erişim tasarımı ayrıca değerlendirilmelidir.

**Bulgu M29-02 — RLS policy'siz tabloların erişim modeli belgelenmeli (GAP).**  
Şu an katalogda bu dört tabloya anon/authenticated grant görünmemesi doğrudan API erişimini sınırlıyor. Yine de hangi servislerin service_role kullandığı ve bu tabloların bilinçli olarak yalnızca sunucu tarafından mı erişildiği teyit edilmeli. Bu bulgu tek başına veri sızıntısı kanıtı değildir.

**Bulgu M29-03 — docs anon grant'i gereğinden geniş olabilir (GAP).**  
Anon rolünde tablo grant'i var, fakat RLS policy yok. İhtiyaç yoksa ileride kontrollü olarak revoke planlanabilir; canlı grant değiştirilmedi.

## 4. Kritik rol fonksiyonu bulgusu

Canlı `public.akcan_rol()` fonksiyonunun gerçek tanımı:

- `RETURNS text`
- `LANGUAGE sql`
- `STABLE`
- `SECURITY DEFINER`
- `search_path=public`
- Owner: `postgres`
- EXECUTE: `postgres`, `authenticated`, `service_role`; anon/PUBLIC ACL görünmüyor.

Fonksiyonun mevcut davranışı:
1. `ayarlar/kullanicilar` satırı yoksa veya `data.liste` boşsa `yonetici` döndürüyor.
2. Liste doluysa JWT e-postasını listedeki `eposta` ile karşılaştırıyor.
3. Eşleşme yoksa `yok` döndürüyor.

Bu, repodaki 009 güvenlik migration dosyasında tarif edilen davranışla çelişiyor: 009, boş liste fallback'ini kaldırıp bilinmeyen kullanıcıya `yok` döndürmeyi amaçlıyor.

**Bulgu M29-04 — Herkese yönetici fallback'i canlıda mevcut (CRITICAL BLOCKER).**  
Uygulama kullanıcı listesi kaydı silinir veya liste boşalırsa, authenticated bir oturum `akcan_rol()` üzerinden yönetici rolü alabilir. Şu anki liste dolu olduğu için bu fallback normal akışta tetiklenmiyor; ancak tehlikeli koşul canlı fonksiyon gövdesinde duruyor. Bu, yalnızca teorik repo bulgusu değil, canlı katalogdan doğrulanmış bir koşullu yetki yükseltme açığıdır.

**Bu aşamada düzeltme yapılmadı.** Fonksiyonun değiştirilmesi, geçiş sıralaması, geri dönüş ve iki yönetici erişim testi tasarlanmadan uygulanmamalıdır. Önce kontrollü düzeltme planı ve test kanıtı hazırlanmalıdır.

## 5. Auth kullanıcıları ve iki yönetici eşleşmesi

Canlı `auth.users` sayısı **2**.

Her iki hesap:
- E-posta doğrulaması tamamlanmış.
- Banlı değil.
- Silinmiş değil.
- `ayarlar/kullanicilar` listesindeki iki yönetici kaydıyla e-posta üzerinden bire bir eşleşiyor.
- Her eşleşmede Auth UID eşleşme sayısı 1.

Rapor ve kullanıcıya gösterim için UID'ler yalnızca 8 karakterlik önekle maskelendi:
- Yönetici A: `feabf446…`
- Yönetici B: `cd49cd84…`

E-posta adresleri de maskeli tutuldu. Tam UID/e-posta bu belgeye yazılmadı.

**Bulgu M29-05 — İki yönetici için Auth eşleşmesi doğrulandı (PASS, sınırlı kapsam).**  
Auth hesabı ↔ uygulama rol kaydı e-posta karşılaştırmasıyla iki ayrı UID'ye bire bir eşleşiyor. Bu, iki yöneticinin aynı kişi veya hesap olduğu anlamına gelmez; UID'ler ayrı. Ancak bu denetim, iki kişinin bizzat oturum açıp yeni modelle giriş yapabildiğini veya sahiplik onayını kanıtlamaz. Canlıda hiçbir rol/UID kaydı değiştirilmedi.

## 6. Canlı kullanıcı yönetimi Edge Function

Canlı `kullanici-yonet`:
- Durum: ACTIVE
- Sürüm: 1
- `verify_jwt=true`
- CORS: `Access-Control-Allow-Origin: *`
- Yetki kontrolü: JWT kullanıcısının e-postası + `akcan_rol()`
- Kullanıcı listesi: `docs(ayarlar/kullanicilar)` JSONB
- Auth Admin işlemleri: service_role client.

Canlı kaynakta doğrulanan davranışlar:
1. Actor UID yerine oturum e-postası kullanılıyor.
2. Hedef kullanıcı e-posta ile bulunuyor; UID tabanlı kayıt yok.
3. `createUser` hata mesajı `already/registered/exists` içerirse hata yok sayılıyor ve e-posta rol listesine eklenebiliyor. Mevcut Auth hesabının daveti kabul ettiği veya hedef kişinin o hesap olduğu kanıtlanmıyor.
4. Kullanıcı çıkarma işleminde Auth listesi yalnızca ilk 1000 kullanıcıyla taranıyor; hedef e-posta ile bulunup Auth hesabı siliniyor.
5. Auth silme ile docs listesi güncellemesi tek transaction değil. Kısmi başarısızlıkta Auth/uygulama listesi tutarsız kalabilir.
6. Kullanıcı listesi yazımı docs upsert ile yapılıyor; version/CAS/idempotency RPC görünmüyor.
7. CORS wildcard `*`.

GitHub dalındaki `supabase/functions/kullanici-yonet/index.ts` ile canlı sürümün temel yetki ve e-posta tabanlı işlem davranışı aynı. Canlı sürüm 1; UID tabanlı yeni akış deploy edilmemiş.

**Bulgu M29-06 — Kullanıcı yönetimi UID tabanlı değil (BLOCKER).**  
027d-26 tasarımına geçmeden önce mevcut endpoint için uyumlu geçiş sözleşmesi ve iki yönetici koruması uygulanabilir hale getirilmelidir.

**Bulgu M29-07 — Var olan e-posta hesabı hatası rol atama yolunu açabilir (HIGH).**  
Auth hesabı zaten varsa `createUser` hata mesajını yok sayıp rol listesine eklemek, davet kabulü/UID sahipliği kanıtı değildir. Yeni akışta bu davranış kaldırılmalı.

**Bulgu M29-08 — CORS wildcard ve Auth silme sırası (GAP/HIGH).**  
CORS allowlist'e daraltılmalı. Auth silme ve docs rol kaydı arasında idempotent durum makinesi kurulmalı. Bu değişiklikler kod/DB geçişi gerektirir; bu aşamada yapılmadı.

## 7. Security advisor bulguları

Canlı security checks sonucu:

| Bulgu | Etki | Seviye |
|---|---|---|
| Leaked password protection disabled | Sızdırılmış parolaların kontrolü kapalı | Warning |
| Authenticated SECURITY DEFINER callable | 4 fonksiyon | Warning |
| Extension in public | `pg_net` public şemasında | Warning |
| RLS enabled no policy | 4 tablo | Info |

Authenticated rolünün çalıştırabildiği SECURITY DEFINER fonksiyonlar:
- `public.akcan_rol()`
- `public.akcan_simdi_esitle()`
- `public.akcan_stok_izleme_baslangic()`
- `public.akcan_stok_tuketim(gun_sayisi integer)`

Bunların bazıları uygulamanın beklenen RPC yüzeyi olabilir. Uyarı tek başına hepsinin kaldırılması gerektiğini göstermez. Her fonksiyonun girdileri, döndürdüğü veri, iç yetki kontrolü ve gerekli kullanıcı rolleri ayrı incelenmelidir. Hepsinin owner'ı `postgres`, search_path'i `public`, SECURITY DEFINER olduğu doğrulandı.

## 8. Sonuç ve karar

### Kesinleşenler
- Canlı proje doğru hedef olarak tespit edildi.
- Canlı migration history 12 kayıt.
- Repoda 15 migration dosyası var; bire bir eşleme henüz yok.
- Canlı `akcan_rol()` boş/eksik kullanıcı listesinde `yonetici` döndürüyor.
- İki Auth hesabı, uygulama listesinde iki yönetici kaydıyla bire bir UID eşleşmesine sahip.
- Canlı `kullanici-yonet` sürümü 1 ve e-posta tabanlı; UID tabanlı değil.
- Dört SECURITY DEFINER RPC authenticated rolüne açık.
- Dört RLS etkin tablo policy'siz; katalogda anon/authenticated table grant'i görünmüyor.
- Leaked password protection kapalı.

### UID migration öncesi zorunlu BLOCKER'lar
1. Canlı `akcan_rol()` empty-list admin fallback'i güvenli biçimde kaldırılmalı; ancak mevcut iki yönetici kilitlenmeyecek şekilde.
2. 12 canlı migration kaydı ile 15 repo dosyası arasında güvenilir eşleme hazırlanmalı.
3. Kullanıcı yönetimi Edge Function UID tabanlı geçiş için tasarlanmalı; duplicate-email rol ekleme davranışı kaldırılmalı.
4. İki yönetici için ayrı ayrı gerçek oturum/erişim testi ve kurtarma planı olmalı.
5. SECURITY DEFINER RPC'lerinin dördü için gerekli/istenmeyen EXECUTE matrisi çıkarılmalı.

### 027d-30 önerisi

**027d-30 — Canlı rol fonksiyonu acil güvenlik düzeltmesi için değişiklik öncesi plan ve doğrulama sözleşmesi.**

Bu aşama:
- 009 migration hedef davranışını ve canlı fonksiyon farkını teknik olarak eşler.
- İki mevcut yöneticiyi kilitlemeden fallback'i kapatacak sıralamayı tasarlar.
- Uygulama öncesi/sonrası test sorgularını ve rollback sınırlarını belirler.
- SECURITY DEFINER RPC izinlerini ayrı ayrı değerlendirir.
- Henüz SQL veya Edge Function deploy etmez.

**027d-29 sonucu: LIVE READ-ONLY AUDIT COMPLETE / SECURITY BLOCKERS CONFIRMED / NO CHANGES APPLIED.**
