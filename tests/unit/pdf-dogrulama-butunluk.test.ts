import assert from "node:assert/strict";
import test from "node:test";
import { EN_AZ_BELLEK_MB, pdfAyristir, sinirliIsci } from "@/lib/pdf-dogrulama/ayristirici";
import { ayristirmaKarari, baytDenetimi, PDF_EN_FAZLA_BAYT } from "@/lib/pdf-dogrulama/butunluk";
import { makalePdf, pdfUret } from "./yardimci/pdf-uret";

/*
  PDF DOSYA BÜTÜNLÜĞÜ — Faz 1B kabul senaryoları B01–B06, B12, B25.
  Gerçek pdfjs (pdfjs-dist 5.4.296) ayrı iş parçacığında çalışır; PDF'ler
  tests/unit/yardimci/pdf-uret.ts'te elle kurulur (ağ ve dış dosya yok).
*/

const MAKALE = makalePdf({ baslik: "Supply chain resilience in small manufacturing firms", yazarlar: ["Ayse Yilmaz", "John Smith"], yil: 2021, doi: "10.1234/scr.2021.5" });

test("B01 — gerçek PDF başarıyla ayrıştırılır: sayfa sayısı, ilk/son sayfa metni, meta veri", async () => {
  assert.equal(baytDenetimi(MAKALE, "application/pdf").gecti, true);
  const a = await pdfAyristir(MAKALE, { zamanMs: 15_000 });
  assert.equal(a.tur, "tamam");
  if (a.tur !== "tamam") return;
  assert.equal(a.sayfaSayisi, 6);
  assert.match(a.ilkSayfalar[0].text, /Supply chain resilience in small manufacturing firms/);
  assert.match(a.sonSayfalar.at(-1)!.text, /References/);
  assert.equal(ayristirmaKarari(a).gecti, true);
});

test("B02 — HTML dosyası reddedilir (application/pdf başlığıyla gelse bile)", () => {
  const html = new TextEncoder().encode("<!DOCTYPE html><html><head><title>Sign in</title></head><body>Please log in</body></html>");
  const k = baytDenetimi(html, "application/pdf");
  assert.equal(k.gecti, false);
  if (!k.gecti) {
    assert.equal(k.sinif, "pdf_gecersiz");
    assert.equal(k.neden, "html");
  }
});

test("B03 — .pdf uzantılı ama PDF olmayan dosya reddedilir", () => {
  const sahte = new TextEncoder().encode("PK\u0003\u0004 bu bir zip dosyasi, adi makale.pdf");
  const k = baytDenetimi(sahte, "application/octet-stream");
  assert.equal(k.gecti, false);
  if (!k.gecti) assert.deepEqual([k.sinif, k.neden], ["pdf_gecersiz", "pdf_degil"]);
});

test("B04 — bozuk PDF (imza var, yapı yok) ve yarıda kesilmiş PDF reddedilir", async () => {
  const cop = new Uint8Array(Buffer.concat([Buffer.from("%PDF-1.7\n"), Buffer.from(Array.from({ length: 4000 }, (_, i) => (i * 7919) & 0xff))]));
  assert.equal(baytDenetimi(cop, null).gecti, true, "imza denetimi geçer; karar ayrıştırmada");
  for (const bayt of [cop, MAKALE.slice(0, Math.floor(MAKALE.length / 3))]) {
    const a = await pdfAyristir(bayt, { zamanMs: 15_000 });
    const k = ayristirmaKarari(a);
    assert.equal(k.gecti, false);
    if (!k.gecti) assert.deepEqual([k.sinif, k.neden], ["pdf_gecersiz", "bozuk"]);
  }
});

test("B05 — parola korumalı PDF reddedilir", async () => {
  const sifreli = makalePdf({ baslik: "Encrypted article title for testing", yazarlar: ["A Bc"], yil: 2020, parola: "gizli" });
  const a = await pdfAyristir(sifreli, { zamanMs: 15_000 });
  assert.equal(a.tur, "sifreli");
  const k = ayristirmaKarari(a);
  assert.equal(k.gecti, false);
  if (!k.gecti) assert.deepEqual([k.sinif, k.neden], ["pdf_gecersiz", "sifreli"]);
});

test("B06 — 20 MB sınırını aşan PDF ayrıştırılmadan reddedilir", () => {
  const buyuk = new Uint8Array(PDF_EN_FAZLA_BAYT + 1);
  buyuk.set(new TextEncoder().encode("%PDF-1.7\n"));
  const k = baytDenetimi(buyuk, "application/pdf");
  assert.equal(k.gecti, false);
  if (!k.gecti) assert.deepEqual([k.sinif, k.neden], ["pdf_gecersiz", "boyut"]);
  assert.equal(PDF_EN_FAZLA_BAYT, 20 * 1024 * 1024, "sınır korunmalı (bucket sınırıyla aynı)");
});

test("B12 — yalnızca özet içeren belge (1–2 sayfa, kaynakçasız) tam metin sayılmaz", async () => {
  const ozet = pdfUret({ sayfalar: [["Extended abstract", "Supply chain resilience in small manufacturing firms", "Ayse Yilmaz, John Smith", "Abstract text only."]] });
  const a = await pdfAyristir(ozet, { zamanMs: 15_000 });
  const k = ayristirmaKarari(a);
  assert.equal(k.gecti, false);
  if (!k.gecti) assert.equal(k.sinif, "tam_metin_degil");
  const dortSayfaKaynakcasiz = pdfUret({ sayfalar: [["Poster abstract", "x"], ["y"], ["z"], ["w"]] });
  const k2 = ayristirmaKarari(await pdfAyristir(dortSayfaKaynakcasiz, { zamanMs: 15_000 }));
  assert.equal(k2.gecti, false);
  if (!k2.gecti) assert.equal(k2.sinif, "tam_metin_degil");
});

test("B25 — ayrıştırma kaynak sınırları: süre dolunca iş parçacığı sonlanır, sayfa ve bellek sınırı uygulanır", async () => {
  // Süre: 1 ms'de bitmesi imkânsız; sonuç "sinir/zaman" ve iş parçacığı terminate edilir.
  const t0 = Date.now();
  const zaman = await pdfAyristir(MAKALE, { zamanMs: 1 });
  assert.deepEqual([zaman.tur, zaman.tur === "sinir" ? zaman.neden : null], ["sinir", "zaman"]);
  assert.ok(Date.now() - t0 < 2_000, "zaman aşımı beklenmeden dönmeli");
  const k = ayristirmaKarari(zaman);
  assert.equal(k.gecti, false);
  if (!k.gecti) assert.equal(k.sinif, "islem_siniri");

  // Sayfa: üst sınır 3 iken 6 sayfalık belge açılmadan reddedilir.
  const sayfa = await pdfAyristir(MAKALE, { zamanMs: 15_000, enFazlaSayfa: 3 });
  assert.deepEqual([sayfa.tur, sayfa.tur === "sinir" ? sayfa.neden : null], ["sinir", "sayfa"]);

  // Bellek: aynı sınırlı iş parçacığı mekanizmasında sınırsız ayıran bir iş → worker düşer, SÜREÇ AYAKTA.
  const bellek = await sinirliIsci("const a = []; for (;;) a.push(new Array(1e5).fill(Math.random()));", null, [], { zamanMs: 20_000, bellekMb: 48 });
  assert.deepEqual([bellek.tur, bellek.tur === "sinir" ? bellek.neden : null], ["sinir", "bellek"]);
  // Çok küçük sınır süreci çökertir (ölçüldü); kod EN_AZ_BELLEK_MB'ın altına inmez.
  assert.equal(EN_AZ_BELLEK_MB, 32);
  const kucuk = await pdfAyristir(MAKALE, { zamanMs: 15_000, bellekMb: 2 });
  assert.equal(kucuk.tur, "tamam", "2 MB istense de 32 MB ile çalışmalı, süreç çökmemeli");

  // İptal sinyali de iş parçacığını durdurur.
  const d = new AbortController();
  const vaat = pdfAyristir(MAKALE, { zamanMs: 15_000, sinyal: d.signal });
  d.abort();
  assert.equal((await vaat).tur, "sinir");
});
