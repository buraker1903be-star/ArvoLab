// Önizleme: @/lib/supabase/server yerine (sahte-istemci.ts).
import { readFile } from "node:fs/promises";
import path from "node:path";
import { sahteIstemci } from "./sahte-istemci";

/*
  YEREL PDF DEPOSU (Verified Sources Faz 1B.1, B29/B30, 15.12.2026). Sahte
  depolama her indirmeyi "önizleme" hatasıyla düşürüyordu: görüntüleyici
  ve teslim paketi (ZIP) önizlemede hiç sınanamıyordu. ARVOLAB_ONIZLEME_PDF_DIZINI
  verilirse depodaki yolun DOSYA ADI o dizinde aranır (alt dizin, "..", mutlak
  yol kabul edilmez). Verilmezse davranış eskisi gibi. Yalnızca önizleme
  takma adıyla yüklenir; üretim derlemesine giremez (next.config.ts).
*/
const PDF_DIZINI = process.env.ARVOLAB_ONIZLEME_PDF_DIZINI;

async function yerelDosya(yol: string): Promise<Uint8Array | null> {
  if (!PDF_DIZINI) return null;
  const ad = path.basename(yol);
  if (!/^[\w.-]+\.pdf$/i.test(ad)) return null;
  return readFile(path.join(PDF_DIZINI, ad)).then((b) => new Uint8Array(b), () => null);
}

function yerelDepolu() {
  const istemci = sahteIstemci() as ReturnType<typeof sahteIstemci>;
  if (!PDF_DIZINI) return istemci;
  const kova = istemci.storage.from();
  return {
    ...istemci,
    storage: {
      from: () => ({
        ...kova,
        download: async (yol: string) => {
          const b = await yerelDosya(yol);
          return b ? { data: new Blob([b as BlobPart], { type: "application/pdf" }), error: null } : { data: null, error: { message: "önizleme: dosya yok" } };
        },
        // Teslim paketi imzalı bağlantıyı tarayıcıda fetch eder: data: adresi aynı baytları taşır.
        createSignedUrls: async (yollar: string[]) => ({
          data: await Promise.all(yollar.map(async (y) => {
            const b = await yerelDosya(y);
            return { path: y, signedUrl: b ? `data:application/pdf;base64,${Buffer.from(b).toString("base64")}` : "", error: b ? null : "yok" };
          })),
          error: null,
        }),
      }),
    },
  };
}

export async function createClient() {
  return yerelDepolu() as never;
}
/*
  createDogrulamaClient (16.11.2026, şifre değişikliğinde mevcut şifreyi doğrulayan
  çerezsiz istemci) gerçek modüle sonradan eklendi; önizleme karşılığı
  yoktu ve bu dosyayı içe aktaran her sayfa "Export createDogrulamaClient
  doesn't exist" ile 500 veriyordu — tarayıcı kabul betikleri hiç
  açılamıyordu (17.11.2026'da fark edildi). Önizlemede ağ yok: aynı sahte
  istemci yeter.
*/
export function createDogrulamaClient() {
  return sahteIstemci() as never;
}
