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
