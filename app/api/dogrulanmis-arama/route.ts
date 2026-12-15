import { getAuthContext } from "@/lib/auth-guards";
import { isSubscriptionBlocked } from "@/lib/access";
import { adminIstemcisiVarsa } from "@/lib/supabase/admin";
import { ayniKokenMi } from "@/lib/istek-koken";
import { kayitlariBirlestir } from "@/lib/literatur-arama";
import { literaturAramaHakki, LITERATUR_SAATLIK_HAK } from "@/lib/literatur-arama-hakki";
import { taramayiGunlugeYaz } from "@/lib/tarama-gunlugu";
import { SureButcesi } from "@/lib/pdf-dogrulama/butce";
import { hukumKur } from "@/lib/pdf-dogrulama/hukum";
import { MOTOR_SURUMU, pdfDogrula } from "@/lib/pdf-dogrulama/motor";
import { pdfDogrulamaOrtami } from "@/lib/pdf-dogrulama/sunucu";
import { dogrulanmisAra, type AramaOlayi } from "@/lib/dogrulanmis-arama/akis";
import { EN_FAZLA_SAYFA } from "@/lib/dogrulanmis-arama/havuz";
import { lisansGetirici, sayfaGetirici } from "@/lib/dogrulanmis-arama/saglayici";
import { geciciDepo } from "@/lib/gecici-pdf/depo";
import { sonucaCevir } from "@/lib/gecici-pdf/donusum";

export const runtime = "nodejs";
export const maxDuration = 60;

/*
  DOĞRULANMIŞ PDF'Lİ AKADEMİK ARAMA (Verified Sources, Faz 1C, 15.12.2026).

  Neden sunucu işlemi değil de uç nokta: sonuçlar KADEMELİ gelir (NDJSON
  akışı, satır başına bir olay) ve kullanıcı aramayı iptal edebilir
  (istemcinin AbortController'ı isteği keser, istek sinyali bütçeyi
  iptal eder, süren indirmeler kesilir). Sunucu işlemleri ne akış verir
  ne de istemcide iptal edilebilir; üstelik sırayla kuyruğa girer
  (app/api/kunye-kontrol ile aynı gerekçe).

  İstemciye giden tek yayın verisi `sonuc` olayıdır ve yalnızca TAM
  doğrulanmış, geçici depoya yazılmış, hükmü satırda olan PDF'ten kurulur
  (lib/dogrulanmis-arama/akis.ts). İstemcide süzgeç yok: doğrulanmamış
  aday sunucudan hiç çıkmaz.

  Kapılar: aynı köken (çerezli POST), oturum, abonelik (dış istek +
  depolama), literatür aramasının saatlik hakkı (eski aramayla ORTAK
  sayaç), PDF indirmelerinin kullanıcı bütçesi (paylaşımlı sayaç, sert
  kapanır; motorun birimAl'ı). AI kredisine dokunulmaz.

  EŞZAMANLI ARAMA: aynı kullanıcının bu sunucu örneğindeki önceki araması
  yenisi başlayınca iptal edilir (süreç içi; aynı anda iki sekmeden
  kontrolsüz indirme yükü olmasın). Örnekler arası sınır kullanıcı
  bütçesindedir (dağıtık). Rapor ikisini ayrı yazar.
*/

const ARAMA_SURESI_MS = 50_000;
const KAPANIS_PAYI_MS = 6_000;
const HEDEF = 10;
const ES_ZAMANLI = 3;
/** Bir aramada motora en çok kaç eser gider (indirme yükünün üst sınırı; adayları ön elendiği için çoğu tek indirme). */
const EN_FAZLA_ESER = 30;
const EN_KISA_SORGU = 3;
const EN_UZUN_SORGU = 300;

const aktifAramalar = new Map<string, SureButcesi>();

const JSON_BASLIK = { "Cache-Control": "private, no-store", "Content-Type": "application/json; charset=utf-8" };
const ret = (kod: string, durum: number, ek: Record<string, unknown> = {}) => new Response(JSON.stringify({ kod, ...ek }), { status: durum, headers: JSON_BASLIK });

const yil = (v: unknown): number | null => {
  const n = Number(v);
  return v != null && v !== "" && Number.isFinite(n) && n >= 1800 && n <= 2100 ? Math.trunc(n) : null;
};

export async function POST(istek: Request) {
  if (!ayniKokenMi({ secFetchSite: istek.headers.get("sec-fetch-site"), origin: istek.headers.get("origin"), host: istek.headers.get("host") })) {
    return ret("gecersiz", 403);
  }
  let govde: { sorgu?: unknown; yilDan?: unknown; yilaKadar?: unknown; projectId?: unknown; gunlukDisi?: unknown };
  try {
    govde = (await istek.json()) as typeof govde;
  } catch {
    return ret("gecersiz", 400);
  }
  const sorgu = String(govde?.sorgu ?? "").trim().slice(0, EN_UZUN_SORGU);
  if (sorgu.length < EN_KISA_SORGU) return ret("gecersiz", 400);

  const ctx = await getAuthContext();
  if (!ctx) return ret("oturum", 401);
  if (await isSubscriptionBlocked()) return ret("abonelik", 403);
  if ((await literaturAramaHakki(adminIstemcisiVarsa(), ctx.user.id)) === "doldu") return ret("kota", 429, { hak: LITERATUR_SAATLIK_HAK });

  const depo = geciciDepo();
  if (!depo) {
    // Yönetim istemcisi yok: geçici PDF yazılamaz, yani doğrulanmış sonuç da olamaz. Sessizce boş liste dönmek "sonuç yok" yalanı olurdu.
    console.error("[dogrulanmis-arama] geçici PDF deposu yok (yönetim istemcisi kurulamadı)");
    return ret("yapilandirma", 503);
  }

  const filtre = { sorgu, yilDan: yil(govde?.yilDan), yilaKadar: yil(govde?.yilaKadar) };
  const kullanici = ctx.user.id;
  const butce = new SureButcesi(ARAMA_SURESI_MS, { kapanisPayiMs: KAPANIS_PAYI_MS });
  aktifAramalar.get(kullanici)?.iptalEt("iptal");
  aktifAramalar.set(kullanici, butce);
  istek.signal.addEventListener("abort", () => butce.iptalEt("iptal"), { once: true });

  const ortam = pdfDogrulamaOrtami(kullanici);
  const ajan = "ArvoLab/1.0 (dogrulanmis-arama)";
  const akis = dogrulanmisAra(filtre, {
    sayfaGetir: sayfaGetirici(filtre, ajan),
    lisansGetir: lisansGetirici(ajan),
    birlestir: (l) => kayitlariBirlestir(l, 10_000),
    mevcut: async (yayinKimligi) => {
      const s = await depo.mevcut(kullanici, yayinKimligi);
      return s ? sonucaCevir(s) : null;
    },
    dogrula: (h) => pdfDogrula({ beklenen: h.beklenen, adaylar: h.adaylar, butce, sinirlayici: ortam.sinirlayici, birimAl: ortam.birimAl }),
    kaydet: async (h, s) => {
      const hukum = hukumKur(h.beklenen, s);
      // Sürümü bilinmeyen dosya hazır sayılmaz (tablo kısıtı gecici_pdfler_hazir_tam_check da reddeder; burada boşuna yazma denenmesin).
      if (!s.dosya || !s.dosya.aday.surum || !hukum || hukum.dogrulama_sinifi !== "dogrulandi") return null;
      const satir = await depo.kaydet({
        kullanici,
        yayinKimligi: h.yayinKimligi,
        doi: h.beklenen.doi,
        openAlexId: h.beklenen.openAlexId,
        dosya: s.dosya,
        kanit: hukum.dogrulama_kanit,
        motorSurumu: MOTOR_SURUMU,
        kunye: {
          baslik: h.kayit.baslik,
          yazarlar: h.kayit.yazarlar.slice(0, 50),
          kunyeYazarlari: h.kayit.kunyeYazarlari,
          yil: h.kayit.yil,
          dergi: h.kayit.dergi,
          tur: h.kayit.tur,
          url: h.kayit.doi ? `https://doi.org/${h.kayit.doi}` : h.kayit.acilisSayfasi ?? h.kayit.url,
          ozgunKaynak: s.dosya.sonAdres,
        },
      });
      return satir ? sonucaCevir(satir) : null;
    },
    butce,
    hedef: HEDEF,
    esZamanli: ES_ZAMANLI,
    enFazlaEser: EN_FAZLA_ESER,
    enFazlaSayfa: EN_FAZLA_SAYFA,
  });

  const kodlayici = new TextEncoder();
  const govdeAkisi = new ReadableStream<Uint8Array>({
    async start(denetleyici) {
      let son: AramaOlayi | null = null;
      try {
        for await (const olay of akis) {
          son = olay;
          if (olay.tur === "hata" && olay.kod === "depo") console.error("[dogrulanmis-arama] doğrulanan PDF'ler geçici depoya yazılamadı");
          denetleyici.enqueue(kodlayici.encode(`${JSON.stringify(olay)}\n`));
        }
      } catch (h) {
        console.error("[dogrulanmis-arama] beklenmeyen hata:", h instanceof Error ? h.message : h);
        denetleyici.enqueue(kodlayici.encode(`${JSON.stringify({ tur: "hata", kod: "saglayici" } satisfies AramaOlayi)}\n`));
      } finally {
        if (aktifAramalar.get(kullanici) === butce) aktifAramalar.delete(kullanici);
        if (govde?.gunlukDisi !== true && son?.tur === "bitti") {
          await taramayiGunlugeYaz(ctx.supabase, kullanici, {
            sorgu,
            filtreler: { ...filtre, sorgu: undefined, dogrulanmisPdf: true },
            projectId: typeof govde?.projectId === "string" ? govde.projectId : null,
            ulasilamayan: son.eksikDizin,
            gosterilen: son.dogrulanan,
          });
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
}
