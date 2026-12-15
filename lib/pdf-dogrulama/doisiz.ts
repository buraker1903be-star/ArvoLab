import { soyadi, type BeklenenYayin } from "./adaylar";
import { duzMetin } from "./kimlik";

/*
  DOI'SİZ YAYIN: OPENALEX KİMLİĞİYLE GÜVENLİ TAŞIMA (Verified Sources,
  Faz 1B.1 §8, 15.12.2026). Saf; testi tests/unit/pdf-dogrulama-doisiz.test.ts.

  NEDEN: Motor DOI'siz yayını OpenAlex kimliğiyle doğrulayabiliyordu
  (Faz 1B, B11 motor testi), ama sunucu eylemi (kaynakPdfleriniBul)
  yalnızca DOI alıyordu: pdfBaslangicKarari DOI yoksa "bulunamadi" dönüyor,
  OpenAlex'e yalnızca /works/doi:… ile gidiliyordu. DOI'siz künye hiç
  aranmıyordu.

  GÜVENLİK: OpenAlex kimliği istemciden gelir ve GÜVENİLMEZ. Kötü niyetli
  bir istemci künye X için Y yayınının kimliğini gönderip Y'nin PDF'ini
  X'in satırına "doğrulanmış" olarak yazdırabilirdi (motor PDF'in OpenAlex
  kaydına uyduğunu doğrular, künyeye değil). Bu yüzden:
    1. kimlik biçimi sıkı (W + rakam), başka hiçbir şey adres olarak
       kullanılmaz;
    2. sunucu kaydı OpenAlex'ten KENDİSİ çeker;
    3. kaydın künyeye ait olduğu, künye METNİNDEN bağımsız olarak sınanır:
       tam başlık (≥ 20 karakter) künyede geçmeli, ilk yazarın soyadı
       künyede geçmeli, yıl biliniyorsa künyede geçmeli. Biri tutmazsa
       arama yapılmaz.
  Künye satırının anahtarı künye metninden türediği için (kunye_anahtari)
  başka bir künyenin satırına yazmak da mümkün değildir.
*/

/** "https://openalex.org/W123", "W123" → "W123"; başka her şey null. */
export function openAlexKimligi(ham: unknown): string | null {
  if (typeof ham !== "string") return null;
  const t = ham.trim().replace(/^https?:\/\/(?:api\.)?openalex\.org\/(?:works\/)?/i, "");
  return /^W\d{1,12}$/.test(t) ? t : null;
}

export type KunyeUyumu = { uygun: true } | { uygun: false; neden: "baslik" | "yazar" | "yil" | "baslik_kisa" };

export function kunyeEserUyumu(kunye: string, beklenen: BeklenenYayin): KunyeUyumu {
  const k = duzMetin(kunye);
  const kBitisik = k.replace(/ /g, "");
  const baslik = duzMetin(beklenen.baslik).replace(/ /g, "");
  if (baslik.length < 20) return { uygun: false, neden: "baslik_kisa" };
  if (!kBitisik.includes(baslik)) return { uygun: false, neden: "baslik" };
  const ilk = beklenen.yazarSoyadlari[0];
  const ilkSoyad = ilk ? duzMetin(soyadi(ilk)) : "";
  if (!ilkSoyad || !new Set(k.split(" ")).has(ilkSoyad.split(" ").at(-1)!)) return { uygun: false, neden: "yazar" };
  if (beklenen.yil !== null && !new Set(k.split(" ")).has(String(beklenen.yil))) return { uygun: false, neden: "yil" };
  return { uygun: true };
}
