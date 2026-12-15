import { Worker } from "node:worker_threads";
import { createRequire } from "node:module";
import path from "node:path";
import { Semafor } from "./sinir";

/*
  SINIRLI PDF AYRIŞTIRICI (Verified Sources, Faz 1B, 15.12.2026).

  NEDEN AYRI İŞ PARÇACIĞI: Sunucudaki mevcut ayrıştırma (lib/document-
  extract.ts → pdf-parse) ana süreçte, sayfa/süre/bellek sınırı olmadan
  çalışıyor (Faz 1A §8). Promise.race ile "zaman aşımı" döndürmek yetmez:
  yarış kaybedilse de pdfjs ana iş parçacığında CPU ve bellek tüketmeye
  devam eder. Burada ayrıştırma bir worker_thread'de çalışır:
    - süre: süre dolunca worker.terminate() — iş parçacığı GERÇEKTEN durur;
    - bellek: resourceLimits (V8 yığın sınırı); aşılırsa worker düşer,
      ana süreç etkilenmez;
    - sayfa: yalnızca ilk 3 ve son 2 sayfanın metni çıkarılır, sayfa
      sayısı üst sınırı aşan belge açılmadan reddedilir;
    - metin: sayfa başına ve toplam karakter sınırı.
  pdfjs-dist sürümü uygulamanın geri kalanıyla aynı (5.4.296,
  package.json); güvenlik seçenekleri görüntüleyicidekiyle aynı
  (isEvalSupported: false) ve yazı tipi yüklemesi kapalı.

  Kod bir dize olarak worker'a verilir (eval): ayrı bir .mjs dosyası
  Next'in sunucu paketine kopyalanmayabilir. pdfjs'nin YOLU ana süreçte
  çözülür ve worker'a veri olarak geçer; pdfjs-dist serverExternalPackages
  listesinde, dosyası Vercel paketine next.config.ts →
  outputFileTracingIncludes ile eklenir.
*/

export type AyristirmaSonucu =
  | {
      tur: "tamam";
      sayfaSayisi: number;
      ilkSayfalar: { num: number; text: string }[];
      sonSayfalar: { num: number; text: string }[];
      metaveri: { baslik: string | null; konu: string | null; anahtarKelimeler: string | null; doiler: string[] };
      ms: number;
    }
  | { tur: "sifreli"; ms: number }
  | { tur: "bozuk"; ayrinti: string; ms: number }
  | { tur: "sinir"; neden: "zaman" | "bellek" | "sayfa"; ms: number };

export type AyristirmaSecenegi = {
  zamanMs: number;
  /** V8 eski nesil yığın sınırı (MB). */
  bellekMb?: number;
  enFazlaSayfa?: number;
  sinyal?: AbortSignal;
  /** Test için: süreç içi ayrıştırma sırası yerine verilen sıra. */
  sira?: Semafor;
};

export const AYRISTIRMA_VARSAYILAN = { bellekMb: 192, enFazlaSayfa: 1500, sayfaKarakteri: 40_000 } as const;

const ISCI_KODU = `
const { parentPort, workerData } = require("node:worker_threads");
const { pathToFileURL } = require("node:url");
(async () => {
  const { pdfjsYolu, veri, enFazlaSayfa, sayfaKarakteri } = workerData;
  const pdfjs = await import(pathToFileURL(pdfjsYolu).href);
  let doc;
  try {
    doc = await pdfjs.getDocument({
      data: new Uint8Array(veri),
      isEvalSupported: false,
      disableFontFace: true,
      useSystemFonts: false,
      disableAutoFetch: true,
      disableStream: true,
      verbosity: 0,
    }).promise;
  } catch (e) {
    const ad = e && e.name;
    if (ad === "PasswordException") return parentPort.postMessage({ tur: "sifreli" });
    return parentPort.postMessage({ tur: "bozuk", ayrinti: String(ad || "") + ": " + String(e && e.message || e).slice(0, 160) });
  }
  try {
    const n = doc.numPages;
    if (!Number.isInteger(n) || n < 1) return parentPort.postMessage({ tur: "bozuk", ayrinti: "sayfa yok" });
    if (n > enFazlaSayfa) return parentPort.postMessage({ tur: "sinir", neden: "sayfa" });
    const metin = async (i) => {
      const sayfa = await doc.getPage(i);
      const icerik = await sayfa.getTextContent();
      let s = "";
      for (const o of icerik.items) {
        if (typeof o.str === "string") s += o.str + (o.hasEOL ? "\\n" : " ");
        if (s.length > sayfaKarakteri) break;
      }
      sayfa.cleanup();
      return { num: i, text: s.slice(0, sayfaKarakteri) };
    };
    const ilk = [];
    for (let i = 1; i <= Math.min(3, n); i++) ilk.push(await metin(i));
    const son = [];
    for (let i = Math.max(4, n - 1); i <= n; i++) son.push(await metin(i));
    let meta = { baslik: null, konu: null, anahtarKelimeler: null, doiler: [] };
    try {
      const m = await doc.getMetadata();
      const info = (m && m.info) || {};
      const xmp = m && m.metadata;
      const al = (k) => { try { const v = xmp && xmp.get(k); return typeof v === "string" ? v : Array.isArray(v) ? v.join(" ") : null; } catch { return null; } };
      const doiAdaylari = [al("prism:doi"), al("dc:identifier"), al("pdfx:doi"), al("crossmark:doi")].filter(Boolean);
      meta = {
        baslik: typeof info.Title === "string" ? info.Title.slice(0, 1000) : al("dc:title"),
        konu: typeof info.Subject === "string" ? info.Subject.slice(0, 2000) : null,
        anahtarKelimeler: typeof info.Keywords === "string" ? info.Keywords.slice(0, 2000) : null,
        doiler: doiAdaylari.flatMap((d) => (String(d).match(/10\\.\\d{4,9}\\/[^\\s"<>]+/gi) || [])).map((d) => d.replace(/[).,;:]+$/, "").toLowerCase()),
      };
    } catch {}
    parentPort.postMessage({ tur: "tamam", sayfaSayisi: n, ilkSayfalar: ilk, sonSayfalar: son, metaveri: meta });
  } catch (e) {
    parentPort.postMessage({ tur: "bozuk", ayrinti: String(e && e.name || "") + ": " + String(e && e.message || e).slice(0, 160) });
  } finally {
    try { await doc.destroy(); } catch {}
  }
})().catch((e) => parentPort.postMessage({ tur: "bozuk", ayrinti: "isci: " + String(e && e.message || e).slice(0, 160) }));
`;

let pdfjsYoluOnbellek: string | null = null;
/** pdfjs-dist'in Node (legacy) yapısı; çalışma dizininden çözülür (Vercel'de /var/task). */
export function pdfjsYolu(): string {
  if (!pdfjsYoluOnbellek) {
    const gerek = createRequire(path.join(process.cwd(), "package.json"));
    pdfjsYoluOnbellek = gerek.resolve("pdfjs-dist/legacy/build/pdf.mjs");
  }
  return pdfjsYoluOnbellek;
}

/*
  Yığın sınırının ALT sınırı. Ölçüldü (15.12.2026, Node 24): 2 MB gibi çok
  küçük bir maxOldGenerationSizeMb ile worker'ın V8 yalıtımı (isolate)
  BAŞLATILAMIYOR ve bu bir worker hatası değil, BÜTÜN SÜRECİN çökmesi
  (SIGTRAP). Gerçek bir bellek aşımı ise çalışma sırasında
  ERR_WORKER_OUT_OF_MEMORY olarak yalnızca worker'ı düşürür. Bu yüzden
  verilen değer ne olursa olsun 32 MB'ın altına inilmez.
*/
export const EN_AZ_BELLEK_MB = 32;

/**
 * Kodu sınırlı bir iş parçacığında çalıştırır: süre dolunca ya da sinyal
 * gelince terminate, bellek aşımında worker düşer. İlk mesajı döndürür.
 * Dışa aktarılıyor çünkü bellek sınırı mekanizması kendi başına
 * sınanabilmeli (tests/unit/pdf-dogrulama-butunluk.test.ts, B25).
 */
export function sinirliIsci<T>(
  kod: string,
  workerData: unknown,
  transferList: ArrayBuffer[],
  secenek: { zamanMs: number; bellekMb?: number; sinyal?: AbortSignal },
): Promise<{ tur: "mesaj"; mesaj: T; ms: number } | { tur: "sinir"; neden: "zaman" | "bellek"; ms: number } | { tur: "hata"; ayrinti: string; ms: number }> {
  const baslangic = Date.now();
  const ms = () => Date.now() - baslangic;
  if (secenek.zamanMs <= 0 || secenek.sinyal?.aborted) return Promise.resolve({ tur: "sinir", neden: "zaman", ms: 0 });
  return new Promise((coz) => {
    let bitti = false;
    const isci = new Worker(kod, {
      eval: true,
      workerData,
      transferList,
      resourceLimits: { maxOldGenerationSizeMb: Math.max(EN_AZ_BELLEK_MB, secenek.bellekMb ?? AYRISTIRMA_VARSAYILAN.bellekMb), maxYoungGenerationSizeMb: 16, stackSizeMb: 4 },
      stdout: true,
      stderr: true,
    });
    // pdfjs uyarıları worker'ın stdout'una düşer; okunmazsa tamponda birikir.
    isci.stdout?.resume();
    isci.stderr?.resume();
    type Sonuc = Parameters<typeof coz>[0];
    const bitir = (sonuc: Sonuc) => {
      if (bitti) return;
      bitti = true;
      clearTimeout(saat);
      secenek.sinyal?.removeEventListener("abort", iptal);
      // Sonuç geldiyse de iş parçacığı kapatılır: kalan işler beklenmez.
      void isci.terminate();
      coz(sonuc);
    };
    const iptal = () => bitir({ tur: "sinir", neden: "zaman", ms: ms() });
    const saat = setTimeout(iptal, secenek.zamanMs);
    secenek.sinyal?.addEventListener("abort", iptal, { once: true });
    isci.on("message", (m: T) => bitir({ tur: "mesaj", mesaj: m, ms: ms() }));
    isci.on("error", (e: Error & { code?: string }) => {
      if (e.code === "ERR_WORKER_OUT_OF_MEMORY") bitir({ tur: "sinir", neden: "bellek", ms: ms() });
      else bitir({ tur: "hata", ayrinti: `isci: ${e.message.slice(0, 160)}`, ms: ms() });
    });
    isci.on("exit", (kod) => bitir({ tur: "hata", ayrinti: `isci çıktı (${kod})`, ms: ms() }));
  });
}

/*
  SÜREÇ İÇİ AYRIŞTIRMA SIRASI (Faz 1B.1, §7). Her ayrıştırma bir iş
  parçacığı ve 192 MB'a kadar yığın demek; eskiden aynı örnekte aynı anda
  kaç ayrıştırma olacağının sınırı yoktu (indirme sınırı toplam 4 olsa da
  dört kullanıcının ayrı çağrıları 4 × 192 MB'ı aynı anda isteyebiliyordu).
  Artık süreç başına en çok 2. Sırada geçen süre ayrıştırma süresinden
  düşer: sıra dolu kalırsa sonuç "sinir: zaman" olur (islem_siniri), işlem
  sonsuz beklemez. YALNIZCA bu örnek için: Vercel'in başka örnekleri kendi
  sırasını tutar (paylaşımlı değil; rapor edildi).
*/
export const AYRISTIRMA_ESZAMANLI = 2;
const ayristirmaSirasi = new Semafor(AYRISTIRMA_ESZAMANLI);
export const ayristirmaOlcumu = { enCok: 0, sirada: 0 };

function sirayaGir(sira: Semafor, zamanMs: number, sinyal?: AbortSignal): Promise<boolean> {
  if (sira.denenAl()) return Promise.resolve(true);
  if (zamanMs <= 0 || sinyal?.aborted) return Promise.resolve(false);
  ayristirmaOlcumu.sirada++;
  return new Promise((coz) => {
    let bitti = false;
    const uyan = () => {
      if (bitti) return sira.birak();
      bitti = true;
      clearTimeout(saat);
      sinyal?.removeEventListener("abort", vazgec);
      coz(true);
    };
    const cik = sira.sirayaGir(uyan);
    const vazgec = () => {
      if (bitti) return;
      bitti = true;
      cik();
      clearTimeout(saat);
      coz(false);
    };
    const saat = setTimeout(vazgec, zamanMs);
    sinyal?.addEventListener("abort", vazgec, { once: true });
  });
}

/** PDF'i sınırlı bir iş parçacığında ayrıştırır. Asla fırlatmaz; her sonuç bir türdür. */
export async function pdfAyristir(bayt: Uint8Array, secenek: AyristirmaSecenegi): Promise<AyristirmaSonucu> {
  const sira = secenek.sira ?? ayristirmaSirasi;
  const baslangic = Date.now();
  if (!(await sirayaGir(sira, secenek.zamanMs, secenek.sinyal))) return { tur: "sinir", neden: "zaman", ms: Date.now() - baslangic };
  try {
    ayristirmaOlcumu.enCok = Math.max(ayristirmaOlcumu.enCok, sira.dolu);
    return await siradaAyristir(bayt, { ...secenek, zamanMs: secenek.zamanMs - (Date.now() - baslangic) });
  } finally {
    sira.birak();
  }
}

async function siradaAyristir(bayt: Uint8Array, secenek: AyristirmaSecenegi): Promise<AyristirmaSonucu> {
  // Kopya: ArrayBuffer worker'a aktarılır (transfer), çağıranın baytları bozulmasın.
  const kopya = bayt.slice().buffer;
  const r = await sinirliIsci<Omit<AyristirmaSonucu, "ms">>(
    ISCI_KODU,
    {
      pdfjsYolu: pdfjsYolu(),
      veri: kopya,
      enFazlaSayfa: secenek.enFazlaSayfa ?? AYRISTIRMA_VARSAYILAN.enFazlaSayfa,
      sayfaKarakteri: AYRISTIRMA_VARSAYILAN.sayfaKarakteri,
    },
    [kopya],
    secenek,
  );
  if (r.tur === "mesaj") return { ...r.mesaj, ms: r.ms } as AyristirmaSonucu;
  if (r.tur === "sinir") return { tur: "sinir", neden: r.neden, ms: r.ms };
  return { tur: "bozuk", ayrinti: r.ayrinti, ms: r.ms };
}
