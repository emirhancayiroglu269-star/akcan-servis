# 027d-33 — UID tabanlı kullanıcı yönetimi: veri modeli ve Edge Function API sözleşmesi

**Tarih:** 9 Aralık 2026  
**Dal:** `docs/akcan-guvenlik-durum-027d`  
**Durum:** Tasarım / uygulama sözleşmesi. Canlı değişiklik değildir.

## 1. Amaç ve doğrulanmış mevcut durum

Yetki anahtarı e-posta metni değil Supabase Auth UID olmalıdır. Repo'daki `supabase/functions/kullanici-yonet/index.ts` incelendi:
- Actor kullanıcı e-posta üzerinden tanımlanıyor, rol `akcan_rol()` ile kontrol ediliyor.
- `createUser` hatasında `already/registered/exists` metni özel kabul edilip e-posta rol listesine eklenebiliyor; bu, mevcut Auth hesabının daveti kabul ettiğini veya UID sahipliğini kanıtlamaz.
- Roller e-posta ile saklanıyor.
- Kaldırma işlemi ilk 1000 Auth kullanıcısını tarayıp e-posta ile Auth hesabı buluyor.
- DB rol listesi yazımı ile Auth silme atomik değil.
- CORS `*`; yanıt kullanıcı listesini döndürüyor.

Canlı sürümün bu davranışla eşleştiği önceki salt-okunur denetimde kaydedildi. Bu belge hiçbir canlı davranışı değiştirmez.

## 2. Hedef veri modeli

Önerilen ilişkisel model; isimler taslaktır, doğrudan migration olarak uygulanamaz.

### `app_users`
| Alan | Kural | Açıklama |
|---|---|---|
| `auth_uid` | UUID, PK, NOT NULL | Supabase Auth UID; tek kimlik anahtarı |
| `email_snapshot` | text, nullable | Bilgi amaçlı e-posta; rol anahtarı değil |
| `display_name` | text | Görünen ad |
| `role` | CHECK | `yonetici`, `usta`, `kasiyer` |
| `status` | CHECK | `pending`, `active`, `disabled`, `pending_removal`, `removed`, `auth_action_failed` |
| `version` | bigint | CAS / eşzamanlılık sürümü |
| `created_at`, `updated_at` | timestamptz | Sunucu zamanı |
| `created_by_uid`, `updated_by_uid` | UUID | Actor UID; JWT'den sunucu belirler |

- UID benzersizdir; aynı UID için ikinci aktif kayıt açılamaz.
- E-posta değişimi UID'yi değiştirmez. Aynı e-posta metni farklı UID'ye rol devretmez.
- İstemci actor UID, status, version ve audit alanlarını belirleyemez.
- Mevcut iki yönetici UID'si Auth kaynağından doğrulanır; e-posta eşleşmesinden tahmin edilmez.

### `user_invites`
Alanlar: `id`, `token_hash` (UNIQUE), `email_snapshot`, `role`, `expires_at`, `accepted_by_uid`, `accepted_at`, `revoked_at`, `created_by_uid`, `idempotency_key`.

Davet token'ı kriptografik olarak rastgele, tek kullanımlık ve kısa ömürlüdür; DB'de yalnızca hash'i tutulur. Kabul akışında token, doğrulanmış oturum UID'si ve Auth e-posta doğrulaması aynı DB transaction'ında denetlenir. Mevcut Auth hesabına `createUser already exists` hatası üzerinden rol verilmez; davet, kişinin kendi oturumuyla kabul edilmelidir.

### `user_admin_audit`
Append-only kayıt: operation_id, actor_uid, target_uid, işlem, eski/yeni rol-durum-version, zaman ve güvenli sonuç kodu. Token, parola, JWT veya secret kaydedilmez. İstemci audit yazamaz/değiştiremez/silemez.

## 3. Atomik DB işlem sözleşmesi

Önerilen RPC adları (henüz mevcut nesne değildir):
- `admin_invite_create(email, role, idempotency_key)`
- `admin_invite_accept(token)`
- `admin_user_role_set(target_uid, role, expected_version, idempotency_key)`
- `admin_user_disable(target_uid, expected_version, idempotency_key)`
- `admin_user_enable(target_uid, expected_version, idempotency_key)`
- `admin_user_removal_begin(target_uid, expected_version, idempotency_key)`
- `admin_user_removal_finalize(operation_id, auth_result)`
- `admin_user_reconcile(operation_id)`

Kurallar:
1. Actor UID yalnızca doğrulanmış JWT `sub` / `auth.uid()` üzerinden alınır; body'deki actor alanı reddedilir/yok sayılır.
2. Aktif yönetici kontrolü DB transaction'ında yapılır; UI/Edge kontrolü tek başına yeterli değildir.
3. Hedef kullanıcı UID ile seçilir; e-posta üzerinden rol değiştirme veya silme yapılmaz.
4. Rol allowlist dışındaysa reddedilir.
5. `expected_version` uyuşmazsa değişiklik yapılmadan 409 eşdeğeri döner; başarılı işlem version'ı bir artırır.
6. Aynı idempotency key + aynı payload önceki sonucu döndürür; aynı key + farklı payload reddedilir.
7. Son aktif yöneticinin rolünü düşürme/devre dışı bırakma/kaldırma transaction kilidi altında reddedilir.
8. Sahip hesabı sıradan yönetici RPC'siyle devredilemez veya kaldırılamaz.
9. Değişiklik ve audit kaydı aynı transaction'da commit edilir.
10. PUBLIC/anon EXECUTE kapalıdır. SECURITY DEFINER gerekiyorsa sabit/boş search_path, tam şema adları, dar sahiplik ve açık grant kullanılır; mümkünse SECURITY INVOKER tercih edilir.

## 4. Edge Function HTTP API

Endpoint `POST /functions/v1/kullanici-yonet` kalabilir; yalnızca allowlist operation'ları kabul edilir.

Davet örneği:
```json
{"operation":"invite_create","request_id":"uuid","email":"invitee@example.com","role":"usta"}
```

UID hedefli rol değişimi:
```json
{"operation":"role_set","request_id":"uuid","target_uid":"00000000-0000-0000-0000-000000000000","role":"kasiyer","expected_version":4}
```

Actor UID, rol, Auth kullanıcı listesi ve durum istemciden alınmaz. Yanıt yalnızca işlem kimliği, güvenli durum kodu, maskelenmiş hedef UID, role/status ve version döndürür. Tam kullanıcı listesi, tam Auth yanıtı, JWT, token ve secret dönülmez.

| HTTP | Kod | Durum |
|---|---|---|
| 200 | `OK` | Başarılı / idempotent tekrar |
| 400 | `INVALID_REQUEST` | Şema, operation veya rol geçersiz |
| 401 | `UNAUTHENTICATED` | Oturum yok/geçersiz |
| 403 | `FORBIDDEN` | Aktif yönetici değil |
| 404 | `TARGET_NOT_FOUND` | UID hedefi yok |
| 409 | `VERSION_CONFLICT`, `LAST_ADMIN`, `IDEMPOTENCY_CONFLICT` | Çakışma/koruma |
| 410 | `INVITE_EXPIRED`, `INVITE_USED` | Davet süresi dolmuş/kullanılmış |
| 502/503 | `AUTH_PROVIDER_ERROR` | Auth API hatası; operasyon uzlaştırılmalı |

CORS gerçek uygulama origin'lerinin allowlist'i olmalıdır; `*` bırakılmaz. CORS kimlik doğrulama veya yetkilendirme yerine geçmez.

## 5. Auth Admin API ve Postgres tutarlılığı

Auth Admin API ile Postgres tek atomik transaction paylaşmaz. Kullanıcı kaldırma saga olarak yürütülür:
1. DB'de `pending_removal` yapılır, uygulama erişimi derhal kapatılır ve operasyon kaydı açılır.
2. Auth Admin API hedef UID ile çağrılır; e-posta taraması yapılmaz.
3. Başarı veya “zaten yok” sonucu idempotent kaydedilir, durum `removed` olur.
4. Sağlayıcı hatasında kullanıcı disabled kalır; `auth_action_failed` ve retry bilgisi yazılır.
5. Uzlaştırma aynı operation_id ile tekrarlanır; otomatik rol yükseltme yapılmaz.

## 6. İki mevcut yöneticiyi koruyan geçiş sırası

1. Salt-okunur Auth envanteri ve mevcut rol listesinin yedeği.
2. İki yöneticinin UID'sini doğrudan Auth kaynağından doğrulama; e-posta/UID tahmini yapmama.
3. Her iki hesapla ayrı ayrı gerçek oturum ve yönetici erişimi testi.
4. İki UID'yi yeni modele bağlama; her ikisi de doğrulanmadan eski rol yolunu kaldırmama.
5. Davet, UID, CAS, son yönetici ve Auth API kesinti testlerini izole ortamda yürütme.
6. Eski UI/Edge çağrıları ve JSONB bağımlılıkları envanteri; kademeli geçiş.
7. Yalnızca ayrıca onaylanan bakım penceresinde migration ve Edge deploy.
8. İki yöneticiyle kabul testi; satış, tahsilat, iş emri, stok, kasa ve BizimHesap regresyon testi.
9. Geri dönüş planı; herkesi yönetici yapan eski davranış hiçbir koşulda geri getirilmez.

## 7. Kabul testleri

- Anonim, usta, kasiyer, disabled ve geçersiz JWT yönetim RPC'sini çağıramaz.
- Sahte actor UID kabul edilmez; JWT sub esas alınır.
- E-posta değişimi UID'yi değiştirmez; aynı e-posta başka UID'ye rol taşımaz.
- Auth `createUser already exists` hatası rol ataması yapmaz.
- Davet yalnızca doğru token + doğru doğrulanmış UID + doğrulanmış e-posta ile bir kez kabul edilir.
- Süresi geçmiş/iptal edilmiş/kullanılmış token reddedilir.
- UID çakışması, CAS çakışması ve son yönetici koruması çalışır.
- Auth API hatasında uygulama erişimi kapalı kalır; retry çift işlem oluşturmaz.
- Audit aynı transaction'da yazılır ve istemci tarafından değiştirilemez.
- İki mevcut yönetici ayrı ayrı yönetici erişimini sürdürebilir.
- Günlük ERP ve BizimHesap akışları regresyonsuz çalışır.

## 8. Açık ürün kararları

- Yönetici dışındaki rollerin kullanıcı yönetim ekranına erişimi (öneri: kapalı).
- Davet geçerlilik süresi ve e-posta gönderim sağlayıcısı.
- Sahip hesabı ve kurtarma prosedürünün çok adımlı onay gereksinimi.
- Kaldırmada Auth hesabını silmek mi, yalnızca disabled tutmak mı (öneri: önce disabled).
- `docs/ayarlar/kullanicilar` JSONB kaydının salt-okunur uyumluluk dönemi.
- 027d-32'de açık bırakılan `akcan_simdi_esitle()` ve `akcan_stok_tuketim(integer)` rol kapsamı.

## 9. Sonraki aşamalar

- **027d-34:** Kullanıcı yönetimi istemci bağımlılıkları ve eski JSONB geçiş envanteri.
- **027d-35:** İzole test matrisi ve iki yönetici dahil kabul/regresyon prova planı.
- **027d-36:** Migration/Edge dağıtım ve geri dönüş runbook'u; canlı migration drift'i çözülmeden uygulama komutu verilmez.

**Onay gerektiren sınır:** SQL/migration, Auth kullanıcı/rol değişikliği, Edge deploy, Supabase ayarı veya main merge bu belgeyle yetkilendirilmiş değildir.

## 10. İncelenen kaynaklar
- `docs/security/027d-26-uid-atomik-kullanici-yonetimi.md`
- `docs/security/027d-27-kullanici-rol-bagimlilik-envanteri.md`
- `docs/security/027d-29-canli-supabase-salt-okunur-denetim-bulgulari.md`
- `docs/security/027d-30-akcan-rol-fail-closed-duzeltme-plani.md`
- `docs/security/027d-31-canli-migration-repo-drift-eslemesi.md`
- `docs/security/027d-32-security-definer-rpc-izin-matrisi.md`
- `supabase/functions/kullanici-yonet/index.ts`
- `supabase/migrations/009_guvenlik_yonetici.sql`
- `supabase/migrations/010_bh_kilit.sql`
- `supabase/migrations/011_bh_yetki.sql`


## 11. API sözleşmesi için uygulama öncesi netleştirmeler

Bu bölüm mevcut tasarımın belirsiz kalan noktalarını daraltır; yeni bir canlı API tanımı veya uygulama izni değildir.

### 11.1 Ortak istek zarfı

- Yalnızca `POST` ve JSON kabul edilir; bilinmeyen alanlar sessizce yok sayılmak yerine şema hatası üretir.
- `request_id` UUID biçiminde zorunludur ve sunucu tarafındaki idempotency kaydıyla ilişkilendirilir.
- `Authorization: Bearer` oturumu Supabase tarafından doğrulanır. İstek gövdesinden actor, actor rolü, Auth UID listesi, status, version veya audit alanı alınmaz.
- Body boyutu, alan uzunlukları ve JSON derinliği sınırlanır; e-posta yalnızca davet iletişim adresidir.
- GET, OPTIONS dışındaki methodlar ve desteklenmeyen operation adları reddedilir.

### 11.2 Operation bazında zorunlu alanlar

| Operation | Zorunlu alanlar | Sunucu tarafı koşul |
|---|---|---|
| `invite_create` | `request_id,email,role` | Aktif yönetici; rol allowlist; normalize edilmiş e-posta; aynı davet için idempotency |
| `invite_accept` | `request_id,token` | Geçerli oturum; doğrulanmış e-posta; token hash eşleşmesi; tek kullanım |
| `role_set` | `request_id,target_uid,role,expected_version` | Aktif yönetici; UID hedefi; CAS; son yönetici ve sahip koruması |
| `user_disable` | `request_id,target_uid,expected_version` | Aktif yönetici; CAS; son yönetici koruması |
| `user_enable` | `request_id,target_uid,expected_version` | Aktif yönetici; CAS; kaldırma/audit durumlarıyla çelişmeme |
| `removal_begin` | `request_id,target_uid,expected_version` | Aktif yönetici; erişimi atomik kapatma; son yönetici koruması |
| `removal_status` | `request_id,operation_id` | Yalnızca yetkili yönetici; minimum durum alanları |
| `reconcile` | `request_id,operation_id` | Dar yetkili sunucu süreci; kullanıcı istemcisi Auth sonucunu taklit edemez |

`removal_finalize` ve `reconcile` için Auth sonucunun istemci tarafından gönderilmesi kabul edilmez. Auth Admin çağrısının sonucu güvenilir sunucu yürütme bağlamından alınmalı; aksi halde istemci sahte başarı bildirerek kullanıcıyı yanlışlıkla `removed` durumuna taşıyabilir.

### 11.3 Yanıt zarfı

Başarılı yanıtın asgari biçimi:

```json
{
  "ok": true,
  "request_id": "uuid",
  "operation_id": "uuid",
  "code": "OK",
  "result": {
    "target_uid_masked": "…7f2a",
    "role": "usta",
    "status": "active",
    "version": 5
  }
}
```

- Davet oluşturma yanıtı token'ı veya token hash'ini döndürmez.
- UID maskesi yalnızca arayüz korelasyonu içindir; UID'nin kendisi yalnızca yetkili yönetici listeleme sözleşmesinde ve gerekli olduğunda verilir.
- Listeleme ayrı bir yönetici operation'ı olmalı; sayfalama, alan allowlist'i ve maksimum sayfa boyutu tanımlanmalıdır.
- Sağlayıcı hata metni, SQL detayı, stack trace, JWT, token veya secret yanıt gövdesine konmaz.
- İstemci, HTTP status ile sabit `code` alanını birlikte değerlendirir; serbest metin hata mesajını program akışı için kullanmaz.

### 11.4 Davet ve e-posta sahipliği

- Davet e-postasının gönderilmiş olması kullanıcıya rol verildiği anlamına gelmez.
- Davet kabulünde oturum UID'si ve doğrulanmış Auth e-postası, davetin hedef e-postasıyla normalize edilerek eşleşmelidir.
- Aynı e-posta ile birden çok Auth UID görülürse otomatik seçim yapılmaz; davet kabulü reddedilir ve yönetici incelemesine bırakılır.
- E-posta değişimi, mevcut UID'nin profil snapshot'ını günceller; rolü başka UID'ye taşımaz.
- Davet iptali, token hash'i ve davet kaydı üzerinden yapılır; daha önce kabul edilmiş davet tekrar kullanılamaz.

### 11.5 Yönetici kurtarma ve iki mevcut yönetici

- İki mevcut yöneticinin UID değerleri bu belgede veya istemciye açık konfigürasyonda sabitlenmez.
- UID'ler yalnızca yetkili Auth envanterinden doğrulanmalı; bu belgeye kişisel e-posta/UID çifti kopyalanmamalıdır.
- Geçiş kontrol listesinde iki hesap için ayrı ayrı doğrulama kanıtı tutulur; birinin testi diğerinin yerine geçmez.
- Sahip/kurtarma işlemi normal kullanıcı yönetimi endpoint'inden ayrıdır; çok adımlı, kayıtlı ve ayrı onaylı süreç olmadan sahiplik devri yapılmaz.
- Son aktif yönetici kontrolü yalnızca UI'da değil, aynı transaction içinde kilit altında yapılır.

### 11.6 Sürüm ve geçiş uyumluluğu

- `version` monoton artar; rol/status değişikliğinde ve yönetim açısından önemli her profil değişikliğinde artış politikası tek biçimde uygulanır.
- Eski `islem: ekle/rol/cikar` payload'ları UID endpoint'inde açıkça reddedilir; eski e-posta tabanlı payload'a sessiz fallback yapılmaz.
- Yeni istemci ile eski Edge Function veya eski istemci ile yeni Edge Function kombinasyonları için sürüm kapısı belirlenmeden rollout başlatılmaz.
- JSONB `ayarlar/kullanicilar` geçişte çift yazılan ikinci rol kaynağı olamaz; salt-okunur uyumluluk ve kaldırma tarihi ayrı kararlaştırılır.

### 11.7 Bu sözleşmenin doğrulama durumu

- Veri modeli ve operation alanları dokümantasyon seviyesinde gözden geçirildi.
- SQL/RPC, Edge Function veya istemci uygulaması bu çalışmada değiştirilmedi.
- PGlite/Edge/Auth testleri bu otomasyon çalışmasında çalıştırılmadı.
- Canlı veya kopya Supabase'e bağlanılmadı; iki mevcut yöneticinin UID'si veya oturumları yeniden sorgulanmadı.
- Davet sağlayıcısı, token ömrü, sahip/kurtarma politikası ve rol bazlı yönetim yetkileri uygulama öncesi ürün kararı olarak açık kalır.
