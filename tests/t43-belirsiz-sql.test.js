// 014 (S-3b) belirsiz işlem koruması: gerçek PostgreSQL motoru (PGlite, bellekte) üzerinde 009–013 + 014.
// Rapor senaryoları T9 (yalnızca yönetici karar verir), T11 (program sunucu alanlarını yazamaz) ve kurallar.
// Kullanıcılar programın yaptığı gibi doğrudan tabloya yazar. Canlı veritabanına bağlanmaz.
const fs = require("fs"), path = require("path");
const { PGlite } = require("@electric-sql/pglite");
const MIG = (f) => fs.readFileSync(path.join(__dirname, "..", "supabase", "migrations", f), "utf8");
const GERI = (f) => fs.readFileSync(path.join(__dirname, "..", "supabase", "geri_donus", f), "utf8");

(async () => {
  const db = new PGlite();
  const _exec = db.exec.bind(db); db.exec = async (x) => { try { return await _exec(x); } catch (e) { e.message += ' [exec: ' + x.slice(0, 120) + ']'; throw e; } };
  const sonuc = []; let hata = 0;
  const ok = (ad, k, det) => { sonuc.push((k ? "OK   " : "HATA ") + ad + (det !== undefined ? " :: " + det : "")); if (!k) hata++; };
  const q = async (sql, p) => { try { return (await db.query(sql, p)).rows; } catch (e) { e.message += ' [' + sql.slice(0, 80) + ']'; throw e; } };
  const kim = async (eposta, rol = "authenticated") => {
    await db.exec(`reset role; select set_config('request.jwt.claims', '${JSON.stringify({ role: rol, email: eposta })}', false); set role ${rol};`);
  };
  const ic = async () => db.exec(`reset role; select set_config('request.jwt.claims', '', false);`);
  const SAHIP = "akcangroupotomotiv@gmail.com", USTA = "usta@ornek.com", KASIYER = "kasiyer@ornek.com";
  const al = async (col, id) => { await ic(); return (await q("select data from docs where col=$1 and id=$2", [col, id]))[0]?.data; };
  const yaz = async (eposta, col, id, yama, rol = "authenticated") => {
    const d = (await al(col, id)) || { id };
    await kim(eposta, rol);
    try {
      await q(`insert into docs (col,id,data) values ($1,$2,$3::jsonb) on conflict (col,id) do update set data = excluded.data`, [col, id, JSON.stringify({ ...d, ...yama })]);
      return null;
    } catch (e) { return String(e.message || e); }
  };
  const sunucu = async (col, id, yama) => { await kim("", "service_role"); await q(`update docs set data = data || $3::jsonb where col=$1 and id=$2`, [col, id, JSON.stringify(yama)]); };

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
  for (const m of ["009_guvenlik_yonetici.sql", "010_bh_kilit.sql", "011_bh_yetki.sql", "012_tahsilat_yetki.sql", "013_belge_kimlik_koruma.sql", "014_bh_belirsiz.sql"]) await db.exec(MIG(m));
  await db.exec(`update docs set data = jsonb_set(data,'{liste}', data->'liste' || '[{"eposta":"${USTA}","rol":"usta"},{"eposta":"${KASIYER}","rol":"kasiyer"}]') where col='ayarlar' and id='kullanicilar'`);

  const B1 = { kimlik: "AK000000000001", tur: "tahsilat", anahtar: "10|120|Nakit", tutar: 120, zaman: 5000, kontrol: 4, durum: "bulunamadi" };
  const B2 = { kimlik: "AK000000000002", tur: "tahsilat", anahtar: "20|50|Nakit", tutar: 50, zaman: 6000, kontrol: 1, durum: "kontrol" };
  await ic();
  await q(`insert into docs values ('satislar','S1',$1::jsonb)`, [JSON.stringify({ id: "S1", no: "S1", tahsilatlar: [{ t: 10, tutar: 120, yontem: "Nakit" }, { t: 20, tutar: 50, yontem: "Nakit" }], bhGuid: "G1", bhYarim: ["tahsilat:10|120|Nakit", "tahsilat:20|50|Nakit"], bhBelirsiz: [B1, B2] })]);
  let h, d;

  // T11: program sunucu alanlarını yazamaz
  h = await yaz(SAHIP, "satislar", "S1", { bhBelirsiz: [], bhFaturaKontrol: { sonuc: "degil" }, bhBelirsizGecmis: [{ sahte: 1 }] });
  d = await al("satislar", "S1");
  ok("T11 yönetici dahil program bhBelirsiz/bhFaturaKontrol/bhBelirsizGecmis yazamıyor (yok sayılıyor)", !h && d.bhBelirsiz.length === 2 && !("bhFaturaKontrol" in d) && !("bhBelirsizGecmis" in d), h);
  h = await yaz(USTA, "satislar", "S1", { bhBelirsiz: [{ ...B1, durum: "bulunamadi" }, { ...B2, durum: "bulunamadi" }] });
  ok("T11 usta belirsiz işlemin durumunu değiştiremiyor", !h && (await al("satislar", "S1")).bhBelirsiz[1].durum === "kontrol");
  await ic(); await q(`insert into docs values ('satislar','S0','{"id":"S0"}')`);
  h = await yaz(KASIYER, "satislar", "SY", { no: "SY", bhBelirsiz: [B1], bhBelirsizKarar: { [B1.kimlik]: { karar: "gonder", zaman: 5000 } }, bhFaturaKontrol: { sonuc: "degil" } });
  d = await al("satislar", "SY");
  ok("T11 yeni kayıtta sunucu alanları ve karar kaldırılıyor", !h && d && !("bhBelirsiz" in d) && !("bhBelirsizKarar" in d) && !("bhFaturaKontrol" in d), h);
  // bhYarim (010) zaten korunuyor: belirsiz tahsilat niyeti programdan silinemez
  h = await yaz(SAHIP, "satislar", "S1", { bhYarim: [] });
  ok("Belirsiz tahsilat niyeti (bhYarim) programdan silinemiyor (010)", (await al("satislar", "S1")).bhYarim.length === 2);

  // T9: karar yalnızca yönetici
  for (const [ad, e] of [["usta", USTA], ["kasiyer", KASIYER]]) {
    h = await yaz(e, "satislar", "S1", { bhBelirsizKarar: { [B1.kimlik]: { karar: "gonder", zaman: 5000 } } });
    ok(`T9 ${ad} yeniden gönderim kararı veremiyor (AKCAN_YETKI)`, /AKCAN_YETKI/.test(h || "") && !("bhBelirsizKarar" in (await al("satislar", "S1"))), h);
    h = await yaz(e, "satislar", "S1", { bhBelirsizKarar: { [B1.kimlik]: { karar: "var", zaman: 5000 } } });
    ok(`T9 ${ad} 'BizimHesap'ta var' kararı da veremiyor`, /AKCAN_YETKI/.test(h || ""), h);
  }
  h = await yaz("yabanci@ornek.com", "satislar", "S1", { bhBelirsizKarar: { [B1.kimlik]: { karar: "gonder", zaman: 5000 } } });
  ok("T9 listede olmayan kullanıcı karar veremiyor", !!h && !("bhBelirsizKarar" in (await al("satislar", "S1"))), h);
  h = await yaz(SAHIP, "satislar", "S1", { bhBelirsizKarar: { [B2.kimlik]: { karar: "gonder", zaman: 6000 } } });
  ok("Yönetici de otomatik kontrol bitmeden 'gönder' diyemiyor (durum kontrol)", /AKCAN_BELIRSIZ/.test(h || ""), h);
  h = await yaz(SAHIP, "satislar", "S1", { bhBelirsizKarar: { AKYOK: { karar: "var", zaman: 1 } } });
  ok("Olmayan işleme karar verilemiyor", /AKCAN_BELIRSIZ/.test(h || ""), h);
  h = await yaz(SAHIP, "satislar", "S1", { bhBelirsizKarar: { [B1.kimlik]: { karar: "gonder", zaman: 4999 } } });
  ok("Eski zamana ait karar reddediliyor (ekran yenilenmeli)", /AKCAN_BELIRSIZ/.test(h || ""), h);
  h = await yaz(SAHIP, "satislar", "S1", { bhBelirsizKarar: { [B1.kimlik]: { karar: "sil", zaman: 5000 } } });
  ok("Geçersiz karar türü reddediliyor", /AKCAN_BELIRSIZ/.test(h || ""), h);
  h = await yaz(SAHIP, "satislar", "S1", { bhBelirsizKarar: { [B1.kimlik]: { karar: "gonder", zaman: 5000, eposta: "baskasi@x" } } });
  d = await al("satislar", "S1");
  const k1 = d.bhBelirsizKarar?.[B1.kimlik];
  ok("T9 yönetici 'bulunamadı' işlem için 'gönder' kararı verebiliyor", !h && k1?.karar === "gonder" && Number(k1.zaman) === 5000, h);
  ok("Karar sunucuda kararı verenin e-postası ve zamanla damgalanıyor (gönderilen e-posta yok sayılıyor)", k1?.eposta === SAHIP && Number(k1.t) > 0);
  ok("Karar denetim izine yazıldı (bhBelirsizGecmis)", d.bhBelirsizGecmis?.length === 1 && d.bhBelirsizGecmis[0].karar === "gonder" && d.bhBelirsizGecmis[0].eposta === SAHIP && d.bhBelirsizGecmis[0].rol === "yonetici");
  h = await yaz(SAHIP, "satislar", "S1", { bhBelirsizKarar: { [B2.kimlik]: { karar: "var", zaman: 6000 } } });
  d = await al("satislar", "S1");
  ok("Yönetici 'var' kararı kontrol sürerken de verilebiliyor; önceki karar silinmiyor", !h && d.bhBelirsizKarar?.[B2.kimlik]?.karar === "var" && d.bhBelirsizKarar?.[B1.kimlik]?.karar === "gonder" && d.bhBelirsizGecmis?.length === 2, h);
  h = await yaz(KASIYER, "satislar", "S1", { not: "kasiyer kaydetti", bhBelirsizKarar: {} });
  d = await al("satislar", "S1");
  ok("Kararı olmayan eski kopyayı kaydetmek kararları silmiyor (kasiyerin normal kaydı engellenmiyor)", !h && d.not === "kasiyer kaydetti" && Object.keys(d.bhBelirsizKarar).length === 2, h);
  h = await yaz(USTA, "satislar", "S1", { not: "usta" });
  ok("Kararlara dokunmayan normal kayıt herkese açık", !h && (await al("satislar", "S1")).not === "usta", h);
  // 012 ile birlikte: belirsiz tahsilat satırını usta silemez / değiştiremez
  h = await yaz(USTA, "satislar", "S1", { tahsilatlar: [{ t: 20, tutar: 50, yontem: "Nakit" }] });
  ok("Belirsiz tahsilat satırı usta tarafından silinemiyor (012)", /AKCAN_TAHSILAT_YETKI/.test(h || ""), h);

  // Upsert yolu: BEFORE INSERT aşaması kararı silmemeli (yalnızca UPDATE kuralı uygulanmalı)
  await ic(); await q(`insert into docs values ('satislar','U1',$1::jsonb)`, [JSON.stringify({ id: "U1", bhBelirsiz: [B1] })]);
  h = await yaz(SAHIP, "satislar", "U1", { bhBelirsizKarar: { [B1.kimlik]: { karar: "var", zaman: 5000 } } });
  ok("Upsert (programın yazma yolu) ile verilen yönetici kararı kaydediliyor", !h && (await al("satislar", "U1")).bhBelirsizKarar?.[B1.kimlik]?.karar === "var", h);
  await kim(USTA); try { await q(`update docs set data = jsonb_set(data, '{bhBelirsizKarar}', '{"${B1.kimlik}":{"karar":"gonder","zaman":5000}}') where col='satislar' and id='U1'`); h = null; } catch (e) { h = e.message; }
  ok("Düz UPDATE yolunda da usta kararı değiştiremiyor", /AKCAN_YETKI/.test(h || ""), h);

  // Sunucu (service_role) serbest
  await sunucu("satislar", "S1", { bhBelirsiz: [], bhFaturaKontrol: { sonuc: "degil", zaman: 1 } });
  d = await al("satislar", "S1");
  ok("Sunucu (bh-push) belirsiz listesini ve kontrol sonucunu yazabiliyor", d.bhBelirsiz.length === 0 && d.bhFaturaKontrol.sonuc === "degil");

  // Diğer koleksiyonlar: müşteri, tedarikçi, alış
  await ic();
  await q(`insert into docs values ('musteriler','M1',$1::jsonb),('alislar','A1',$2::jsonb)`, [JSON.stringify({ id: "M1", ad: "Ali", bhBelirsiz: [B1] }), JSON.stringify({ id: "A1", no: "A1", bhBelirsiz: [B1] })]);
  h = await yaz(KASIYER, "musteriler", "M1", { bhBelirsizKarar: { [B1.kimlik]: { karar: "gonder", zaman: 5000 } } });
  ok("Müşteri kartında da karar yalnızca yönetici", /AKCAN_YETKI/.test(h || ""), h);
  h = await yaz(SAHIP, "musteriler", "M1", { bhBelirsiz: [], bhBelirsizKarar: { [B1.kimlik]: { karar: "gonder", zaman: 5000 } } });
  d = await al("musteriler", "M1");
  ok("Müşteri kartında yönetici kararı geçiyor, belirsiz liste korunuyor", !h && d.bhBelirsiz.length === 1 && d.bhBelirsizKarar[B1.kimlik].karar === "gonder", h);
  h = await yaz(SAHIP, "alislar", "A1", { bhBelirsizKarar: { [B1.kimlik]: { karar: "var", zaman: 5000 } } });
  ok("Alışta yönetici kararı geçiyor", !h && (await al("alislar", "A1")).bhBelirsizKarar[B1.kimlik].karar === "var", h);
  await ic(); await q(`insert into docs values ('stok','P1','{"id":"P1","bhBelirsiz":[1]}')`);
  h = await yaz(USTA, "stok", "P1", { bhBelirsiz: [2] });
  ok("Kapsam dışı koleksiyon (stok) etkilenmiyor", (await al("stok", "P1")).bhBelirsiz[0] === 2 || /policy|AKCAN/.test(h || ""), h);

  // T16 (SQL katmanı): STS-261117-04 — faturalaşmış satış programdan iptal edilemez (011, 014 ile birlikte)
  await ic(); await q(`insert into docs values ('satislar','STS',$1::jsonb)`, [JSON.stringify({ id: "STS", no: "STS-261117-04", bhGuid: "G9", bhFaturali: true, iptal: false })]);
  h = await yaz(SAHIP, "satislar", "STS", { iptal: true, bhAktarildi: false });
  ok("T16 faturalaşmış satış yönetici dahil programdan iptal edilemiyor (011, 014 yüklüyken)", /AKCAN_FATURALI_IPTAL/.test(h || "") && (await al("satislar", "STS")).iptal === false, h);

  // Tetikleyici sırası: 013 → 010 → 014 → 011 → … (alfabetik)
  await ic();
  const sira = (await q(`select string_agg(tgname, ',' order by tgname) s from pg_trigger where tgrelid='public.docs'::regclass and not tgisinternal`))[0].s;
  ok("Tetikleyici sırası: akcan_bh_alan_koru → akcan_bh_belirsiz_koru → akcan_bh_yetki_koru", /akcan_bh_alan_koru,akcan_bh_belirsiz_koru,akcan_bh_yetki_koru/.test(sira), sira);

  // Tekrar çalıştırma ve bağımsız geri dönüş
  const say = async (ad) => Number((await q(`select count(*) n from pg_trigger where tgrelid='public.docs'::regclass and tgname=$1`, [ad]))[0].n);
  await ic(); await db.exec(MIG("014_bh_belirsiz.sql"));
  ok("014 tekrar çalıştırılabiliyor, tetikleyici tek", (await say("akcan_bh_belirsiz_koru")) === 1);
  const once = JSON.stringify(await q("select col,id,data from docs order by col,id"));
  await ic(); await db.exec(GERI("014_geri.sql")); await db.exec(GERI("014_geri.sql"));
  ok("014 geri dönüşü yalnızca kendi tetikleyicisini kaldırıyor (009–013 duruyor), iki kez çalıştırılabiliyor",
    (await say("akcan_bh_belirsiz_koru")) === 0 && (await say("akcan_bh_alan_koru")) === 1 && (await say("akcan_bh_yetki_koru")) === 1 && (await say("akcan_tahsilat_koru")) === 1 && (await say("akcan_belge_kimlik_koru")) === 1);
  ok("014 geri dönüşü veri değiştirmiyor", JSON.stringify(await q("select col,id,data from docs order by col,id")) === once);
  ok("014 fonksiyonu kaldırıldı", Number((await q(`select count(*) n from pg_proc where proname='akcan_bh_belirsiz_koru'`))[0].n) === 0);
  h = await yaz(USTA, "satislar", "S1", { bhBelirsizKarar: { X: { karar: "gonder", zaman: 1 } } });
  ok("Geri dönüş sonrası kural yok (beklenen: geri dönüş kod geri alındıktan sonra yapılmalı)", !h, h);
  await ic(); await db.exec(MIG("014_bh_belirsiz.sql"));
  h = await yaz(USTA, "satislar", "S1", { bhBelirsizKarar: { Y: { karar: "gonder", zaman: 1 } } });
  ok("Yeniden uygulamadan sonra kural çalışıyor", /AKCAN_YETKI/.test(h || ""), h);
  // 013 geri alınsa da 014 bağımsız çalışır
  await ic(); await db.exec(GERI("013_geri.sql"));
  h = await yaz(USTA, "satislar", "S1", { bhBelirsizKarar: { Z: { karar: "gonder", zaman: 1 } } });
  ok("014, 013'ten bağımsız (013 geri alınınca da çalışıyor)", /AKCAN_YETKI/.test(h || ""), h);
  await ic(); await db.exec(MIG("013_belge_kimlik_koruma.sql"));

  console.log(sonuc.join("\n"));
  console.log(hata ? `errors ['${hata} kontrol başarısız']` : "errors []");
  process.exit(hata ? 1 : 0);
})().catch((e) => { console.log("FAIL", e.stack); process.exit(1); });
