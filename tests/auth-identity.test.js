const fs = require("fs");
const vm = require("vm");
const assert = require("assert");

const html = fs.readFileSync(require("path").join(__dirname, "..", "index.html"), "utf8");
const inlineScripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
assert(inlineScripts.length > 0, "index.html içinde uygulama scripti bulunmalı");
const appScript = inlineScripts[inlineScripts.length - 1][1];
new vm.Script(appScript, { filename: "index.html:inline-script" });

assert(html.includes('data-act="oturumKimlikDogrula"'), "Kimlik doğrulama kontrolü arayüzde bulunmalı");
assert(appScript.includes("sb.auth.getUser()"), "Oturum kimliği Auth sunucusundan yeniden sorgulanmalı");
// Kimlik listesi istemcide tutulmaz (herkese açık sitede e-posta / tam UID yayınlanmaz)
assert(!/YONETICI_KIMLIKLERI|ROLE-00[12]/.test(appScript), "Sabit yönetici kimlik listesi istemcide olmamalı");
assert(!/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(appScript), "İstemci kodunda tam Auth UID olmamalı");
assert(!/[A-Za-z0-9._%+-]+@(gmail|hotmail|outlook|yahoo|icloud)\.com/i.test(html), "Sayfada kişisel e-posta adresi olmamalı");
// Rol, sunucuda Auth UID -> rol kaydından okunur ve kullanıcı listesindeki UID kaydıyla karşılaştırılır
const kontrol = appScript.slice(appScript.indexOf("oturumKimlikDogrula:"), appScript.indexOf("kulEkle:"));
assert(kontrol.includes('sb.rpc("akcan_rol")'), "Rol sunucudaki UID kaydından okunmalı");
assert(kontrol.includes("k.uid===u.id"), "Kullanıcı listesiyle UID üzerinden karşılaştırılmalı");
assert(!kontrol.includes("u.email") || !/eposta===/.test(kontrol), "E-posta ile eşleştirme yapılmamalı");
assert(!appScript.includes("access_token"), "Access token uygulama arayüzünde gösterilmemeli");
console.log("✓ Oturum kimliği kontrolü (sunucu UID/rol kaydı, istemcide kimlik listesi yok) statik güvenlik testleri geçti");

const loginFlow = appScript.slice(appScript.indexOf("function girisEkrani"), appScript.indexOf("async function verileriYukle"));
assert(loginFlow.includes("authData.user.app_metadata?.akcan_password_setup_required===true"), "Normal girişte ilk şifre zorunluluğu atlanmamalı");
