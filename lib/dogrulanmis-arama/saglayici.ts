import { crossrefKayitlari, openAlexKayitlari, type AramaFiltresi, type AramaKaydi, type AramaSaglayici } from "../literatur-arama";
import { crossrefKullaniciAjani, openAlexAdresiniTanimla } from "../pdf-dogrulama/saglayici";
import { crossrefLisansAdresi, crossrefSayfaAdresi, openAlexSayfaAdresi } from "./havuz";
import { crossrefLisanslari, type CrossrefLisansKaydi } from "../pdf-dogrulama/adaylar";
import { guvenliIndir } from "../guvenli-indir";
import { arsivKaydiCoz, type ArsivLisansKaniti, type ArsivSorgusu } from "../pdf-dogrulama/arsiv-lisansi";

/*
  DİZİN SAYFASI GETİRİCİ (Faz 1C). Next'e dokunmaz: uç nokta ve ölçüm
  betiği aynı kodu kullanır. OpenAlex'e api_key/mailto ve Crossref'e
  iletişim adresi YALNIZCA ortamda tanımlıysa eklenir
  (lib/pdf-dogrulama/saglayici.ts; OPENALEX_API_KEY, ARVOLAB_API_ILETISIM).
  Hata (HTTP ya da ağ) fırlatılır: "sonuç yok" ile karışmasın.
*/
export const SAYFA_UST_SURE_MS = 9_000;

export type SayfaOlcumu = { istek: number; bayt: number; ms: number[]; hata: number };

export function sayfaGetirici(filtre: AramaFiltresi, temelAjan: string, olcum?: SayfaOlcumu) {
  return async (saglayici: AramaSaglayici, sayfa: number, sinyal: AbortSignal): Promise<AramaKaydi[]> => {
    const adres = saglayici === "openalex" ? openAlexAdresiniTanimla(openAlexSayfaAdresi(filtre, sayfa)) : crossrefSayfaAdresi(filtre, sayfa);
    const bas = Date.now();
    if (olcum) olcum.istek++;
    try {
      const yanit = await fetch(adres, {
        headers: { Accept: "application/json", "User-Agent": crossrefKullaniciAjani(temelAjan) },
        signal: AbortSignal.any([AbortSignal.timeout(SAYFA_UST_SURE_MS), sinyal]),
        cache: "no-store",
      });
      if (!yanit.ok) throw new Error(`HTTP ${yanit.status}`);
      const metin = await yanit.text();
      if (olcum) olcum.bayt += metin.length;
      const govde: unknown = JSON.parse(metin);
      return saglayici === "openalex" ? openAlexKayitlari(govde) : crossrefKayitlari(govde);
    } catch (h) {
      if (olcum) olcum.hata++;
      throw h;
    } finally {
      if (olcum) olcum.ms.push(Date.now() - bas);
    }
  };
}

/** Aynı DOI'lerin Crossref lisansları, tek toplu istekte (havuz.ts → lisansSorusuGerekenler). */
export function lisansGetirici(temelAjan: string, olcum?: SayfaOlcumu) {
  return async (dois: string[], sinyal: AbortSignal): Promise<Map<string, CrossrefLisansKaydi[]>> => {
    const bas = Date.now();
    if (olcum) olcum.istek++;
    try {
      const yanit = await fetch(crossrefLisansAdresi(dois), {
        headers: { Accept: "application/json", "User-Agent": crossrefKullaniciAjani(temelAjan) },
        signal: AbortSignal.any([AbortSignal.timeout(SAYFA_UST_SURE_MS), sinyal]),
        cache: "no-store",
      });
      if (!yanit.ok) throw new Error(`HTTP ${yanit.status}`);
      const metin = await yanit.text();
      if (olcum) olcum.bayt += metin.length;
      const ogeler = ((JSON.parse(metin) as { message?: { items?: unknown[] } }).message?.items ?? []) as { DOI?: unknown }[];
      const harita = new Map<string, CrossrefLisansKaydi[]>();
      for (const o of ogeler) {
        const doi = typeof o.DOI === "string" ? o.DOI.toLowerCase() : null;
        // Yalnızca SORULAN DOI'ler: yanıttaki başka bir kayıt hiçbir künyeye uygulanmaz.
        if (doi && dois.includes(doi)) harita.set(doi, crossrefLisanslari(o));
      }
      return harita;
    } catch (h) {
      if (olcum) olcum.hata++;
      throw h;
    } finally {
      if (olcum) olcum.ms.push(Date.now() - bas);
    }
  };
}

/*
  KURUMSAL ARŞİV OAI-PMH İSTEĞİ (Faz 1D §6). Adresler dizin kaydından
  türetilir (kullanıcıdan değil) ama yine de PDF indirmeleriyle AYNI
  güvenli indirme katmanından geçer (iç ağ, yönlendirme, boyut sınırı:
  lib/guvenli-indir.ts). Bir kayıt için en çok iki adres (DSpace 6 ve 7
  yolu); ilk çözülebilen yanıt kullanılır. Ulaşılamazsa null: aday
  değişmez (kanıtsız kalır, havuzda düşer).
*/
export const ARSIV_UST_SURE_MS = 6_000;
const ARSIV_EN_FAZLA_BAYT = 512 * 1024;

export function arsivLisansGetirici(olcum?: SayfaOlcumu) {
  return async (sorgu: ArsivSorgusu, sinyal: AbortSignal): Promise<ArsivLisansKaniti | null> => {
    for (const adres of sorgu.adresler) {
      if (sinyal.aborted) return null;
      const bas = Date.now();
      if (olcum) olcum.istek++;
      try {
        const r = await guvenliIndir(adres, ARSIV_EN_FAZLA_BAYT, { sinyal, sureMs: ARSIV_UST_SURE_MS });
        if (olcum) olcum.bayt += r.bayt.length;
        const k = arsivKaydiCoz(new TextDecoder().decode(r.bayt), sorgu);
        if (k) return k;
      } catch {
        if (olcum) olcum.hata++;
      } finally {
        if (olcum) olcum.ms.push(Date.now() - bas);
      }
    }
    return null;
  };
}
