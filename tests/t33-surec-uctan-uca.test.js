// Denetim: perakende satış + iş emri uçtan uca, sahte veriyle (canlı veriye dokunmaz)
const {JSDOM}=require('jsdom');
const html=require('fs').readFileSync(require('path').join(__dirname,'..','index.html'),'utf8');
const dom=new JSDOM(html,{runScripts:'dangerously',url:'https://x.test/#panel',pretendToBeVisual:true});
const w=dom.window; w.scrollTo=()=>{}; const errs=[]; w.addEventListener('error',e=>errs.push(e.message)); w.open=()=>{};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const out=[]; const ok=(ad,c,det)=>{ out.push((c?'OK  ':'HATA')+' '+ad+(det?' :: '+det:'')); };
(async()=>{ await sleep(150); const T=w.__test,S=T.S,d=w.document,A=T.ACT;
 T.setRol('yonetici'); S.ayarlar.kkMaddeler=''; // kalite kontrol sorusu bu testin konusu değil (t60)
 const click=sel=>{const el=d.querySelector(sel); if(!el) throw new Error('yok '+sel); el.dispatchEvent(new w.MouseEvent('click',{bubbles:true}));};
 const type=(sel,v,ev='input')=>{const el=d.querySelector(sel); if(!el) throw new Error('yok '+sel); el.value=v; el.dispatchEvent(new w.Event(ev,{bubbles:true}));};
 S.stok.P1={id:'P1',kod:'P-1',ad:'Yağ filtresi',tur:'urun',kdv:20,alis:100,satis:1234.56,miktar:{Sultanbeyli:5,Velibaba:3},kaynak:'BizimHesap',hareketler:[]};
 S.stok.P2={id:'P2',kod:'P-2',ad:'Motor yağı 1L',tur:'urun',kdv:20,alis:150,satis:399.99,miktar:{Sultanbeyli:10,Velibaba:0},kaynak:'BizimHesap',hareketler:[]};
 S.stok.H1={id:'H1',kod:'H-1',ad:'Yağ değişim işçiliği',tur:'hizmet',kdv:20,satis:750,miktar:{},kaynak:'BizimHesap'};
 // ---- 1) Perakende satış
 w.location.hash='#satis'; await sleep(60);
 A.sepetEkle({id:'P1'}); A.sepetEkle({id:'P1'}); A.sepetEkle({id:'P2'}); await sleep(30);
 type('#s-depo','Sultanbeyli','change'); type('#s-ind','50'); type('#s-yon','Kredi Kartı','change'); await sleep(30);
 click('[data-act="satisTamamla"]'); await sleep(200);
 const s=Object.values(S.satislar)[0];
 const h=T.hesap(s.kalemler,s.indirim);
 const brut=2*1234.56+399.99, genel=brut-50;
 ok('satış kaydı oluştu',!!s, s&&s.no);
 ok('kalemler',s.kalemler.length===2&&s.kalemler.find(k=>k.stokId==='P1').adet===2, JSON.stringify(s.kalemler.map(k=>[k.stokId,k.adet,k.fiyat,k.kdv])));
 ok('genel toplam = brüt − iskonto', Math.abs(h.genel-genel)<0.005, h.genel+' / beklenen '+genel.toFixed(2));
 const kdvBek=brut*(1-1/1.2)*(genel/brut); ok('KDV (fiyatlar KDV dahil, iskonto oransal)', Math.abs(h.kdv-kdvBek)<0.01, h.kdv+' / '+kdvBek.toFixed(2));
 ok('tahsilat = genel toplam', s.tahsilatlar.length===1&&Math.abs(s.tahsilatlar[0].tutar-h.genel)<0.005&&s.tahsilatlar[0].yontem==='Kredi Kartı', JSON.stringify(s.tahsilatlar.map(t=>[t.tutar,t.yontem,t.kasaId])));
 ok('stok düştü (Sultanbeyli)', S.stok.P1.miktar.Sultanbeyli===3&&S.stok.P2.miktar.Sultanbeyli===9&&S.stok.P1.miktar.Velibaba===3, JSON.stringify([S.stok.P1.miktar,S.stok.P2.miktar]));
 ok('stokEtkisi kaydı', JSON.stringify(s.stokEtkisi)===JSON.stringify({'P1|Sultanbeyli':2,'P2|Sultanbeyli':1}), JSON.stringify(s.stokEtkisi));
 ok('BH bekliyor işareti', s.bhAktarildi===false);
 // iptal
 T.setF(JSON.parse(JSON.stringify(s)),'satis'); A.satisIptal(); await sleep(40); click('[data-act="onayEvet"]'); await sleep(150);
 ok('iptal: stok geri geldi', S.stok.P1.miktar.Sultanbeyli===5&&S.stok.P2.miktar.Sultanbeyli===10, JSON.stringify([S.stok.P1.miktar,S.stok.P2.miktar]));
 // faturalı satış iptali davranışı
 const s2=JSON.parse(JSON.stringify(S.satislar[s.id])); s2.iptal=false; s2.bhAktarildi=true; s2.bhGuid='G1'; s2.bhFaturali=true; s2.stokEtkisi={'P1|Sultanbeyli':2,'P2|Sultanbeyli':1}; S.satislar[s.id]=s2;
 const stokOnce=JSON.stringify([S.stok.P1.miktar,S.stok.P2.miktar]);
 T.setF(JSON.parse(JSON.stringify(s2)),'satis'); A.satisIptal(); await sleep(150);
 ok('faturalı satış programdan iptal edilemiyor (Y-2), onay bile sorulmuyor', S.satislar[s.id].iptal===false && S.satislar[s.id].bhAktarildi===true && !d.querySelector('[data-act="onayEvet"]'), 'iptal='+S.satislar[s.id].iptal+' bhAktarildi='+S.satislar[s.id].bhAktarildi);
 ok('faturalı satış iptal denemesi stoğu değiştirmedi', JSON.stringify([S.stok.P1.miktar,S.stok.P2.miktar])===stokOnce);
 // ---- 2) İş emri
 S.stok.P1.miktar={Sultanbeyli:5,Velibaba:3}; S.stok.P2.miktar={Sultanbeyli:10,Velibaba:0};
 w.location.hash='#isemirleri'; await sleep(50);
 const f={durum:'Beklemede',plaka:'34TST001',musteriAd:'TEST MÜŞTERİ',musteriTel:'',depo:'Sultanbeyli',giris:Date.now(),kalemler:[
   {tip:'parca',stokId:'P1',kod:'P-1',ad:'Yağ filtresi',adet:1,fiyat:1234.56,kdv:20,alis:100},
   {tip:'parca',stokId:'P2',kod:'P-2',ad:'Motor yağı 1L',adet:4,fiyat:399.99,kdv:20,alis:150},
   {tip:'iscilik',stokId:'H1',ad:'Yağ değişim işçiliği',adet:1,fiyat:750,kdv:20},
   {tip:'parca',ad:'Elle yazılmış parça (stoksuz)',adet:1,fiyat:200,kdv:20}],indirim:100,tahsilatlar:[],siparisler:[],dis:{}};
 T.setF(f,'is'); await sleep(20);
 await A.isKaydet(); await sleep(200);
 const ie=Object.values(S.isemirleri)[0];
 ok('iş emri kaydı', !!ie, ie&&ie.no);
 ok('açık iş emrinde stok düşmez', S.stok.P1.miktar.Sultanbeyli===5&&S.stok.P2.miktar.Sultanbeyli===10);
 const hi=T.hesap(ie.kalemler,ie.indirim), brI=1234.56+4*399.99+750+200;
 ok('iş emri genel toplam', Math.abs(hi.genel-(brI-100))<0.005, hi.genel+' / '+(brI-100).toFixed(2));
 ok('parça/işçilik ayrımı', Math.abs(hi.parca+hi.iscilik-hi.genel)<0.02, 'parça '+hi.parca+' işçilik '+hi.iscilik);
 ok('maliyet/kâr', Math.abs(hi.maliyet-(100+600))<0.005, 'maliyet '+hi.maliyet+' kâr '+hi.kar);
 // durum Tamamlandı
 const sel=d.querySelector('select[data-durum-id="'+ie.id+'"]');
 if(sel){ sel.value='Tamamlandı'; sel.dispatchEvent(new w.Event('change',{bubbles:true})); await sleep(150); const o=d.querySelector('[data-act="onayHayir"]'); if(o) o.click(); await sleep(100); }
 const ie2=S.isemirleri[ie.id];
 ok('Tamamlandı: stok düştü', S.stok.P1.miktar.Sultanbeyli===4&&S.stok.P2.miktar.Sultanbeyli===6, JSON.stringify([S.stok.P1.miktar,S.stok.P2.miktar]));
 ok('hizmet ve stoksuz kalem stoğa dokunmadı', !('H1|Sultanbeyli' in (ie2.stokEtkisi||{})), JSON.stringify(ie2.stokEtkisi));
 // BH gönderildi gibi işaretle, sonra Teslim Edildi
 S.isemirleri[ie.id]=Object.assign({},ie2,{bhAktarildi:true,bhGuid:'GUID-1',bhFaturali:false});
 T.setF(JSON.parse(JSON.stringify(S.isemirleri[ie.id])),'is'); T.getF().durum='Teslim Edildi'; await A.isKaydet(); await sleep(150);
 const ie3=S.isemirleri[ie.id];
 ok('Teslim Edildi: stok ikinci kez düşmedi', S.stok.P1.miktar.Sultanbeyli===4&&S.stok.P2.miktar.Sultanbeyli===6);
 out.push('BİLGİ BH-sonrası durum değişikliği: bhAktarildi='+ie3.bhAktarildi+' bhDegisti='+ie3.bhDegisti+' bhGuid='+ie3.bhGuid+' -> içerik aynı olduğundan bh-push faturayı yeniden göndermez, yalnızca tahsilatı eşitler (bkz. t30)');
 // tahsilat ekleme
 T.setF(JSON.parse(JSON.stringify(ie3)),'is'); await sleep(10);
 const F=T.getF(); F.tahsilatlar.push({t:Date.now(),tutar:hi.genel,yontem:'Nakit',kasaId:''}); await A.isKaydet(); await sleep(150);
 const ie4=S.isemirleri[ie.id]; ok('tahsilat kaydı', ie4.tahsilatlar.length===1, 'bhAktarildi='+ie4.bhAktarildi);
 console.log(out.join('\n')); const hatalar=out.filter(x=>x.startsWith('HATA')); console.log('errors',hatalar.length?hatalar:errs); process.exit(hatalar.length?1:0);
})().catch(e=>{console.log(out.join('\n'));console.log('FAIL',e.stack,errs);process.exit(1)});
