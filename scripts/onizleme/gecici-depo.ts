/*
  Önizleme: @/lib/gecici-pdf/depo yerine (next.config.ts, ARVOLAB_ONIZLEME=1).
  Gerçek arama ve doğrulama motoru çalışır (gerçek ağ), yalnızca geçici
  PDF kaydı bellekte tutulur: önizlemede yönetim istemcisi yok, satır ve
  dosya yazılacak bir veritabanı da yok. Sahiplik/süre kuralı gerçek
  modüldeki saf işlevden (sunulabilir) geçer; RLS'in yerine geçmez,
  önizleme yalnızca ekranı görmek içindir. Üretim derlemesine giremez.
*/
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { YENIDEN_KULLANIM_PAYI_MS, geciciYol, type GeciciSatir } from "@/lib/gecici-pdf/donusum";
import type { GeciciDepo, GeciciKayitGirdisi } from "../../lib/gecici-pdf/depo";

export type { GeciciDepo, GeciciKayitGirdisi };

type Kayit = { satir: GeciciSatir; bayt: Uint8Array };
const kuresel = globalThis as unknown as { __onizlemeGeciciPdf?: Map<string, Kayit> };
const kayitlar = (kuresel.__onizlemeGeciciPdf ??= new Map());

const bellekDepo: GeciciDepo = {
  async mevcut(kullanici, yayinKimligi) {
    const sinir = Date.now() + YENIDEN_KULLANIM_PAYI_MS;
    for (const k of kayitlar.values()) {
      if (k.satir.kullanici === kullanici && k.satir.yayin_kimligi === yayinKimligi && Date.parse(k.satir.son_kullanma) > sinir) return k.satir;
    }
    return null;
  },
  async kaydet(g) {
    // Gerçek tablodaki kısıtın karşılığı: sürümü bilinmeyen dosya hazır sayılmaz.
    const surum = g.dosya.aday.surum;
    if (!surum || !g.dosya.hak.bildirim) return null;
    const id = randomUUID();
    const satir: GeciciSatir = {
      id,
      kullanici: g.kullanici,
      yayin_kimligi: g.yayinKimligi,
      doi: g.yayinKimligi.startsWith("doi:") ? g.yayinKimligi.slice(4) : null,
      openalex_id: g.openAlexId ? g.openAlexId.replace(/^https?:\/\/openalex\.org\//i, "") : null,
      depo_yolu: geciciYol(g.kullanici, id),
      pdf_sha256: g.dosya.sha256,
      boyut: g.dosya.bayt.byteLength,
      sayfa_sayisi: g.dosya.sayfaSayisi,
      lisans: g.dosya.hak.bildirim,
      lisans_sinifi: g.dosya.hak.sinif,
      yayin_surumu: surum,
      kunye: g.kunye,
      dogrulama_kanit: g.kanit as GeciciSatir["dogrulama_kanit"],
      hazir: true,
      son_kullanma: new Date(Date.now() + 24 * 60 * 60_000).toISOString(),
    };
    kayitlar.set(id, { satir, bayt: g.dosya.bayt });
    return satir;
  },
  async sahibininSatiri(_istemci: SupabaseClient, kullaniciId, id) {
    const k = kayitlar.get(id);
    return k && k.satir.kullanici === kullaniciId ? k.satir : null;
  },
  async indir(yol) {
    for (const k of kayitlar.values()) if (k.satir.depo_yolu === yol) return k.bayt;
    return null;
  },
  async temizle(simdi) {
    let satir = 0;
    for (const [id, k] of kayitlar) {
      if (Date.parse(k.satir.son_kullanma) <= simdi.getTime()) {
        kayitlar.delete(id);
        satir++;
      }
    }
    return { satir, nesne: satir, hata: 0 };
  },
};

export function geciciDepo(): GeciciDepo | null {
  return bellekDepo;
}

export function supabaseGeciciDepo(): GeciciDepo {
  return bellekDepo;
}
