// Şase çözme, OEM/muadil arama, depo uyarısı, bakım paketleri, bakım tahmini, araç kartı
const {JSDOM}=require('jsdom');
const html=require('fs').readFileSync(require('path').join(__dirname,'..','index.html'),'utf8');
const dom=new JSDOM(html,{runScripts:'dangerously',url:'https://x.test/#panel',pretendToBeVisual:true});
const w=dom.window; w.scrollTo=()=>{}; w.open=()=>null; const errs=[]; w.addEventListener('error',e=>errs.push(e.message));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const bek=(ad,a,b)=>{ const ok=JSON.stringify(a)===JSON.stringify(b); console.log(ok?'ok':'FAIL',ad,ok?'':JSON.stringify(a)+' != '+JSON.stringify(b)); };
(async()=>{
 await sleep(100);
 const T=w.__test, S=T.S, d=w.document, now=Date.now(), G=86400000;
 const click=sel=>{const el=d.querySelector(sel); if(!el) throw new Error('yok '+sel); el.dispatchEvent(new w.MouseEvent('click',{bubbles:true}));};
 const type=(sel,v)=>{const el=d.querySelector(sel); if(!el) throw new Error('yok '+sel); el.value=v; el.dispatchEvent(new w.Event('input',{bubbles:true}));};

 // --- şase
 const v=T.vinCoz('WVWZZZ1KZBW123456'); bek('vin vw', [v.marka,v.yil], ['Volkswagen',2011]);
 bek('vin fiat yılsız', T.vinCoz('ZFA35600006H12345').yil, null);
 bek('vin ford otosan', T.vinCoz('NM0GE9E20H1234567').marka, 'Ford');
 bek('vin geçersiz', T.vinCoz('WVWZZZ1KZBW12345'), null);
 bek('ocr düzeltme', T.vinAdaylar('Sasi No: VF1 RFB0O 65I23 4567\nTip: X')[0], 'VF1RFB00651234567');
 bek('ocr satır', T.vinAdaylar('ŞASİ NO\nNMTKZ3BX20R123456')[0], 'NMTKZ3BX20R123456');

 // --- stok + OEM muadil
 S.stok={a:{id:'a',kod:'BSH-1',ad:'Ön fren balatası Bosch',oem:'0 986 494 123, 7701208419',marka:'Bosch',satis:1200,kdv:20,miktar:{Sultanbeyli:0,Velibaba:4}},
   b:{id:'b',kod:'TRW-9',ad:'Ön balata TRW',oem:'GDB1234; 77 0120 8419',marka:'TRW',satis:950,kdv:20,miktar:{Sultanbeyli:2,Velibaba:0}},
   c:{id:'c',kod:'FLT-1',ad:'Yağ filtresi',oem:'8200768913',satis:240,kdv:20,miktar:{Sultanbeyli:5,Velibaba:3}},
   h:{id:'h',kod:'HZM-1',ad:'Periyodik bakım işçiliği',tur:'hizmet',satis:1500,kdv:20}};
 bek('oem anahtar', T.oemAnahtarlar(S.stok.a), ['0986494123','7701208419']);
 bek('muadil', T.muadiller(S.stok.a).map(x=>x.id), ['b']);
 bek('oem tireli arama', T.stokAra('77-01-208-419',8).map(x=>x.id).sort(), ['a','b']);
 bek('kelime sırası', T.stokAra('balata ön',8).map(x=>x.id).sort(), ['a','b']);
 bek('muadil eklenir', T.stokAra('BSH-1',8).map(x=>x.id), ['a','b']);

 // --- iş emri: depo uyarısı, paket, şase otomatik doldurma
 T.setRol('yonetici');
 S.paketler={p1:{id:'p1',ad:'Küçük bakım',marka:'Renault',model:'',bakimKm:'10000',bakimAy:'12',kalemler:[{tip:'parca',stokId:'c',adet:1},{tip:'iscilik',stokId:'h',adet:1},{tip:'parca',stokId:null,ad:'Conta',adet:1,fiyat:50,kdv:20}]},
   p2:{id:'p2',ad:'Fiat triger',marka:'Fiat',model:'Egea',kalemler:[{tip:'parca',stokId:null,ad:'Triger seti',adet:1,fiyat:3000,kdv:20}]},
   p3:{id:'p3',ad:'Fren kontrol',marka:'',model:'',kalemler:[{tip:'iscilik',stokId:null,ad:'Fren kontrol',adet:1,fiyat:300,kdv:20}]}};
 bek('paket uyum', [T.paketUyum(S.paketler.p1,'RENAULT','Clio'),T.paketUyum(S.paketler.p2,'Renault','Clio'),T.paketUyum(S.paketler.p3,'Renault','')], [2,0,1]);
 bek('paket tutar', T.paketTutar(S.paketler.p1), 1790);
 click('[data-act="isYeni"]'); await sleep(30);
 type('#f-sasi','VF1RFB00651234567'); await sleep(10);
 bek('şaseden marka', T.getF().marka, 'Renault');
 type('#f-km','45000');
 click('[data-act="isSekme"][data-v="parca"]'); await sleep(10);
 const cips=[...d.querySelectorAll('[data-act="paketUygula"]')].map(x=>x.textContent);
 bek('uygun paketler', cips.map(t=>t.replace(/\s*[\d.,]+\s*₺/,'').trim()), ['★ Küçük bakım','Fren kontrol']);
 click('[data-act="paketUygula"][data-i="0"]'); await sleep(10);
 const F=T.getF();
 bek('paket kalemleri', F.kalemler.map(k=>[k.ad,k.adet,k.fiyat]), [['Yağ filtresi',1,240],['Periyodik bakım işçiliği',1,1500],['Conta',1,50]]);
 bek('sonraki bakım km', F.sonrakiBakimKm, '55000');
 bek('sonraki bakım ay', new Date(F.sonrakiBakimTarih).getFullYear()-new Date(F.giris).getFullYear(), 1);
 // depo uyarısı: Sultanbeyli'de olmayan balata
 T.ACT.kalemEkle({id:'a'}); await sleep(10);
 const tst=(d.querySelector('#toast')||{}).textContent||d.body.textContent;
 bek('depo uyarısı', /Sultanbeyli deposunda yok.*Velibaba: 4/.test(tst), true);
 // iş emri kalemlerinden paket oluştur, sonra iş emrine geri dön
 click('[data-act="paketIsten"]'); await sleep(10);
 bek('paket formu', T.getM(), 'paket');
 type('#p-ad','Renault bakım + balata');
 click('[data-act="paketKaydet"]'); await sleep(30);
 bek('iş emrine döndü', [T.getM(), T.getF().kalemler.length], ['is',4]);
 bek('paket kaydedildi', Object.values(S.paketler).some(p=>p.ad==='Renault bakım + balata'&&p.kalemler.length===4), true);
 type('#f-plaka','34ABC123'); type('#f-musteriAd','Ali Veli');
 click('[data-act="isKaydet"]'); await sleep(80);
 const ar=Object.values(S.araclar)[0];
 bek('araç kaydı', [ar&&ar.sasi, ar&&ar.marka, ar&&ar.sonrakiBakimKm], ['VF1RFB00651234567','Renault','55000']);
 click('[data-act="kapat"]'); await sleep(20);

 // --- bakım tahmini (km'den)
 S.araclar.x={id:'x',plaka:'34XYZ1',musteriId:null,sonrakiBakimKm:'60000',km:'52000'};
 S.isemirleri.e1={id:'e1',aracId:'x',giris:now-100*G,km:'42000',durum:'Teslim Edildi',kalemler:[]};
 S.isemirleri.e2={id:'e2',aracId:'x',giris:now-G,km:'52000',durum:'Teslim Edildi',kalemler:[{tip:'parca',ad:'Silecek',adet:2}]};
 const bt=T.bakimTahmin(S.araclar.x); bek('km tahmini', [bt.neden, Math.round((bt.t-now)/G)], ['km',78]);
 bek('bakım listesi 90 gün', T.bakimListe(90).some(x=>x.a.id==='x'), true);
 bek('bakım listesi 30 gün', T.bakimListe(30).some(x=>x.a.id==='x'), false);

 // --- ekranlar hatasız çiziliyor
 w.location.hash='#araclar'; await sleep(30); click('[data-act="aracF"][data-v="Bakım"]'); await sleep(20);
 bek('bakım sekmesi', /Bakımı yaklaşan/.test(d.querySelector('#main').textContent), true);
 T.ACT.aracAc({id:'x'}); await sleep(20);
 bek('araç kartı', [/Takılan parçalar/.test(d.querySelector('#modal').textContent), /Silecek/.test(d.querySelector('#modal').textContent), /10[01] km/.test(d.querySelector('#modal').textContent)], [true,true,true]);
 click('[data-act="kapat"]');
 w.location.hash='#stok'; await sleep(30); click('[data-act="stokF"][data-v="Paketler"]'); await sleep(20);
 bek('paket listesi', d.querySelectorAll('[data-act="paketAc"]').length, 4);
 T.ACT.stokAc({id:'a'}); await sleep(20);
 bek('stok kartında muadil', /Muadil ürünler/.test(d.querySelector('#modal').textContent)&&/Ön balata TRW/.test(d.querySelector('#modal').textContent), true);
 click('[data-act="kapat"]');
 w.location.hash='#satis'; await sleep(30); type('#q-satis','7701208419'); await sleep(30);
 bek('satışta iki depo', /Sultanbeyli: 0.*Velibaba: 4/.test(d.querySelector('#main').textContent), true);
 w.location.hash='#panel'; await sleep(30);
 bek('panel bakım kartı', /Periyodik bakım/.test(d.querySelector('#main').textContent), true);
 console.log('errors',errs); process.exit(0);
})().catch(e=>{ console.log('FAIL', e.stack); process.exit(1); });
