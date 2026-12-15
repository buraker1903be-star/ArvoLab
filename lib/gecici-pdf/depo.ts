import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { adminIstemcisiVarsa } from "@/lib/supabase/admin";
import type { DogrulanmisDosya } from "@/lib/pdf-dogrulama/motor";
import {
  GECICI_KOVA,
  GECICI_SECIM,
  YENIDEN_KULLANIM_PAYI_MS,
  geciciYol,
  sahipsizNesneler,
  temizlenecekSatirlar,
  type GeciciKunye,
  type GeciciSatir,
  type TemizlikSatiri,
} from "./donusum";

/*
  KULLANICIYA ÖZEL GEÇİCİ PDF DEPOSU (Verified Sources, Faz 1C). Bilerek
  "use server" DEĞİL (AGENTS.md): dışarıdan çağrılabilen bir uç nokta
  olmamalı. Yazma YALNIZCA yönetim istemcisiyle (service_role):
  authenticated'ın gecici_pdfler'e ve gecici-pdf kovasına yazma yetkisi
  yok (migration 20261215102844). Okuma kullanıcının KENDİ istemcisiyle
  (RLS: yalnızca sahibi, hazır, süresi dolmamış) — yetki kararı orada.

  YAZMA SIRASI (C18, sahipsiz dosya yok):
    1. satır (hazir = false) — yol satır kimliğinden türer
    2. nesne (upsert yok: aynı yola ikinci yazma hata verir)
    3. satır hazir = true + hüküm alanları (koşul: hâlâ hazir = false)
  Herhangi bir adım düşerse kendi nesnemiz ve satırımız silinir; o da
  düşerse yarım satır temizlik işinde (cron) bir saat sonra gider.

  Önizlemede (ARVOLAB_ONIZLEME=1) bu modül scripts/onizleme/gecici-depo.ts
  ile değiştirilir (next.config.ts); üretim derlemesine giremez.
*/

export type GeciciKayitGirdisi = {
  kullanici: string;
  yayinKimligi: string;
  doi: string | null;
  openAlexId: string | null;
  dosya: DogrulanmisDosya;
  kunye: GeciciKunye;
  kanit: Record<string, unknown>;
  motorSurumu: string;
};

export type GeciciDepo = {
  mevcut(kullanici: string, yayinKimligi: string): Promise<GeciciSatir | null>;
  kaydet(g: GeciciKayitGirdisi): Promise<GeciciSatir | null>;
  /** Kullanıcının KENDİ istemcisiyle (RLS) satır; yoksa null, okunamazsa "hata". */
  sahibininSatiri(istemci: SupabaseClient, kullaniciId: string, id: string): Promise<GeciciSatir | null | "hata">;
  indir(yol: string): Promise<Uint8Array | null>;
  temizle(simdi: Date): Promise<{ satir: number; nesne: number; hata: number }>;
};

const OA_KISA = (id: string | null) => (id ? id.replace(/^https?:\/\/openalex\.org\//i, "") : null);

export function geciciDepo(): GeciciDepo | null {
  const admin = adminIstemcisiVarsa();
  return admin ? supabaseGeciciDepo(admin) : null;
}

export function supabaseGeciciDepo(admin: SupabaseClient): GeciciDepo {
  const kova = () => admin.storage.from(GECICI_KOVA);

  return {
    async mevcut(kullanici, yayinKimligi) {
      const { data, error } = await admin
        .from("gecici_pdfler")
        .select(GECICI_SECIM)
        .eq("kullanici", kullanici)
        .eq("yayin_kimligi", yayinKimligi)
        .eq("hazir", true)
        .gt("son_kullanma", new Date(Date.now() + YENIDEN_KULLANIM_PAYI_MS).toISOString())
        .order("son_kullanma", { ascending: false })
        .limit(1);
      if (error) {
        console.error("[gecici-pdf] mevcut okunamadı:", error.message);
        return null;
      }
      return ((data ?? [])[0] as GeciciSatir | undefined) ?? null;
    },

    async kaydet(g) {
      const id = randomUUID();
      const yol = geciciYol(g.kullanici, id);
      const openalex = OA_KISA(g.openAlexId);
      const { error: ayirmaHatasi } = await admin.from("gecici_pdfler").insert({
        id,
        kullanici: g.kullanici,
        yayin_kimligi: g.yayinKimligi,
        doi: g.yayinKimligi.startsWith("doi:") ? g.yayinKimligi.slice(4) : null,
        openalex_id: openalex && /^W\d{1,12}$/.test(openalex) ? openalex : null,
        depo_yolu: yol,
      });
      if (ayirmaHatasi) {
        console.error("[gecici-pdf] satır ayrılamadı:", ayirmaHatasi.message);
        return null;
      }
      const geriAl = async (neden: string) => {
        console.error(`[gecici-pdf] ${neden}; kendi nesnemiz ve satırımız siliniyor`);
        const { error: nesneHatasi } = await kova().remove([yol]);
        // Nesne silinemediyse satır KALIR: temizlik işi önce nesneyi, sonra satırı siler (sahipsiz nesne bırakılmaz).
        if (nesneHatasi) return;
        await admin.from("gecici_pdfler").delete().eq("id", id).eq("hazir", false);
      };
      const { error: yuklemeHatasi } = await kova().upload(yol, g.dosya.bayt, { contentType: "application/pdf", upsert: false });
      if (yuklemeHatasi) {
        await geriAl(`depoya yazılamadı (${yuklemeHatasi.message})`);
        return null;
      }
      const hak = g.dosya.hak;
      const { data, error } = await admin
        .from("gecici_pdfler")
        .update({
          pdf_sha256: g.dosya.sha256,
          boyut: g.dosya.bayt.byteLength,
          sayfa_sayisi: g.dosya.sayfaSayisi,
          dogrulama_kanit: g.kanit,
          lisans: hak.bildirim,
          lisans_sinifi: hak.sinif,
          yayin_surumu: g.dosya.aday.surum,
          motor_surumu: g.motorSurumu,
          kunye: g.kunye,
          hazir: true,
        })
        .eq("id", id)
        .eq("hazir", false)
        .select(GECICI_SECIM);
      // Sıfır satır başarı DEĞİL (§9): arada temizlik silmiş ya da kısıt reddetmiş olabilir.
      if (error || !data || data.length !== 1) {
        await geriAl(`hazır işaretlenemedi (${error?.message ?? `${data?.length ?? 0} satır`})`);
        return null;
      }
      return data[0] as GeciciSatir;
    },

    async sahibininSatiri(istemci, kullaniciId, id) {
      const { data, error } = await istemci.from("gecici_pdfler").select(GECICI_SECIM).eq("id", id).eq("kullanici", kullaniciId).maybeSingle();
      if (error) {
        console.error("[gecici-pdf] satır okunamadı:", error.code);
        return "hata";
      }
      return (data as GeciciSatir | null) ?? null;
    },

    async indir(yol) {
      const { data, error } = await kova().download(yol);
      if (error || !data) return null;
      return new Uint8Array(await data.arrayBuffer());
    },

    async temizle(simdi) {
      let satir = 0;
      let nesne = 0;
      let hata = 0;
      /* 1. Süresi dolan ve yarım kalan satırlar: ÖNCE nesne, sonra satır. */
      const { data: adaylar, error } = await admin
        .from("gecici_pdfler")
        .select("id, depo_yolu, hazir, olusturuldu, son_kullanma")
        .or(`son_kullanma.lte.${simdi.toISOString()},and(hazir.eq.false,olusturuldu.lt.${new Date(simdi.getTime() - 60 * 60_000).toISOString()})`)
        .limit(500);
      if (error) {
        console.error("[gecici-pdf-temizle] okunamadı:", error.message);
        return { satir, nesne, hata: hata + 1 };
      }
      const silinecek = temizlenecekSatirlar((adaylar ?? []) as TemizlikSatiri[], simdi);
      for (let i = 0; i < silinecek.length; i += 100) {
        const parca = silinecek.slice(i, i + 100);
        const { error: nesneHatasi } = await kova().remove(parca.map((s) => s.depo_yolu));
        if (nesneHatasi) {
          // Nesne silinemedi: satırlar KALIR, bir sonraki çalışmada yeniden denenir.
          console.error("[gecici-pdf-temizle] nesneler silinemedi:", nesneHatasi.message);
          hata++;
          continue;
        }
        nesne += parca.length;
        const { data: silinen, error: satirHatasi } = await admin.from("gecici_pdfler").delete().in("id", parca.map((s) => s.id)).select("id");
        if (satirHatasi) hata++;
        else satir += silinen?.length ?? 0;
      }

      /* 2. Satırı olmayan eski nesneler (hesap silinince kademeli silinen satırların dosyaları). */
      const { data: klasorler, error: listeHatasi } = await kova().list("", { limit: 100 });
      if (listeHatasi) return { satir, nesne, hata: hata + 1 };
      for (const k of klasorler ?? []) {
        if (k.id) continue; // klasör değil, dosya (kökte dosya beklenmez)
        const { data: dosyalar } = await kova().list(k.name, { limit: 1000 });
        const nesneler = (dosyalar ?? []).filter((d) => d.id).map((d) => ({ ad: `${k.name}/${d.name}`, olusturuldu: d.created_at ?? null }));
        if (!nesneler.length) continue;
        const { data: satirlar, error: okumaHatasi } = await admin.from("gecici_pdfler").select("depo_yolu").in("depo_yolu", nesneler.map((n) => n.ad));
        if (okumaHatasi) {
          hata++;
          continue;
        }
        const sahipsiz = sahipsizNesneler(nesneler, new Set((satirlar ?? []).map((s) => String(s.depo_yolu))), simdi);
        if (!sahipsiz.length) continue;
        const { error: silmeHatasi } = await kova().remove(sahipsiz);
        if (silmeHatasi) hata++;
        else nesne += sahipsiz.length;
      }
      return { satir, nesne, hata };
    },
  };
}
