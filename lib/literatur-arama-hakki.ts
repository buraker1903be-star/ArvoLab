import type { SupabaseClient } from "@supabase/supabase-js";

/*
  LİTERATÜR ARAMASININ SAATLİK HAKKI (tek yer; Faz 1C'de ayrıldı). Eski
  liste araması (app/actions/literatur-arama.ts) ile doğrulanmış PDF'li
  arama (app/api/dogrulanmis-arama) AYNI sayaçtan düşer: yeni uç nokta
  kullanıcıya ikinci bir hak kazandırmaz (C28).

  Sebebi kota değil nezaket: OpenAlex ve Crossref ücretsiz ve açık;
  sunucumuz üzerinden sınırsız sorgu, onların kapısında bizim adımıza
  gürültü demek. Sayaç okunamazsa akış durmaz (lib/ai/erisim.ts ile aynı
  ilke: kapı sert kapanmamalı). PDF indirmelerinin ayrı ve SERT kapanan
  kullanıcı bütçesi lib/pdf-dogrulama/paylasimli-sayac.ts'te.
*/
export const LITERATUR_SAATLIK_HAK = 60;

export async function literaturAramaHakki(admin: SupabaseClient | null, kullaniciId: string): Promise<"izin" | "doldu"> {
  if (!admin) return "izin";
  const { data: izin, error } = await admin.rpc("rate_limit_hit", {
    p_key: `literatur-arama:${kullaniciId}`,
    p_limit: LITERATUR_SAATLIK_HAK,
    p_window: "1 hour",
  });
  if (error) {
    console.error("[literatur-arama] hız sınırı okunamadı:", error.message);
    return "izin";
  }
  return izin === false ? "doldu" : "izin";
}
