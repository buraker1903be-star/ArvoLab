/*
  Önizleme: @/lib/dogrulanmis-arama/saglayici yerine (next.config.ts,
  yalnızca ARVOLAB_ONIZLEME=1; üretim derlemesi bayrakla DURUR).

  ARVOLAB_ONIZLEME_ORNEK_HAVUZ=1 verilmezse gerçek modülün aynısıdır.
  Verilirse (Faz 1C ekran görüntüleri, 15.12.2026): OpenAlex'in anonim
  günlük kotası bu ağda dolduğu için (429, gece yarısı UTC sıfırlanır)
  dizin SAYFASI yerine sabit bir ÖRNEK HAVUZ döner — sorgudan bağımsız.
  Havuzdaki her kayıt GERÇEK bir yayındır: künye Crossref'ten canlı
  okunur, PDF adayı Faz 1C ilk ölçümünde OpenAlex'in verdiği açık erişim
  adresidir. Doğrulama (indirme, bütünlük, kimlik, lisans) GERÇEK motorla
  yapılır; burada hiçbir sonuç "doğrulandı" diye işaretlenmez. Yalnızca
  ekranın görülmesi içindir; ölçüm bu havuzla YAPILMAZ.
*/
import type { AramaFiltresi, AramaKaydi, AramaSaglayici } from "@/lib/literatur-arama";
import { crossrefKayitlari } from "@/lib/literatur-arama";
import type { PdfAdayi } from "@/lib/pdf-dogrulama/adaylar";
import * as gercek from "../../lib/dogrulanmis-arama/saglayici";

export const SAYFA_UST_SURE_MS = gercek.SAYFA_UST_SURE_MS;
export type SayfaOlcumu = gercek.SayfaOlcumu;
export const lisansGetirici = gercek.lisansGetirici;
export const arsivLisansGetirici = gercek.arsivLisansGetirici;
export const ARSIV_UST_SURE_MS = gercek.ARSIV_UST_SURE_MS;

const CC_BY_4 = "https://creativecommons.org/licenses/by/4.0/";
const ORNEK: { doi: string; pdf: string; lisans: string | null }[] = [
  { doi: "10.3390/healthcare11121779", pdf: "https://mdpi-res.com/d_attachment/healthcare/healthcare-11-01779/article_deploy/healthcare-11-01779.pdf?version=1686901473", lisans: CC_BY_4 },
  { doi: "10.26677/tr1010.2026.1694", pdf: "https://isakder.org/index.php/isakder/article/download/178/204", lisans: CC_BY_4 },
  { doi: "10.58830/ozgur.pub1626.c7037", pdf: "https://www.ozguryayinlari.com/site/tr/catalog/download/1626/9512/27287", lisans: CC_BY_4 },
];

async function ornekHavuz(sinyal: AbortSignal): Promise<AramaKaydi[]> {
  const u = new URL("https://api.crossref.org/works");
  u.searchParams.set("filter", ORNEK.map((o) => `doi:${o.doi}`).join(","));
  u.searchParams.set("rows", String(ORNEK.length));
  const yanit = await fetch(u, { headers: { Accept: "application/json", "User-Agent": "ArvoLab-onizleme/1.0" }, signal: AbortSignal.any([AbortSignal.timeout(gercek.SAYFA_UST_SURE_MS), sinyal]), cache: "no-store" });
  if (!yanit.ok) throw new Error(`HTTP ${yanit.status}`);
  const kayitlar = crossrefKayitlari(await yanit.json());
  return ORNEK.flatMap((o) => {
    const k = kayitlar.find((x) => x.doi?.toLowerCase() === o.doi);
    if (!k) return [];
    const aday: PdfAdayi = { url: o.pdf, saglayici: "openalex", konumTuru: "best_oa", dogrudanPdf: true, lisans: o.lisans, lisansSurumu: "vor", surum: "publishedVersion", acilisSayfasi: null, kaynakAdi: null };
    return [{ ...k, saglayici: "openalex" as const, pdfAdaylari: [aday], ham: undefined }];
  });
}

export function sayfaGetirici(filtre: AramaFiltresi, temelAjan: string, olcum?: SayfaOlcumu) {
  const asil = gercek.sayfaGetirici(filtre, temelAjan, olcum);
  if (process.env.ARVOLAB_ONIZLEME_ORNEK_HAVUZ !== "1") return asil;
  return async (saglayici: AramaSaglayici, sayfa: number, sinyal: AbortSignal): Promise<AramaKaydi[]> =>
    saglayici === "openalex" && sayfa === 1 ? ornekHavuz(sinyal) : [];
}
