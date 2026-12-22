// 028 kayıt sürümü (iyimser eşzamanlılık): gerçek PostgreSQL motoru (PGlite) üzerinde canlıdaki koruma tetikleyicileriyle
// (009–015) birlikte. Cihazlar programın gönderdiği biçimde yazar:
//   eski program: önbellekteki kopyanın tamamı (+ değişiklik), _istemci yok (kopyada _surum varsa farkında olmadan geri gönderir)
//   yeni program: aynı + _istemci: 2
//   sunucu (BizimHesap senkronu): okuduğu kopya + değişiklik (service_role); yama fonksiyonu akcan_bh_yama
// Senaryolar: iki eski, iki yeni, eski+yeni, sunucu+program, en düşük sürüm zorlaması, geri dönüş. Canlıya bağlanmaz.
const fs = require("fs"), path = require("path");
const { PGlite } = require("@electric-sql/pglite");
const MIG = (f) => fs.readFileSync(path.join(__dirname, "..", "supabase", "migrations", f), "utf8");
const GERI = (f) => fs.readFileSync(path.join(__dirname, "..", "supabase", "geri_donus", f), "utf8");

(async () => {
  const db = new PGlite();
  const sonuc = []; let hata = 0;
  const ok = (ad, k, det) => { sonuc.push((k ? "OK   " : "HATA ") + ad + (det !== undefined ? " :: " + det : "")); if (!k) hata++; };
  const q = async (sql, p) => (await db.query(sql, p)).rows;
  const SAHIP = "akcangroupotomotiv@gmail.com", USTA = "usta@ornek.com", KASIYER = "kasiyer@ornek.com";
  const SUB = { [SAHIP]: "11111111-1111-4111-8111-111111111111", [USTA]: "22222222-2222-4222-8222-222222222222", [KASIYER]: "33333333-3333-4333-8333-333333333333" };
  const kim = async (eposta, rol = "authenticated") => {
    await db.exec(`reset role; select set_config('request.jwt.claims', '${JSON.stringify({ role: rol, email: eposta, sub: SUB[eposta] || "" })}', false); set role ${rol};`);
  };
  const ic = async () => db.exec(`reset role; select set_config('request.jwt.claims', '', false);`);
  const satir = async (col, id) => { await ic(); return (await q("select data, surum, yazan, seri from docs where col=$1 and id=$2", [col, id]))[0]; };
  const al = async (col, id) => { await ic(); return (await q("select data from docs where col=$1 and id=$2", [col, id]))[0]?.data; };
  // Bir cihazın önbelleği: kaydı yüklediği andaki kopya
  const yukle = async (col, id) => JSON.parse(JSON.stringify(await al(col, id)));
  const upsert = async (eposta, col, id, data, rol = "authenticated") => {
    await kim(eposta, rol);
    try { await q(`insert into docs (col,id,data) values ($1,$2,$3::jsonb) on conflict (col,id) do update set data = excluded.data`, [col, id, JSON.stringify(data)]); return null; }
    catch (e) { return String(e.message || e); }
  };
  // Eski program: put() = Object.assign({}, kopya, değişiklik, {id, guncelleme})
  const eskiYaz = (eposta, col, id, kopya, degisim) => upsert(eposta, col, id, { ...kopya, ...degisim, id, guncelleme: Date.now() });
  // Yeni program: aynı + _istemci: 2 (kopyadaki _surum ile)
  const yeniYaz = (eposta, col, id, kopya, degisim) => upsert(eposta, col, id, { ...kopya, ...degisim, id, guncelleme: Date.now(), _istemci: 2 });
  const cakisma = (h) => /AKCAN_CAKISMA/.test(h || "");

  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth; create schema if not exists private;
    create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
    grant usage on schema auth to anon, authenticated, service_role;
    create table public.docs (col text not null, id text not null, data jsonb not null default '{}'::jsonb, updated_at timestamptz default now(), primary key (col, id));
    alter table public.docs enable row level security;
    grant select, insert, update, delete on public.docs to authenticated, service_role;
    create function public.akcan_rol() returns text language sql stable security definer set search_path = public as $$ select 'yok' $$;
    grant execute on function public.akcan_rol() to authenticated;
    create policy "yetkili okur" on public.docs for select to authenticated using ((select akcan_rol()) <> 'yok');
    create policy "yetkili ekler" on public.docs for insert to authenticated with check ((select akcan_rol()) <> 'yok');
    create policy "yetkili gunceller" on public.docs for update to authenticated using ((select akcan_rol()) <> 'yok') with check ((select akcan_rol()) <> 'yok');
    create policy "yonetici siler" on public.docs for delete to authenticated using ((select akcan_rol()) = 'yonetici');
    create policy "servis" on public.docs for all to service_role using (true) with check (true);
  `);
  for (const m of ["009_guvenlik_yonetici.sql", "010_bh_kilit.sql", "011_bh_yetki.sql", "012_tahsilat_yetki.sql", "013_belge_kimlik_koruma.sql", "014_bh_belirsiz.sql", "015_bh_ekleme_koruma.sql"]) await db.exec(MIG(m));
  await db.exec(`update docs set data = jsonb_set(data,'{liste}', data->'liste' || '[{"eposta":"${USTA}","rol":"usta"},{"eposta":"${KASIYER}","rol":"kasiyer"}]') where col='ayarlar' and id='kullanicilar'`);
  // 028 öncesinden kalan kayıtlar
  await db.exec(`
    insert into docs values ('isemirleri','I1','${JSON.stringify({ id: "I1", no: "SRV-1", durum: "İşlemde", kalemler: [], tahsilatlar: [], not: "" })}');
    insert into docs values ('stok','P1','${JSON.stringify({ id: "P1", ad: "Fren balatası", miktar: { Sultanbeyli: 10 }, hareketler: [], kritik: 2 })}');
    insert into docs values ('musteriler','M1','${JSON.stringify({ id: "M1", ad: "Ali", tel: "1", odemeler: [] })}');
    insert into docs values ('satislar','S1','${JSON.stringify({ id: "S1", no: "STS-1", iptal: false, kalemler: [], tahsilatlar: [], bhAktarildi: false })}');
  `);
  // Eski cihazların 028'den ÖNCE yüklediği kopyalar (_surum yok)
  const once028 = { I1: await yukle("isemirleri", "I1"), M1: await yukle("musteriler", "M1") };

  await ic(); await db.exec(MIG("028_kayit_surumu.sql"));
  let h, r, a, b;

  // 0) Uygulama: mevcut veri yeniden yazılmadı, sütunlar varsayılanla geldi
  r = await satir("isemirleri", "I1");
  ok("0. göç mevcut kayıtlara dokunmadı (sürüm 0, data._surum yok)", r.surum === 0 && r.data._surum === undefined && r.data.no === "SRV-1", JSON.stringify(r));

  // 1) Eski program, 028 öncesi kopyayla, o zamandan beri değişmemiş kayda yazar → geçer
  h = await eskiYaz(USTA, "isemirleri", "I1", once028.I1, { not: "eski-1" });
  r = await satir("isemirleri", "I1");
  ok("1. eski program: 028'den beri değişmemiş kayda eski kopyayla yazabiliyor", h === null && r.surum === 1 && r.data.not === "eski-1" && r.data._surum === 1 && r.yazan.endsWith(":eski"), h || JSON.stringify(r));

  // 2) İki eski cihaz (farklı kullanıcı), aynı kopya: ilki yazar, ikincisi reddedilir
  a = await yukle("isemirleri", "I1"); b = await yukle("isemirleri", "I1");
  h = await eskiYaz(USTA, "isemirleri", "I1", a, { not: "usta-eski" });
  ok("2. iki eski cihaz: ilk yazım geçti", h === null, h);
  h = await eskiYaz(KASIYER, "isemirleri", "I1", b, { tahsilatlar: [{ t: 1, tutar: 100, yontem: "Nakit" }] });
  r = await al("isemirleri", "I1");
  ok("2. iki eski cihaz: ikinci cihazın eski kopyası reddedildi, ilk cihazın değişikliği duruyor", cakisma(h) && r.not === "usta-eski" && r.tahsilatlar.length === 0, h);
  // Önbelleği tazelenen ikinci cihaz (gerçek zamanlı güncelleme) yeniden kaydedince geçer ve iki değişiklik de kalır
  b = await yukle("isemirleri", "I1");
  h = await eskiYaz(KASIYER, "isemirleri", "I1", b, { tahsilatlar: [{ t: 1, tutar: 100, yontem: "Nakit" }] });
  r = await al("isemirleri", "I1");
  ok("2. tazelenen eski cihaz yeniden kaydedince iki değişiklik de duruyor", h === null && r.not === "usta-eski" && r.tahsilatlar.length === 1, h);

  // 3) Eski programın kendi ardışık yazımları (önbellek tazelenmeden): aynı kullanıcı, araya kimse girmeden → geçer
  a = await yukle("isemirleri", "I1");
  h = await eskiYaz(USTA, "isemirleri", "I1", a, { not: "seri-1" });
  let h2 = await eskiYaz(USTA, "isemirleri", "I1", { ...a, not: "seri-1" }, { durum: "Tamamlandı" });
  r = await al("isemirleri", "I1");
  ok("3. eski program kendi ardışık kayıtlarında çakışmıyor", h === null && h2 === null && r.durum === "Tamamlandı" && r.not === "seri-1", (h || "") + (h2 || ""));
  // ... ama araya başka cihaz girince eski kopya reddedilir
  b = await yukle("isemirleri", "I1");
  h = await yeniYaz(KASIYER, "isemirleri", "I1", b, { not: "kasiyer-yeni" });
  h2 = undefined;
  let h3 = await eskiYaz(USTA, "isemirleri", "I1", a, { not: "usta-eski-kopya" });
  r = await al("isemirleri", "I1");
  ok("3. araya başka cihaz girince aynı kullanıcının eski kopyası reddedildi", h === null && cakisma(h3) && r.not === "kasiyer-yeni", h3);

  // 4) İki yeni cihaz
  a = await yukle("isemirleri", "I1"); b = await yukle("isemirleri", "I1");
  h = await yeniYaz(SAHIP, "isemirleri", "I1", a, { not: "yeni-A" });
  const hb = await yeniYaz(USTA, "isemirleri", "I1", b, { kalemler: [{ tip: "parca", ad: "x", adet: 1 }] });
  r = await al("isemirleri", "I1");
  ok("4. iki yeni cihaz: ikinci cihazın eski kopyası reddedildi", h === null && cakisma(hb) && r.not === "yeni-A" && r.kalemler.length === 0, hb);
  r = await satir("isemirleri", "I1");
  ok("4. _istemci veriye yazılmıyor, _surum sütunla aynı", r.data._istemci === undefined && r.data._surum === r.surum, JSON.stringify(r.data));
  // Yeni program kendi ardışık yazımında dönen sürümü kullanır; eski sürümle ikinci kez yazarsa reddedilir (seri yalnız eski programa)
  const v = r.data;
  h = await yeniYaz(SAHIP, "isemirleri", "I1", v, { not: "yeni-A2" });
  h2 = await yeniYaz(SAHIP, "isemirleri", "I1", v, { not: "yeni-A3" });
  ok("4. yeni program dönen sürümle yazar; aynı eski sürümle ikinci yazım reddedilir", h === null && cakisma(h2) && (await al("isemirleri", "I1")).not === "yeni-A2", h2);

  // 5) Eski + yeni karışık (iki yön)
  a = await yukle("isemirleri", "I1"); b = await yukle("isemirleri", "I1");
  h = await yeniYaz(SAHIP, "isemirleri", "I1", a, { not: "yeni-once" });
  h2 = await eskiYaz(USTA, "isemirleri", "I1", b, { not: "eski-sonra" });
  ok("5. yeni yazdıktan sonra eski cihazın eski kopyası reddedildi", h === null && cakisma(h2) && (await al("isemirleri", "I1")).not === "yeni-once", h2);
  a = await yukle("isemirleri", "I1"); b = await yukle("isemirleri", "I1");
  h = await eskiYaz(USTA, "isemirleri", "I1", a, { not: "eski-once" });
  h2 = await yeniYaz(SAHIP, "isemirleri", "I1", b, { not: "yeni-sonra" });
  ok("5. eski yazdıktan sonra yeni cihazın eski kopyası reddedildi", h === null && cakisma(h2) && (await al("isemirleri", "I1")).not === "eski-once", h2);

  // 6) 028 öncesi kopya (sürümsüz) değişmiş kayda yazamaz
  h = await eskiYaz(USTA, "isemirleri", "I1", once028.I1, { not: "cok-eski" });
  ok("6. 028 öncesi yüklenmiş sürümsüz kopya, sonradan değişen kaydı ezemiyor", cakisma(h) && (await al("isemirleri", "I1")).not === "eski-once", h);

  // 7) Eşzamanlı satış: iki cihaz aynı stok kartına yazar; ikincisi reddedilir, güncel kartla yeniden yazınca iki düşüm de kalır
  a = await yukle("stok", "P1"); b = await yukle("stok", "P1");
  h = await yeniYaz(KASIYER, "stok", "P1", a, { miktar: { Sultanbeyli: 9 }, hareketler: [{ d: -1, a: "STS-A" }] });
  h2 = await yeniYaz(USTA, "stok", "P1", b, { miktar: { Sultanbeyli: 9 }, hareketler: [{ d: -1, a: "STS-B" }] });
  ok("7. eşzamanlı satış: ikinci cihazın stok yazımı reddedildi (kayıp güncelleme yok)", h === null && cakisma(h2) && (await al("stok", "P1")).miktar.Sultanbeyli === 9, h2);
  b = await yukle("stok", "P1");
  h2 = await yeniYaz(USTA, "stok", "P1", b, { miktar: { Sultanbeyli: b.miktar.Sultanbeyli - 1 }, hareketler: [{ d: -1, a: "STS-B" }, ...b.hareketler] });
  r = await al("stok", "P1");
  ok("7. güncel kartla yeniden uygulanınca iki satışın düşümü ve hareketi de kaldı", h2 === null && r.miktar.Sultanbeyli === 8 && r.hareketler.length === 2 && r.kritik === 2, JSON.stringify(r));

  // 8) Sunucu (BizimHesap senkronu)
  a = await yukle("stok", "P1");
  h = await yeniYaz(KASIYER, "stok", "P1", a, { kritik: 5 });
  h2 = await upsert("x", "stok", "P1", { ...a, miktar: { Sultanbeyli: 30 } }, "service_role");
  r = await al("stok", "P1");
  ok("8. sunucunun okuduktan sonra değişen kayda yazımı reddedildi (programdaki kritik seviye korunuyor)", h === null && cakisma(h2) && r.kritik === 5 && r.miktar.Sultanbeyli === 8, h2);
  h2 = await upsert("x", "stok", "P1", { ...(await yukle("stok", "P1")), miktar: { Sultanbeyli: 30 } }, "service_role");
  ok("8. sunucu güncel kopyayla yazınca geçti", h2 === null && (await al("stok", "P1")).miktar.Sultanbeyli === 30 && (await al("stok", "P1")).kritik === 5, h2);
  h2 = await upsert("x", "ayarlar", "senkron", { son: 1, durum: "tamam" }, "service_role");
  h3 = await upsert("x", "ayarlar", "senkron", { son: 2, durum: "tamam" }, "service_role");
  ok("8. sunucunun sürümsüz yazımları (yalnız sunucuya ait kayıtlar) serbest", h2 === null && h3 === null && (await al("ayarlar", "senkron")).son === 2, (h2 || "") + (h3 || ""));
  a = await yukle("satislar", "S1");
  await kim("x", "service_role");
  const yama = (await q(`select public.akcan_bh_yama('satislar','S1','bh-push', $1, '{"bhGuid":"G9","bhAktarildi":true}'::jsonb, false) d`, [a.guncelleme == null ? null : String(a.guncelleme)]))[0]?.d;
  r = await satir("satislar", "S1");
  ok("8. BizimHesap yama fonksiyonu sürümden bağımsız çalışıyor ve sürümü artırıyor", yama && r.data.bhGuid === "G9" && r.surum === (a._surum || 0) + 1, JSON.stringify(r));
  h = await eskiYaz(KASIYER, "satislar", "S1", a, { not: "yama-oncesi-kopya" });
  ok("8. yamadan önce yüklenmiş program kopyası yamayı ezemiyor", cakisma(h) && (await al("satislar", "S1")).bhGuid === "G9", h);

  // 9) Yeni kayıt ekleme ve eski programın yeni kaydı hemen yeniden yazması
  h = await yeniYaz(KASIYER, "satislar", "S2", {}, { no: "STS-2", kalemler: [] });
  r = await satir("satislar", "S2");
  ok("9. yeni kayıt: sürüm 1, _istemci yazılmadı", h === null && r.surum === 1 && r.data._surum === 1 && r.data._istemci === undefined, h || JSON.stringify(r));
  h = await eskiYaz(USTA, "satislar", "S3", {}, { no: "STS-3", kalemler: [] });
  h2 = await eskiYaz(USTA, "satislar", "S3", { no: "STS-3", kalemler: [] }, { not: "hemen ardından" });
  ok("9. eski program yeni kaydı önbelleği tazelenmeden yeniden yazabiliyor (kendi serisi)", h === null && h2 === null && (await al("satislar", "S3")).not === "hemen ardından", (h || "") + (h2 || ""));
  h = await eskiYaz(KASIYER, "satislar", "S3", { no: "STS-3", kalemler: [] }, { not: "başka kullanıcı" });
  ok("9. başka kullanıcının sürümsüz kopyası o kaydı ezemiyor", cakisma(h) && (await al("satislar", "S3")).not === "hemen ardından", h);

  // 10) Var olan korumalar 028 ile birlikte çalışmaya devam ediyor
  await db.exec(`insert into docs (col,id,data) values ('satislar','S9','${JSON.stringify({ id: "S9", no: "STS-9", iptal: false, bhGuid: "G1", bhFaturali: true, bhAktarildi: true, tahsilatlar: [{ t: 1001, tutar: 500, yontem: "Nakit", bhAktarildi: true }], bhGonderilenTahsilat: [{ anahtar: "1001|500|Nakit", guid: "C1" }] })}')`);
  a = await yukle("satislar", "S9");
  h = await yeniYaz(USTA, "satislar", "S9", a, { tahsilatlar: [] });
  ok("10. BizimHesap'a gitmiş tahsilat koruması (012) 028 ile birlikte çalışıyor", h && /AKCAN_/.test(h) && !cakisma(h) && (await al("satislar", "S9")).tahsilatlar.length === 1, h);
  h = await yeniYaz(USTA, "satislar", "S9", a, { bhGuid: "SAHTE" });
  ok("10. BizimHesap alan koruması (011) çalışıyor", (await al("satislar", "S9")).bhGuid === "G1", h);
  await kim(SAHIP);
  try { await q("delete from docs where col='satislar' and id='S9'"); h = null; } catch (e) { h = e.message; }
  ok("10. BizimHesap'a gitmiş belge yine silinemiyor", /AKCAN_BH_SILINEMEZ/.test(h || ""), h);

  // 11) En düşük program sürümü (eski cihazları yenilemeye zorlama)
  a = await yukle("musteriler", "M1");
  h = await yeniYaz(SAHIP, "ayarlar", "istemci", {}, { min: 2 });
  ok("11. yönetici en düşük program sürümünü 2 yaptı", h === null, h);
  h = await eskiYaz(USTA, "musteriler", "M1", a, { tel: "eski-program" });
  h2 = await eskiYaz(USTA, "musteriler", "M9", {}, { ad: "yeni eski-program" });
  ok("11. eski program güncelleme de ekleme de yapamıyor (AKCAN_ESKI_SURUM), veri değişmedi", /AKCAN_ESKI_SURUM/.test(h || "") && /AKCAN_ESKI_SURUM/.test(h2 || "") && (await al("musteriler", "M1")).tel === "1" && !(await al("musteriler", "M9")), h);
  h = await yeniYaz(USTA, "musteriler", "M1", a, { tel: "yeni-program" });
  ok("11. yeni program yazabiliyor", h === null && (await al("musteriler", "M1")).tel === "yeni-program", h);
  h = await upsert("x", "musteriler", "M1", { ...(await yukle("musteriler", "M1")), ad: "Ali (BH)" }, "service_role");
  ok("11. sunucu en düşük sürümden etkilenmiyor", h === null, h);
  a = await yukle("ayarlar", "istemci");
  await yeniYaz(SAHIP, "ayarlar", "istemci", a, { min: 0 });

  // 12) Geri dönüş ve yeniden ileri
  await ic(); await db.exec(GERI("028_geri.sql")); await db.exec(GERI("028_geri.sql"));
  a = await yukle("isemirleri", "I1");
  h = await eskiYaz(USTA, "isemirleri", "I1", { ...a, _surum: 1 }, { not: "geri-donus" });
  ok("12. geri dönüşte sürüm kontrolü kapandı (028 öncesi davranış), veri kaybı yok", h === null && (await al("isemirleri", "I1")).not === "geri-donus", h);
  await ic(); await db.exec(MIG("028_kayit_surumu.sql")); await db.exec(MIG("028_kayit_surumu.sql"));
  r = await satir("isemirleri", "I1");
  a = await yukle("isemirleri", "I1");
  h = await yeniYaz(SAHIP, "isemirleri", "I1", { ...a, _surum: r.surum }, { not: "yeniden-ileri" });
  h2 = await yeniYaz(SAHIP, "isemirleri", "I1", { ...a, _surum: r.surum }, { not: "eski-kopya" });
  ok("12. yeniden uygulanınca (iki kez, hatasız) koruma kaldığı yerden devam ediyor", h === null && cakisma(h2) && (await al("isemirleri", "I1")).not === "yeniden-ileri", (h || "") + " | " + h2);

  for (const s of sonuc) console.log(s);
  if (hata) { console.log("FAIL " + hata); process.exit(1); }
  console.log("✓ t67 kayıt sürümü (028): eski/yeni cihaz birlikteliği, sunucu yazımları, en düşük sürüm, geri dönüş");
})().catch((e) => { console.error("FAIL", e); process.exit(1); });
