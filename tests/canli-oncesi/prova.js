// CANLIYA GEÇİŞ PROVASI — gerçek PostgreSQL sunucusunda, canlı veritabanının kopyasıyla.
// Canlıya bağlanmaz. Kullanım:
//   PGHOST=/tmp/pgtest PGPORT=55432 PGUSER=postgres node tests/canli-oncesi/prova.js <canlı-yedek.json.gz>
// Yedek dosyası: kayıtlar (docs) + canlı şema (fonksiyonlar, tetikleyiciler, politikalar).
// Adımlar: canlının kopyası kurulur → doğrulama sorguları → 009 → 010 → 011 → 012 → 013 → 014 → 015 → tekrar çalıştırma →
// çok bağlantılı eş zamanlı kilit testleri → geri dönüş → yeniden uygulama. Her adımda veri parmak izi karşılaştırılır.
const fs = require("fs"), path = require("path"), zlib = require("zlib");
const { Client } = require("pg");
const KOK = path.join(__dirname, "..", "..");
const oku = (f) => fs.readFileSync(path.join(KOK, f), "utf8");
const yedek = JSON.parse(zlib.gunzipSync(fs.readFileSync(process.argv[2])).toString());
const DB = "prova_" + Date.now();
const sonuc = []; let hata = 0;
const ok = (ad, k, det) => { sonuc.push((k ? "OK   " : "HATA ") + ad + (det !== undefined ? " :: " + det : "")); if (!k) hata++; console.log(sonuc[sonuc.length - 1]); };
const yeniBag = async (db = DB) => { const c = new Client({ database: db }); await c.connect(); return c; };
const bekle = (ms) => new Promise((r) => setTimeout(r, ms));

// dogrulama.sql'i bölümlere ayırıp çalıştırır
const DOGRULAMA = oku("supabase/kontrol/dogrulama.sql").split(/\n(?=-- \([A-D]\))/).filter((x) => /^-- \(/.test(x.trim()));
async function goruntu(c) {
  const o = {};
  for (const b of DOGRULAMA) { const ad = b.trim().slice(4, 5); o[ad] = (await c.query(b)).rows; }
  return o;
}

(async () => {
  const admin = await yeniBag("postgres");
  await admin.query(`create database ${DB}`);
  const c = await yeniBag();
  // ---- 1) Supabase ortamının gereken kısmı
  await c.query(`
    do $$ begin
      if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
      if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
      if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin bypassrls; end if;
    end $$;
    create schema auth;
    create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
    grant usage on schema auth to anon, authenticated, service_role;
    create schema net; create table net.cagrilar (url text, body jsonb, t timestamptz default now());
    create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}', headers jsonb default '{}', timeout_milliseconds int default 5000) returns bigint language sql as $$ insert into net.cagrilar(url, body) values (url, body) returning 1::bigint $$;
    create schema vault; create view vault.decrypted_secrets as select 'akcan_fn_url'::text as name, 'https://sahte'::text as decrypted_secret union all select 'akcan_fn_secret', 's';
    create table public.akcan_gizli (ad text primary key, deger text); insert into public.akcan_gizli values ('fn_url','https://sahte'),('fn_secret','s');
    create table public.docs (col text not null, id text not null, data jsonb not null default '{}'::jsonb, updated_at timestamptz default now(), primary key (col, id));
    create table public.stok_son (stok_id text, depo text, miktar numeric, guncelleme timestamptz default now(), ilk timestamptz default now(), primary key (stok_id, depo));
    create table public.stok_cikis (gun date, stok_id text, depo text, cikis numeric, primary key (gun, stok_id, depo));
    alter table public.docs enable row level security;
    grant usage on schema public to anon, authenticated, service_role;
    grant select, insert, update, delete on public.docs to authenticated, service_role;
  `);
  // ---- 2) Canlıdaki fonksiyonlar, tetikleyiciler, politikalar (yedekteki tanımlarla birebir)
  const S = yedek.sema;
  for (const f of S.fonksiyonlar) await c.query(f.tanim);
  for (const t of S.tetikleyiciler) await c.query(t.tanim);
  for (const p of S.politikalar.filter((x) => x.schemaname === "public")) {
    const roller = (Array.isArray(p.roles) ? p.roles : String(p.roles).replace(/[{}]/g, "").split(",")).join(", ");
    await c.query(`create policy "${p.policyname}" on public.${p.tablename} as ${p.permissive} for ${p.cmd} to ${roller}` +
      (p.qual ? ` using (${p.qual})` : "") + (p.with_check ? ` with check (${p.with_check})` : ""));
  }
  await c.query(`revoke all on function public.akcan_rol() from public, anon; grant execute on function public.akcan_rol() to authenticated, service_role;`);
  // ---- 3) Canlı verinin kopyası (tetikleyiciler yüklemede çalışmaz)
  await c.query("set session_replication_role = replica");
  const satirlar = yedek.docs;
  for (let i = 0; i < satirlar.length; i += 500) {
    const parca = satirlar.slice(i, i + 500); const v = [], p = [];
    parca.forEach((r, j) => { v.push(`($${j * 3 + 1}, $${j * 3 + 2}, $${j * 3 + 3}::jsonb)`); p.push(r[0], r[1], JSON.stringify(r[2])); });
    await c.query(`insert into docs (col, id, data) values ${v.join(",")}`, p);
  }
  await c.query("update docs set updated_at = now() - interval '1 day'"); // kopyanın yükleme anı "son değişiklik" sayılmasın
  await c.query("set session_replication_role = origin");
  ok("Canlı kopyası kuruldu", Number((await c.query("select count(*) n from docs")).rows[0].n) === satirlar.length, satirlar.length + " kayıt, " + S.fonksiyonlar.length + " fonksiyon, " + S.politikalar.length + " politika");
  const eskiRol = (await c.query("select pg_get_functiondef('public.akcan_rol'::regproc) d")).rows[0].d;

  // Rol simülasyonu (Supabase'deki gibi: rol + JWT iddiaları)
  const olarak = async (cl, rol, eposta) => { await cl.query("reset role"); await cl.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ role: rol, email: eposta })]); await cl.query(`set role ${rol}`); };
  const sifirla = async (cl) => { await cl.query("reset role"); await cl.query(`select set_config('request.jwt.claims', '', false)`); };
  const say = async (cl, sql) => Number((await cl.query(sql)).rows[0].n);

  // ---- 4) ÖNCE
  const G0 = await goruntu(c);
  await olarak(c, "authenticated", "yabanci@ornek.com");
  ok("ÖNCE: yabancı e-posta yönetici (açık canlı kopyada doğrulandı)", (await c.query("select akcan_rol() r")).rows[0].r === "yonetici");
  ok("ÖNCE: yabancı bütün kayıtları okuyor", (await say(c, "select count(*) n from docs")) === satirlar.length);
  await sifirla(c);

  // ---- 5) 009
  await c.query(oku("supabase/migrations/009_guvenlik_yonetici.sql"));
  const G1 = await goruntu(c);
  ok("009 sonrası: iş verileri değişmedi (A parmak izleri)", JSON.stringify(G1.A) === JSON.stringify(G0.A));
  ok("009 sonrası: para/stok toplamları değişmedi (B)", JSON.stringify(G1.B) === JSON.stringify(G0.B), JSON.stringify(G1.B[0]));
  ok("009 sonrası: kullanıcı listesi = sahip yönetici", G1.D[0].kullanicilar === "akcangroupotomotiv@gmail.com:yonetici");
  ok("009 sonrası: değişen tek kayıt ayarlar/kullanicilar", JSON.stringify(G1.C.map((x) => [x.col, Number(x.degisen)])) === JSON.stringify([["ayarlar", 1]]), JSON.stringify(G1.C));
  await olarak(c, "authenticated", "yabanci@ornek.com");
  ok("009: yabancı 0 kayıt okuyor", (await say(c, "select count(*) n from docs")) === 0);
  let ek = true; try { await c.query(`insert into docs values ('satislar','X','{}')`); } catch { ek = false; }
  ok("009: yabancı kayıt ekleyemiyor", !ek);
  await olarak(c, "authenticated", "AkcanGroupOtomotiv@gmail.com");
  ok("009: sahip yönetici ve hepsini okuyor", (await c.query("select akcan_rol() r")).rows[0].r === "yonetici" && (await say(c, "select count(*) n from docs")) === satirlar.length + 1);
  await olarak(c, "anon", "");
  let anon = 0; try { anon = await say(c, "select count(*) n from docs"); } catch { anon = 0; }
  ok("009: giriş yapmamış (anon) 0 kayıt", anon === 0);
  await sifirla(c);
  // Mevcut fonksiyonlarla uyum: akcan_rol kullanan fonksiyonlar çalışıyor
  await olarak(c, "authenticated", "akcangroupotomotiv@gmail.com");
  ok("009: stok tüketim ve izleme fonksiyonları sahipte çalışıyor", (await c.query("select count(*) n from akcan_stok_tuketim(30)")).rows.length === 1 && (await c.query("select akcan_stok_izleme_baslangic()")).rows.length === 1);
  await olarak(c, "authenticated", "yabanci@ornek.com");
  let esitle = true; try { await c.query("select akcan_simdi_esitle()"); } catch { esitle = false; }
  ok("009: yabancı 'Şimdi eşitle'yi çalıştıramıyor", !esitle);
  await olarak(c, "service_role", "");
  ok("009: sunucu (service_role) bütün kayıtlara erişiyor (eşitleme işleri etkilenmez)", (await say(c, "select count(*) n from docs")) === satirlar.length + 1);
  await sifirla(c);
  // Tekrar çalıştırma
  await c.query(`update docs set data = jsonb_set(data, '{liste}', data->'liste' || '[{"eposta":"usta@ornek.com","rol":"usta"}]') where col='ayarlar' and id='kullanicilar'`);
  await c.query(oku("supabase/migrations/009_guvenlik_yonetici.sql"));
  ok("009 ikinci kez çalıştırıldı: hata yok, mevcut liste korunuyor", ((await goruntu(c)).D[0].kullanicilar || "").includes("usta@ornek.com"));
  await olarak(c, "authenticated", "usta@ornek.com");
  ok("009: usta alış fiyatlarını (maliyet) görmüyor, silemiyor", (await say(c, "select count(*) n from docs where col='maliyet'")) === 0 && (await c.query("delete from docs where col='stok'")).rowCount === 0);
  await sifirla(c);

  // ---- 6) 010
  await c.query(oku("supabase/migrations/010_bh_kilit.sql"));
  const G2 = await goruntu(c);
  ok("010 sonrası: iş verileri değişmedi (A)", JSON.stringify(G2.A) === JSON.stringify(G0.A));
  ok("010 sonrası: para/stok toplamları değişmedi (B)", JSON.stringify(G2.B) === JSON.stringify(G0.B));
  ok("010 sonrası: 3 yeni fonksiyon ve koruma tetikleyicisi var", Number(G2.D[0].yeni_fonksiyon_sayisi) === 3 && /akcan_bh_alan_koru/.test(G2.D[0].tetikleyiciler), G2.D[0].tetikleyiciler);
  await c.query(oku("supabase/migrations/010_bh_kilit.sql"));
  ok("010 ikinci kez çalıştırıldı: hata yok, tetikleyici tek", ((await goruntu(c)).D[0].tetikleyiciler.match(/akcan_bh_alan_koru/g) || []).length === 1);

  // ---- 6b) 011 (Y-1/Y-2 sunucu yetki kuralları)
  await c.query(oku("supabase/migrations/011_bh_yetki.sql"));
  const G5 = await goruntu(c);
  ok("011 sonrası: iş verileri değişmedi (A) ve toplamlar aynı (B)", JSON.stringify(G5.A) === JSON.stringify(G0.A) && JSON.stringify(G5.B) === JSON.stringify(G0.B));
  ok("011 sonrası: yetki tetikleyicisi var", Number(G5.D[0].yeni_fonksiyon_sayisi) === 4 && /akcan_bh_yetki_koru/.test(G5.D[0].tetikleyiciler), G5.D[0].tetikleyiciler);
  await c.query(oku("supabase/migrations/011_bh_yetki.sql"));
  ok("011 ikinci kez çalıştırıldı: hata yok, tetikleyici tek", ((await goruntu(c)).D[0].tetikleyiciler.match(/akcan_bh_yetki_koru/g) || []).length === 1);
  {
    const fat = satirlar.find((r) => ["satislar", "isemirleri", "alislar"].includes(r[0]) && r[2].bhFaturali === true && r[2].bhGuid);
    const P1 = await yeniBag(); await olarak(P1, "authenticated", "akcangroupotomotiv@gmail.com");
    if (fat) {
      const [fc, fi, fd] = fat;
      const iptalli = fc === "isemirleri" ? { ...fd, durum: "İptal" } : { ...fd, iptal: true };
      let h = null; try { await P1.query("update docs set data=$3::jsonb where col=$1 and id=$2", [fc, fi, JSON.stringify(iptalli)]); } catch (e) { h = e.message; }
      ok("011 (canlı kopyası): faturalaşmış gerçek belge programdan iptal edilemiyor (yönetici dahil)", /AKCAN_FATURALI_IPTAL/.test(h || ""), `${fc}/${fi}`);
      await P1.query("update docs set data = data || '{\"bhYenidenGonder\":true}'::jsonb where col=$1 and id=$2", [fc, fi]);
      const y = (await c.query("select data from docs where col=$1 and id=$2", [fc, fi])).rows[0].data;
      ok("011 (canlı kopyası): faturalaşmış gerçek belgede yeniden gönderim isteği yok sayılıyor, bhGuid duruyor", y.bhYenidenGonder !== true && y.bhGuid === fd.bhGuid);
    } else ok("011 (canlı kopyası): faturalaşmış belge bulunamadı", false);
    const gon = satirlar.find((r) => ["satislar", "isemirleri", "alislar"].includes(r[0]) && r[2].bhGuid);
    let h2 = null; try { await P1.query("delete from docs where col=$1 and id=$2", [gon[0], gon[1]]); } catch (e) { h2 = e.message; }
    ok("011 (canlı kopyası): BizimHesap'a gönderilmiş belge silinemiyor", /AKCAN_BH_SILINEMEZ/.test(h2 || ""));
    await P1.end();
    const G6 = await goruntu(c);
    ok("011 denemeleri sonrası: iş verileri değişmedi (A)", JSON.stringify(G6.A) === JSON.stringify(G0.A));
  }

  // ---- 6c) 012 (K-1 tahsilat yetkisi ve denetim izi)
  await c.query(oku("supabase/migrations/012_tahsilat_yetki.sql"));
  const G7 = await goruntu(c);
  ok("012 sonrası: iş verileri değişmedi (A) ve toplamlar aynı (B)", JSON.stringify(G7.A) === JSON.stringify(G0.A) && JSON.stringify(G7.B) === JSON.stringify(G0.B));
  ok("012 sonrası: tahsilat tetikleyicisi var", Number(G7.D[0].yeni_fonksiyon_sayisi) === 5 && /akcan_tahsilat_koru/.test(G7.D[0].tetikleyiciler), G7.D[0].tetikleyiciler);
  await c.query(oku("supabase/migrations/012_tahsilat_yetki.sql"));
  ok("012 ikinci kez çalıştırıldı: hata yok, tetikleyici tek", ((await goruntu(c)).D[0].tetikleyiciler.match(/akcan_tahsilat_koru/g) || []).length === 1);
  {
    // Canlı kopyasındaki gerçek tahsilatlı kayıtlarla: deneme için listeye geçici bir usta eklenir (yalnızca kopyada)
    await c.query(`update docs set data = jsonb_set(data,'{liste}', data->'liste' || '[{"eposta":"usta@prova.test","rol":"usta"}]') where col='ayarlar' and id='kullanicilar'`);
    const tahli = satirlar.filter((r) => ["satislar", "isemirleri"].includes(r[0]) && (r[2].tahsilatlar || []).length);
    const U = await yeniBag(); await olarak(U, "authenticated", "usta@prova.test");
    let red = 0;
    for (const [tc, ti, td] of tahli) {
      try { await U.query("update docs set data=$3::jsonb where col=$1 and id=$2", [tc, ti, JSON.stringify({ ...td, tahsilatlar: [] })]); } catch (e) { if (/AKCAN_TAHSILAT_YETKI/.test(e.message)) red++; }
    }
    ok(`012 (canlı kopyası): usta ${tahli.length} gerçek kaydın hiçbirinde tahsilat silemiyor`, tahli.length > 0 && red === tahli.length, `${red}/${tahli.length}`);
    const fat = tahli.find((r) => r[2].bhFaturali && (r[2].bhGonderilenTahsilat || []).length);
    const Y = await yeniBag(); await olarak(Y, "authenticated", "akcangroupotomotiv@gmail.com");
    if (fat) {
      let h = null; try { await Y.query("update docs set data=$3::jsonb where col=$1 and id=$2", [fat[0], fat[1], JSON.stringify({ ...fat[2], tahsilatlar: [] })]); } catch (e) { h = e.message; }
      ok("012 (canlı kopyası): faturalaşmış gerçek belgenin gitmiş tahsilatı yönetici tarafından da iptal edilemiyor", /AKCAN_FATURALI_TAHSILAT/.test(h || ""), `${fat[0]}/${fat[1]}`);
    } else ok("012 (canlı kopyası): gitmiş tahsilatlı faturalaşmış belge yok, bu kontrol atlandı", true);
    await U.end(); await Y.end();
    await c.query(`update docs set data = jsonb_set(data,'{liste}', (select jsonb_agg(x) from jsonb_array_elements(data->'liste') x where x->>'eposta' <> 'usta@prova.test')) where col='ayarlar' and id='kullanicilar'`);
    const G8 = await goruntu(c);
    ok("012 denemeleri sonrası: iş verileri ve toplamlar değişmedi (A, B)", JSON.stringify(G8.A) === JSON.stringify(G0.A) && JSON.stringify(G8.B) === JSON.stringify(G0.B));
  }

  // ---- 6d) 013 (S-1 belge kimlik koruması)
  await c.query(oku("supabase/migrations/013_belge_kimlik_koruma.sql"));
  const G9 = await goruntu(c);
  ok("013 sonrası: iş verileri değişmedi (A) ve toplamlar aynı (B)", JSON.stringify(G9.A) === JSON.stringify(G0.A) && JSON.stringify(G9.B) === JSON.stringify(G0.B));
  ok("013 sonrası: kimlik tetikleyicisi var", Number(G9.D[0].yeni_fonksiyon_sayisi) === 6 && /akcan_belge_kimlik_koru/.test(G9.D[0].tetikleyiciler), G9.D[0].tetikleyiciler);
  await c.query(oku("supabase/migrations/013_belge_kimlik_koruma.sql"));
  ok("013 ikinci kez çalıştırıldı: hata yok, tetikleyici tek", ((await goruntu(c)).D[0].tetikleyiciler.match(/akcan_belge_kimlik_koru/g) || []).length === 1);
  {
    await c.query(`update docs set data = jsonb_set(data,'{liste}', data->'liste' || '[{"eposta":"usta@prova.test","rol":"usta"}]') where col='ayarlar' and id='kullanicilar'`);
    const hedefler = satirlar.filter((r) => ["satislar", "isemirleri", "musteriler"].includes(r[0]));
    const deneyen = [["usta", "authenticated", "usta@prova.test"], ["yönetici", "authenticated", "akcangroupotomotiv@gmail.com"], ["service_role", "service_role", ""]];
    for (const [ad, rol, ep] of deneyen) {
      const B = await yeniBag(); await olarak(B, rol, ep);
      let red = 0;
      for (const [hc, hi] of hedefler) {
        try { await B.query("update docs set col='gizli' where col=$1 and id=$2", [hc, hi]); } catch (e) { if (/AKCAN_KIMLIK/.test(e.message)) red++; }
        try { await B.query("update docs set id=id||'-x' where col=$1 and id=$2", [hc, hi]); } catch (e) { if (/AKCAN_KIMLIK/.test(e.message)) red++; }
      }
      ok(`013 (canlı kopyası): ${ad} ${hedefler.length} gerçek belgenin hiçbirinin koleksiyonunu/kimliğini değiştiremiyor`, red === hedefler.length * 2, `${red}/${hedefler.length * 2}`);
      await B.end();
    }
    ok("013 (canlı kopyası): hiçbir belge 'gizli' koleksiyonuna geçmedi", (await say(c, "select count(*) n from docs where col='gizli' or id like '%-x'")) === 0);
    // Sistem tetikleyicisi akcan_maliyet_ayir (gerçek şemadan) 013 ile çalışıyor: işlem içinde denenir, geri alınır
    const st = satirlar.find((r) => r[0] === "stok"), sat = satirlar.find((r) => r[0] === "satislar");
    await c.query("begin");
    let mh = null;
    try {
      await c.query(`update docs set data = jsonb_set(data, '{kalemler}', jsonb_build_array(jsonb_build_object('stokId', $3::text, 'adet', 1, 'fiyat', 10, 'alis', 5))) where col=$1 and id=$2`, ["satislar", sat[1], st[1]]);
      mh = (await say(c, `select count(*) n from docs where col='maliyet' and id='fis:satislar:${sat[1]}'`)) === 1 ? null : "maliyet fişi yok";
    } catch (e) { mh = e.message; }
    await c.query("rollback");
    ok("013 ile sistem tetikleyicisi akcan_maliyet_ayir maliyet belgesini yazabiliyor (işlem geri alındı)", mh === null, mh);
    await c.query(`update docs set data = jsonb_set(data,'{liste}', (select jsonb_agg(x) from jsonb_array_elements(data->'liste') x where x->>'eposta' <> 'usta@prova.test')) where col='ayarlar' and id='kullanicilar'`);
    const G10 = await goruntu(c);
    ok("013 denemeleri sonrası: iş verileri ve toplamlar değişmedi (A, B)", JSON.stringify(G10.A) === JSON.stringify(G0.A) && JSON.stringify(G10.B) === JSON.stringify(G0.B));
  }

  // ---- 6e) 014 (S-3b belirsiz işlem koruması)
  await c.query(oku("supabase/migrations/014_bh_belirsiz.sql"));
  const G11 = await goruntu(c);
  ok("014 sonrası: iş verileri değişmedi (A) ve toplamlar aynı (B)", JSON.stringify(G11.A) === JSON.stringify(G0.A) && JSON.stringify(G11.B) === JSON.stringify(G0.B));
  ok("014 sonrası: belirsiz işlem tetikleyicisi var, canlı kopyada belirsiz işlem yok", Number(G11.D[0].yeni_fonksiyon_sayisi) === 7 && /akcan_bh_belirsiz_koru/.test(G11.D[0].tetikleyiciler) && Number(G11.D[0].belirsiz_islem) === 0, G11.D[0].tetikleyiciler);
  await c.query(oku("supabase/migrations/014_bh_belirsiz.sql"));
  ok("014 ikinci kez çalıştırıldı: hata yok, tetikleyici tek", ((await goruntu(c)).D[0].tetikleyiciler.match(/akcan_bh_belirsiz_koru/g) || []).length === 1);
  {
    await sifirla(c);
    await c.query(`update docs set data = jsonb_set(data,'{liste}', data->'liste' || '[{"eposta":"usta@prova.test","rol":"usta"}]') where col='ayarlar' and id='kullanicilar'`);
    const gs = satirlar.find((r) => r[0] === "satislar" && r[2].bhGuid) || satirlar.find((r) => r[0] === "satislar");
    const [sc, si, sd] = gs;
    const E = { kimlik: "AKPROVA0000001", tur: "tahsilat", anahtar: "1|1|Nakit", tutar: 1, zaman: 1234, kontrol: 4, durum: "bulunamadi" };
    const upsert = async (cl, data) => { try { await cl.query("insert into docs (col,id,data) values ($1,$2,$3::jsonb) on conflict (col,id) do update set data = excluded.data", [sc, si, JSON.stringify(data)]); return null; } catch (e) { return e.message; } };
    const oku1 = async () => (await c.query("select data from docs where col=$1 and id=$2", [sc, si])).rows[0].data;
    const Sv = await yeniBag(); await olarak(Sv, "service_role", "");
    await Sv.query("update docs set data = data || $3::jsonb where col=$1 and id=$2", [sc, si, JSON.stringify({ bhBelirsiz: [E] })]);
    ok("014 (canlı kopyası): sunucu gerçek satışa belirsiz işlem yazabiliyor", (await oku1()).bhBelirsiz?.[0]?.kimlik === E.kimlik);
    const U = await yeniBag(); await olarak(U, "authenticated", "usta@prova.test");
    let h = await upsert(U, { ...(await oku1()), bhBelirsizKarar: { [E.kimlik]: { karar: "gonder", zaman: 1234 } } });
    ok("014 (canlı kopyası): usta karar veremiyor", /AKCAN_YETKI/.test(h || ""), h);
    h = await upsert(U, { ...(await oku1()), bhBelirsiz: [] });
    ok("014 (canlı kopyası): program belirsiz listesini silemiyor", !h && (await oku1()).bhBelirsiz.length === 1, h);
    const Y = await yeniBag(); await olarak(Y, "authenticated", "akcangroupotomotiv@gmail.com");
    h = await upsert(Y, { ...(await oku1()), bhBelirsizKarar: { [E.kimlik]: { karar: "gonder", zaman: 1234 } } });
    const dk = await oku1();
    ok("014 (canlı kopyası): yönetici kararı upsert ile kaydediliyor, damgalı ve denetim izinde", !h && dk.bhBelirsizKarar?.[E.kimlik]?.eposta === "akcangroupotomotiv@gmail.com" && dk.bhBelirsizGecmis?.length === 1, h);
    // 60 eş zamanlı bağlantı: kararı yalnızca yönetici yazabilir, kimse belirsiz listeyi değiştiremez
    const coklu = [];
    for (let i = 0; i < 30; i++) { const b = await yeniBag(); await olarak(b, "authenticated", i % 2 ? "usta@prova.test" : "akcangroupotomotiv@gmail.com"); coklu.push(b); }
    const veri = await oku1();
    const sonuclar = await Promise.all(coklu.map((b, i) => upsert(b, { ...veri, bhBelirsiz: [], bhBelirsizKarar: { ...veri.bhBelirsizKarar, [E.kimlik]: { karar: i % 2 ? "var" : "gonder", zaman: 1234 } } })));
    const dk2 = await oku1();
    ok("014 (canlı kopyası): 30 eş zamanlı yazımda usta kararları reddedildi, belirsiz liste değişmedi", sonuclar.filter((x, i) => i % 2 && /AKCAN_YETKI/.test(x || "")).length === 15 && dk2.bhBelirsiz.length === 1 && dk2.bhBelirsizKarar[E.kimlik].karar === "gonder", sonuclar.filter(Boolean).length + " red");
    for (const b of [...coklu, Sv, U, Y]) await b.end();
    await c.query("update docs set data=$3::jsonb where col=$1 and id=$2", [sc, si, JSON.stringify(sd)]);
    await c.query(`update docs set data = jsonb_set(data,'{liste}', (select jsonb_agg(x) from jsonb_array_elements(data->'liste') x where x->>'eposta' <> 'usta@prova.test')) where col='ayarlar' and id='kullanicilar'`);
    const G12 = await goruntu(c);
    ok("014 denemeleri sonrası: iş verileri ve toplamlar değişmedi (A, B)", JSON.stringify(G12.A) === JSON.stringify(G0.A) && JSON.stringify(G12.B) === JSON.stringify(G0.B));
  }

  // ---- 6f) 015 (C-8 yeni kayıt ekleme koruması)
  {
    await sifirla(c);
    await c.query(`update docs set data = jsonb_set(data,'{liste}', data->'liste' || '[{"eposta":"usta@prova.test","rol":"usta"}]') where col='ayarlar' and id='kullanicilar'`);
    const gs = satirlar.find((r) => r[0] === "satislar" && r[2].bhGuid) || satirlar.find((r) => r[0] === "satislar");
    const sahte = { id: "PROVA-C8", no: "PROVA-C8", iptal: true, bhAktarildi: false, bhGuid: gs[2].bhGuid || "G", tahsilatlar: [], bhGonderilenTahsilat: gs[2].bhGonderilenTahsilat || [{ anahtar: "a", guid: "b" }] };
    const upsert = async (cl, id, data) => { try { await cl.query("insert into docs (col,id,data) values ('satislar',$1,$2::jsonb) on conflict (col,id) do update set data = excluded.data", [id, JSON.stringify(data)]); return null; } catch (e) { return e.message; } };
    const U = await yeniBag(); await olarak(U, "authenticated", "usta@prova.test");
    let h = await upsert(U, "PROVA-C8", sahte);
    ok("015 öncesi (canlı kopyası): usta başka belgenin bhGuid'iyle sahte kayıt ekleyebiliyor (C-8)", !h, h);
    await c.query("delete from docs where col='satislar' and id='PROVA-C8'");
    await c.query(oku("supabase/migrations/015_bh_ekleme_koruma.sql"));
    const G13 = await goruntu(c);
    ok("015 sonrası: iş verileri değişmedi (A) ve toplamlar aynı (B); fonksiyon sayısı 8",
      JSON.stringify(G13.A) === JSON.stringify(G0.A) && JSON.stringify(G13.B) === JSON.stringify(G0.B) && Number(G13.D[0].yeni_fonksiyon_sayisi) === 8 && /akcan_bh_ekleme_koru/.test(G13.D[0].tetikleyiciler));
    await c.query(oku("supabase/migrations/015_bh_ekleme_koruma.sql"));
    ok("015 ikinci kez çalıştırıldı: hata yok, tetikleyici tek", ((await goruntu(c)).D[0].tetikleyiciler.match(/akcan_bh_ekleme_koru/g) || []).length === 1);
    h = await upsert(U, "PROVA-C8", sahte);
    ok("015 (canlı kopyası): sahte kayıt reddedildi (AKCAN_BH_EKLEME), tabloya yazılmadı", /AKCAN_BH_EKLEME/.test(h || "") && !(await c.query("select 1 from docs where col='satislar' and id='PROVA-C8'")).rows.length, h);
    h = await upsert(U, "PROVA-MESRU", { id: "PROVA-MESRU", no: "PROVA-MESRU", bhAktarildi: false, tahsilatlar: [{ t: 1, tutar: 1, yontem: "Nakit" }] });
    ok("015 (canlı kopyası): meşru yeni satış eklenebiliyor", !h, h);
    h = await upsert(U, gs[1], { ...gs[2], not: "prova" });
    const gd = (await c.query("select data from docs where col='satislar' and id=$1", [gs[1]])).rows[0].data;
    ok("015 (canlı kopyası): gerçek bir satışı upsert ile kaydetmek çalışıyor, BizimHesap alanları korunuyor", !h && gd.not === "prova" && gd.bhGuid === gs[2].bhGuid, h);
    await U.end();
    await c.query("delete from docs where col='satislar' and id='PROVA-MESRU'");
    await c.query("update docs set data=$3::jsonb where col=$1 and id=$2", [gs[0], gs[1], JSON.stringify(gs[2])]);
    await c.query(`update docs set data = jsonb_set(data,'{liste}', (select jsonb_agg(x) from jsonb_array_elements(data->'liste') x where x->>'eposta' <> 'usta@prova.test')) where col='ayarlar' and id='kullanicilar'`);
    const G14 = await goruntu(c);
    ok("015 denemeleri sonrası: iş verileri ve toplamlar değişmedi (A, B)", JSON.stringify(G14.A) === JSON.stringify(G0.A) && JSON.stringify(G14.B) === JSON.stringify(G0.B));
  }

  // ---- 7) ÇOK BAĞLANTILI EŞ ZAMANLI KİLİT (gerçek PostgreSQL, ayrı oturumlar)
  const hedef = satirlar.find((r) => r[0] === "satislar" && r[2].bhGuid) || satirlar.find((r) => r[0] === "satislar");
  const [col, id] = hedef;
  const N = 60;
  const baglar = [];
  for (let i = 0; i < N; i++) { const b = await yeniBag(); await olarak(b, "service_role", ""); baglar.push(b); }
  // a) 60 bağlantı aynı anda aynı kaydı kilitlemeye çalışır
  const kazanan = await Promise.all(baglar.map((b, i) => b.query("select akcan_bh_kilit_al($1,$2,$3,150) d", [col, id, "S" + i]).then((r) => !!r.rows[0].d)));
  ok(`Eş zamanlı: ${N} ayrı bağlantıdan yalnızca 1'i kilidi aldı`, kazanan.filter(Boolean).length === 1, kazanan.filter(Boolean).length + " kazanan");
  const sahip = "S" + kazanan.indexOf(true);
  await baglar[0].query("select akcan_bh_yama($1,$2,$3,null,'{}'::jsonb,true)", [col, id, sahip]);
  // b) Açık işlem içinde kilit: ikinci bağlantı satır kilidinde bekler, sonra koşulu yeniden değerlendirip alamaz
  const A = baglar[1], B = baglar[2];
  await A.query("begin"); const a1 = (await A.query("select akcan_bh_kilit_al($1,$2,'A',150) d", [col, id])).rows[0].d;
  const t0 = Date.now(); const bSoz = B.query("select akcan_bh_kilit_al($1,$2,'B',150) d", [col, id]);
  await bekle(800); await A.query("commit");
  const b1 = (await bSoz).rows[0].d, sure = Date.now() - t0;
  ok("Eş zamanlı: B, A'nın işlemi bitene kadar bekledi ve kilidi alamadı", !!a1 && b1 === null && sure >= 750, `bekleme ${sure} ms`);
  // c) Kilit bırakılınca başka bağlantı alabilir; süresi dolan kilit devralınır
  await A.query("select akcan_bh_yama($1,$2,'A',null,'{}'::jsonb,true)", [col, id]);
  ok("Kilit bırakılınca başka bağlantı alıyor", !!(await B.query("select akcan_bh_kilit_al($1,$2,'B',1) d", [col, id])).rows[0].d);
  await bekle(1200);
  ok("Süresi dolan kilidi başka bağlantı devralıyor", !!(await A.query("select akcan_bh_kilit_al($1,$2,'A2',150) d", [col, id])).rows[0].d);
  await A.query("select akcan_bh_yama($1,$2,'A2',null,'{}'::jsonb,true)", [col, id]);
  // d) 10 tur × 60 bağlantı: her turda tam 1 kazanan
  let turHata = 0;
  for (let t = 0; t < 10; t++) {
    const k = await Promise.all(baglar.map((b, i) => b.query("select akcan_bh_kilit_al($1,$2,$3,150) d", [col, id, `T${t}-${i}`]).then((r) => !!r.rows[0].d)));
    if (k.filter(Boolean).length !== 1) turHata++;
    await baglar[0].query("select akcan_bh_yama($1,$2,$3,null,'{}'::jsonb,true)", [col, id, `T${t}-${k.indexOf(true)}`]);
  }
  ok("Eş zamanlı: 10 tur × 60 bağlantı, her turda tam 1 kazanan", turHata === 0, turHata + " hatalı tur");
  // e) Program (giriş yapmış kullanıcı) eski kopyayı yazarken sunucu aynı anda belge numarası yazıyor: ikisi de korunur
  const P = baglar[3], Sv = baglar[4];
  await olarak(P, "authenticated", "akcangroupotomotiv@gmail.com");
  const eskiData = (await c.query("select data from docs where col=$1 and id=$2", [col, id])).rows[0].data;
  delete eskiData.bhGuid;
  await Sv.query("begin"); await Sv.query("select akcan_bh_yama($1,$2,'X',null,'{\"bhGuid\":\"YENI-GUID\"}'::jsonb,false)", [col, id]);
  const pSoz = P.query("update docs set data = $3::jsonb || '{\"not\":\"programdan\"}' where col=$1 and id=$2", [col, id, JSON.stringify(eskiData)]);
  await bekle(300); await Sv.query("commit"); await pSoz;
  const son = (await c.query("select data from docs where col=$1 and id=$2", [col, id])).rows[0].data;
  ok("Eş zamanlı: programın eski kopyası sunucunun yazdığı belge numarasını silemiyor", son.bhGuid === "YENI-GUID" && son.not === "programdan");
  // e2) Kayıt sıfırla
  await c.query("update docs set data=$3::jsonb where col=$1 and id=$2", [col, id, JSON.stringify(hedef[2])]);
  for (const b of baglar) await b.end();

  // ---- 8) Geri dönüş (sıra: 015 → 014 → 013 → 012 → 011 → 010 → 009)
  const once015 = JSON.stringify((await c.query("select col,id,data from docs order by col,id")).rows);
  await c.query(oku("supabase/geri_donus/015_geri.sql"));
  const G3c = await goruntu(c);
  ok("015 geri dönüşü (bağımsız) yalnızca kendi tetikleyicisini kaldırdı (009–014 duruyor), veri birebir aynı",
    Number(G3c.D[0].yeni_fonksiyon_sayisi) === 7 && !/akcan_bh_ekleme_koru/.test(G3c.D[0].tetikleyiciler) && /akcan_bh_belirsiz_koru/.test(G3c.D[0].tetikleyiciler) && JSON.stringify((await c.query("select col,id,data from docs order by col,id")).rows) === once015, G3c.D[0].tetikleyiciler);
  await c.query(oku("supabase/geri_donus/015_geri.sql"));
  ok("015 geri dönüşü ikinci kez çalıştırılabiliyor", true);
  const once014 = JSON.stringify((await c.query("select col,id,data from docs order by col,id")).rows);
  await c.query(oku("supabase/geri_donus/014_geri.sql"));
  const G3b = await goruntu(c);
  ok("014 geri dönüşü (bağımsız) yalnızca kendi tetikleyicisini kaldırdı (009–013 duruyor), veri birebir aynı",
    Number(G3b.D[0].yeni_fonksiyon_sayisi) === 6 && !/akcan_bh_belirsiz_koru/.test(G3b.D[0].tetikleyiciler) && /akcan_belge_kimlik_koru, akcan_bh_alan_koru, akcan_bh_yetki_koru/.test(G3b.D[0].tetikleyiciler) && JSON.stringify((await c.query("select col,id,data from docs order by col,id")).rows) === once014, G3b.D[0].tetikleyiciler);
  await c.query(oku("supabase/geri_donus/014_geri.sql"));
  ok("014 geri dönüşü ikinci kez çalıştırılabiliyor", true);
  await c.query(oku("supabase/geri_donus/013_geri.sql"));
  const G3a = await goruntu(c);
  ok("013 geri dönüşü yalnızca kendi tetikleyicisini kaldırdı (009–012 duruyor), veri aynı",
    Number(G3a.D[0].yeni_fonksiyon_sayisi) === 5 && !/akcan_belge_kimlik_koru/.test(G3a.D[0].tetikleyiciler) && /akcan_bh_alan_koru, akcan_bh_yetki_koru, akcan_maliyet_ayir, akcan_tahsilat_koru/.test(G3a.D[0].tetikleyiciler) && JSON.stringify(G3a.A) === JSON.stringify(G0.A), G3a.D[0].tetikleyiciler);
  await c.query(oku("supabase/geri_donus/012_geri.sql"));
  await c.query(oku("supabase/geri_donus/011_geri.sql"));
  await c.query(oku("supabase/geri_donus/010_geri.sql"));
  await c.query(oku("supabase/geri_donus/009_geri.sql"));
  const G3 = await goruntu(c);
  const rolGeri = (await c.query("select pg_get_functiondef('public.akcan_rol'::regproc) d")).rows[0].d;
  ok("Geri dönüş: akcan_rol eski tanımıyla birebir aynı", rolGeri === eskiRol);
  ok("Geri dönüş: yeni fonksiyonlar ve tetikleyici kaldırıldı, eski tetikleyiciler duruyor", Number(G3.D[0].yeni_fonksiyon_sayisi) === 0 && G3.D[0].tetikleyiciler === "akcan_maliyet_ayir, bh_push_tetikle, docs_touch", G3.D[0].tetikleyiciler);
  ok("Geri dönüş: iş verileri değişmedi (A) ve toplamlar aynı (B)", JSON.stringify(G3.A) === JSON.stringify(G0.A) && JSON.stringify(G3.B) === JSON.stringify(G0.B));
  await olarak(c, "authenticated", "yabanci@ornek.com");
  ok("Geri dönüş sonrası (liste duruyor): yabancı yine erişemiyor", (await say(c, "select count(*) n from docs")) === 0);
  await sifirla(c);
  await c.query(oku("supabase/geri_donus/015_geri.sql")); await c.query(oku("supabase/geri_donus/014_geri.sql")); await c.query(oku("supabase/geri_donus/013_geri.sql")); await c.query(oku("supabase/geri_donus/012_geri.sql")); await c.query(oku("supabase/geri_donus/011_geri.sql")); await c.query(oku("supabase/geri_donus/010_geri.sql")); await c.query(oku("supabase/geri_donus/009_geri.sql"));
  ok("Geri dönüş betikleri ikinci kez çalıştırılabiliyor", true);
  // ---- 9) Yeniden uygulama
  await c.query(oku("supabase/migrations/009_guvenlik_yonetici.sql")); await c.query(oku("supabase/migrations/010_bh_kilit.sql")); await c.query(oku("supabase/migrations/011_bh_yetki.sql")); await c.query(oku("supabase/migrations/012_tahsilat_yetki.sql")); await c.query(oku("supabase/migrations/013_belge_kimlik_koruma.sql")); await c.query(oku("supabase/migrations/014_bh_belirsiz.sql")); await c.query(oku("supabase/migrations/015_bh_ekleme_koruma.sql"));
  const G4 = await goruntu(c);
  ok("Geri dönüşten sonra yeniden uygulama sorunsuz, veri aynı", Number(G4.D[0].yeni_fonksiyon_sayisi) === 8 && JSON.stringify(G4.A) === JSON.stringify(G0.A));

  await c.end(); await admin.query(`drop database ${DB}`); await admin.end();
  console.log(`\n${sonuc.length - hata}/${sonuc.length} kontrol geçti`);
  process.exit(hata ? 1 : 0);
})().catch((e) => { console.log("FAIL", e.stack); process.exit(1); });
