/*
  DOĞRULANMIŞ ARAMA UÇ NOKTASININ İŞLEYİCİSİ (Verified Sources, Faz 1D,
  15.12.2026). Next'e ve Supabase'e dokunmaz: oturum, abonelik, hak,
  depo ve akış dışarıdan verilir. app/api/dogrulanmis-arama/route.ts bunu
  gerçek bağımlılıklarla çağırır; tests/unit/dogrulanmis-arama-uc-nokta.test.ts
  sahte bağımlılıklarla (C28: 401/403/429/200).

  Eskiden (Faz 1C) bu mantık doğrudan route.ts içindeydi ve kapıların
  sırası ile "yetkisiz istekte dizine/PDF'e hiç gidilmez" kuralı yalnızca
  kod okumasıyla güvenceye alınıyordu (C28 KISMEN). Kapı sırası:
    köken → gövde → sorgu → oturum (401) → abonelik (403) → saatlik hak
    (429) → depo (503) → akış.
  Akış (dolayısıyla dizin isteği ve PDF indirmesi) yalnızca hepsinden
  geçen istekte KURULUR; `akisKur` öncesinde hiçbir ağ işi yoktur.

  KONTROLLÜ DEVAM (Faz 1D §4): gövdede `devam: { sayfa, gosterilen }`.
  Devam da bir aramadır: aynı kapılar, aynı saatlik hak (her basış bir
  hak), aynı süre/eser bütçesi. Daha önce GÖRÜLEN yayınlar (yalnızca bu
  sunucu örneğinin belleğinde, 30 dk) ve istemcinin gösterdiği sonuçlar
  yeniden işlenmez. Başka bir örneğe düşen devam yalnızca gösterilenleri
  bilir; o durumda önceki denemede reddedilen bir yayın yeniden
  denenebilir (bütçe yine sınırlı, rapor bunu yazar).
*/

import type { SureButcesi } from "../pdf-dogrulama/butce";
import { TOPLAM_SAYFA, type AramaOlayi } from "./akis";
import type { AramaFiltresi } from "../literatur-arama";

export const EN_KISA_SORGU = 3;
export const EN_UZUN_SORGU = 300;
const DEVAM_OMRU_MS = 30 * 60_000;
const EN_FAZLA_GOSTERILEN = 100;
const YAYIN_KIMLIGI = /^(doi:10\.\d{4,9}\/\S{1,300}|openalex:W\d{1,12})$/;

/** `baglam`: çağıranın oturum nesnesi (günlük yazımı için akış bitince yeniden kullanılır; istek kapsamı dışına çıkılmaz). */
export type Oturum = { kullanici: string; baglam?: unknown };

export type UcNoktaBagimliliklari = {
  ayniKoken: (istek: Request) => boolean;
  oturum: () => Promise<Oturum | null>;
  abonelikEngelli: () => Promise<boolean>;
  aramaHakki: (kullanici: string) => Promise<"izin" | "doldu">;
  saatlikHak: number;
  depoHazir: () => boolean;
  yeniButce: () => SureButcesi;
  /** Akışı kurar. Dizin istekleri ve PDF indirmeleri YALNIZCA bu çağrıdan sonra başlar. */
  akisKur: (a: { filtre: AramaFiltresi; kullanici: string; butce: SureButcesi; baslangicSayfasi: number; gorulen: Set<string> }) => AsyncGenerator<AramaOlayi>;
  gunlugeYaz: (a: { oturum: Oturum; kullanici: string; sorgu: string; filtre: AramaFiltresi; projectId: string | null; son: Extract<AramaOlayi, { tur: "bitti" }> }) => Promise<void>;
  hataGunlugu?: (mesaj: string) => void;
};

const JSON_BASLIK = { "Cache-Control": "private, no-store", "Content-Type": "application/json; charset=utf-8" };
const ret = (kod: string, durum: number, ek: Record<string, unknown> = {}) => new Response(JSON.stringify({ kod, ...ek }), { status: durum, headers: JSON_BASLIK });

const yil = (v: unknown): number | null => {
  const n = Number(v);
  return v != null && v !== "" && Number.isFinite(n) && n >= 1800 && n <= 2100 ? Math.trunc(n) : null;
};

/** Gövdedeki devam isteği; geçersizse null (devam yok sayılır değil, istek reddedilir). */
export function devamCoz(ham: unknown): { sayfa: number; gosterilen: string[] } | null | "gecersiz" {
  if (ham == null) return null;
  if (typeof ham !== "object") return "gecersiz";
  const { sayfa, gosterilen } = ham as { sayfa?: unknown; gosterilen?: unknown };
  if (!Number.isInteger(sayfa) || (sayfa as number) < 2 || (sayfa as number) > TOPLAM_SAYFA) return "gecersiz";
  if (!Array.isArray(gosterilen) || gosterilen.length > EN_FAZLA_GOSTERILEN) return "gecersiz";
  if (!gosterilen.every((g) => typeof g === "string" && YAYIN_KIMLIGI.test(g))) return "gecersiz";
  return { sayfa: sayfa as number, gosterilen: gosterilen as string[] };
}

type Devam = { anahtar: string; gorulen: Set<string>; zaman: number };

export function ucNoktaKur(b: UcNoktaBagimliliklari) {
  /* Süreç içi; aynı kullanıcının önceki araması yenisi başlayınca kesilir. */
  const aktifAramalar = new Map<string, SureButcesi>();
  const devamlar = new Map<string, Devam>();

  return async function isle(istek: Request): Promise<Response> {
    if (!b.ayniKoken(istek)) return ret("gecersiz", 403);
    let govde: { sorgu?: unknown; yilDan?: unknown; yilaKadar?: unknown; projectId?: unknown; gunlukDisi?: unknown; devam?: unknown };
    try {
      govde = (await istek.json()) as typeof govde;
    } catch {
      return ret("gecersiz", 400);
    }
    const sorgu = String(govde?.sorgu ?? "").trim().slice(0, EN_UZUN_SORGU);
    if (sorgu.length < EN_KISA_SORGU) return ret("gecersiz", 400);
    const devam = devamCoz(govde?.devam);
    if (devam === "gecersiz") return ret("gecersiz", 400);

    const oturum = await b.oturum();
    if (!oturum) return ret("oturum", 401);
    if (await b.abonelikEngelli()) return ret("abonelik", 403);
    if ((await b.aramaHakki(oturum.kullanici)) === "doldu") return ret("kota", 429, { hak: b.saatlikHak });
    if (!b.depoHazir()) {
      // Geçici PDF yazılamazsa doğrulanmış sonuç olamaz; boş liste "sonuç yok" yalanı olurdu.
      b.hataGunlugu?.("[dogrulanmis-arama] geçici PDF deposu yok (yönetim istemcisi kurulamadı)");
      return ret("yapilandirma", 503);
    }

    const filtre: AramaFiltresi = { sorgu, yilDan: yil(govde?.yilDan), yilaKadar: yil(govde?.yilaKadar) };
    const kullanici = oturum.kullanici;
    const anahtar = JSON.stringify([filtre.sorgu.toLocaleLowerCase("tr"), filtre.yilDan, filtre.yilaKadar]);
    const simdi = Date.now();
    for (const [k, v] of devamlar) if (simdi - v.zaman > DEVAM_OMRU_MS) devamlar.delete(k);
    const onceki = devamlar.get(kullanici);
    const gorulen = devam && onceki?.anahtar === anahtar ? onceki.gorulen : new Set<string>();
    for (const g of devam?.gosterilen ?? []) gorulen.add(g);
    devamlar.set(kullanici, { anahtar, gorulen, zaman: simdi });

    const butce = b.yeniButce();
    aktifAramalar.get(kullanici)?.iptalEt("iptal");
    aktifAramalar.set(kullanici, butce);
    istek.signal.addEventListener("abort", () => butce.iptalEt("iptal"), { once: true });

    const akis = b.akisKur({ filtre, kullanici, butce, baslangicSayfasi: devam?.sayfa ?? 1, gorulen });
    const kodlayici = new TextEncoder();
    const govdeAkisi = new ReadableStream<Uint8Array>({
      async start(denetleyici) {
        let son: AramaOlayi | null = null;
        try {
          for await (const olay of akis) {
            son = olay;
            if (olay.tur === "hata" && olay.kod === "depo") b.hataGunlugu?.("[dogrulanmis-arama] doğrulanan PDF'ler geçici depoya yazılamadı");
            denetleyici.enqueue(kodlayici.encode(`${JSON.stringify(olay)}\n`));
          }
        } catch (h) {
          b.hataGunlugu?.(`[dogrulanmis-arama] beklenmeyen hata: ${h instanceof Error ? h.message : String(h)}`);
          denetleyici.enqueue(kodlayici.encode(`${JSON.stringify({ tur: "hata", kod: "saglayici" } satisfies AramaOlayi)}\n`));
        } finally {
          if (aktifAramalar.get(kullanici) === butce) aktifAramalar.delete(kullanici);
          const d = devamlar.get(kullanici);
          if (d?.gorulen === gorulen) d.zaman = Date.now();
          if (govde?.gunlukDisi !== true && son?.tur === "bitti") {
            await b.gunlugeYaz({ oturum, kullanici, sorgu, filtre, projectId: typeof govde?.projectId === "string" ? govde.projectId : null, son }).catch(() => undefined);
          }
          try {
            denetleyici.close();
          } catch {
            /* istemci zaten kopmuş */
          }
        }
      },
      cancel() {
        butce.iptalEt("iptal");
      },
    });

    return new Response(govdeAkisi, {
      status: 200,
      headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
    });
  };
}
