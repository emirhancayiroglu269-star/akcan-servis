const $ = (id) => document.getElementById(id);
const sor = (m) => chrome.runtime.sendMessage(m);
const saat = (ms) => ms ? new Date(ms).toLocaleString("tr-TR") : "—";

async function yenile() {
  const d = await sor({ tip: "durum" });
  $("giris").hidden = !!d.eposta;
  $("panel").hidden = !d.eposta;
  if (!d.eposta) return;
  $("hesap").textContent = d.eposta;
  $("okunan").textContent = d.durum.okunan || 0;
  $("gonderilen").textContent = d.durum.gonderilen || 0;
  $("bekleyen").textContent = d.bekleyen;
  $("son").textContent = saat(d.durum.sonGonderim);
  $("tarama").textContent = d.tarama.calisiyor ? `${d.tarama.kip === "derin" ? "tüm geçmiş " : ""}sürüyor (${d.tarama.sira + 1}/${d.tarama.toplam})` : (d.durum.tarama || "—") + (d.tarama.son ? " · " + saat(d.tarama.son) : "");
  $("derin").textContent = saat(d.tarama.sonDerin);
  $("hata").textContent = d.ayar.durdur ? "Duraklatıldı: yeni veri okunmuyor." : (d.durum.hata || "");
  $("durdurBtn").textContent = d.ayar.durdur ? "Devam et" : "Duraklat";
  $("durdurBtn").dataset.durdur = d.ayar.durdur ? "1" : "";
}

$("girisBtn").onclick = async () => {
  $("girisBtn").disabled = true;
  const r = await sor({ tip: "giris", eposta: $("eposta").value, sifre: $("sifre").value });
  $("sifre").value = "";
  $("girisBtn").disabled = false;
  if (r.hata) { alert(r.hata); return; }
  yenile();
};
$("taraBtn").onclick = async () => { const r = await sor({ tip: "tara" }); if (r.hata) alert(r.hata); yenile(); };
$("derinBtn").onclick = async () => {
  if (!confirm("Tüm satış/alış geçmişi, belge kalemleri ve tedarikçi ekstreleri okunacak. İlk seferde 30–60 dakika sürebilir; bu sırada arka planda bir BizimHesap sekmesi açık kalır. Başlatılsın mı?")) return;
  const r = await sor({ tip: "tara", kip: "derin" }); if (r.hata) alert(r.hata); yenile();
};
$("durdurBtn").onclick = async () => { await sor({ tip: "durdur", deger: !$("durdurBtn").dataset.durdur }); yenile(); };
$("cikisBtn").onclick = async () => { await sor({ tip: "cikis" }); yenile(); };

yenile();
setInterval(yenile, 2000);
