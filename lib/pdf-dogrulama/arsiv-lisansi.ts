/*
  KURUMSAL ARŞİV LİSANS KANITI (Verified Sources, Faz 1D, 15.12.2026).
  Saf modül (ağ yok); testi tests/unit/arsiv-lisansi.test.ts. Ağ tarafı
  lib/dogrulanmis-arama/saglayici.ts → arsivLisansGetirici.

  NEDEN: Faz 1C'de "yalnızca OpenAlex'in söylediği kamu malı/CC0 kabul
  edilmez" kuralı kondu (havuz.ts → kamuMaliTeyitli) ve teyit kaynağı
  yalnızca aynı DOI'nin Crossref kaydıydı. DOI'siz tezler ve arşiv
  yayınları böylece KATEGORİK olarak dışarıda kaldı. Ürün sahibi (Faz 1D
  §6): kural korunacak, ama güvenilir ek kanıtla DOI'siz yayın kabul
  edilebilir.

  KANIT: arşivin KENDİ kayıt düzeyindeki metaverisi — DSpace'in OAI-PMH
  GetRecord yanıtındaki dc:rights. Sitenin altbilgisindeki genel lisans
  ("Bu site CC BY ile lisanslıdır") OKUNMAZ; HTML hiç çekilmez.

  BAĞ (lisans bu yayının ve İNDİRİLEN PDF'in mi?):
    1. Açılış sayfası /handle/<önek>/<no> biçiminde bir DSpace öğesi.
    2. PDF adresi AYNI alan adında ve AYNI öğenin bitstream yolunda
       (/bitstream/handle/<önek>/<no>/… ya da /bitstream/<önek>/<no>/…).
       DSpace 7'nin /bitstreams/<uuid>/download adresi öğeye yoldan
       bağlanamıyor: desteklenmez (dogrulanamadı, gevşetme yok).
    3. OAI kaydının başlık tanıtıcısı oai:<alan>:<önek>/<no> olmalı.
  KARAR:
    - dc:rights içinde creativecommons.org lisans ADRESİ aranır (metin adı
      tek başına yetmez: "Attribution-NonCommercial…" metni sürüm ve
      ülke bilgisini kaybettirir). "info:eu-repo/semantics/openAccess"
      bir ERİŞİM beyanıdır, lisans değildir: sayılmaz.
    - Birden çok FARKLI sınıf → çelişki → ret.
    - Dizinin (OpenAlex) söylediği sınıf varsa ve arşivinkinden farklıysa
      → çelişki → ret. Dizin lisans söylemiyorsa arşivin kaydı tek kanıttır.
*/

import type { PdfAdayi } from "./adaylar";
import { lisansiCoz, type LisansSinifi } from "./lisans";

export type ArsivSorgusu = {
  alan: string;
  onek: string;
  no: string;
  /** OAI-PMH başlık tanıtıcısı (oai:<alan>:<önek>/<no>). */
  tanitici: string;
  /** Denenecek GetRecord adresleri (DSpace 6 ve 7 yolları). */
  adresler: string[];
};

export type ArsivLisansKaniti =
  | { durum: "lisans"; sinif: LisansSinifi; adres: string; tanitici: string }
  | { durum: "celiski"; siniflar: LisansSinifi[]; tanitici: string }
  | { durum: "yok"; tanitici: string };

const HANDLE = /^\/(?:(?:xmlui|jspui)\/)?handle\/(\d+(?:\.\d+)*)\/(\d+)\/?$/i;

const urlMi = (s: string | null | undefined): URL | null => {
  if (!s) return null;
  try {
    const u = new URL(s);
    return u.protocol === "https:" || u.protocol === "http:" ? u : null;
  } catch {
    return null;
  }
};

/** Aday DSpace öğesine yoldan bağlanabiliyorsa OAI sorgusu; değilse null. */
export function arsivSorgusu(aday: Pick<PdfAdayi, "url" | "acilisSayfasi">): ArsivSorgusu | null {
  const acilis = urlMi(aday.acilisSayfasi);
  const pdf = urlMi(aday.url);
  if (!acilis || !pdf) return null;
  const alan = acilis.hostname.toLowerCase();
  if (pdf.hostname.toLowerCase() !== alan || acilis.port || pdf.port || acilis.username || pdf.username) return null;
  const h = acilis.pathname.match(HANDLE);
  if (!h) return null;
  const [, onek, no] = h;
  const yol = decodeURIComponent(pdf.pathname);
  const ogede = [`/bitstream/handle/${onek}/${no}/`, `/bitstream/${onek}/${no}/`].some((p) => yol.includes(p));
  if (!ogede) return null;
  const tanitici = `oai:${alan}:${onek}/${no}`;
  const sorgu = `?verb=GetRecord&metadataPrefix=oai_dc&identifier=${encodeURIComponent(tanitici)}`;
  return { alan, onek, no, tanitici, adresler: [`https://${alan}/oai/request${sorgu}`, `https://${alan}/server/oai/request${sorgu}`] };
}

const xmlCoz = (s: string): string =>
  s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&").trim();

function ogeler(xml: string, ad: string): string[] {
  const re = new RegExp(`<(?:[a-z]+:)?${ad}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[a-z]+:)?${ad}>`, "gi");
  return [...xml.matchAll(re)].map((m) => xmlCoz(m[1]));
}

/** GetRecord yanıtını çözer; kayıt bu sorgunun öğesi değilse null. */
export function arsivKaydiCoz(xml: string, s: ArsivSorgusu): ArsivLisansKaniti | null {
  if (/<error[\s>]/i.test(xml)) return null;
  const baslik = xml.match(/<header[^>]*>([\s\S]*?)<\/header>/i)?.[1] ?? "";
  if (/status\s*=\s*"deleted"/i.test(xml.match(/<header[^>]*>/i)?.[0] ?? "")) return null;
  const tanitici = ogeler(baslik, "identifier")[0];
  if (tanitici !== s.tanitici) return null;
  const metadata = xml.match(/<metadata[^>]*>([\s\S]*?)<\/metadata>/i)?.[1] ?? "";
  // dc:identifier öğenin handle adresini taşımalı (kayıt ↔ öğe bağı, başlıktan bağımsız ikinci kanıt).
  const handleYolu = `/${s.onek}/${s.no}`;
  const bagli = ogeler(metadata, "identifier").some((i) => {
    const u = urlMi(i);
    return Boolean(u && (u.hostname === "hdl.handle.net" || u.hostname.toLowerCase() === s.alan) && (u.pathname === handleYolu || u.pathname.endsWith(`/handle${handleYolu}`)));
  });
  if (!bagli) return null;
  const siniflar = new Map<LisansSinifi, string>();
  for (const r of ogeler(metadata, "rights")) {
    for (const parca of r.split(/\s+/)) {
      if (!urlMi(parca)) continue;
      const c = lisansiCoz(parca);
      if (c.sinif !== "bilinmiyor" && c.sinif !== "yayinci_ozel" && c.sinif !== "diger_oa") siniflar.set(c.sinif, parca);
    }
  }
  if (!siniflar.size) return { durum: "yok", tanitici: s.tanitici };
  if (siniflar.size > 1) return { durum: "celiski", siniflar: [...siniflar.keys()], tanitici: s.tanitici };
  const [[sinif, adres]] = [...siniflar];
  return { durum: "lisans", sinif, adres, tanitici: s.tanitici };
}

/**
 * Arşiv kanıtını adaya uygular. Yalnızca tek ve dizinle çelişmeyen bir
 * lisans adresi adayın lisansı olur; aksi hâlde aday OLDUĞU GİBİ kalır
 * (kamu malı/CC0 teyitsiz, sürümsüz CC tamamlanmamış → havuzda düşer).
 */
export function arsivLisansiniUygula(aday: PdfAdayi, k: ArsivLisansKaniti): PdfAdayi {
  if (k.durum !== "lisans") return { ...aday, lisansNotu: `arsiv_oai: ${k.tanitici} ${k.durum}` };
  const dizin = lisansiCoz(aday.lisans).sinif;
  if (aday.lisans && dizin !== "bilinmiyor" && dizin !== k.sinif) {
    return { ...aday, lisansNotu: `arsiv_oai: ${k.tanitici} celiski ${aday.lisans} <> ${k.adres}` };
  }
  return { ...aday, lisans: k.adres, arsivLisansi: { sinif: k.sinif, tanitici: k.tanitici }, lisansNotu: `arsiv_oai: ${k.tanitici} ${aday.lisans ?? "-"} -> ${k.adres}` };
}
