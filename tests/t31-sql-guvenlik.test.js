// Güvenlik ve kilit SQL testleri: gerçek PostgreSQL motoru (PGlite, bellekte) üzerinde
// 009_guvenlik_yonetici.sql ve 010_bh_kilit.sql çalıştırılır. Canlı veritabanına bağlanmaz.
const fs = require("fs"), path = require("path");
const { PGlite } = require("@electric-sql/pglite");
const MIG = (f) => fs.readFileSync(path.join(__dirname, "..", "supabase", "migrations", f), "utf8");

(async () => {
  const db = new PGlite();
  const sonuc = []; let hata = 0;
  const ok = (ad, k, det) => { sonuc.push((k ? "OK   " : "HATA ") + ad + (det !== undefined ? " :: " + det : "")); if (!k) hata++; };
  const q = async (sql, p) => (await db.query(sql, p)).rows;
  const kim = async (eposta, rol = "authenticated") => {
    await db.exec(`reset role; select set_config('request.jwt.claims', '${JSON.stringify({ role: rol, email: eposta })}', false); set role ${rol};`);
  };
  const yonetici = async () => db.exec(`reset role; select set_config('request.jwt.claims', '', false);`);

  // Supabase ortamının bu testte gereken kısmı + canlıdaki tablo ve kurallar
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth;
    create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
    grant usage on schema auth to anon, authenticated, service_role;
    create table public.docs (col text not null, id text not null, data jsonb not null default '{}'::jsonb, updated_at timestamptz default now(), primary key (col, id));
    alter table public.docs enable row level security;
    grant select, insert, update, delete on public.docs to authenticated, service_role;
    -- eski (şu anki canlı) akcan_rol: liste boşsa herkes yönetici
    create function public.akcan_rol() returns text language sql stable security definer set search_path = public as $$
      select case when not exists (select 1 from docs where col='ayarlar' and id='kullanicilar' and jsonb_array_length(coalesce(data->'liste','[]'::jsonb))>0) then 'yonetici'
      else coalesce((select k->>'rol' from docs d, jsonb_array_elements(d.data->'liste') k where d.col='ayarlar' and d.id='kullanicilar' and lower(k->>'eposta')=lower(auth.jwt()->>'email') limit 1), 'yok') end $$;
    grant execute on function public.akcan_rol() to authenticated;
    create policy "yetkili okur" on public.docs for select to authenticated using (((select akcan_rol()) <> 'yok') and ((col <> all (array['maliyet','alislar'])) or ((select akcan_rol()) = 'yonetici')));
    create policy "yetkili ekler" on public.docs for insert to authenticated with check (((select akcan_rol()) <> 'yok') and ((col <> all (array['ayarlar','maliyet','alislar','tedarikciler'])) or ((select akcan_rol()) = 'yonetici')));
    create policy "yetkili gunceller" on public.docs for update to authenticated using (((select akcan_rol()) <> 'yok') and ((col <> all (array['ayarlar','maliyet','alislar','tedarikciler'])) or ((select akcan_rol()) = 'yonetici'))) with check (((select akcan_rol()) <> 'yok') and ((col <> all (array['ayarlar','maliyet','alislar','tedarikciler'])) or ((select akcan_rol()) = 'yonetici')));
    create policy "yonetici siler" on public.docs for delete to authenticated using ((select akcan_rol()) = 'yonetici');
    create policy "servis" on public.docs for all to service_role using (true) with check (true);
    insert into docs values ('satislar','S1','{"id":"S1","no":"STS-1","bhGuid":"G1","bhGonderilenTahsilat":[{"anahtar":"a","guid":"T1"}],"guncelleme":100}');
    insert into docs values ('maliyet','P1','{"alis":100}');
    insert into docs values ('stok','P1','{"ad":"Filtre"}');
  `);

  // --- Şu anki durum (açık)
  await kim("yabanci@ornek.com");
  ok("ÖNCE: yabancı e-posta yönetici sayılıyor (açık doğrulandı)", (await q("select akcan_rol() r"))[0].r === "yonetici");
  ok("ÖNCE: yabancı tüm kayıtları okuyabiliyor", Number((await q("select count(*) n from docs"))[0].n) === 3);
  await yonetici();

  // --- 009 uygulanır
  await db.exec(MIG("009_guvenlik_yonetici.sql"));
  await kim("yabanci@ornek.com");
  ok("009: yabancı e-posta 'yok'", (await q("select akcan_rol() r"))[0].r === "yok");
  ok("009: yabancı hiçbir kaydı okuyamıyor", Number((await q("select count(*) n from docs"))[0].n) === 0);
  let yazdi = true; try { await q(`insert into docs values ('satislar','X','{}')`); } catch { yazdi = false; }
  ok("009: yabancı kayıt ekleyemiyor", !yazdi);
  await kim("AkcanGroupOtomotiv@gmail.com");
  ok("009: sahip (büyük/küçük harf fark etmeden) yönetici", (await q("select akcan_rol() r"))[0].r === "yonetici");
  ok("009: sahip maliyet dahil hepsini okuyor", Number((await q("select count(*) n from docs"))[0].n) === 4);
  await yonetici();
  await q(`update docs set data = jsonb_set(data,'{liste}', data->'liste' || '[{"eposta":"usta@ornek.com","rol":"usta"}]') where col='ayarlar' and id='kullanicilar'`);
  await kim("usta@ornek.com");
  ok("009: usta alış fiyatlarını (maliyet) göremiyor", Number((await q("select count(*) n from docs where col='maliyet'"))[0].n) === 0);
  let sildi = true; try { const r = await db.query("delete from docs where col='stok' and id='P1'"); sildi = r.affectedRows > 0; } catch { sildi = false; }
  ok("009: usta kayıt silemiyor", !sildi);
  let ayar = true; try { const r = await db.query(`update docs set data = data || '{"x":1}' where col='ayarlar' and id='kullanicilar'`); ayar = r.affectedRows > 0; } catch { ayar = false; }
  ok("009: usta kullanıcı listesini değiştiremiyor", !ayar);
  await yonetici();
  await q(`update docs set data = jsonb_set(data,'{liste}','[]') where col='ayarlar' and id='kullanicilar'`);
  await kim("akcangroupotomotiv@gmail.com");
  ok("009: liste boşaltılsa bile herkes yönetici OLMAZ (kapalı varsayılan)", (await q("select akcan_rol() r"))[0].r === "yok");
  await yonetici();
  await q(`update docs set data = jsonb_set(data,'{liste}','[{"eposta":"akcangroupotomotiv@gmail.com","rol":"yonetici"}]') where col='ayarlar' and id='kullanicilar'`);
  await q(`delete from docs where col='ayarlar' and id='kullanicilar'`); await db.exec(MIG("009_guvenlik_yonetici.sql"));
  ok("009: tekrar çalıştırılabilir (mevcut listeyi ezmez)", Number((await q("select count(*) n from docs where col='ayarlar' and id='kullanicilar'"))[0].n) === 1);

  // --- 010 uygulanır
  await db.exec(MIG("010_bh_kilit.sql"));
  await kim("x", "service_role");
  const kil = async (s) => (await q("select akcan_bh_kilit_al('satislar','S1',$1,150) d", [s]))[0].d;
  ok("010: A kilidi alır", !!(await kil("A")));
  ok("010: B aynı anda alamaz", (await kil("B")) === null);
  ok("010: A yeniden girebilir", !!(await kil("A")));
  await q(`select akcan_bh_yama('satislar','S1','B','100','{"bhUyari":"x"}'::jsonb,true)`);
  ok("010: başkasının yaması kilidi bırakmaz", (await kil("B")) === null);
  await q(`select akcan_bh_yama('satislar','S1','A','100','{"bhAktarildi":true,"tahsilatlar":[1]}'::jsonb,true)`);
  let d = (await q("select data from docs where col='satislar' and id='S1'"))[0].data;
  ok("010: sahibinin yaması kilidi bırakır, alanları yazar", d.bhKilit === null && d.bhAktarildi === true && d.tahsilatlar.length === 1);
  await q(`update docs set data = data || '{"guncelleme":200,"bhAktarildi":false}' where col='satislar' and id='S1'`);
  await q(`select akcan_bh_yama('satislar','S1','A','100','{"bhAktarildi":true,"tahsilatlar":[],"bhGuid":"G1"}'::jsonb,true)`);
  d = (await q("select data from docs where col='satislar' and id='S1'"))[0].data;
  ok("010: kayıt gönderim sırasında değiştiyse 'aktarıldı' ve tahsilatlar ezilmez", d.bhAktarildi === false && d.tahsilatlar.length === 1);
  await q(`update docs set data = data || jsonb_build_object('bhKilit', jsonb_build_object('sahip','A','bitis',1)) where col='satislar' and id='S1'`);
  ok("010: süresi dolan kilit devralınabilir", !!(await kil("B")));
  await q(`select akcan_bh_yama('satislar','S1','B',null,'{}'::jsonb,true)`);

  // Program (giriş yapmış kullanıcı) BizimHesap alanlarını değiştiremez
  await kim("akcangroupotomotiv@gmail.com");
  await q(`update docs set data = (data - 'bhGuid' - 'bhGonderilenTahsilat') || '{"bhKilit":{"sahip":"Z","bitis":9999999999999},"bhAktarildi":false,"not":"programdan"}' where col='satislar' and id='S1'`);
  d = (await q("select data from docs where col='satislar' and id='S1'"))[0].data;
  ok("010: program eski kopyayla belge numarasını (bhGuid) silemiyor", d.bhGuid === "G1" && d.bhGonderilenTahsilat.length === 1, JSON.stringify({ g: d.bhGuid }));
  ok("010: program sahte kilit koyamıyor, kendi alanları yazılıyor", (d.bhKilit === null || d.bhKilit === undefined) && d.not === "programdan" && d.bhAktarildi === false);
  let rpc = true; try { await q("select akcan_bh_kilit_al('satislar','S1','Z',150)"); } catch { rpc = false; }
  ok("010: programdaki kullanıcı kilit/yama fonksiyonlarını çağıramıyor", !rpc);
  await kim("x", "service_role");
  await q(`update docs set data = data || '{"bhGuid":null}' where col='satislar' and id='S1'`);
  d = (await q("select data from docs where col='satislar' and id='S1'"))[0].data;
  ok("010: sunucu (service_role) BizimHesap alanlarını güncelleyebiliyor", d.bhGuid === null);

  console.log(sonuc.join("\n"));
  console.log(hata ? `errors ['${hata} kontrol başarısız']` : "errors []");
  process.exit(hata ? 1 : 0);
})().catch((e) => { console.log("FAIL", e.stack); process.exit(1); });
