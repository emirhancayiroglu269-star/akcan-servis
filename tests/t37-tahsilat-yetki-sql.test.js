// K-1 tahsilat/ödeme yetki testleri (012): gerçek PostgreSQL motoru (PGlite, bellekte) üzerinde
// 009 + 010 + 011 uygulanır; kullanıcılar programın yaptığı gibi doğrudan tabloya yazar (arayüz atlanır).
// Canlı veritabanına bağlanmaz.
const fs = require("fs"), path = require("path");
const { PGlite } = require("@electric-sql/pglite");
const MIG = (f) => fs.readFileSync(path.join(__dirname, "..", "supabase", "migrations", f), "utf8");
const GERI = (f) => fs.readFileSync(path.join(__dirname, "..", "supabase", "geri_donus", f), "utf8");

(async () => {
  const db = new PGlite();
  const sonuc = []; let hata = 0;
  const ok = (ad, k, det) => { sonuc.push((k ? "OK   " : "HATA ") + ad + (det !== undefined ? " :: " + det : "")); if (!k) hata++; };
  const q = async (sql, p) => (await db.query(sql, p)).rows;
  const kim = async (eposta, rol = "authenticated") => {
    await db.exec(`reset role; select set_config('request.jwt.claims', '${JSON.stringify({ role: rol, email: eposta })}', false); set role ${rol};`);
  };
  const ic = async () => db.exec(`reset role; select set_config('request.jwt.claims', '', false);`);
  const SAHIP = "akcangroupotomotiv@gmail.com", USTA = "usta@ornek.com", KASIYER = "kasiyer@ornek.com";
  const al = async (col, id) => { await ic(); return (await q("select data from docs where col=$1 and id=$2", [col, id]))[0]?.data; };
  // Programın yazma biçimi: upsert (insert ... on conflict do update) — tetikleyici bu yolda da çalışmalı
  const yaz = async (eposta, col, id, yama) => {
    const d = await al(col, id);
    await kim(eposta);
    try {
      await q(`insert into docs (col,id,data) values ($1,$2,$3::jsonb) on conflict (col,id) do update set data = excluded.data`, [col, id, JSON.stringify({ ...d, ...yama })]);
      return null;
    } catch (e) { return String(e.message || e); }
  };
  const sil = async (eposta, col, id) => {
    await kim(eposta);
    try { const r = await db.query("delete from docs where col=$1 and id=$2", [col, id]); return r.affectedRows > 0 ? null : "silinmedi"; }
    catch (e) { return String(e.message || e); }
  };

  // Supabase ortamı + canlıdaki kurallar (t31 ile aynı)
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth;
    create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
    grant usage on schema auth to anon, authenticated, service_role;
    create table public.docs (col text not null, id text not null, data jsonb not null default '{}'::jsonb, updated_at timestamptz default now(), primary key (col, id));
    alter table public.docs enable row level security;
    grant select, insert, update, delete on public.docs to authenticated, service_role;
    create function public.akcan_rol() returns text language sql stable security definer set search_path = public as $$ select 'yok' $$;
    grant execute on function public.akcan_rol() to authenticated;
    create policy "yetkili okur" on public.docs for select to authenticated using (((select akcan_rol()) <> 'yok') and ((col <> all (array['maliyet','alislar'])) or ((select akcan_rol()) = 'yonetici')));
    create policy "yetkili ekler" on public.docs for insert to authenticated with check (((select akcan_rol()) <> 'yok') and ((col <> all (array['ayarlar','maliyet','alislar','tedarikciler'])) or ((select akcan_rol()) = 'yonetici')));
    create policy "yetkili gunceller" on public.docs for update to authenticated using (((select akcan_rol()) <> 'yok') and ((col <> all (array['ayarlar','maliyet','alislar','tedarikciler'])) or ((select akcan_rol()) = 'yonetici'))) with check (((select akcan_rol()) <> 'yok') and ((col <> all (array['ayarlar','maliyet','alislar','tedarikciler'])) or ((select akcan_rol()) = 'yonetici')));
    create policy "yonetici siler" on public.docs for delete to authenticated using ((select akcan_rol()) = 'yonetici');
    create policy "servis" on public.docs for all to service_role using (true) with check (true);
  `);
  await db.exec(MIG("009_guvenlik_yonetici.sql"));
  await db.exec(MIG("010_bh_kilit.sql"));
  await db.exec(MIG("011_bh_yetki.sql"));
  await db.exec(MIG("012_tahsilat_yetki.sql"));
  await db.exec(`update docs set data = jsonb_set(data,'{liste}', data->'liste' || '[{"eposta":"${USTA}","rol":"usta"},{"eposta":"${KASIYER}","rol":"kasiyer"}]') where col='ayarlar' and id='kullanicilar'`);

  const T1 = { t: 1001, tutar: 500, yontem: "Nakit", kasaId: "K1", bhAktarildi: true, bhGuid: "C1" };
  const T2 = { t: 1002, tutar: 200, yontem: "Kredi Kartı", kasaId: "", bhAktarildi: false };
  const T3 = { t: 1003, tutar: 120, yontem: "Nakit", bhAktarildi: true, bhGuid: "C3" };
  const ie = (o) => JSON.stringify({ id: "IS1", no: "SRV-1", durum: "Teslim Edildi", kalemler: [], bhGuid: "G1", bhAktarildi: true, guncelleme: 1, ...o });
  await db.exec(`
    insert into docs values ('isemirleri','IS1','${ie({ tahsilatlar: [T1, T2], bhGonderilenTahsilat: [{ anahtar: "1001|500|Nakit", guid: "C1" }] })}');
    insert into docs values ('satislar','SF','${JSON.stringify({ id: "SF", no: "STS-F", iptal: false, bhGuid: "G2", bhFaturali: true, bhAktarildi: true, tahsilatlar: [T3, T2], bhGonderilenTahsilat: [{ anahtar: "1003|120|Nakit", guid: "C3" }] })}');
    insert into docs values ('musteriler','M1','${JSON.stringify({ id: "M1", ad: "Ali", odemeler: [{ t: 2001, tutar: 300, yontem: "Nakit", bhAktarildi: true, bhGuid: "C9" }], bhGonderilenOdemeler: [{ anahtar: "2001|300|Nakit", guid: "C9" }] })}');
    insert into docs values ('alislar','AF','${JSON.stringify({ id: "AF", no: "ALS-F", iptal: false, bhGuid: "G5", bhFaturali: true, bhAktarildi: true, odemeler: [{ t: 3001, tutar: 100, yontem: "Nakit", bhAktarildi: true }], bhGonderilenOdeme: [{ anahtar: "3001|100|Nakit", guid: "C5" }] })}');
  `);
  const ham = async (col, id) => JSON.stringify(await al(col, id));
  const gecmis = async (col, id) => (await al(col, id)).tahsilatGecmisi || [];
  let once, h, d;

  // --- Usta ve kasiyer: silme / iptal / düzeltme reddedilir, kayıt hiç değişmez
  for (const [ad, kim_] of [["usta", USTA], ["kasiyer", KASIYER]]) {
    once = await ham("isemirleri", "IS1");
    h = await yaz(kim_, "isemirleri", "IS1", { tahsilatlar: [T1] });
    ok(`${ad} BizimHesap'a gitmemiş tahsilatı silemiyor (doğrudan API), kayıt değişmedi`, /AKCAN_TAHSILAT_YETKI/.test(h || "") && (await ham("isemirleri", "IS1")) === once, h);
    h = await yaz(kim_, "isemirleri", "IS1", { tahsilatlar: [T2] });
    ok(`${ad} BizimHesap'a gitmiş tahsilatı silemiyor (BizimHesap iptali tetiklenemez), kayıt değişmedi`, /AKCAN_TAHSILAT_YETKI/.test(h || "") && (await ham("isemirleri", "IS1")) === once, h);
    h = await yaz(kim_, "isemirleri", "IS1", { tahsilatlar: [{ ...T1, tutar: 50 }, T2] });
    ok(`${ad} tahsilat tutarını düzeltemiyor, kayıt değişmedi`, /AKCAN_TAHSILAT_YETKI/.test(h || "") && (await ham("isemirleri", "IS1")) === once, h);
    h = await yaz(kim_, "isemirleri", "IS1", { tahsilatlar: [] });
    ok(`${ad} bütün tahsilatları boşaltamıyor`, /AKCAN_TAHSILAT_YETKI/.test(h || "") && (await ham("isemirleri", "IS1")) === once, h);
    const mOnce = await ham("musteriler", "M1");
    h = await yaz(kim_, "musteriler", "M1", { odemeler: [] });
    ok(`${ad} müşteri carisindeki tahsilatı silemiyor`, /AKCAN_TAHSILAT_YETKI/.test(h || "") && (await ham("musteriler", "M1")) === mOnce, h);
  }

  // --- Bağlantı ve denetim izi programdan silinemez
  h = await yaz(USTA, "isemirleri", "IS1", { bhGonderilenTahsilat: [], tahsilatGecmisi: [{ sahte: true }], bhIptalEdilenTahsilat: [{ guid: "C1" }] });
  d = await al("isemirleri", "IS1");
  ok("usta BizimHesap bağlantısını (bhGonderilenTahsilat) silemiyor, sahte geçmiş ve iptal kaydı yazamıyor",
    h === null && d.bhGonderilenTahsilat.length === 1 && d.bhGonderilenTahsilat[0].guid === "C1" && !d.tahsilatGecmisi && !d.bhIptalEdilenTahsilat, h);

  // --- Ekleme herkes için serbest ve geçmişe yazılır
  const T4 = { t: 1004, tutar: 75, yontem: "Nakit", kasaId: "K1" };
  h = await yaz(KASIYER, "isemirleri", "IS1", { tahsilatlar: [T1, T2, T4] });
  let g = await gecmis("isemirleri", "IS1");
  ok("kasiyer yeni tahsilat ekleyebiliyor; denetim izine kim/ne/ne zaman yazılıyor", h === null && g.length === 1 && g[0].tur === "ekleme" && g[0].eposta === KASIYER && g[0].rol === "kasiyer" && g[0].sonra.t === 1004 && g[0].zaman > 0, JSON.stringify(g[0]));
  h = await yaz(USTA, "isemirleri", "IS1", { tahsilatlar: [T1, T2, { ...T4, tutar: "75,00" }] });
  ok("aynı tutarın farklı yazımı (75 / \"75,00\") düzeltme sayılmıyor", h === null, h);

  // --- Yönetici: silme / iptal / düzeltme ayrı türlerle kaydedilir
  h = await yaz(SAHIP, "isemirleri", "IS1", { tahsilatlar: [T1, T2] });
  g = await gecmis("isemirleri", "IS1");
  ok("yönetici BizimHesap'a gitmemiş tahsilatı silebiliyor (tür: silme)", h === null && g.at(-1).tur === "silme" && g.at(-1).once.t === 1004 && g.at(-1).eposta === SAHIP, h);
  h = await yaz(SAHIP, "isemirleri", "IS1", { tahsilatlar: [T1, { ...T2, tutar: 250 }] });
  g = await gecmis("isemirleri", "IS1");
  ok("yönetici tahsilatı düzeltebiliyor (tür: duzeltme, önce/sonra kayıtlı)", h === null && g.at(-1).tur === "duzeltme" && g.at(-1).once.tutar === 200 && g.at(-1).sonra.tutar === 250, h);
  h = await yaz(SAHIP, "isemirleri", "IS1", { tahsilatlar: [{ ...T2, tutar: 250 }] });
  d = await al("isemirleri", "IS1"); g = d.tahsilatGecmisi;
  ok("yönetici BizimHesap'a gitmiş tahsilatı iptal edebiliyor (tür: iptal); bağlantı bh-push iptal edene kadar korunuyor",
    h === null && g.at(-1).tur === "iptal" && g.at(-1).once.bhGuid === "C1" && d.bhGonderilenTahsilat[0].guid === "C1", h);
  ok("denetim izi silinmeden birikiyor (ekleme, silme, düzeltme, iptal)", g.map((x) => x.tur).join(",") === "ekleme,silme,duzeltme,iptal", g.map((x) => x.tur).join(","));

  // --- Faturalaşmış belgede gitmiş tahsilat: yönetici dahil iptal/düzeltme yok
  once = await ham("satislar", "SF");
  h = await yaz(SAHIP, "satislar", "SF", { tahsilatlar: [T2] });
  ok("faturalaşmış satışın gitmiş tahsilatı yönetici tarafından da iptal edilemiyor, kayıt değişmedi", /AKCAN_FATURALI_TAHSILAT/.test(h || "") && (await ham("satislar", "SF")) === once, h);
  h = await yaz(SAHIP, "satislar", "SF", { tahsilatlar: [{ ...T3, tutar: 100 }, T2] });
  ok("faturalaşmış satışın gitmiş tahsilatı düzeltilemiyor", /AKCAN_FATURALI_TAHSILAT/.test(h || "") && (await ham("satislar", "SF")) === once, h);
  h = await yaz(KASIYER, "satislar", "SF", { tahsilatlar: [T3, T2, { t: 1005, tutar: 10, yontem: "Nakit" }] });
  ok("faturalaşmış satışa yeni tahsilat eklenebiliyor", h === null && (await al("satislar", "SF")).tahsilatlar.length === 3, h);
  h = await yaz(SAHIP, "satislar", "SF", { tahsilatlar: [T3, { t: 1005, tutar: 10, yontem: "Nakit" }] });
  ok("faturalaşmış satışta BizimHesap'a gitmemiş tahsilatı yönetici silebiliyor", h === null && (await al("satislar", "SF")).tahsilatlar.length === 2, h);
  h = await yaz(SAHIP, "alislar", "AF", { odemeler: [] });
  ok("faturalaşmış alışın gitmiş ödemesi iptal edilemiyor", /AKCAN_FATURALI_TAHSILAT/.test(h || "") && (await al("alislar", "AF")).odemeler.length === 1, h);

  // --- Y-2 kuralları 012 ile birlikte çalışıyor
  h = await yaz(USTA, "satislar", "SF", { iptal: true });
  ok("Y-2 kuralı korunuyor (faturalaşmış satış iptali reddediliyor)", /AKCAN_FATURALI_IPTAL/.test(h || ""), h);

  // --- Sunucu (bh-push) etkilenmez
  await kim("x", "service_role");
  await q(`update docs set data = jsonb_set(jsonb_set(data, '{bhGonderilenTahsilat}', '[]'), '{bhIptalEdilenTahsilat}', '[{"guid":"C1"}]') where col='isemirleri' and id='IS1'`);
  d = await al("isemirleri", "IS1");
  ok("sunucu iptal kaydını yazabiliyor ve bağlantıyı kaldırabiliyor", d.bhGonderilenTahsilat.length === 0 && d.bhIptalEdilenTahsilat[0].guid === "C1");

  // --- Tekrar çalıştırma ve geri dönüş
  await ic(); await db.exec(MIG("012_tahsilat_yetki.sql"));
  const say = async (ad) => Number((await q(`select count(*) n from pg_trigger where tgrelid='public.docs'::regclass and tgname=$1`, [ad]))[0].n);
  ok("012 tekrar çalıştırılabiliyor, tetikleyici tek", (await say("akcan_tahsilat_koru")) === 1);
  await db.exec(GERI("012_geri.sql")); await db.exec(GERI("012_geri.sql"));
  ok("012 geri dönüşü yalnızca kendi tetikleyicisini kaldırıyor (010 ve 011 duruyor)", (await say("akcan_tahsilat_koru")) === 0 && (await say("akcan_bh_alan_koru")) === 1 && (await say("akcan_bh_yetki_koru")) === 1);
  ok("geri dönüş veriyi silmiyor (denetim izi duruyor)", (await gecmis("isemirleri", "IS1")).length === 4);
  await db.exec(MIG("012_tahsilat_yetki.sql"));
  h = await yaz(USTA, "isemirleri", "IS1", { tahsilatlar: [] });
  ok("yeniden uygulamadan sonra kural çalışıyor", /AKCAN_TAHSILAT_YETKI/.test(h || ""), h);

  console.log(sonuc.join("\n"));
  console.log(hata ? `errors ['${hata} kontrol başarısız']` : "errors []");
  process.exit(hata ? 1 : 0);
})().catch((e) => { console.log("FAIL", e.stack); process.exit(1); });
