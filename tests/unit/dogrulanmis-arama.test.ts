import assert from "node:assert/strict";
import test from "node:test";
import { kayitlariBirlestir, type AramaKaydi } from "@/lib/literatur-arama";
import { adresAnahtari, lisansSurumunuTamamla, type PdfAdayi } from "@/lib/pdf-dogrulama/adaylar";
import { SureButcesi } from "@/lib/pdf-dogrulama/butce";
import { bildirimTamMi, kullanimHakki } from "@/lib/pdf-dogrulama/lisans";
import type { DogrulamaSonucu } from "@/lib/pdf-dogrulama/motor";
import { havuzaEkle, openAlexSayfaAdresi, crossrefSayfaAdresi, uygunAdaylar, surumTamamlanmisAdaylar, type HavuzAdayi } from "@/lib/dogrulanmis-arama/havuz";
import { bosOlcum, dogrulanmisAra, type AkisBagimliliklari, type AramaOlayi, type DogrulanmisSonuc } from "@/lib/dogrulanmis-arama/akis";
import { aramaBasladi, bosDurum, devamBasladi, durumSatiri, hataUygula, METIN, olayUygula } from "@/lib/dogrulanmis-arama/istemci-durumu";

/*
  VERIFIED SOURCES FAZ 1C — doğrulanmış arama (havuz, akış, ekran durumu).
  Ağ yok: dizin sayfaları, motor ve depo sahte. Motorun kendisi
  pdf-dogrulama-motor.test.ts'te gerçek PDF'lerle sınanıyor; burada
  düzenleyicinin hangi sonucu İSTEMCİYE VERDİĞİ sınanıyor.
*/

const CC_BY_4 = "https://creativecommons.org/licenses/by/4.0/";
const cr = (url: string, lisans: string | null = CC_BY_4, ek: Partial<PdfAdayi> = {}): PdfAdayi => ({ url, saglayici: "crossref", konumTuru: "crossref_link", dogrudanPdf: true, lisans, lisansSurumu: "vor", surum: "publishedVersion", acilisSayfasi: null, kaynakAdi: null, ...ek });
const oa = (url: string, lisans: string | null = "cc-by", ek: Partial<PdfAdayi> = {}): PdfAdayi => ({ url, saglayici: "openalex", konumTuru: "best_oa", dogrudanPdf: true, lisans, lisansSurumu: "vor", surum: "publishedVersion", acilisSayfasi: null, kaynakAdi: null, ...ek });

let sayac = 0;
function kayit(ek: Partial<AramaKaydi> = {}): AramaKaydi {
  sayac++;
  const doi = ek.doi === undefined ? `10.1000/x${sayac}` : ek.doi;
  return {
    kimlik: doi ?? `https://openalex.org/W${sayac}`, baslik: `Distinct study title number ${sayac} on resilience`, yazarlar: ["Ayse Yilmaz"], kunyeYazarlari: null,
    yil: 2021, tur: "article", dergi: "J", doi, url: doi ? `https://doi.org/${doi}` : `https://openalex.org/W${sayac}`, atifSayisi: null, acikErisim: true, acikErisimUrl: null,
    saglayici: "crossref", soyadlar: ["Yilmaz"], openAlexId: `https://openalex.org/W${sayac}`, pdfAdaylari: [cr(`https://pub.example/${sayac}.pdf`)], ...ek,
  };
}

/* ---------- Havuz ---------- */

test("§7: aday adresi tekilleştirmesi yolun büyük/küçük harfini korur, ana makineyi küçültür", () => {
  assert.notEqual(adresAnahtari("https://arsiv.example/Paper.pdf"), adresAnahtari("https://arsiv.example/paper.pdf"));
  assert.notEqual(adresAnahtari("https://a.example/get?id=AbC"), adresAnahtari("https://a.example/get?id=abc"));
  assert.equal(adresAnahtari("http://ARSIV.Example/a/b.pdf/"), adresAnahtari("https://arsiv.example/a/b.pdf"));
});

test("§7: aynı başlıklı iki FARKLI DOI birleşik kayıtta kalsa da (künye uyarısı için) öbür sürümün PDF adayı kullanılmaz", () => {
  const a = kayit({ baslik: "Supply chain resilience review", doi: "10.1/a", saglayici: "openalex", pdfAdaylari: [oa("https://repo.example/a.pdf", "cc-by", { lisans: CC_BY_4 })] });
  const b = kayit({ baslik: "Supply chain resilience review", doi: "10.1/b", saglayici: "crossref", pdfAdaylari: [cr("https://pub.example/b.pdf")] });
  const [birlesik] = kayitlariBirlestir([[a], [b]], 100);
  assert.equal(birlesik.doi, "10.1/a");
  const urller = surumTamamlanmisAdaylar(birlesik).map((x) => x.url);
  assert.deepEqual(urller, ["https://repo.example/a.pdf"], "10.1/b'nin PDF'i 10.1/a künyesine bağlanmaz");
  const c = kayit({ baslik: "Supply chain resilience review", doi: "10.1/a", saglayici: "crossref", pdfAdaylari: [cr("https://pub.example/a2.pdf")] });
  const [ayni] = kayitlariBirlestir([[a], [c]], 100);
  assert.equal(surumTamamlanmisAdaylar(ayni).length, 2, "aynı DOI: iki sağlayıcının adayı da");
});

test("C04/C32: indirmeden önce yalnızca lisansı uygun VE bildirimi tam aday kalır (NC, other-oa, sürümsüz CC BY, sürüm uyuşmazlığı, açılış sayfası düşer)", () => {
  const kalan = uygunAdaylar([
    cr("https://a/1.pdf"),
    cr("https://a/2.pdf", "https://creativecommons.org/licenses/by-nc/4.0/"),
    oa("https://a/3.pdf", "other-oa"),
    oa("https://a/4.pdf", "cc-by"), // sürümsüz: kanonik adres kurulamaz
    cr("https://a/5.pdf", CC_BY_4, { lisansSurumu: "am" }), // lisans am, PDF vor
    oa("https://a/6.pdf", "cc-by-4.0", { dogrudanPdf: false, konumTuru: "oa_url" }),
    oa("https://a/7.pdf", "cc0", { lisansSurumu: "vor" }),
  ]);
  assert.deepEqual(kalan.map((a) => a.url), ["https://a/1.pdf", "https://a/7.pdf"]);
  assert.equal(bildirimTamMi(kullanimHakki("cc-by")), false, "sürümsüz CC BY 4.0 sayılmaz");
  assert.equal(bildirimTamMi(kullanimHakki("cc-by", "vor", "publishedVersion")), false);
  assert.equal(bildirimTamMi(kullanimHakki(CC_BY_4, "vor", "publishedVersion")), true);
});

test("§14: sürümsüz OpenAlex lisansı yalnızca AYNI DOI'nin Crossref lisansı aynı sınıfta ve aynı sürüme TEK adresle uygulanıyorsa tamamlanır", () => {
  const a = oa("https://repo/1.pdf", "cc-by");
  assert.equal(lisansSurumunuTamamla(a, [{ url: CC_BY_4, surum: "vor" }]).lisans, CC_BY_4);
  assert.equal(lisansSurumunuTamamla(a, [{ url: CC_BY_4, surum: "unspecified" }]).lisans, CC_BY_4);
  // Uydurma yok: farklı sınıf, farklı sürüm, çelişki ya da hiç lisans → olduğu gibi.
  assert.equal(lisansSurumunuTamamla(a, [{ url: "https://creativecommons.org/licenses/by-nc/4.0/", surum: "vor" }]).lisans, "cc-by");
  assert.equal(lisansSurumunuTamamla(a, [{ url: CC_BY_4, surum: "am" }]).lisans, "cc-by");
  assert.equal(lisansSurumunuTamamla(a, [{ url: CC_BY_4, surum: "vor" }, { url: "https://creativecommons.org/licenses/by/3.0/", surum: "vor" }]).lisans, "cc-by");
  assert.equal(lisansSurumunuTamamla(oa("https://repo/2.pdf", "cc-by", { surum: null }), [{ url: CC_BY_4, surum: "vor" }]).lisans, "cc-by");
  // DOI'si eşleşmeyen (başlıkla birleşmiş) kayıtta Crossref lisansı kullanılmaz.
  const k = kayit({ pdfAdaylari: [a], crossrefLisanslari: [{ url: CC_BY_4, surum: "vor" }], ham: { openalex: { baslik: "x", yazarlar: "", yil: 2021, dergi: null, doi: null }, crossref: { baslik: "x", yazarlar: "", yil: 2021, dergi: null, doi: "10.1/z" } } });
  assert.equal(surumTamamlanmisAdaylar(k)[0].lisans, "cc-by");
  const k2 = { ...k, ham: { openalex: { ...k.ham!.openalex!, doi: "10.1/z" }, crossref: k.ham!.crossref } };
  assert.equal(surumTamamlanmisAdaylar(k2)[0].lisans, CC_BY_4);
});

test("C21/C19: havuz sayfalar arasında tekildir; DOI'siz yayın OpenAlex kimliğiyle girer; künyesi eksik olan girmez", () => {
  const gorulen = new Set<string>();
  const a = kayit({ doi: "10.5/a" });
  const doisiz = kayit({ doi: null, openAlexId: "https://openalex.org/W777" });
  const yazarsiz = kayit({ soyadlar: [] });
  const pdfsiz = kayit({ pdfAdaylari: [] });
  const ilk = havuzaEkle([a, doisiz, yazarsiz, pdfsiz], gorulen, { sorgu: "resilience" });
  assert.deepEqual(ilk.eklenen.map((h) => h.yayinKimligi), ["doi:10.5/a", "openalex:W777"]);
  assert.equal(ilk.elenen.kunyeEksik, 1);
  assert.equal(ilk.elenen.pdfAdayiYok, 1);
  const ikinci = havuzaEkle([kayit({ doi: "10.5/a" }), kayit({ doi: null, openAlexId: "W777" })], gorulen, { sorgu: "resilience" });
  assert.equal(ikinci.eklenen.length, 0);
  assert.equal(ikinci.elenen.tekrar, 2);
});

test("havuz sorgusu dizin süzgeçlerini ve sayfalamayı kullanır", () => {
  const o = new URL(openAlexSayfaAdresi({ sorgu: "resilience", yilDan: 2020 }, 2));
  assert.equal(o.searchParams.get("page"), "2");
  assert.match(o.searchParams.get("filter")!, /is_oa:true,has_pdf_url:true,best_oa_location\.license:cc-by\|cc-by-sa\|cc-by-nd\|cc0\|public-domain,from_publication_date:2020-01-01/);
  const c = new URL(crossrefSayfaAdresi({ sorgu: "resilience" }, 3));
  assert.equal(c.searchParams.get("offset"), "80");
  assert.match(c.searchParams.get("filter")!, /has-license:true,has-full-text:true/);
});

/* ---------- Akış ---------- */

const hak = kullanimHakki(CC_BY_4, "vor", "publishedVersion");
const dogrulandi = (h: HavuzAdayi): DogrulamaSonucu => ({
  sinif: "dogrulandi", denemeler: [], beklenmeyen: false, olcum: { disIstek: 1, toplamBayt: 10, indirmeMs: [1], ayristirmaMs: [1], birim: 1 },
  dosya: { bayt: new Uint8Array([1]), sha256: "c".repeat(64), sayfaSayisi: 9, sonAdres: h.adaylar[0].url, aday: h.adaylar[0], kimlik: { sinif: "dogrulandi", neden: "x", kanitlar: [] } as never, hak },
  kimlikOzeti: null,
});
const reddedildi = (sinif: DogrulamaSonucu["sinif"]): DogrulamaSonucu => ({ sinif, denemeler: [], beklenmeyen: false, olcum: { disIstek: 1, toplamBayt: 0, indirmeMs: [], ayristirmaMs: [], birim: 1 }, dosya: null, kimlikOzeti: null });
const sonucKur = (h: HavuzAdayi): DogrulanmisSonuc => ({
  geciciPdfId: `g-${h.yayinKimligi}`, yayinKimligi: h.yayinKimligi, baslik: h.kayit.baslik, yazarlar: h.kayit.yazarlar, kunyeYazarlari: null, yil: h.kayit.yil, dergi: h.kayit.dergi,
  doi: h.kayit.doi, openAlexId: null, tur: "article", url: h.kayit.url, sayfaSayisi: 9, lisans: hak.bildirim!, lisansSinifi: "cc_by", yayinSurumu: "publishedVersion", ozgunKaynak: "x", sonKullanma: "y",
});

function bagimlilik(sayfalar: AramaKaydi[][], dogrula: (h: HavuzAdayi) => Promise<DogrulamaSonucu>, ek: Partial<AkisBagimliliklari> = {}): AkisBagimliliklari {
  return {
    sayfaGetir: async (s, n) => (s === "openalex" ? sayfalar[n - 1] ?? [] : []),
    birlestir: (l) => kayitlariBirlestir(l, 10_000),
    mevcut: async () => null,
    dogrula,
    kaydet: async (h) => sonucKur(h),
    butce: new SureButcesi(30_000),
    hedef: 10,
    esZamanli: 3,
    enFazlaEser: 40,
    enFazlaSayfa: 3,
    ...ek,
  };
}
async function topla(it: AsyncGenerator<AramaOlayi>): Promise<AramaOlayi[]> {
  const o: AramaOlayi[] = [];
  for await (const x of it) o.push(x);
  return o;
}

test("C01/C02/C03/C04/C29: istemciye YALNIZCA tam doğrulanan ve depolanan yayın gider; yanlış yayın, lisans reddi, PDF'siz ve geçici hata gitmez", async () => {
  const kayitlar = [kayit(), kayit(), kayit(), kayit(), kayit({ pdfAdaylari: [] }), kayit()];
  const siniflar: DogrulamaSonucu["sinif"][] = ["kimlik_eslesmedi", "kullanim_hakki_dogrulanamadi", "gecici_hata", "pdf_gecersiz"];
  let i = 0;
  const olaylar = await topla(dogrulanmisAra({ sorgu: "resilience" }, bagimlilik([kayitlar], async (h) => (i < siniflar.length ? reddedildi(siniflar[i++]) : dogrulandi(h)))));
  const sonuclar = olaylar.filter((o) => o.tur === "sonuc");
  assert.equal(sonuclar.length, 1);
  // Sonuç dışındaki hiçbir olay yayın verisi taşımaz.
  for (const o of olaylar.filter((x) => x.tur !== "sonuc")) assert.deepEqual(Object.keys(o).sort().filter((k) => !["tur", "incelenen", "dogrulanan", "havuz", "neden", "eksikDizin", "kod", "sonrakiSayfa"].includes(k)), []);
  assert.deepEqual(olaylar.at(-1), { tur: "bitti", neden: "havuz_bitti", incelenen: 5, dogrulanan: 1, eksikDizin: [], sonrakiSayfa: null });
});

test("C32: motor 'dogrulandi' dese de bildirimi kurulamayan dosya ve depoya yazılamayan dosya gösterilmez", async () => {
  const eksikBildirim = kullanimHakki("cc-by", "vor", "publishedVersion"); // karar dogrulanamadi
  const olcum = bosOlcum();
  let n = 0;
  const olaylar = await topla(dogrulanmisAra({ sorgu: "resilience" }, bagimlilik([[kayit(), kayit()]], async (h) => {
    const s = dogrulandi(h);
    return n++ === 0 ? { ...s, dosya: { ...s.dosya!, hak: { ...eksikBildirim, karar: "uygun" as const } } } : s;
  }, { kaydet: async () => null, olcum })));
  assert.equal(olaylar.filter((o) => o.tur === "sonuc").length, 0);
  assert.equal(olcum.bildirimEksik, 1);
  assert.equal(olcum.depoHatasi, 1);
});

test("C05/C06: ilk doğrulanan sonuç, yavaş adaylar bitmeden yayınlanır", async () => {
  let yavasiBirak!: () => void;
  const yavas = new Promise<void>((coz) => (yavasiBirak = coz));
  const [hizli, ...yavaslar] = [kayit(), kayit(), kayit()];
  const it = dogrulanmisAra({ sorgu: "resilience" }, bagimlilik([[...yavaslar, hizli]], async (h) => {
    // Birleştirme kaydın kopyasını üretir: nesne değil DOI karşılaştırılır.
    const hizliMi = h.kayit.doi === hizli.doi;
    if (!hizliMi) await yavas;
    return hizliMi ? dogrulandi(h) : reddedildi("gecici_hata");
  }));
  let ilkSonucBekleyenVarken = false;
  for await (const o of it) {
    if (o.tur === "sonuc") {
      ilkSonucBekleyenVarken = true;
      yavasiBirak();
    }
  }
  assert.ok(ilkSonucBekleyenVarken);
});

test("C07: iptal süren indirmeleri keser ve aramayı 'iptal' ile bitirir", async () => {
  const butce = new SureButcesi(30_000);
  let kesildi = 0;
  const it = dogrulanmisAra({ sorgu: "resilience" }, bagimlilik([[kayit(), kayit(), kayit(), kayit()]], (h) => new Promise((coz) => {
    butce.sinyal().addEventListener("abort", () => { kesildi++; coz(reddedildi("islem_siniri")); });
    void h;
  }), { butce }));
  const olaylar: AramaOlayi[] = [];
  for await (const o of it) {
    olaylar.push(o);
    if (o.tur === "durum" && o.incelenen === 0 && olaylar.length === 1) setTimeout(() => butce.iptalEt("iptal"), 5);
  }
  assert.equal(olaylar.at(-1)?.tur, "bitti");
  assert.equal((olaylar.at(-1) as { neden: string }).neden, "iptal");
  assert.equal(kesildi, 3, "aynı anda motordaki üç eser de kesildi");
});

test("hedefe ulaşınca kalan indirmeler kesilir ve yeni eser motora gitmez ('yeterli')", async () => {
  const kayitlar = Array.from({ length: 20 }, () => kayit());
  let cagri = 0;
  const olcum = bosOlcum();
  const olaylar = await topla(dogrulanmisAra({ sorgu: "resilience" }, bagimlilik([kayitlar], async (h) => { cagri++; return dogrulandi(h); }, { hedef: 2, olcum })));
  assert.equal(olaylar.filter((o) => o.tur === "sonuc").length, 2);
  assert.equal((olaylar.at(-1) as { neden: string }).neden, "yeterli");
  assert.ok(cagri <= 4, `motora giden: ${cagri}`);
});

test("eser sınırı (indirme yükü) dolunca 'butce' ile biter; havuz büyük olsa da kontrolsüz indirme yok", async () => {
  const kayitlar = Array.from({ length: 30 }, () => kayit());
  let cagri = 0;
  const olaylar = await topla(dogrulanmisAra({ sorgu: "resilience" }, bagimlilik([kayitlar], async () => { cagri++; return reddedildi("kimlik_dogrulanamadi"); }, { enFazlaEser: 7 })));
  assert.equal(cagri, 7);
  assert.equal((olaylar.at(-1) as { neden: string }).neden, "butce");
});

test("sayfalama: havuz tükenince sonraki sayfa istenir, sayfa sınırında durur", async () => {
  const istenen: number[] = [];
  const sayfalar = [[kayit()], [kayit()], [kayit()], [kayit()]];
  const d = bagimlilik(sayfalar, async (h) => dogrulandi(h), { enFazlaSayfa: 3 });
  const asil = d.sayfaGetir;
  d.sayfaGetir = async (s, n, sinyal) => { if (s === "openalex") istenen.push(n); return asil(s, n, sinyal); };
  const olaylar = await topla(dogrulanmisAra({ sorgu: "resilience" }, d));
  assert.deepEqual(istenen, [1, 2, 3]);
  assert.equal(olaylar.filter((o) => o.tur === "sonuc").length, 3);
});

test("kullanıcının geçerli geçici PDF'i yeniden kullanılır (indirme yok)", async () => {
  const k = kayit();
  let cagri = 0;
  const olaylar = await topla(dogrulanmisAra({ sorgu: "resilience" }, bagimlilik([[k]], async (h) => { cagri++; return dogrulandi(h); }, { mevcut: async (y) => ({ ...sonucKur({ kayit: k, yayinKimligi: y } as HavuzAdayi), geciciPdfId: "eski" }) })));
  assert.equal(cagri, 0);
  assert.equal((olaylar.find((o) => o.tur === "sonuc") as { sonuc: DogrulanmisSonuc }).sonuc.geciciPdfId, "eski");
});

test("C09/C10: iki dizine de ulaşılamazsa 'saglayici' hatası; hiç sonuç yoksa 'havuz_bitti' — ikisi aynı metni üretmez", async () => {
  const hata = await topla(dogrulanmisAra({ sorgu: "resilience" }, bagimlilik([], async (h) => dogrulandi(h), { sayfaGetir: async () => { throw new Error("HTTP 503"); } })));
  assert.deepEqual(hata, [{ tur: "hata", kod: "saglayici" }]);
  const bos = await topla(dogrulanmisAra({ sorgu: "resilience" }, bagimlilik([[]], async (h) => dogrulandi(h))));
  assert.equal((bos.at(-1) as { neden: string }).neden, "havuz_bitti");

  let d1 = aramaBasladi(1);
  d1 = olayUygula(d1, 1, hata[0]);
  let d2 = aramaBasladi(2);
  d2 = olayUygula(d2, 2, bos.at(-1)!);
  assert.deepEqual(durumSatiri(d1)!.metin, METIN.servisHatasi);
  assert.deepEqual(durumSatiri(d2)!.metin, METIN.sonucYok);
  assert.notDeepEqual(durumSatiri(d1)!.metin, durumSatiri(d2)!.metin);
  // Bir dizin düştüyse arama sürer; eksik dizin bildirilir.
  const yarim = await topla(dogrulanmisAra({ sorgu: "resilience" }, bagimlilik([[kayit()]], async (h) => dogrulandi(h), {
    sayfaGetir: async (s) => { if (s === "crossref") throw new Error("HTTP 429"); return [kayit()]; },
    enFazlaSayfa: 1,
  })));
  assert.deepEqual((yarim.at(-1) as { eksikDizin: string[] }).eksikDizin, ["crossref"]);
});

/* ---------- Ekran durumu ---------- */

test("C08: eski aramanın olayları yeni aramanın durumunu değiştirmez", () => {
  const eskiSonuc = sonucKur({ kayit: kayit(), yayinKimligi: "doi:10.9/eski" } as HavuzAdayi);
  let d = aramaBasladi(2);
  d = olayUygula(d, 1, { tur: "sonuc", sonuc: eskiSonuc });
  d = olayUygula(d, 1, { tur: "bitti", neden: "yeterli", incelenen: 3, dogrulanan: 1, eksikDizin: [], sonrakiSayfa: null });
  d = hataUygula(d, 1, "saglayici");
  assert.deepEqual(d, aramaBasladi(2));
  // Güncel nesil uygulanır; aynı yayın iki kez eklenmez (C21).
  const yeni = sonucKur({ kayit: kayit(), yayinKimligi: "doi:10.9/yeni" } as HavuzAdayi);
  d = olayUygula(d, 2, { tur: "sonuc", sonuc: yeni });
  d = olayUygula(d, 2, { tur: "sonuc", sonuc: yeni });
  assert.equal(d.sonuclar.length, 1);
  assert.deepEqual(durumSatiri(d)!.metin, METIN.kademeli(1));
});

test("§12: durum metinleri ürün sahibinin cümleleri", () => {
  assert.equal(METIN.araniyor.tr, "Akademik kaynaklar araştırılıyor ve PDF dosyaları doğrulanıyor...");
  assert.equal(METIN.kademeli(5).tr, "5 doğrulanmış kaynak bulundu. Araştırma devam ediyor.");
  assert.equal(METIN.sonucYok.tr, "Aramanıza uygun, doğrulanmış tam metin PDF içeren kaynak bulunamadı.");
  assert.equal(METIN.servisHatasi.tr, "Akademik veri sağlayıcılarına şu anda erişilemiyor. Lütfen tekrar deneyin.");
  assert.equal(METIN.butce.tr, "Bu aramada doğrulanabilen kaynaklar gösteriliyor.");
  assert.deepEqual(durumSatiri(aramaBasladi(1))!.metin, METIN.araniyor);
  assert.equal(durumSatiri(bosDurum()), null);
});

test("butce.iptalEt: kalan süre sıfırlanır, sinyal tetiklenir, neden korunur", () => {
  const b = new SureButcesi(60_000);
  const s = b.sinyal();
  b.iptalEt("yeterli");
  b.iptalEt("iptal");
  assert.equal(b.kalan(), 0);
  assert.equal(b.doldu(), true);
  assert.equal(s.aborted, true);
  assert.equal(b.iptal, "yeterli");
});

/* ---------- Crossref lisans sorgusu (ölçüm sonrası) ---------- */

test("lisans sorgusu: yalnızca sürümsüz CC lisansı yüzünden düşecek DOI'ler sorulur; tamamlama kuralı aynı", async () => {
  const { lisansSorusuGerekenler, crossrefLisanslariniUygula, crossrefLisansAdresi } = await import("@/lib/dogrulanmis-arama/havuz");
  const surumsuz = kayit({ doi: "10.5555/surumsuz", saglayici: "openalex", pdfAdaylari: [oa("https://repo.example/s.pdf", "cc-by")] });
  const zatenTam = kayit({ doi: "10.5555/tam", saglayici: "openalex", pdfAdaylari: [oa("https://repo.example/t.pdf", CC_BY_4)] });
  const nc = kayit({ doi: "10.5555/nc", saglayici: "openalex", pdfAdaylari: [oa("https://repo.example/n.pdf", "cc-by-nc")] });
  const doisiz = kayit({ doi: null, saglayici: "openalex", pdfAdaylari: [oa("https://repo.example/d.pdf", "cc-by")] });
  const ham = (k: AramaKaydi) => kayitlariBirlestir([[k]], 10)[0];
  const liste = [surumsuz, zatenTam, nc, doisiz].map(ham);
  assert.deepEqual(lisansSorusuGerekenler(liste), ["10.5555/surumsuz"], "NC, tam lisanslı ve DOI'siz sorulmaz");
  assert.match(crossrefLisansAdresi(["10.5555/a", "10.5555/b"]), /filter=doi%3A10\.5555%2Fa%2Cdoi%3A10\.5555%2Fb&rows=2&select=DOI%2Clicense/);

  // Yanıt: tek uygulanan CC BY 4.0 → tamamlanır.
  const [s1] = [ham(surumsuz)];
  crossrefLisanslariniUygula([s1], new Map([["10.5555/surumsuz", [{ url: CC_BY_4, surum: "vor" }]]]));
  assert.equal(uygunAdaylar(surumTamamlanmisAdaylar(s1)).length, 1);
  // Çelişkili iki adres ya da farklı sınıf → tamamlanmaz (kural gevşemedi).
  const [s2] = [ham(surumsuz)];
  crossrefLisanslariniUygula([s2], new Map([["10.5555/surumsuz", [{ url: CC_BY_4, surum: "vor" }, { url: "https://creativecommons.org/licenses/by/3.0/", surum: "vor" }]]]));
  assert.equal(uygunAdaylar(surumTamamlanmisAdaylar(s2)).length, 0);
  const [s3] = [ham(surumsuz)];
  crossrefLisanslariniUygula([s3], new Map([["10.5555/surumsuz", [{ url: "https://creativecommons.org/licenses/by-nc/4.0/", surum: "vor" }]]]));
  assert.equal(uygunAdaylar(surumTamamlanmisAdaylar(s3)).length, 0);
  // Yanıtta olmayan DOI'ye dokunulmaz.
  const [s4] = [ham(surumsuz)];
  crossrefLisanslariniUygula([s4], new Map([["10.5555/baska", [{ url: CC_BY_4, surum: "vor" }]]]));
  assert.equal(uygunAdaylar(surumTamamlanmisAdaylar(s4)).length, 0);
});

test("lisans sorgusu akışta: düşerse aday elenir (güvenli yön), sayfa başına tek istek", async () => {
  const k = kayit({ doi: "10.6666/a", saglayici: "openalex", pdfAdaylari: [oa("https://repo.example/a.pdf", "cc-by")] });
  let soru = 0;
  const calistir = async (lisansGetir: AkisBagimliliklari["lisansGetir"]) => {
    const olcum = bosOlcum();
    const dogrulanan: string[] = [];
    for await (const o of dogrulanmisAra({ sorgu: "resilience", yilDan: null, yilaKadar: null }, {
      sayfaGetir: async (s, sayfa) => (s === "openalex" && sayfa === 1 ? [k] : []),
      birlestir: (l) => kayitlariBirlestir(l, 1000),
      mevcut: async () => null,
      dogrula: async (h) => { dogrulanan.push(h.yayinKimligi); return { sinif: "baska", denemeler: [], dosya: null, kimlikOzeti: null, olcum: { disIstek: 0, toplamBayt: 0, indirmeMs: [], ayristirmaMs: [], birim: 0 }, beklenmeyen: false } as unknown as DogrulamaSonucu; },
      kaydet: async () => null,
      butce: new SureButcesi(5000), hedef: 10, esZamanli: 2, enFazlaEser: 10, enFazlaSayfa: 2, olcum, lisansGetir,
    })) void o;
    return { olcum, dogrulanan };
  };
  const basarili = await calistir(async (dois) => { soru++; return new Map(dois.map((d) => [d, [{ url: CC_BY_4, surum: "vor" }]])); });
  assert.equal(soru, 1);
  assert.deepEqual(basarili.dogrulanan, ["doi:10.6666/a"]);
  const dusen = await calistir(async () => { throw new Error("HTTP 503"); });
  assert.deepEqual(dusen.dogrulanan, [], "lisans sorusu düşünce sürümsüz aday motora gitmez");
  assert.equal(dusen.olcum.lisansSorusuHatasi, 1);
});

test("C09/C10: bir dizine ulaşılamamışken sıfır sonuç 'sonuç yok' DEĞİL, servis hatasıdır (önizlemede görülen sıra)", async () => {
  // OpenAlex ilk sayfada 429, Crossref ilk sayfada boş olmayan ama elenen kayıt, ikinci sayfada 503.
  const elenen = kayit({ pdfAdaylari: [] });
  const olaylar = await topla(dogrulanmisAra({ sorgu: "resilience", yilDan: null, yilaKadar: null }, bagimlilik([[elenen]], async (h) => dogrulandi(h), {
    sayfaGetir: async (s, sayfa) => {
      if (s === "openalex") throw new Error("HTTP 429");
      if (sayfa === 1) return [elenen];
      throw new Error("HTTP 503");
    },
    enFazlaSayfa: 3,
  })));
  assert.deepEqual(olaylar.at(-1), { tur: "hata", kod: "saglayici" });
  // Sonuç varsa liste gösterilir, eksik dizin bildirilir (hata değil).
  const iyi = kayit();
  const kismi = await topla(dogrulanmisAra({ sorgu: "resilience", yilDan: null, yilaKadar: null }, bagimlilik([[iyi]], async (h) => dogrulandi(h), {
    sayfaGetir: async (s) => { if (s === "openalex") throw new Error("HTTP 429"); return [iyi]; },
    enFazlaSayfa: 1,
  })));
  assert.equal((kismi.at(-1) as { tur: string }).tur, "bitti");
  assert.deepEqual((kismi.at(-1) as { eksikDizin: string[] }).eksikDizin, ["openalex"]);
});

test("yalnızca OpenAlex'in söylediği kamu malı/CC0 kabul edilmez; aynı DOI'nin Crossref kaydı aynı sınıfı verirse geçer", () => {
  const pd = (doi: string | null) => kayit({ doi, saglayici: "openalex", pdfAdaylari: [oa("https://depo.example/tez.pdf", "public-domain", { surum: "submittedVersion", lisansSurumu: null })] });
  assert.equal(uygunAdaylar(surumTamamlanmisAdaylar(kayitlariBirlestir([[pd(null)]], 10)[0])).length, 0, "DOI'siz tez: teyit yok");
  assert.equal(uygunAdaylar(surumTamamlanmisAdaylar(kayitlariBirlestir([[pd("10.7777/a")]], 10)[0])).length, 0, "Crossref sorulmadı");
  const teyitli = kayitlariBirlestir([[pd("10.7777/b")]], 10)[0];
  teyitli.crossrefLisanslari = [{ url: "https://creativecommons.org/publicdomain/mark/1.0/", surum: "unspecified" }];
  teyitli.crossrefLisansDoi = "10.7777/b";
  assert.equal(surumTamamlanmisAdaylar(teyitli).length, 1, "aynı DOI'nin Crossref'i kamu malı diyor");
  const celiskili = kayitlariBirlestir([[pd("10.7777/c")]], 10)[0];
  celiskili.crossrefLisanslari = [{ url: CC_BY_4, surum: "vor" }];
  celiskili.crossrefLisansDoi = "10.7777/c";
  assert.equal(surumTamamlanmisAdaylar(celiskili).length, 0, "Crossref başka sınıf diyor");
  // CC BY OpenAlex adayı etkilenmez.
  assert.equal(surumTamamlanmisAdaylar(kayitlariBirlestir([[kayit({ doi: null, saglayici: "openalex", pdfAdaylari: [oa("https://r.example/x.pdf", CC_BY_4)] })]], 10)[0]).length, 1);
});

test("C09/C10: doğrulanan PDF depoya yazılamadıysa sıfır sonuç 'sonuç yok' değil, kendi hata metni", async () => {
  const olaylar = await topla(dogrulanmisAra({ sorgu: "resilience", yilDan: null, yilaKadar: null }, bagimlilik([[kayit()]], async (h) => dogrulandi(h), { kaydet: async () => null })));
  assert.deepEqual(olaylar.at(-1), { tur: "hata", kod: "depo" });
  let d = aramaBasladi(1);
  d = olayUygula(d, 1, olaylar.at(-1)!);
  assert.deepEqual(durumSatiri(d)!.metin, METIN.depoHatasi);
  assert.notDeepEqual(durumSatiri(d)!.metin, METIN.sonucYok);
  assert.notDeepEqual(durumSatiri(d)!.metin, METIN.servisHatasi);
});

/* ---------- Faz 1D: konu uyumu, öncelik, kontrollü devam ---------- */

test("D19: ilgisiz yayın indirilmez; ilgili yayın, lisans kanıtı güçlü olan önce motora gider", async () => {
  const ilgisiz = kayit({ baslik: "E-Devlet hizmetlerinin kullanımı" });
  const zayifKanit = kayit({ baslik: "Resilience in nurses", pdfAdaylari: [oa("https://oa.example/zayif.pdf", "cc-by-4.0", { surum: "acceptedVersion", lisansSurumu: "am" })] });
  const gucluKanit = kayit({ baslik: "Resilience in nursing students" });
  const sira: string[] = [];
  const olcum = bosOlcum();
  const olaylar = await topla(
    dogrulanmisAra({ sorgu: "resilience nursing" }, bagimlilik([[ilgisiz, zayifKanit, gucluKanit]], async (h) => {
      sira.push(h.kayit.baslik);
      return dogrulandi(h);
    }, { esZamanli: 1, olcum })),
  );
  assert.deepEqual(sira, ["Resilience in nursing students", "Resilience in nurses"]);
  assert.equal(olcum.elenen.ilgisiz, 1);
  assert.equal(olaylar.filter((o) => o.tur === "sonuc").length, 2);
});

test("kontrollü devam: bitti.sonrakiSayfa önerilir; devam görülen yayınları yeniden işlemez ve kendi sayfasından başlar", async () => {
  const s1 = [kayit(), kayit()];
  const s2 = [kayit()];
  // İlk arama: eser sınırı 1 → havuzda aday kalır, son sayfa (1) devamda yeniden istenir.
  const gorulen = new Set<string>();
  const ilk = await topla(dogrulanmisAra({ sorgu: "resilience" }, bagimlilik([s1, s2], async (h) => dogrulandi(h), { enFazlaEser: 1, esZamanli: 1, enFazlaSayfa: 1, gorulen })));
  const bitti1 = ilk.at(-1) as Extract<AramaOlayi, { tur: "bitti" }>;
  assert.equal(bitti1.neden, "butce");
  assert.equal(bitti1.sonrakiSayfa, 1);
  const gosterilen = ilk.filter((o): o is Extract<AramaOlayi, { tur: "sonuc" }> => o.tur === "sonuc").map((o) => o.sonuc.yayinKimligi);
  assert.equal(gosterilen.length, 1);
  // Devam (aynı görülen kümesi): ilk sonuç yeniden gelmez, kalan aday ve 2. sayfa işlenir.
  const istenen: number[] = [];
  const ikinci = await topla(
    dogrulanmisAra({ sorgu: "resilience" }, bagimlilik([s1, s2], async (h) => dogrulandi(h), {
      baslangicSayfasi: 1, gorulen, enFazlaSayfa: 3,
      sayfaGetir: async (s, n) => {
        if (s === "openalex") istenen.push(n);
        return s === "openalex" ? [s1, s2][n - 1] ?? [] : [];
      },
    })),
  );
  const yeni = ikinci.filter((o): o is Extract<AramaOlayi, { tur: "sonuc" }> => o.tur === "sonuc").map((o) => o.sonuc.yayinKimligi);
  assert.equal(yeni.length, 2);
  assert.ok(!yeni.some((k) => gosterilen.includes(k)));
  assert.deepEqual(istenen, [1, 2, 3]);
  const bitti2 = ikinci.at(-1) as Extract<AramaOlayi, { tur: "bitti" }>;
  // Dizin tükendi ve havuz boş: devam önerilmez.
  assert.equal(bitti2.sonrakiSayfa, null);
});

test("kontrollü devam: toplam sayfa sınırı (9) aşılamaz; iptal edilen arama devam önermez", async () => {
  const sonsuz = Array.from({ length: 12 }, () => [kayit()]);
  const olaylar = await topla(dogrulanmisAra({ sorgu: "resilience" }, bagimlilik(sonsuz, async (h) => dogrulandi(h), { baslangicSayfasi: 8, enFazlaSayfa: 3 })));
  const b = olaylar.at(-1) as Extract<AramaOlayi, { tur: "bitti" }>;
  assert.equal(olaylar.filter((o) => o.tur === "sonuc").length, 2);
  assert.equal(b.sonrakiSayfa, null);
  const butce = new SureButcesi(30_000);
  butce.iptalEt("iptal");
  const iptal = await topla(dogrulanmisAra({ sorgu: "resilience" }, bagimlilik(sonsuz, async (h) => dogrulandi(h), { butce })));
  const bi = iptal.at(-1) as Extract<AramaOlayi, { tur: "bitti" }>;
  assert.equal(bi.sonrakiSayfa, null);
});

test("istemci: devam önceki sonuçları korur, eski neslin olayı uygulanmaz", () => {
  const a = sonucKur({ kayit: kayit(), yayinKimligi: "doi:10.9/a" } as HavuzAdayi);
  let d = aramaBasladi(1);
  d = olayUygula(d, 1, { tur: "sonuc", sonuc: a });
  d = olayUygula(d, 1, { tur: "bitti", neden: "yeterli", incelenen: 4, dogrulanan: 1, eksikDizin: [], sonrakiSayfa: 4 });
  assert.equal(d.sonrakiSayfa, 4);
  const devam = devamBasladi(d, 2);
  assert.deepEqual([devam.evre, devam.sonuclar.length, devam.sonrakiSayfa, devam.nesil], ["araniyor", 1, null, 2]);
  assert.equal(olayUygula(devam, 1, { tur: "sonuc", sonuc: sonucKur({ kayit: kayit(), yayinKimligi: "doi:10.9/eski" } as HavuzAdayi) }), devam);
  // Devam önerilmemiş ya da süren aramadan devam başlamaz.
  assert.equal(devamBasladi({ ...d, sonrakiSayfa: null }, 3).evre, "bitti");
  assert.equal(devamBasladi(aramaBasladi(5), 6).nesil, 5);
});
