const fs = require("fs");
const vm = require("vm");
const assert = require("assert");

const html = fs.readFileSync(require("path").join(__dirname, "..", "index.html"), "utf8");
const inlineScripts = [...html.matchAll(/<script>([\\s\\S]*?)<\\/script>/g)];
assert(inlineScripts.length > 0, "index.html içinde uygulama scripti bulunmalı");
const appScript = inlineScripts[inlineScripts.length - 1][1];
new vm.Script(appScript, { filename: "index.html:inline-script" });

assert(html.includes('data-act="oturumKimlikDogrula"'), "Kimlik doğrulama kontrolü arayüzde bulunmalı");
assert(appScript.includes("sb.auth.getUser()"), "Oturum kimliği Auth sunucusundan yeniden sorgulanmalı");
assert(appScript.includes('u.id===ILK_YONETICI_KIMLIK.uid'), "UID eşleşmesi zorunlu olmalı");
assert(appScript.includes('String(u.email).toLowerCase()===ILK_YONETICI_KIMLIK.eposta'), "E-posta ve UID birlikte eşleşmeli");
assert(!appScript.includes("access_token"), "Access token uygulama arayüzünde gösterilmemeli");
console.log("✓ ROLE-001 oturum kimliği kontrolü statik güvenlik testleri geçti");
