import { adminIstemcisiVarsa } from "@/lib/supabase/admin";
import { kullaniciBirimi, pdfDogrulamaHakki, supabaseSayaci } from "./paylasimli-sayac";
import { AlanSinirlayici } from "./sinir";
import type { BirimKarari } from "./motor";

/*
  SUNUCU ORTAMI (Verified Sources, Faz 1B, 15.12.2026). Bilerek "use
  server" DEĞİL (AGENTS.md). Süreç başına TEK alan adı sınırlayıcısı:
  aynı Vercel örneğinde aynı anda çalışan bütün server action'lar alan adı
  başına 1, toplam 4 indirme sınırını paylaşır. Örnekler arası pay
  paylaşımlı sayaçta (lib/pdf-dogrulama/paylasimli-sayac.ts).
*/

let sinirlayici: AlanSinirlayici | null = null;

export function pdfDogrulamaOrtami(kullaniciId: string): { sinirlayici: AlanSinirlayici; birimAl: () => Promise<BirimKarari> } {
  const admin = adminIstemcisiVarsa();
  sinirlayici ??= new AlanSinirlayici({ alanBasina: 1, toplam: 4, alanDakikaSiniri: 20, paylasimli: admin ? supabaseSayaci(admin) : null });
  return { sinirlayici, birimAl: kullaniciBirimi(kullaniciId, admin, pdfDogrulamaHakki(process.env.PDF_DOGRULAMA_SAATLIK)) };
}
