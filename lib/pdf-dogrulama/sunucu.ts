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

/*
  HÜKMÜ YAZ (Faz 1B.1, B32/B38). Hüküm sütunlarını yalnızca service_role
  yazabilir (migration 20261215091025). Bu çağrıdan ÖNCE kullanıcının
  kendi oturumuyla satır yazılmış olmalı: kullanıcının çalışmaya yazma
  yetkisi RLS'te orada ayrıca doğrulanır, service_role yetki kararı
  VERMEZ. Yazma koşullu: aynı satır (id + çalışma + künye anahtarı) ve
  bu çağrının yazdığı durum/dosya yolu hâlâ yerindeyse. Arada başka bir
  yazma olduysa hüküm o satıra konmaz.

  Yönetim istemcisi yoksa (önizleme, anahtarsız ortam) hüküm YAZILMAZ:
  satır hükümsüz kalır, yani "doğrulandı" sayılmaz (güvenli yön).
*/
export async function hukmuYaz(
  satir: { id: string; project_id: string; kunye_anahtari: string; durum: string; depo_yolu: string | null },
  hukum: Record<string, unknown>,
): Promise<"yazildi" | "atlandi" | "hata"> {
  const admin = adminIstemcisiVarsa();
  if (!admin) return "atlandi";
  let sorgu = admin
    .from("kaynak_pdfleri")
    .update(hukum)
    .eq("id", satir.id)
    .eq("project_id", satir.project_id)
    .eq("kunye_anahtari", satir.kunye_anahtari)
    .eq("durum", satir.durum);
  sorgu = satir.depo_yolu ? sorgu.eq("depo_yolu", satir.depo_yolu) : sorgu.is("depo_yolu", null);
  const { error } = await sorgu;
  if (error) {
    console.error("[kaynak-pdf] doğrulama hükmü yazılamadı:", error.message);
    return "hata";
  }
  return "yazildi";
}
