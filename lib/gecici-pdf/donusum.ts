/*
  GEÇİCİ PDF KAYDI — saf dönüşümler ve temizlik planı (Verified Sources,
  Faz 1C). Testi tests/unit/gecici-pdf.test.ts. Tablo: gecici_pdfler
  (migration 20261215102844).
*/

import type { DogrulanmisSonuc } from "../dogrulanmis-arama/akis";
import type { LisansBildirimi, LisansSinifi } from "../pdf-dogrulama/lisans";

export const GECICI_KOVA = "gecici-pdf";
/** Yeniden kullanım için en az kalan ömür: süresi dolmak üzere olan PDF yeni aramada verilmez. */
export const YENIDEN_KULLANIM_PAYI_MS = 60 * 60_000;
/** Hazır olmayan (yarım kalmış) satırın temizlenmesi için bekleme: bir arama bu kadar sürmez. */
export const YARIM_KAYIT_ESIGI_MS = 60 * 60_000;
/** Satırı olmayan nesnenin silinmesi için yaş eşiği (satır nesneden ÖNCE yazılır). */
export const SAHIPSIZ_NESNE_ESIGI_MS = 60 * 60_000;

export type GeciciKunye = {
  baslik: string;
  yazarlar: string[];
  kunyeYazarlari: string | null;
  yil: number | null;
  dergi: string | null;
  tur: string;
  url: string;
  ozgunKaynak: string;
};

export type GeciciSatir = {
  id: string;
  kullanici: string;
  yayin_kimligi: string;
  doi: string | null;
  openalex_id: string | null;
  depo_yolu: string;
  pdf_sha256: string;
  boyut: number;
  sayfa_sayisi: number;
  lisans: LisansBildirimi;
  lisans_sinifi: LisansSinifi;
  yayin_surumu: string;
  kunye: GeciciKunye;
  dogrulama_kanit: { sinif?: string } & Record<string, unknown>;
  hazir: boolean;
  son_kullanma: string;
};

export const GECICI_SECIM = "id, kullanici, yayin_kimligi, doi, openalex_id, depo_yolu, pdf_sha256, boyut, sayfa_sayisi, lisans, lisans_sinifi, yayin_surumu, kunye, dogrulama_kanit, hazir, son_kullanma";

export const geciciYol = (kullanici: string, id: string) => `${kullanici}/${id}.pdf`;

const KABUL_EDILEN_SINIFLAR = new Set<string>(["cc0", "kamu_mali", "cc_by", "cc_by_sa", "cc_by_nd"]);

/**
 * Satır, kullanıcıya PDF olarak verilebilir mi? Veritabanı kısıtı aynı
 * şeyi bağımsız uygular; burada uç noktanın ikinci savunma hattı.
 */
export function sunulabilir(s: GeciciSatir | null, kullaniciId: string, simdi: Date): boolean {
  if (!s || !s.hazir || s.kullanici !== kullaniciId) return false;
  if (!(Date.parse(s.son_kullanma) > simdi.getTime())) return false;
  if (s.dogrulama_kanit?.sinif !== "dogrulandi") return false;
  if (!KABUL_EDILEN_SINIFLAR.has(s.lisans_sinifi)) return false;
  if (!s.lisans?.lisansAdi || (s.lisans.lisansBildirimi && !s.lisans.kanonikAdres)) return false;
  return /^[0-9a-f]{64}$/.test(s.pdf_sha256 ?? "") && s.depo_yolu === geciciYol(s.kullanici, s.id);
}

export function sonucaCevir(s: GeciciSatir): DogrulanmisSonuc {
  return {
    geciciPdfId: s.id,
    yayinKimligi: s.yayin_kimligi,
    baslik: s.kunye.baslik,
    yazarlar: s.kunye.yazarlar,
    kunyeYazarlari: s.kunye.kunyeYazarlari,
    yil: s.kunye.yil,
    dergi: s.kunye.dergi,
    doi: s.doi,
    openAlexId: s.openalex_id,
    tur: s.kunye.tur,
    url: s.kunye.url,
    sayfaSayisi: s.sayfa_sayisi,
    lisans: s.lisans,
    lisansSinifi: s.lisans_sinifi,
    yayinSurumu: s.yayin_surumu,
    ozgunKaynak: s.kunye.ozgunKaynak,
    sonKullanma: s.son_kullanma,
  };
}

/* ---------- Temizlik (C18) ---------- */

export type TemizlikSatiri = { id: string; depo_yolu: string; hazir: boolean; olusturuldu: string; son_kullanma: string };

/** Süresi dolan ya da yarım kalan (hazır olmayan, eşikten eski) satırlar. */
export function temizlenecekSatirlar(satirlar: TemizlikSatiri[], simdi: Date): TemizlikSatiri[] {
  const t = simdi.getTime();
  return satirlar.filter((s) => Date.parse(s.son_kullanma) <= t || (!s.hazir && Date.parse(s.olusturuldu) < t - YARIM_KAYIT_ESIGI_MS));
}

/**
 * Satırı olmayan ve eşikten eski nesneler (ör. hesap silinince satır
 * kademeli silindi, nesne kaldı). Satır nesneden önce yazıldığı için
 * süren bir yazmanın nesnesi her zaman bir satıra sahiptir; eşik ayrıca
 * saat farkına karşı pay.
 */
export function sahipsizNesneler(nesneler: { ad: string; olusturuldu: string | null }[], satirYollari: Set<string>, simdi: Date): string[] {
  const esik = simdi.getTime() - SAHIPSIZ_NESNE_ESIGI_MS;
  return nesneler.filter((n) => !satirYollari.has(n.ad) && n.olusturuldu !== null && Date.parse(n.olusturuldu) < esik).map((n) => n.ad);
}
