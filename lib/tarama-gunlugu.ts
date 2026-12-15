import type { SupabaseClient } from "@supabase/supabase-js";

/*
  TARAMA GÜNLÜĞÜ YAZIMI (migration 20261026065320; Faz 1C'de
  app/actions/literatur-arama.ts'ten ayrıldı, iki arama yolu ortak
  kullanıyor). Hangi dizinde, hangi sorguyla, hangi filtrelerle arandığı
  ve kaç sonuç gösterildiği kaydedilir; cevap vermeyen dizin "tarandı"
  sayılmaz (yanit_veren ayrı sütun). Günlük akışı DÜŞÜRMEZ: yazılamazsa
  yalnızca log'a gider. Kullanıcının kendi istemcisiyle (RLS).
*/
export const SORGULANAN_DIZINLER = ["openalex", "crossref"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function taramayiGunlugeYaz(
  supabase: SupabaseClient,
  kullaniciId: string,
  kayit: { sorgu: string; filtreler: Record<string, unknown>; projectId?: string | null; ulasilamayan: string[]; gosterilen: number },
): Promise<void> {
  const projectId = kayit.projectId && UUID.test(kayit.projectId) ? kayit.projectId : null;
  const { error } = await supabase.from("literatur_tarama_gunlugu").insert({
    kullanici: kullaniciId,
    project_id: projectId,
    sorgu: kayit.sorgu,
    filtreler: kayit.filtreler,
    sorgulanan: SORGULANAN_DIZINLER,
    yanit_veren: SORGULANAN_DIZINLER.filter((d) => !kayit.ulasilamayan.includes(d)),
    ulasilamayan: kayit.ulasilamayan,
    gosterilen_sonuc: kayit.gosterilen,
  });
  if (error) console.error("[literatur-arama] tarama günlüğü yazılamadı:", error.message);
}
