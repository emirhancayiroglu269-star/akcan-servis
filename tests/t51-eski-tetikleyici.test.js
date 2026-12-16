// 023: kullanılmayan eski anlık gönderim tetikleyicisi kaldırılır; kayıt yazma etkilenmez; geri dönüş çalışır.
const { PGlite } = require("@electric-sql/pglite");
const fs = require("fs"), path = require("path");
const oku = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8");
(async () => {
  const sonuc = []; let hata = 0; const ok = (a, k, d) => { sonuc.push((k ? "OK   " : "HATA ") + a + (d !== undefined ? " :: " + d : "")); if (!k) hata++; };
  const db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema vault; create schema net;
    create table vault.decrypted_secrets(name text, decrypted_secret text);
    create table net.istekler(url text, headers jsonb);
    create function net.http_post(url text, body jsonb, headers jsonb) returns bigint language sql
      as $$ insert into net.istekler values (url, headers); select 1::bigint $$;
    create table public.docs(col text, id text, data jsonb, primary key(col,id));`);
  await db.exec(oku("supabase/geri_donus/023_geri.sql"));
  const say = async () => (await db.query(`select (select count(*) from pg_trigger where tgname='bh_push_tetikle')::int t,
     (select count(*) from pg_proc where proname='bh_push_tetikle')::int f`)).rows[0];
  // Eski hâli: Vault kaydı varsa ham anahtar kuyruğa yazılır (kaldırma gerekçesi)
  await db.exec(`insert into vault.decrypted_secrets values ('akcan_fn_url','https://ornek.test'),('akcan_fn_secret','GIZLI-DENEME');
    insert into docs values ('satislar','s1','{"bhAktarildi":"false"}');`);
  const ham = (await db.query(`select count(*)::int n from net.istekler where headers->>'x-akcan-secret'='GIZLI-DENEME'`)).rows[0].n;
  ok("eski tetikleyici Vault doluyken ham anahtarı kuyruğa yazıyordu", ham === 1, ham);
  await db.exec(`delete from net.istekler;`);

  await db.exec(oku("supabase/migrations/023_eski_tetikleyici_kaldir.sql"));
  let s = await say(); ok("023 sonrası tetikleyici ve fonksiyon yok", s.t === 0 && s.f === 0, JSON.stringify(s));
  await db.exec(`insert into docs values ('satislar','s2','{"bhAktarildi":"false"}'); update docs set data='{"bhAktarildi":"false","x":1}' where id='s1';`);
  const n = (await db.query(`select count(*)::int n from net.istekler`)).rows[0].n;
  ok("kayıt ekleme/güncelleme çalışıyor ve kuyruğa hiçbir şey yazılmıyor", n === 0, n);
  await db.exec(oku("supabase/migrations/023_eski_tetikleyici_kaldir.sql"));
  ok("023 tekrar çalıştırılabiliyor", true);
  await db.exec(oku("supabase/geri_donus/023_geri.sql"));
  s = await say(); ok("geri dönüş tetikleyiciyi geri kuruyor", s.t === 1 && s.f === 1, JSON.stringify(s));
  await db.exec(oku("supabase/migrations/023_eski_tetikleyici_kaldir.sql"));
  s = await say(); ok("ileri → geri → ileri tutarlı", s.t === 0 && s.f === 0);
  console.log(sonuc.join("\n"));
  if (hata) { console.log("FAIL " + hata); process.exit(1); }
  console.log("✓ t51 eski anlık gönderim tetikleyicisi güvenle kaldırılıyor");
  process.exit(0);
})();
