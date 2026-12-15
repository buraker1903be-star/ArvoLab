import type { IndirmeSorunu, PdfDurumu } from "../kaynak-pdf";
import type { DogrulamaSonucu } from "./motor";

/*
  MOTOR SONUCU → MEVCUT KAYIT DURUMU (Verified Sources, Faz 1B, 15.12.2026).
  Saf; testi tests/unit/pdf-dogrulama-esleme.test.ts.

  kaynak_pdfleri.durum'un değerleri migration'la sabit (indirildi,
  yuklendi, bulunamadi, erisilemedi, kayit_yok); bu fazda migration yok.
  Motorun ayrıntılı sınıfları bu beşe şöyle iner:

    dosya ya da kimlikDogrulanan var → "indirildi" (baslik_eslesti = true:
        artık GÜÇLÜ kimlik denetiminden geçmiş demek; aşağıdaki not)
    islem_siniri (süre/kullanıcı bütçesi) → SATIR YAZILMAZ ("yaz: false"):
        bakılmamış bir künyeye hüküm yazılmaz, öğrenci yeniden basınca
        sorulur (eski "bütçe dolunca bakılmaz" davranışının devamı)
    gecici_hata, erisim_engeli → "erisilemedi" (kalıcı yokluk DEĞİL, B16)
    pdf_gecersiz (HTML/giriş sayfası) → "erisilemedi" + pdf_degil (eskisi gibi)
    kimlik_eslesmedi, kimlik_dogrulanamadi, tam_metin_degil, bozuk/şifreli PDF
        → "bulunamadi" + kimlik: doğrulanmış bir PDF yok; aday adresi
        "Kaynağa git" için saklanır
    aday_yok → "bulunamadi"

  NOT (manuel ↔ otomatik karışmaması): elle yüklenen PDF "yuklendi"
  durumunu alır ve onun baslik_eslesti'si gevşek bir uyarı denetimidir
  (baslikPdfteGeciyor); otomatik "indirildi" + baslik_eslesti = true ise
  bu motorun kimlik kararıdır. Durum sütunu ikisini ayırıyor. Kalıcı ve
  ayrıntılı bir doğrulama kaydı (sha256, lisans, kanıtlar) için migration
  önerisi Faz 1B raporunda; uygulanmadı.
*/

export type MevcutEsleme =
  | { yaz: false }
  | { yaz: true; durum: PdfDurumu; sorun: IndirmeSorunu | null; kaynakAdres: string | null; baslikEslesti: boolean | null };

export function mevcutDurumaEsle(s: DogrulamaSonucu): MevcutEsleme {
  const dosya = s.dosya ?? s.kimlikDogrulanan;
  if (dosya) return { yaz: true, durum: "indirildi", sorun: null, kaynakAdres: dosya.sonAdres, baslikEslesti: true };
  const sonAdres = s.denemeler.at(-1)?.url ?? null;
  const beklenmeyen: IndirmeSorunu | null = s.beklenmeyen ? "beklenmeyen" : null;
  switch (s.sinif) {
    case "islem_siniri":
      return { yaz: false };
    case "gecici_hata":
    case "erisim_engeli":
      return { yaz: true, durum: "erisilemedi", sorun: beklenmeyen ?? "erisim", kaynakAdres: sonAdres, baslikEslesti: null };
    case "pdf_gecersiz": {
      const sadeceHtml = s.denemeler.every((d) => d.sinif !== "pdf_gecersiz" || d.neden === "html" || d.neden === "pdf_degil" || d.neden === "bos");
      return sadeceHtml
        ? { yaz: true, durum: "erisilemedi", sorun: beklenmeyen ?? "pdf_degil", kaynakAdres: sonAdres, baslikEslesti: null }
        : { yaz: true, durum: "bulunamadi", sorun: beklenmeyen ?? "kimlik", kaynakAdres: sonAdres, baslikEslesti: null };
    }
    case "kimlik_eslesmedi":
    case "kimlik_dogrulanamadi":
    case "tam_metin_degil":
      return { yaz: true, durum: "bulunamadi", sorun: beklenmeyen ?? "kimlik", kaynakAdres: sonAdres, baslikEslesti: false };
    case "kullanim_hakki_dogrulanamadi":
    case "dogrulandi":
      // Dosyasız olamaz (yukarıda döndü); savunma amaçlı geçici sayılır.
      return { yaz: true, durum: "erisilemedi", sorun: "beklenmeyen", kaynakAdres: sonAdres, baslikEslesti: null };
    case "aday_yok":
    default:
      return { yaz: true, durum: "bulunamadi", sorun: null, kaynakAdres: null, baslikEslesti: null };
  }
}
