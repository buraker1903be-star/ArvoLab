/*
  BELGENİN KENDİ LİSANS BİLDİRİMİ (Verified Sources, Faz 1D, 15.12.2026).
  Saf modül; testi tests/unit/arsiv-lisansi.test.ts.

  Dizin (OpenAlex/Crossref/arşiv) bir lisans söyler; PDF'in ilk ve son
  sayfaları çoğu zaman kendi lisansını yazar ("This article is licensed
  under CC BY-NC 4.0"). Eskiden motor yalnızca dizinin sözüne bakıyordu:
  dizin "cc-by" deyip PDF "CC BY-NC" yazıyorsa dosya CC BY diye
  saklanırdı. Şimdi:
    - PDF'te AÇIKÇA başka bir CC sınıfı yazıyorsa (adres ya da "CC BY-NC"
      kısaltması ya da "Creative Commons Attribution-NonCommercial" adı)
      karar çelişkidir → dosya dağıtılmaz (kullanım hakkı doğrulanamadı).
    - Aynı sınıf yazıyorsa bu ek bir kanıttır (hükmün kanıtına yazılır).
    - Hiçbir şey yazmıyorsa karar dizinin sözüyle kalır (bugünkü davranış).
  Bu bir SIKILAŞTIRMA: hiçbir adayı kabul ettirmez, yalnızca reddettirir.
  Kaynakça satırlarındaki başka eserlerin lisansı karışmasın diye yalnızca
  ilk sayfalar ve son sayfa okunur (ayrıştırıcının verdiği kadarı).
*/

import { lisansiCoz, type LisansSinifi } from "./lisans";

export type BelgeLisansKarari = { durum: "yok" | "uyumlu" | "celiski"; bulunan: LisansSinifi[] };

const ADRES = /creativecommons\s*\.\s*org\s*\/\s*(licenses\s*\/\s*([a-z]{2}(?:\s*-\s*[a-z]{2}){0,2})\s*\/\s*(\d\s*\.\s*\d)|publicdomain\s*\/\s*zero\s*\/\s*1\s*\.\s*0)/gi;
const KISALTMA = /\bCC[\s-]?BY((?:[\s-]+(?:NC|SA|ND)\b){0,2})/g;
const AD = /creative\s+commons\s+attribution((?:[\s-]+(?:non-?\s*commercial|share-?\s*alike|no-?\s*deriv(?:ative)?s?)){0,2})/gi;
const CC0 = /\bCC0\b|\bCC\s+ZERO\b/g;

function ekSinifi(ekler: string): LisansSinifi {
  const e = ekler.toLowerCase().replace(/\s+/g, "");
  const nc = /nc|noncommercial|non-commercial/.test(e);
  const sa = /sa|sharealike|share-alike/.test(e);
  const nd = /nd|noderiv/.test(e);
  if (nc && sa) return "cc_by_nc_sa";
  if (nc && nd) return "cc_by_nc_nd";
  if (nc) return "cc_by_nc";
  if (sa) return "cc_by_sa";
  if (nd) return "cc_by_nd";
  return "cc_by";
}

/** Metindeki açık lisans beyanlarının sınıfları (tekil). */
export function belgedekiLisanslar(metinler: readonly string[]): LisansSinifi[] {
  const bulunan = new Set<LisansSinifi>();
  for (const ham of metinler) {
    // Satır sonunda bölünmüş "by-nc-\nnd" ve "creativecommons.org/ licenses" birleşsin.
    const m = ham.replace(/-\s+/g, "-");
    for (const e of m.matchAll(ADRES)) {
      const yol = e[1].replace(/\s+/g, "").toLowerCase();
      const c = lisansiCoz(`https://creativecommons.org/${yol}/`);
      if (c.sinif !== "bilinmiyor" && c.sinif !== "yayinci_ozel") bulunan.add(c.sinif);
    }
    for (const e of m.matchAll(KISALTMA)) bulunan.add(ekSinifi(e[1] ?? ""));
    for (const e of m.matchAll(AD)) bulunan.add(ekSinifi(e[1] ?? ""));
    if (CC0.test(m)) bulunan.add("cc0");
    CC0.lastIndex = 0;
  }
  return [...bulunan];
}

export function belgeLisansKarari(metinler: readonly string[], kabulEdilen: LisansSinifi): BelgeLisansKarari {
  const bulunan = belgedekiLisanslar(metinler);
  if (!bulunan.length) return { durum: "yok", bulunan };
  return { durum: bulunan.every((s) => s === kabulEdilen) ? "uyumlu" : "celiski", bulunan };
}
