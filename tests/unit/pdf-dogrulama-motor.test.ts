import assert from "node:assert/strict";
import test from "node:test";
import { IndirmeHatasi } from "@/lib/guvenli-indir";
import type { BeklenenYayin, PdfAdayi } from "@/lib/pdf-dogrulama/adaylar";
import { SureButcesi } from "@/lib/pdf-dogrulama/butce";
import { mevcutDurumaEsle } from "@/lib/pdf-dogrulama/esleme";
import { hukumKur, yayinKimligi } from "@/lib/pdf-dogrulama/hukum";
import { paketDosyalari } from "@/lib/kaynak-pdf";
import { indirmeHatasiSinifi, pdfDogrula, type DogrulamaGirdisi, type IndirFn } from "@/lib/pdf-dogrulama/motor";
import { AlanSinirlayici, type PaylasimliSayac } from "@/lib/pdf-dogrulama/sinir";
import { makalePdf } from "./yardimci/pdf-uret";

/*
  DOĞRULAMA MOTORU — Faz 1B kabul senaryoları B15–B18, B22–B24 (ve B16'nın
  kayıt tarafı: mevcutDurumaEsle). İndirme sahte (ağ yok); ayrıştırma ve
  kimlik GERÇEK (pdfjs iş parçacığı), çünkü motorun kararı onlardan çıkar.
*/

const BASLIK = "Supply chain resilience in small manufacturing firms";
const BEKLENEN: BeklenenYayin = { baslik: BASLIK, yazarSoyadlari: ["Yilmaz", "Smith"], yil: 2021, doi: "10.1234/scr.2021.5", openAlexId: "W1" };
const DOGRU = makalePdf({ baslik: BASLIK, yazarlar: ["Ayse Yilmaz", "John Smith"], yil: 2021, doi: "10.1234/scr.2021.5" });
const YANLIS = makalePdf({ baslik: "Teacher burnout and classroom climate in secondary schools", yazarlar: ["Maria Garcia", "Li Wei"], yil: 2019, doi: "10.9999/other.2019.1" });

const aday = (url: string, lisans: string | null = "cc-by"): PdfAdayi => ({ url, saglayici: "openalex", konumTuru: "konum", dogrudanPdf: true, lisans, lisansSurumu: "vor", surum: "publishedVersion", acilisSayfasi: null, kaynakAdi: null });
const tamam = (bayt: Uint8Array, url: string) => ({ bayt, sonAdres: url, tur: "application/pdf", durum: 200 });
const hata = (httpDurum: number, retryAfter: string | null = null) => new IndirmeHatasi(`HTTP ${httpDurum}`, { neden: "http", httpDurum, retryAfter });

function girdi(adaylar: PdfAdayi[], indir: IndirFn, ek: Partial<DogrulamaGirdisi> = {}): DogrulamaGirdisi {
  return { beklenen: BEKLENEN, adaylar, butce: new SureButcesi(30_000, { kapanisPayiMs: 0 }), sinirlayici: new AlanSinirlayici(), birimAl: async () => "izin", indir, bekle: async () => {}, ...ek };
}

test("B15 — HTTP 429 geçici hata; Retry-After ≤5 sn ise bir kez beklenip yeniden denenir, uzunsa alan bekletmeye alınır", async () => {
  assert.deepEqual(indirmeHatasiSinifi(hata(429), false), { sinif: "gecici_hata", neden: "http_429" });
  // Kısa Retry-After: tek yeniden deneme, başarı.
  let n = 0;
  const beklenen: number[] = [];
  const r = await pdfDogrula(girdi([aday("https://a.example/1.pdf")], async (u) => (n++ === 0 ? Promise.reject(hata(429, "2")) : tamam(DOGRU, u)), { bekle: async (ms) => void beklenen.push(ms) }));
  assert.deepEqual([r.sinif, n, beklenen, r.olcum.disIstek], ["dogrulandi", 2, [2000], 2]);
  // Uzun Retry-After: yeniden deneme yok, alan bekletmede, sonraki istek dışarı çıkmaz.
  const sinir = new AlanSinirlayici();
  let m = 0;
  const r2 = await pdfDogrula(girdi([aday("https://b.example/1.pdf")], async () => { m++; throw hata(429, "120"); }, { sinirlayici: sinir }));
  assert.deepEqual([r2.sinif, m, r2.denemeler[0].httpDurum], ["gecici_hata", 1, 429]);
  assert.ok((await sinir.bekletmeBitisi("pdf-alan:b.example"))! > Date.now() + 100_000);
  const r3 = await pdfDogrula(girdi([aday("https://b.example/2.pdf")], async () => { m++; throw hata(429); }, { sinirlayici: sinir }));
  assert.deepEqual([m, r3.denemeler[0].neden, r3.sinif], [1, "sinir_bekletme", "gecici_hata"]);
});

test("B16 — HTTP 500 kalıcı 'PDF yok' olarak kaydedilmez: geçici sınıf ve 'erisilemedi' kaydı", async () => {
  assert.deepEqual(indirmeHatasiSinifi(hata(500), false), { sinif: "gecici_hata", neden: "http_500" });
  let n = 0;
  const r = await pdfDogrula(girdi([aday("https://c.example/1.pdf")], async () => { n++; throw hata(500); }));
  assert.deepEqual([r.sinif, n], ["gecici_hata", 1]); // 500'de yeniden deneme yok
  const e = mevcutDurumaEsle(r);
  assert.ok(e.yaz && e.durum === "erisilemedi" && e.sorun === "erisim", JSON.stringify(e));
  // 503 + kısa bekleme: bir kez yeniden denenir.
  let k = 0;
  const r2 = await pdfDogrula(girdi([aday("https://d.example/1.pdf")], async (u) => (k++ === 0 ? Promise.reject(hata(503, "1")) : tamam(DOGRU, u))));
  assert.deepEqual([r2.sinif, k], ["dogrulandi", 2]);
  // Süre bütçesi dolduysa satır HİÇ yazılmaz (sonraki tıklamada yeniden denenir).
  assert.deepEqual(mevcutDurumaEsle({ ...r, sinif: "islem_siniri" }), { yaz: false });
});

test("B17 — HTTP 403 yeniden denenmez; aynı adres engellenir, ikinci çağrı dışarı çıkmaz", async () => {
  const sinir = new AlanSinirlayici();
  let n = 0;
  const indir: IndirFn = async () => { n++; throw hata(403); };
  const r = await pdfDogrula(girdi([aday("https://e.example/1.pdf")], indir, { sinirlayici: sinir }));
  assert.deepEqual([r.sinif, n, r.denemeler[0].neden], ["erisim_engeli", 1, "http_403"]);
  const r2 = await pdfDogrula(girdi([aday("https://e.example/1.pdf")], indir, { sinirlayici: sinir }));
  assert.deepEqual([n, r2.denemeler[0].neden, r2.sinif], [1, "sinir_engel", "erisim_engeli"]);
  // Aynı alan adındaki BAŞKA adres engelli değil (403 adrese özgü).
  await pdfDogrula(girdi([aday("https://e.example/2.pdf")], indir, { sinirlayici: sinir }));
  assert.equal(n, 2);
});

test("B18 — ilk adaylar başarısız (403, HTML, yanlış yayın), alternatif aday doğrulanır", async () => {
  const yanit: Record<string, () => Promise<ReturnType<typeof tamam>>> = {
    "https://f.example/1.pdf": async () => { throw hata(403); },
    "https://g.example/login": async () => ({ bayt: new TextEncoder().encode("<!doctype html><title>Sign in</title>"), sonAdres: "https://g.example/login", tur: "application/pdf", durum: 200 }),
    "https://h.example/wrong.pdf": async () => tamam(YANLIS, "https://h.example/wrong.pdf"),
    "https://repo.example/right.pdf": async () => tamam(DOGRU, "https://repo.example/right.pdf"),
  };
  const r = await pdfDogrula(girdi(Object.keys(yanit).map((u) => aday(u)), async (u) => yanit[u]()));
  assert.equal(r.sinif, "dogrulandi");
  assert.deepEqual(r.denemeler.map((d) => d.sinif), ["erisim_engeli", "pdf_gecersiz", "kimlik_eslesmedi", "dogrulandi"]);
  assert.equal(r.dosya?.sonAdres, "https://repo.example/right.pdf");
  assert.match(r.dosya!.sha256, /^[0-9a-f]{64}$/);
  assert.equal(r.dosya!.hak.karar, "uygun");
});

test("B18/B13 — kimliği doğru ama lisansı belirsiz PDF 'dogrulandi' olmaz; uygun lisanslı alternatif aranır", async () => {
  const r = await pdfDogrula(girdi([aday("https://i.example/a.pdf", "other-oa"), aday("https://j.example/b.pdf", null)], async (u) => tamam(DOGRU, u)));
  assert.equal(r.sinif, "kullanim_hakki_dogrulanamadi");
  assert.equal(r.dosya, null);
  assert.equal(r.kimlikOzeti?.sonAdres, "https://i.example/a.pdf");
  // D1: lisans reddinde baytlar motordan hiç çıkmaz.
  assert.equal((r.kimlikOzeti as Record<string, unknown> | null)?.["bayt"], undefined);
  // İkinci aday lisansı bilinmediği için kimlik doğrulandıktan sonra indirilmedi (gereksiz trafik yok).
  assert.equal(r.denemeler.length, 1);
  const r2 = await pdfDogrula(girdi([aday("https://i.example/a.pdf", "cc-by-nc"), aday("https://k.example/c.pdf", "cc-by")], async (u) => tamam(DOGRU, u)));
  assert.deepEqual([r2.sinif, r2.dosya?.sonAdres, r2.denemeler.map((d) => d.sinif)], ["dogrulandi", "https://k.example/c.pdf", ["kullanim_hakki_dogrulanamadi", "dogrulandi"]]);
});

test("B22 — alan adı başına 1, toplam 4 eşzamanlı indirme; paylaşımlı dakikalık sınır uygulanır", async () => {
  const sinir = new AlanSinirlayici({ alanBasina: 1, toplam: 4 });
  let anlik = 0;
  let enCok = 0;
  const alanAnlik = new Map<string, number>();
  let alanEnCok = 0;
  const is = (url: string) => async () => {
    const alan = new URL(url).hostname;
    anlik++;
    alanAnlik.set(alan, (alanAnlik.get(alan) ?? 0) + 1);
    enCok = Math.max(enCok, anlik);
    alanEnCok = Math.max(alanEnCok, alanAnlik.get(alan)!);
    await new Promise((c) => setTimeout(c, 20));
    anlik--;
    alanAnlik.set(alan, alanAnlik.get(alan)! - 1);
    return url;
  };
  const adresler = Array.from({ length: 12 }, (_, i) => `https://h${i % 6}.example/${i}.pdf`);
  const sonuc = await Promise.all(adresler.map((u) => sinir.calistir(u, is(u), { beklemeMs: 5_000 })));
  assert.equal(sonuc.length, 12);
  assert.deepEqual([enCok, alanEnCok, sinir.olcum.enCokToplam], [4, 1, 4]);
  // Kuyrukta bekleme süresi dolarsa SinirHatasi("kuyruk") — sonsuz bekleme yok.
  const yavas = new AlanSinirlayici({ alanBasina: 1, toplam: 4 });
  const uzun = yavas.calistir("https://z.example/1.pdf", () => new Promise((c) => setTimeout(c, 200)), { beklemeMs: 1_000 });
  await assert.rejects(yavas.calistir("https://z.example/2.pdf", async () => 1, { beklemeMs: 30 }), (e: Error & { tur?: string }) => e.tur === "kuyruk");
  await uzun;
  // Paylaşımlı sayaç "hayır" derse istek dışarı çıkmaz; sayaç arızasında süreç içi sınırla devam (açık).
  const hayir: PaylasimliSayac = { vur: async () => false, bekletmeYaz: async () => {}, bekletmeOku: async () => null };
  // Faz 1B.1: sayaç calistir'in başında bir kez değil, HER dış istekte (istekIzni) sorulur — motor ve guvenliIndir'in yönlendirme adımı çağırır.
  await assert.rejects(new AlanSinirlayici({ paylasimli: hayir }).istekIzni("https://y.example/a.pdf"), (e: Error & { tur?: string }) => e.tur === "alan_sinir");
  const arizali: PaylasimliSayac = { vur: async () => { throw new Error("db"); }, bekletmeYaz: async () => { throw new Error("db"); }, bekletmeOku: async () => { throw new Error("db"); } };
  const arizaliSinir = new AlanSinirlayici({ paylasimli: arizali });
  await arizaliSinir.istekIzni("https://y.example/a.pdf");
  assert.equal(await arizaliSinir.calistir("https://y.example/a.pdf", async () => 7, { beklemeMs: 100 }), 7);
  // Başka örneğin (Vercel) yazdığı bekletme bu örnekte de geçerli.
  const ortak: PaylasimliSayac = { vur: async () => true, bekletmeYaz: async () => {}, bekletmeOku: async (k) => (k === "pdf-alan:x.example" ? Date.now() + 60_000 : null) };
  await assert.rejects(new AlanSinirlayici({ paylasimli: ortak }).calistir("https://x.example/a.pdf", async () => 1, { beklemeMs: 100 }), (e: Error & { tur?: string }) => e.tur === "bekletme");
});

test("B22 — kullanıcı bütçesi doluysa ya da sayaç arızalıysa indirme yapılmaz (kapalı)", async () => {
  let n = 0;
  const indir: IndirFn = async (u) => { n++; return tamam(DOGRU, u); };
  const r = await pdfDogrula(girdi([aday("https://a.example/1.pdf"), aday("https://b.example/1.pdf")], indir, { birimAl: async () => "doldu" }));
  assert.deepEqual([n, r.sinif, r.denemeler.length, r.denemeler[0].neden], [0, "islem_siniri", 1, "kullanici_butcesi"]);
  const r2 = await pdfDogrula(girdi([aday("https://a.example/1.pdf")], indir, { birimAl: async () => "ariza" }));
  assert.deepEqual([n, r2.denemeler[0].neden], [0, "sayac_arizasi"]);
  assert.deepEqual(mevcutDurumaEsle(r), { yaz: false });
});

test("B23 — aynı PDF için eşzamanlı mükerrer istek tek indirmeye birleşir", async () => {
  const sinir = new AlanSinirlayici();
  let n = 0;
  const indir: IndirFn = async (u) => { n++; await new Promise((c) => setTimeout(c, 50)); return tamam(DOGRU, u); };
  const [a, b] = await Promise.all([
    pdfDogrula(girdi([aday("https://dup.example/a.pdf")], indir, { sinirlayici: sinir })),
    pdfDogrula(girdi([aday("https://dup.example/a.pdf")], indir, { sinirlayici: sinir })),
  ]);
  assert.deepEqual([a.sinif, b.sinif, n, sinir.olcum.birlesen], ["dogrulandi", "dogrulandi", 1, 1]);
  // Bittikten sonra aynı adres yeniden istenebilir (kalıcı önbellek değil).
  await pdfDogrula(girdi([aday("https://dup.example/a.pdf")], indir, { sinirlayici: sinir }));
  assert.equal(n, 2);
});

test("B24 — toplam süre bütçesi aşılmaz: süren indirme bütçe dolunca iptal edilir, kalan adaylar denenmez", async () => {
  const butce = new SureButcesi(400, { kapanisPayiMs: 0 });
  let cagri = 0;
  const indir: IndirFn = (_u, _m, s) => {
    cagri++;
    return new Promise((_c, ret) => {
      // Gerçek guvenliIndir gibi: sinyal ve süre sınırına uyar.
      const t = setTimeout(() => ret(new IndirmeHatasi("zaman", { neden: "zaman" })), s?.sureMs ?? 60_000);
      s?.sinyal?.addEventListener("abort", () => { clearTimeout(t); ret(new IndirmeHatasi("iptal", { neden: "zaman" })); });
    });
  };
  const bas = Date.now();
  const r = await pdfDogrula(girdi([aday("https://s1.example/a.pdf"), aday("https://s2.example/b.pdf"), aday("https://s3.example/c.pdf")], indir, { butce }));
  const gecen = Date.now() - bas;
  assert.ok(gecen < 900, `bütçe 400 ms, geçen ${gecen} ms`);
  assert.equal(cagri, 1);
  assert.equal(r.sinif, "islem_siniri");
  assert.deepEqual(mevcutDurumaEsle(r), { yaz: false });
  // Ayrıştırma için 750 ms'den az kaldıysa ayrıştırma başlatılmaz.
  const az = new SureButcesi(600, { kapanisPayiMs: 0 });
  let ayristi = 0;
  const r2 = await pdfDogrula(girdi([aday("https://t.example/a.pdf")], async (u) => tamam(DOGRU, u), { butce: az, ayristir: async () => { ayristi++; throw new Error("çağrılmamalı"); } }));
  assert.deepEqual([ayristi, r2.denemeler[0].neden], [0, "ayristirma_icin_sure_yok"]);
});

test("B16 — eşleme: yanlış yayın 'bulunamadi/kimlik', HTML 'erisilemedi/pdf_degil', aday yok 'bulunamadi'", async () => {
  const yanlis = await pdfDogrula(girdi([aday("https://w.example/a.pdf")], async (u) => tamam(YANLIS, u)));
  assert.deepEqual(mevcutDurumaEsle(yanlis), { yaz: true, durum: "bulunamadi", sorun: "kimlik", kaynakAdres: "https://w.example/a.pdf", baslikEslesti: false });
  const html = await pdfDogrula(girdi([aday("https://w.example/b.pdf")], async (u) => ({ bayt: new TextEncoder().encode("<html><body>x</body></html>"), sonAdres: u, tur: "text/html", durum: 200 })));
  const e = mevcutDurumaEsle(html);
  assert.ok(e.yaz && e.durum === "erisilemedi" && e.sorun === "pdf_degil");
  const yok = await pdfDogrula(girdi([], async (u) => tamam(DOGRU, u)));
  assert.deepEqual([yok.sinif, mevcutDurumaEsle(yok)], ["aday_yok", { yaz: true, durum: "bulunamadi", sorun: null, kaynakAdres: null, baslikEslesti: null }]);
});

/*
  B33/B34 (Faz 1B.1, ürün sahibi kararı D1/D2). Faz 1B'de eşleme
  `dosya ?? kimlikDogrulanan` kullanıyordu: kimliği doğru ama lisansı NC
  ya da belirsiz PDF "indirildi" diye depoya yazılıyordu. Burada üç kat
  sabitlenir: motor baytı dışarı vermez, eşleme "indirildi" demez, hüküm
  "dogrulandi" ve SHA sütunu üretmez.
*/
for (const [ad, lisans] of [["B33 belirsiz lisans (other-oa)", "other-oa"], ["B33 lisans yok", null], ["B33 yayınevine özgü", "publisher-specific-oa"], ["B34 NC", "cc-by-nc"], ["B34 NC-ND", "cc-by-nc-nd"]] as const) {
  test(`${ad} — kimliği doğru PDF hiçbir depoya gitmez, doğrulandı sayılmaz`, async () => {
    const r = await pdfDogrula(girdi([aday("https://lisans.example/a.pdf", lisans)], async (u) => tamam(DOGRU, u)));
    assert.equal(r.sinif, "kullanim_hakki_dogrulanamadi");
    assert.equal(r.dosya, null);
    assert.ok(r.kimlikOzeti, "kimlik özeti kanıt için kalır");
    assert.equal("bayt" in (r.kimlikOzeti as object), false);
    const e = mevcutDurumaEsle(r);
    assert.deepEqual(e, { yaz: true, durum: "bulunamadi", sorun: "lisans", kaynakAdres: "https://lisans.example/a.pdf", baslikEslesti: null });
    const h = hukumKur(BEKLENEN, r)!;
    assert.equal(h.dogrulama_sinifi, "kullanim_hakki_dogrulanamadi");
    assert.equal(h.pdf_sha256, null);
    assert.notEqual(h.lisans_karari, "uygun");
    assert.equal((h.dogrulama_kanit as { depolandi: boolean }).depolandi, false);
  });
}

test("B33/B34 — lisans reddi geçici hata, kimlik uyuşmazlığı ve 'PDF yok' ile karışmaz", async () => {
  const lisans = mevcutDurumaEsle(await pdfDogrula(girdi([aday("https://l.example/a.pdf", "cc-by-nc")], async (u) => tamam(DOGRU, u))));
  const gecici = mevcutDurumaEsle(await pdfDogrula(girdi([aday("https://g.example/a.pdf")], async () => { throw hata(500); })));
  const kimlik = mevcutDurumaEsle(await pdfDogrula(girdi([aday("https://k.example/a.pdf")], async (u) => tamam(YANLIS, u))));
  const yok = mevcutDurumaEsle(await pdfDogrula(girdi([], async () => { throw new Error("çağrılmamalı"); })));
  const sorunlar = [lisans, gecici, kimlik, yok].map((e) => (e.yaz ? e.sorun : "yazilmaz"));
  assert.deepEqual(sorunlar, ["lisans", "erisim", "kimlik", null]);
});

test("B32 — hüküm yükü: doğrulandı yalnızca dosyayla; SHA, kimlik, lisans, sürüm, motor sürümü, zaman", async () => {
  const r = await pdfDogrula(girdi([aday("https://ok.example/a.pdf")], async (u) => tamam(DOGRU, u)));
  const h = hukumKur(BEKLENEN, r, new Date("2026-12-15T10:00:00Z"))!;
  assert.equal(h.dogrulama_sinifi, "dogrulandi");
  assert.equal(h.pdf_sha256, r.dosya!.sha256);
  assert.equal(h.yayin_kimligi, "doi:10.1234/scr.2021.5");
  assert.deepEqual([h.lisans, h.lisans_karari, h.yayin_surumu, h.motor_surumu, h.dogrulandi_at], ["cc-by", "uygun", "publishedVersion", "1b.1", "2026-12-15T10:00:00.000Z"]);
  const bildirim = (h.dogrulama_kanit as { dosya: { hak: { bildirim: { atif: boolean; lisansAdi: string } } } }).dosya.hak.bildirim;
  assert.equal(bildirim.atif, true);
  // Kanıt sınırlı: 64 KB kısıtının çok altında.
  assert.ok(JSON.stringify(h.dogrulama_kanit).length < 16_000);
  // Bütçe/sayaç dolduysa hüküm yok; kimliksiz yayına hüküm yok.
  assert.equal(hukumKur(BEKLENEN, { ...r, sinif: "islem_siniri", dosya: null }), null);
  assert.equal(yayinKimligi({ ...BEKLENEN, doi: null, openAlexId: "https://openalex.org/W123" }), "openalex:W123");
  assert.equal(yayinKimligi({ ...BEKLENEN, doi: null, openAlexId: "X1; drop" }), null);
  // Dosyasız "dogrulandi" sonucu (olmaması gereken durum) doğrulandı hükmü üretmez.
  assert.notEqual(hukumKur(BEKLENEN, { ...r, dosya: null })!.dogrulama_sinifi, "dogrulandi");
});

test("B30/D1 — lisans reddi satırı teslim paketine (ZIP) girmez; eski dosyalı satır olduğu gibi girer", async () => {
  const r = await pdfDogrula(girdi([aday("https://lisans.example/a.pdf", "cc-by-nc")], async (u) => tamam(DOGRU, u)));
  const e = mevcutDurumaEsle(r);
  assert.ok(e.yaz);
  if (!e.yaz) return;
  // Eylemin yazdığı satır: dosya yok (yol null) çünkü motor baytı vermedi.
  const lisansSatiri = { id: "y", kunye_anahtari: "yeni", kunye: "Yilmaz (2021) Yeni", doi: null, durum: e.durum, depo_yolu: null, kaynak_adres: e.kaynakAdres, baslik_eslesti: e.baslikEslesti, bakildi: "2026-12-15" };
  const eskiSatir = { id: "e", kunye_anahtari: "eski", kunye: "Demir (2019) Eski", doi: null, durum: "indirildi" as const, depo_yolu: "t/kaynak-pdf/eski.pdf", kaynak_adres: null, baslik_eslesti: true, bakildi: "2026-11-01" };
  const paket = paketDosyalari([lisansSatiri, eskiSatir]);
  assert.deepEqual(paket.map((p) => [p.satir.id, p.ad !== null]), [["e", true], ["y", false]]);
});
