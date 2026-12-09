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
assert(appScript.includes('"ROLE-001":{uid:"aaaaaaaa-0000-4000-8000-000000000001",eposta:"akcangroupotomotiv@gmail.com"}'), "ROLE-001 kimlik eşleştirmesi tanımlı olmalı");
assert(appScript.includes('"ROLE-002":{uid:"bbbbbbbb-0000-4000-8000-000000000002",eposta:"kasiyer@ornek.test"}'), "ROLE-002 kimlik eşleştirmesi tanımlı olmalı");
assert(appScript.includes("u.id===k.uid&&eposta===k.eposta"), "UID ve e-posta birlikte eşleşmeli");
assert(appScript.includes("tanımlı ROLE-001 veya ROLE-002"), "Eşleşmeme mesajı iki hesabı da kapsamalı");
assert(!appScript.includes("access_token"), "Access token uygulama arayüzünde gösterilmemeli");
console.log("✓ ROLE-001 oturum kimliği kontrolü statik güvenlik testleri geçti");

const loginFlow = appScript.slice(appScript.indexOf("async function girisEkrani"), appScript.indexOf("async function verileriYukle"));
assert(loginFlow.includes("authData.user.app_metadata?.akcan_password_setup_required===true"), "Normal girişte ilk şifre zorunluluğu atlanmamalı");
