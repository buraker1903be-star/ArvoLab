/*
  DOĞRULANMIŞ ARAMANIN EKRAN DURUMU (Verified Sources, Faz 1C). Saf
  indirgeç ve metinler; testi tests/unit/dogrulanmis-arama.test.ts.

  ESKİ ARAMA YENİSİNE KARIŞMAZ (C08): her arama bir `nesil` alır; olay
  yalnızca GÜNCEL nesle aitse uygulanır. İstemci eski isteği ayrıca iptal
  eder (AbortController) ve sunucu aynı kullanıcının önceki aramasını
  keser; ama ağda kalmış bir satırın geç gelmesi yine mümkün — son savunma
  bu süzgeç.

  DURUM METİNLERİ (ürün sahibinin §12 metinleri, birebir). "Sonuç yok" ile
  "servise ulaşılamadı" AYNI cümleyi asla üretmez (C09, C10).
*/

import type { Metin } from "../dil";
import type { AramaOlayi, BitisNedeni, DogrulanmisSonuc } from "./akis";

export type AramaEvresi = "bos" | "araniyor" | "bitti" | "iptal" | "hata";
export type HataKodu = "saglayici" | "depo" | "oturum" | "abonelik" | "kota" | "yapilandirma" | "ag" | "gecersiz";

export type AramaDurumu = {
  nesil: number;
  evre: AramaEvresi;
  sonuclar: DogrulanmisSonuc[];
  incelenen: number;
  neden: BitisNedeni | null;
  hata: HataKodu | null;
  /** Sunucunun verdiği, kullanıcıya gösterilebilir hata metni (kota sayısı gibi). */
  hataMetni: Metin | null;
  eksikDizin: string[];
  /** Faz 1D: kontrollü devam için sunucunun önerdiği sayfa (yoksa null, düğme görünmez). */
  sonrakiSayfa: number | null;
};

export const bosDurum = (nesil = 0): AramaDurumu => ({ nesil, evre: "bos", sonuclar: [], incelenen: 0, neden: null, hata: null, hataMetni: null, eksikDizin: [], sonrakiSayfa: null });

export const aramaBasladi = (nesil: number): AramaDurumu => ({ ...bosDurum(nesil), evre: "araniyor" });

/**
 * "Daha fazla doğrulanmış kaynak": önceki sonuçlar KORUNUR, yeni nesil
 * açılır (eski nesle ait geç bir olay yine uygulanmaz). Yalnızca bitmiş ve
 * devam önerilmiş bir aramadan başlatılabilir.
 */
export function devamBasladi(durum: AramaDurumu, nesil: number): AramaDurumu {
  if (durum.evre !== "bitti" || durum.sonrakiSayfa == null) return durum;
  return { ...durum, nesil, evre: "araniyor", neden: null, hata: null, hataMetni: null, sonrakiSayfa: null };
}

/** Bir akış olayını uygular; başka nesle ait olay durumu DEĞİŞTİRMEZ. */
export function olayUygula(durum: AramaDurumu, nesil: number, olay: AramaOlayi): AramaDurumu {
  if (nesil !== durum.nesil || durum.evre !== "araniyor") return durum;
  switch (olay.tur) {
    case "sonuc":
      // Aynı yayın iki kez gösterilmez (C21; sunucu da tekilleştirir).
      if (durum.sonuclar.some((s) => s.yayinKimligi === olay.sonuc.yayinKimligi)) return durum;
      return { ...durum, sonuclar: [...durum.sonuclar, olay.sonuc] };
    case "durum":
      return { ...durum, incelenen: olay.incelenen };
    case "bitti":
      return { ...durum, evre: olay.neden === "iptal" ? "iptal" : "bitti", neden: olay.neden, incelenen: olay.incelenen, eksikDizin: olay.eksikDizin, sonrakiSayfa: olay.neden === "iptal" ? null : olay.sonrakiSayfa ?? null };
    case "hata":
      return { ...durum, evre: "hata", hata: olay.kod };
  }
}

export function hataUygula(durum: AramaDurumu, nesil: number, hata: HataKodu, metin: Metin | null = null): AramaDurumu {
  if (nesil !== durum.nesil || durum.evre !== "araniyor") return durum;
  return { ...durum, evre: "hata", hata, hataMetni: metin };
}

export function iptalUygula(durum: AramaDurumu, nesil: number): AramaDurumu {
  if (nesil !== durum.nesil || durum.evre !== "araniyor") return durum;
  return { ...durum, evre: "iptal", neden: "iptal" };
}

/* ---------- Metinler (§12) ---------- */

export const METIN = {
  araniyor: { tr: "Akademik kaynaklar araştırılıyor ve PDF dosyaları doğrulanıyor...", en: "Searching academic sources and verifying PDF files..." },
  kademeli: (n: number): Metin => ({
    tr: `${n} doğrulanmış kaynak bulundu. Araştırma devam ediyor.`,
    en: `${n} verified ${n === 1 ? "source" : "sources"} found. The search is continuing.`,
  }),
  sonucYok: { tr: "Aramanıza uygun, doğrulanmış tam metin PDF içeren kaynak bulunamadı.", en: "No sources with a verified full-text PDF matched your search." },
  servisHatasi: { tr: "Akademik veri sağlayıcılarına şu anda erişilemiyor. Lütfen tekrar deneyin.", en: "The academic data providers can't be reached right now. Please try again." },
  butce: { tr: "Bu aramada doğrulanabilen kaynaklar gösteriliyor.", en: "Showing the sources that could be verified in this search." },
  iptal: { tr: "Arama iptal edildi.", en: "The search was cancelled." },
  // Bizim tarafımızdaki arıza (geçici PDF kaydedilemedi): sağlayıcı hatasıyla ve "sonuç yok"la karışmaz.
  depoHatasi: { tr: "Doğrulanan PDF'ler şu anda kaydedilemiyor. Lütfen tekrar deneyin.", en: "Verified PDFs can't be saved right now. Please try again." },
  // Faz 1D: kontrollü devam. Her basış yeni bir arama sayılır (saatlik hak).
  dahaFazla: { tr: "Daha fazla doğrulanmış kaynak ara", en: "Search for more verified sources" },
} as const;

export type DurumSatiri = { metin: Metin; ton: "neutral" | "danger" | "info"; surdu: boolean };

/** Ekranın tek durum satırı (sonuç kartlarından ayrı). Boşta null. */
export function durumSatiri(d: AramaDurumu): DurumSatiri | null {
  const n = d.sonuclar.length;
  switch (d.evre) {
    case "bos":
      return null;
    case "araniyor":
      return { metin: n ? METIN.kademeli(n) : METIN.araniyor, ton: "neutral", surdu: true };
    case "hata":
      if (d.hataMetni) return { metin: d.hataMetni, ton: "danger", surdu: false };
      if (d.hata === "depo" || d.hata === "yapilandirma") return { metin: METIN.depoHatasi, ton: "danger", surdu: false };
      // Ağ kopması da servise ulaşamamaktır; "sonuç yok" denmez.
      return { metin: METIN.servisHatasi, ton: "danger", surdu: false };
    case "iptal":
      return { metin: METIN.iptal, ton: "neutral", surdu: false };
    case "bitti":
      if (!n) return { metin: METIN.sonucYok, ton: "neutral", surdu: false };
      if (d.neden === "butce") return { metin: METIN.butce, ton: "info", surdu: false };
      return null;
  }
}
