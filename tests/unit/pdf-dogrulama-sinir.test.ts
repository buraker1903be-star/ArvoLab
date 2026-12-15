import assert from "node:assert/strict";
import test from "node:test";
import { guvenliIndir, IndirmeHatasi, type Tasima } from "@/lib/guvenli-indir";
import type { BeklenenYayin, PdfAdayi } from "@/lib/pdf-dogrulama/adaylar";
import { ayristirmaOlcumu, pdfAyristir } from "@/lib/pdf-dogrulama/ayristirici";
import { SureButcesi } from "@/lib/pdf-dogrulama/butce";
import { pdfDogrula, type DogrulamaGirdisi, type IndirFn } from "@/lib/pdf-dogrulama/motor";
import { AlanSinirlayici, Semafor, SinirHatasi, type PaylasimliSayac } from "@/lib/pdf-dogrulama/sinir";
import { makalePdf } from "./yardimci/pdf-uret";

/*
  HIZ VE KAYNAK SINIRLARI — Faz 1B.1 §7 (B22–B24'ün yeniden sınanması).

  NE GARANTİ EDİLİR (rapora da yazıldı):
    - Paylaşımlı sayaç (public.rate_limit_hit): atomik, sabit pencereli,
      örnekler (Vercel) arası. Alan adı başına dakikalık istek sınırı ve
      kullanıcı başına saatlik birim burada. Alan adı sayacı arızada AÇIK
      (süreç içi sınırlar geçerli kalır), kullanıcı bütçesi arızada KAPALI.
    - Bekletme/engel işaretleri paylaşımlı ama arızada açık.
    - Semaforlar (alan adı başına 1, toplam 4 indirme; 2 ayrıştırma) ve
      aynı PDF'i tek indirmeye birleştirme YALNIZCA süreç içi: iki örnek
      aynı PDF'i aynı anda indirebilir. Bunlar "küresel" sınır değildir.
*/

/** Sabit pencereli paylaşımlı sayaç taklidi (rate_limit_hit'in anlamı): birden çok sınırlayıcı aynı nesneyi paylaşır = birden çok örnek. */
function ortakSayac(): PaylasimliSayac & { vurus: Map<string, number> } {
  const vurus = new Map<string, number>();
  const bekletme = new Map<string, number>();
  return {
    vurus,
    vur: async (k, sinir) => {
      const n = (vurus.get(k) ?? 0) + 1;
      vurus.set(k, n);
      return n <= sinir;
    },
    bekletmeYaz: async (k, sn) => void bekletme.set(k, Date.now() + sn * 1000),
    bekletmeOku: async (k) => bekletme.get(k) ?? null,
  };
}

const BASLIK = "Supply chain resilience in small manufacturing firms";
const BEKLENEN: BeklenenYayin = { baslik: BASLIK, yazarSoyadlari: ["Yilmaz", "Smith"], yil: 2021, doi: "10.1234/scr.2021.5", openAlexId: "W1" };
const DOGRU = makalePdf({ baslik: BASLIK, yazarlar: ["Ayse Yilmaz", "John Smith"], yil: 2021, doi: "10.1234/scr.2021.5" });
const aday = (url: string): PdfAdayi => ({ url, saglayici: "openalex", konumTuru: "konum", dogrudanPdf: true, lisans: "cc-by", lisansSurumu: "vor", surum: "publishedVersion", acilisSayfasi: null, kaynakAdi: null });
const girdi = (adaylar: PdfAdayi[], indir: IndirFn, ek: Partial<DogrulamaGirdisi> = {}): DogrulamaGirdisi => ({
  beklenen: BEKLENEN, adaylar, butce: new SureButcesi(30_000, { kapanisPayiMs: 0 }), sinirlayici: new AlanSinirlayici(), birimAl: async () => "izin", indir, bekle: async () => {}, ...ek,
});

test("§7 çok örnek — iki sınırlayıcı (iki Vercel örneği) alan adı başına dakikalık TOPLAM sınırı paylaşır", async () => {
  const sayac = ortakSayac();
  const a = new AlanSinirlayici({ paylasimli: sayac, alanDakikaSiniri: 3 });
  const b = new AlanSinirlayici({ paylasimli: sayac, alanDakikaSiniri: 3 });
  const sonuc: string[] = [];
  for (const s of [a, b, a, b, a]) {
    try {
      await s.istekIzni("https://pub.example/x.pdf");
      sonuc.push("izin");
    } catch (e) {
      sonuc.push((e as SinirHatasi).tur);
    }
  }
  assert.deepEqual(sonuc, ["izin", "izin", "izin", "alan_sinir", "alan_sinir"]);
  // Başka alan adı etkilenmez.
  await a.istekIzni("https://baska.example/x.pdf");
});

test("§7 yeniden deneme — 429 sonrası ikinci istek hem alan adı sayacına hem kullanıcı bütçesine yazılır", async () => {
  const sayac = ortakSayac();
  const sinir = new AlanSinirlayici({ paylasimli: sayac });
  let birim = 0;
  let n = 0;
  const indir: IndirFn = async (u, _b, s) => {
    await s?.adimOncesi?.(new URL(u));
    if (n++ === 0) throw new IndirmeHatasi("HTTP 429", { neden: "http", httpDurum: 429, retryAfter: "1", adres: u });
    return { bayt: DOGRU, sonAdres: u, tur: "application/pdf", durum: 200 };
  };
  const r = await pdfDogrula(girdi([aday("https://pub.example/a.pdf")], indir, { sinirlayici: sinir, birimAl: async () => (birim++, "izin") }));
  assert.equal(r.sinif, "dogrulandi");
  assert.deepEqual([n, birim, sayac.vurus.get("pdf-alan-dk:pub.example"), r.olcum.birim], [2, 2, 2, 2]);
});

test("§7 yeniden deneme — kullanıcı bütçesi yeniden denemede dolarsa ikinci istek dışarı çıkmaz", async () => {
  let birim = 0;
  let n = 0;
  const r = await pdfDogrula(girdi([aday("https://pub.example/a.pdf")], async () => { n++; throw new IndirmeHatasi("HTTP 503", { neden: "http", httpDurum: 503, retryAfter: "1" }); }, { birimAl: async () => (++birim > 1 ? "doldu" : "izin") }));
  assert.deepEqual([n, r.sinif], [1, "islem_siniri"]);
});

test("§7 yönlendirme — hedef alan adı da sayaçtan ve bekletmeden geçer (guvenliIndir her adımda adimOncesi)", async () => {
  const gorulen: string[] = [];
  const tasima: Tasima = async (url) =>
    url.hostname === "doi-cozucu.example"
      ? new Response(null, { status: 302, headers: { location: "https://yayinci.example/a.pdf" } })
      : new Response(DOGRU.slice().buffer as ArrayBuffer, { status: 200, headers: { "content-type": "application/pdf" } });
  const test_ = { cozumle: async () => ["93.184.216.34"], tasima };
  await guvenliIndir("https://doi-cozucu.example/a", 10_000_000, { sureMs: 5_000, adimOncesi: async (u) => void gorulen.push(u.hostname), _test: test_ });
  assert.deepEqual(gorulen, ["doi-cozucu.example", "yayinci.example"]);
  // Hedef alan adı bekletmedeyse yönlendirme izlenmez, hedefe istek gitmez.
  const sinir = new AlanSinirlayici();
  await sinir.bekletmeIsaretle("pdf-alan:yayinci.example", 60_000);
  const istenen: string[] = [];
  const izleyen: Tasima = async (url, init) => (istenen.push(url.hostname), tasima(url, init));
  await assert.rejects(
    guvenliIndir("https://doi-cozucu.example/a", 10_000_000, { sureMs: 5_000, adimOncesi: (u) => sinir.istekIzni(u.toString()), _test: { ...test_, tasima: izleyen } }),
    (e: Error & { tur?: string }) => e instanceof SinirHatasi && e.tur === "bekletme",
  );
  assert.deepEqual(istenen, ["doi-cozucu.example"]);
});

test("§7 Retry-After — uzun bekleme paylaşımlı bekletmeye yazılır, öteki örnek de görür", async () => {
  const sayac = ortakSayac();
  const a = new AlanSinirlayici({ paylasimli: sayac });
  const b = new AlanSinirlayici({ paylasimli: sayac });
  const r = await pdfDogrula(girdi([aday("https://yavas.example/a.pdf")], async (u) => { throw new IndirmeHatasi("HTTP 429", { neden: "http", httpDurum: 429, retryAfter: "120", adres: u }); }, { sinirlayici: a }));
  assert.equal(r.sinif, "gecici_hata");
  await assert.rejects(b.istekIzni("https://yavas.example/b.pdf"), (e: SinirHatasi) => e.tur === "bekletme");
});

test("§7 birleştirme — farklı kullanıcılar aynı PDF'i aynı anda ister: tek indirme, her kullanıcının bütçesi ayrı düşer", async () => {
  const sinir = new AlanSinirlayici();
  let indirme = 0;
  let birak!: () => void;
  const kapi = new Promise<void>((c) => (birak = c));
  const indir: IndirFn = async (u) => {
    indirme++;
    await kapi;
    return { bayt: DOGRU, sonAdres: u, tur: "application/pdf", durum: 200 };
  };
  const butceler = [0, 0, 0];
  const isler = [0, 1, 2].map((i) => pdfDogrula(girdi([aday("https://ortak.example/a.pdf")], indir, { sinirlayici: sinir, birimAl: async () => (butceler[i]++, "izin") })));
  await new Promise((c) => setTimeout(c, 20));
  birak();
  const r = await Promise.all(isler);
  assert.deepEqual([indirme, butceler, r.map((x) => x.sinif), sinir.olcum.birlesen], [1, [1, 1, 1], ["dogrulandi", "dogrulandi", "dogrulandi"], 2]);
  // Bütçesi dolu kullanıcı birleşemez: sonucu almaz.
  const dolu = await pdfDogrula(girdi([aday("https://ortak.example/b.pdf")], indir, { sinirlayici: sinir, birimAl: async () => "doldu" }));
  assert.equal(dolu.sinif, "islem_siniri");
});

test("§7 iptal — bir kullanıcının vazgeçmesi aynı PDF'i bekleyen başkasının indirmesini kesmez; herkes vazgeçince ortak iş kesilir", async () => {
  const sinir = new AlanSinirlayici();
  let ortakSinyal!: AbortSignal;
  let bitir!: (v: string) => void;
  const is = (s: AbortSignal) => ((ortakSinyal = s), new Promise<string>((c) => (bitir = c)));
  const a = new AbortController();
  const b = new AbortController();
  const pa = sinir.calistir("https://ortak.example/x.pdf", is, { beklemeMs: 5_000, sinyal: a.signal });
  const pb = sinir.calistir("https://ortak.example/x.pdf", is, { beklemeMs: 5_000, sinyal: b.signal });
  const tik = () => new Promise((c) => setTimeout(c, 10));
  await tik(); // ortak iş başlasın (sınırlayıcının ön denetimi eşzamansız)
  a.abort();
  await assert.rejects(pa, (e: SinirHatasi) => e.tur === "iptal");
  assert.equal(ortakSinyal.aborted, false);
  bitir("tamam");
  assert.equal(await pb, "tamam");
  // İkisi de vazgeçerse ortak iş kesilir (boşuna indirme sürmez).
  const c = new AbortController();
  const d = new AbortController();
  const pc = sinir.calistir("https://ortak.example/y.pdf", is, { beklemeMs: 5_000, sinyal: c.signal });
  const pd = sinir.calistir("https://ortak.example/y.pdf", is, { beklemeMs: 5_000, sinyal: d.signal });
  await tik();
  c.abort();
  assert.equal(ortakSinyal.aborted, false);
  d.abort();
  await Promise.allSettled([pc, pd]);
  assert.equal(ortakSinyal.aborted, true);
});

test("§7 sayaç arızası — alan adı sayacı arızada açık (süreç içi sınırlar geçerli), kullanıcı bütçesi arızada kapalı", async () => {
  const arizali: PaylasimliSayac = { vur: async () => { throw new Error("db"); }, bekletmeYaz: async () => { throw new Error("db"); }, bekletmeOku: async () => { throw new Error("db"); } };
  await new AlanSinirlayici({ paylasimli: arizali }).istekIzni("https://pub.example/a.pdf");
  let n = 0;
  const r = await pdfDogrula(girdi([aday("https://pub.example/a.pdf")], async () => { n++; throw new Error("çağrılmamalı"); }, { birimAl: async () => "ariza" }));
  assert.deepEqual([r.sinif, n], ["islem_siniri", 0]);
});

test("§7 ayrıştırma — süreç içi en çok N eşzamanlı ayrıştırma; sırada süre dolarsa 'sinir: zaman'", async () => {
  const sira = new Semafor(1);
  ayristirmaOlcumu.enCok = 0;
  const [x, y] = await Promise.all([pdfAyristir(DOGRU, { zamanMs: 15_000, sira }), pdfAyristir(DOGRU, { zamanMs: 15_000, sira })]);
  assert.deepEqual([x.tur, y.tur, ayristirmaOlcumu.enCok], ["tamam", "tamam", 1]);
  // Sıra doluyken süresi biten istek worker açmadan döner.
  assert.ok(sira.denenAl());
  const z = await pdfAyristir(DOGRU, { zamanMs: 50, sira });
  sira.birak();
  assert.deepEqual([z.tur, z.tur === "sinir" && z.neden], ["sinir", "zaman"]);
});
