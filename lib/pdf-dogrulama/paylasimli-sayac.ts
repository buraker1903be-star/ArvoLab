import type { SupabaseClient } from "@supabase/supabase-js";
import type { PaylasimliSayac } from "./sinir";
import type { BirimKarari } from "./motor";

/*
  PAYLAŞIMLI SAYAÇ (Verified Sources, Faz 1B, 15.12.2026): Vercel
  örnekleri arasında ortak hız sınırı ve bekletme işaretleri.

  YENİ MIGRATION YOK, bilerek: mevcut public.rate_limit_hit (migration
  20260924100002, tablo auth_rate_limits, yalnızca service_role) kullanılır.
  Production'da varlığı 17.11.2026'da doğrulanmış (lib/pdf-islem-siniri.ts);
  rate_limit_take Production'da yok, ona bağlanılmadı.

  BEKLETME İŞARETİ: rate_limit_hit pencere uzunluğunu satırda saklamıyor.
  Süre anahtarın içine yazılır: "pdf-bekle:<anahtar>:<saniye>". İşaret
  rate_limit_hit ile yazılır (satır yoksa ya da penceresi dolmuşsa
  window_start = now()), okunurken aynı önekteki satırlardan
  window_start + saniye'si gelecekte olan aranır. Okuma salt okunurdur
  (sayaç artırmaz). Eski satırlar prune_auth_rate_limits ile temizlenir.
*/

const ANAHTAR_SINIRI = 300;

/** LIKE desenindeki % ve _ kaçırılır (alan adlarında _ nadiren de olsa geçebilir). */
const likeKacis = (s: string) => s.replace(/[\\%_]/g, (k) => `\\${k}`);

export function supabaseSayaci(admin: SupabaseClient): PaylasimliSayac {
  return {
    async vur(anahtar, sinir, pencereSn) {
      try {
        const { data, error } = await admin.rpc("rate_limit_hit", { p_key: anahtar.slice(0, ANAHTAR_SINIRI), p_limit: sinir, p_window: `${pencereSn} seconds` });
        if (error) return null;
        return data === true ? true : data === false ? false : null;
      } catch {
        return null;
      }
    },
    async bekletmeYaz(anahtar, sureSn) {
      await admin.rpc("rate_limit_hit", { p_key: `pdf-bekle:${anahtar}:${Math.max(1, Math.round(sureSn))}`.slice(0, ANAHTAR_SINIRI), p_limit: 1_000_000, p_window: `${Math.max(1, Math.round(sureSn))} seconds` });
    },
    async bekletmeOku(anahtar) {
      const onek = `pdf-bekle:${anahtar}:`.slice(0, ANAHTAR_SINIRI - 8);
      const { data, error } = await admin.from("auth_rate_limits").select("key, window_start").like("key", `${likeKacis(onek)}%`).limit(20);
      if (error || !Array.isArray(data)) return null;
      let bitis: number | null = null;
      for (const satir of data as { key: string; window_start: string }[]) {
        const sn = Number(satir.key.slice(satir.key.lastIndexOf(":") + 1));
        const bas = Date.parse(satir.window_start);
        if (!Number.isFinite(sn) || !Number.isFinite(bas)) continue;
        const son = bas + sn * 1000;
        if (son > Date.now()) bitis = Math.max(bitis ?? 0, son);
      }
      return bitis;
    },
  };
}

/*
  KULLANICI BAŞINA PDF DOĞRULAMA BÜTÇESİ: bir indirme bir birim. Saatte
  PDF_DOGRULAMA_VARSAYILAN; kabul testinde düşürmek için
  PDF_DOGRULAMA_SAATLIK (1–1000). Uzun bir kaynakçanın (60 künye × en çok
  5 aday) bir saatte bütünüyle taranabilmesi ama bir oturumun sunucuyu
  bir indirme aracına çevirememesi için.

  ARIZADA KAPALI (lib/pdf-islem-siniri.ts ile aynı ilke): sayaç cevap
  vermezse indirme yapılmaz ("ariza"). Sunucu anahtarı hiç yoksa (yerel
  geliştirme ve sahte önizleme: ARVOLAB_ONIZLEME) süreç içi bir sayaca
  düşülür; üretimde anahtar her zaman tanımlı.
*/
export const PDF_DOGRULAMA_VARSAYILAN = 150;

export function pdfDogrulamaHakki(ortam: string | undefined): number {
  const sayi = Number(ortam);
  return Number.isInteger(sayi) && sayi >= 1 && sayi <= 1000 ? sayi : PDF_DOGRULAMA_VARSAYILAN;
}

const yerelSayac = new Map<string, { bas: number; sayi: number }>();

export function kullaniciBirimi(kullaniciId: string, admin: SupabaseClient | null, hak: number): () => Promise<BirimKarari> {
  const anahtar = `pdf-dogrulama:${kullaniciId}`;
  return async () => {
    if (!admin) {
      const simdi = Date.now();
      const s = yerelSayac.get(anahtar);
      if (!s || simdi - s.bas > 3_600_000) {
        yerelSayac.set(anahtar, { bas: simdi, sayi: 1 });
        return "izin";
      }
      s.sayi++;
      return s.sayi <= hak ? "izin" : "doldu";
    }
    try {
      const { data, error } = await admin.rpc("rate_limit_hit", { p_key: anahtar, p_limit: hak, p_window: "1 hour" });
      if (error) return "ariza";
      return data === true ? "izin" : data === false ? "doldu" : "ariza";
    } catch {
      return "ariza";
    }
  };
}
