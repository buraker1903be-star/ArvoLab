import { createHash } from "node:crypto";
import type { AyristirmaSonucu } from "./ayristirici";
import type { Kanit, SonucSinifi } from "./sonuc";

/*
  PDF DOSYA BÜTÜNLÜĞÜ (Verified Sources, Faz 1B, 15.12.2026). Saf karar;
  ayrıştırma lib/pdf-dogrulama/ayristirici.ts'te. Testi
  tests/unit/pdf-dogrulama-butunluk.test.ts.

  Content-Type'a GÜVENİLMEZ: geçerli bir PDF "application/octet-stream" ya
  da "text/html" ile sunulabiliyor (arşiv sunucuları), bir HTML giriş
  sayfası da "application/pdf" ile. Karar baytlardan verilir: %PDF imzası,
  ardından gerçek ayrıştırma. Content-Type yalnızca kanıt notudur.

  TAM METİN Mİ: yalnızca özet, kapak ya da poster içeren belgeler (B12)
  "tam_metin_degil". Kural bilerek muhafazakâr ve açıklanabilir:
    - 2 sayfa ve altı → tam metin değil;
    - 3–4 sayfa → ancak örneklenen sayfalarda bir kaynakça başlığı varsa;
    - ilk sayfada "extended abstract", "abstract only", "poster" gibi
      işaretler ve 4 sayfa ve altı → tam metin değil.
  Kısa ama gerçek makaleler (2 sayfalık mektup, editöre yazı) bu yüzden
  reddedilebilir; yanlış kabulden iyidir (Faz 1B ilkesi).
*/

export const PDF_EN_FAZLA_BAYT = 20 * 1024 * 1024;

export function sha256(bayt: Uint8Array): string {
  return createHash("sha256").update(bayt).digest("hex");
}

/** İlk 1 KB içinde "%PDF-" imzası (lib/kaynak-pdf.ts → pdfMi ile aynı kural). */
export function pdfImzasi(bayt: Uint8Array): boolean {
  const sinir = Math.min(bayt.length, 1024);
  for (let i = 0; i + 4 < sinir; i++) {
    if (bayt[i] === 0x25 && bayt[i + 1] === 0x50 && bayt[i + 2] === 0x44 && bayt[i + 3] === 0x46 && bayt[i + 4] === 0x2d) return true;
  }
  return false;
}

/** PDF olmayan yanıtın ne olduğu (rapor için): HTML giriş/engel sayfası mı? */
export function htmlMi(bayt: Uint8Array): boolean {
  const bas = new TextDecoder("latin1").decode(bayt.subarray(0, 2048)).toLowerCase();
  return /<!doctype html|<html|<head|<body|<meta|<title/.test(bas);
}

const KAYNAKCA = /\b(references|bibliography|kaynak[cç]a|kaynaklar|works cited|literature cited|referanslar)\b/i;
const OZET_ISARETI = /\b(extended abstract|abstract only|conference abstract|poster abstract|meeting abstract|bildiri özeti|genişletilmiş özet)\b/i;

export type BayttanKarar = { gecti: true; sha256: string } | { gecti: false; sinif: SonucSinifi; neden: string; kanitlar: Kanit[] };

/** Ayrıştırmadan ÖNCEki denetimler: boyut ve imza. Ayrıştırıcıya PDF olmayan bayt gitmez. */
export function baytDenetimi(bayt: Uint8Array, icerikTuru: string | null): BayttanKarar {
  const tur: Kanit = { ad: "content_type", sonuc: "bilgi", ayrinti: icerikTuru ?? "yok" };
  if (bayt.length > PDF_EN_FAZLA_BAYT) return { gecti: false, sinif: "pdf_gecersiz", neden: "boyut", kanitlar: [tur, { ad: "boyut", sonuc: "kaldi", ayrinti: String(bayt.length) }] };
  if (bayt.length === 0) return { gecti: false, sinif: "pdf_gecersiz", neden: "bos", kanitlar: [tur] };
  if (!pdfImzasi(bayt)) {
    return { gecti: false, sinif: "pdf_gecersiz", neden: htmlMi(bayt) ? "html" : "pdf_degil", kanitlar: [tur, { ad: "pdf_imzasi", sonuc: "kaldi" }] };
  }
  return { gecti: true, sha256: sha256(bayt) };
}

export type AyristirmaKarari = { gecti: true; kanitlar: Kanit[] } | { gecti: false; sinif: SonucSinifi; neden: string; kanitlar: Kanit[] };

/** Ayrıştırma sonucundan bütünlük ve tam metin kararı. */
export function ayristirmaKarari(a: AyristirmaSonucu): AyristirmaKarari {
  if (a.tur === "sifreli") return { gecti: false, sinif: "pdf_gecersiz", neden: "sifreli", kanitlar: [{ ad: "parola", sonuc: "kaldi" }] };
  if (a.tur === "bozuk") return { gecti: false, sinif: "pdf_gecersiz", neden: "bozuk", kanitlar: [{ ad: "ayristirma", sonuc: "kaldi", ayrinti: a.ayrinti }] };
  if (a.tur === "sinir") return { gecti: false, sinif: "islem_siniri", neden: `ayristirma_${a.neden}`, kanitlar: [{ ad: "ayristirma_siniri", sonuc: "kaldi", ayrinti: a.neden }] };
  const kanitlar: Kanit[] = [
    { ad: "ayristirma", sonuc: "gecti", ayrinti: `${a.sayfaSayisi} sayfa` },
  ];
  const ornek = [...a.ilkSayfalar, ...a.sonSayfalar].map((s) => s.text).join("\n");
  const kaynakcaVar = KAYNAKCA.test(ornek);
  const ozetIsareti = OZET_ISARETI.test(a.ilkSayfalar.find((s) => s.num === 1)?.text ?? "");
  kanitlar.push({ ad: "kaynakca_basligi", sonuc: kaynakcaVar ? "gecti" : "yok" });
  if (a.sayfaSayisi <= 2) return { gecti: false, sinif: "tam_metin_degil", neden: "sayfa_az", kanitlar };
  if (ozetIsareti && a.sayfaSayisi <= 4) return { gecti: false, sinif: "tam_metin_degil", neden: "ozet_isareti", kanitlar };
  if (a.sayfaSayisi <= 4 && !kaynakcaVar) return { gecti: false, sinif: "tam_metin_degil", neden: "kisa_ve_kaynakcasiz", kanitlar };
  kanitlar.push({ ad: "tam_metin", sonuc: "gecti" });
  return { gecti: true, kanitlar };
}
