const fs = require("fs");
const path = require("path");
const assert = require("assert");

const root = path.join(__dirname, "..");
const migration = fs.readFileSync(path.join(root, "supabase/migrations/009_uid_role_authorization.sql"), "utf8");
const edge = fs.readFileSync(path.join(root, "supabase/functions/kullanici-yonet/index.ts"), "utf8");
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");

assert(migration.includes("user_id uuid primary key references auth.users(id)"), "Rol tablosu Auth UID ile bağlı olmalı");
assert(migration.includes("coalesce(\n    (select r.role"), "Bilinmeyen UID için varsayılan rol bulunmalı");
assert(migration.includes("'yok'"), "Kullanıcı kaydı bulunmazsa erişim kapalı olmalı");
assert(!migration.includes("then 'yonetici'"), "Boş kullanıcı listesi yönetici yetkisi vermemeli");
assert(migration.includes("lower(email) = lower(trim(v_item->>'eposta'))"), "Eski roller Auth hesabına kontrollü eşlenmeli");
assert(migration.includes("if v_count <> 1 then"), "Belirsiz e-posta eşleşmesinde migration durmalı");
assert(migration.includes("having count(*) > 1"), "Yinelenen kullanıcı e-postalarında migration durmalı");
assert(migration.includes("alter table private.akcan_user_roles enable row level security"), "Özel rol tablosunda RLS açık olmalı");
assert(migration.includes("auth.jwt()->>'role'") && migration.includes("'service_role'"), "Rol yazma RPC yalnızca service_role kabul etmeli");
assert(migration.includes("x.value->>'uid'=p_user_id::text"), "Rol RPC JSONB liste öğesini doğru alias ile okumalı");
assert(migration.includes("pg_advisory_xact_lock(hashtext('akcan_user_roles_admin_lock'))"), "Eşzamanlı rol değişiklikleri transaction kilidiyle sıralanmalı");
assert(migration.includes("revoke all on table private.akcan_user_roles from public, anon, authenticated, service_role"), "Rol tablosu istemci rollerine kapalı olmalı");
assert(migration.includes("security invoker"), "Public RPC yüzeyleri invoker wrapper olmalı");
assert(migration.includes("revoke truncate, references, trigger, maintain on table public.docs from authenticated"), "Authenticated tablo seviyesinde gereksiz ve tehlikeli ayrıcalıklardan arındırılmalı");
assert(migration.includes("and not (col = 'ayarlar' and id = 'kullanicilar')"), "Kullanıcı rol aynası istemci yazma ve silme işlemlerine kapalı olmalı");
assert(edge.includes('kendi.auth.getUser()'), "Çağıran Auth sunucusundan doğrulanmalı");
assert(edge.includes(String.raw`/^[^@\s]+@[^@\s]+\.[^@\s]+$/`), "E-posta doğrulama regex'i boşlukları ve nokta ayıracını doğru ele almalı");
assert(edge.includes('kendi.rpc("akcan_rol")'), "Yönetici yetkisi sunucu tarafında doğrulanmalı");
assert(edge.includes('sb.rpc("akcan_yonetici_rol_guncelle"'), "Rol yazımı güvenli RPC üzerinden yapılmalı");
assert(edge.includes("!yeniOlusturuldu && !target.email_confirmed_at"), "Mevcut Auth hesabına rol atamadan önce e-posta sahipliği doğrulanmalı");
assert(edge.includes("hedef.uid === yapan.id"), "Kullanıcı kendi hesabını kaldıramamalı");
assert(edge.includes('b.islem === "rol" && b.rol !== "yonetici"'), "Kullanıcı kendi yönetici yetkisini düşürememeli");
assert(edge.includes('b.islem === "cikar"'), "Kendi hesabını kaldırma işlemi ayrıca engellenmeli");
assert(migration.includes("if v_admin_count < 1 then raise exception 'En az bir yönetici kalmalı.'"), "Son yöneticiyi kaldırma işlemi engellenmeli");
assert(!edge.includes("sb.auth.admin.deleteUser(hedef.id)"), "Yetki kaldırma Auth hesabını silmemeli");
assert(edge.includes("UID tabanlı güvenli yapıya geçirilmemiş"), "Migration öncesi rol işlemleri fail-closed olmalı");
assert(html.includes("Geçici şifre (en az 12 karakter)"), "Arayüz geçici parola politikasını göstermeli");
assert(html.includes('id="k-sifre" type="password"'), "Geçici parola alanı gizli olmalı");

console.log("✓ UID tabanlı rol ve yetkilendirme güvenlik kontrolleri geçti");
