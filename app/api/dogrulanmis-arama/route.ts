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
import { dogrulanmisAra } from "@/lib/dogrulanmis-arama/akis";
import { EN_FAZLA_SAYFA } from "@/lib/dogrulanmis-arama/havuz";
import { arsivLisansGetirici, lisansGetirici, sayfaGetirici } from "@/lib/dogrulanmis-arama/saglayici";
import { ucNoktaKur } from "@/lib/dogrulanmis-arama/uc-nokta";
import { geciciDepo } from "@/lib/gecici-pdf/depo";
import { sonucaCevir } from "@/lib/gecici-pdf/donusum";

export const runtime = "nodejs";
export const maxDuration = 60;

/*
  DOĞRULANMIŞ PDF'Lİ AKADEMİK ARAMA (Verified Sources, Faz 1C; Faz 1D'de
  kapılar ve akış bağlantısı lib/dogrulanmis-arama/uc-nokta.ts'e taşındı
  ki C28 otomatik sınanabilsin — burada yalnızca gerçek bağımlılıklar).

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
*/

const ARAMA_SURESI_MS = 50_000;
const KAPANIS_PAYI_MS = 6_000;
const HEDEF = 10;
const ES_ZAMANLI = 3;
/** Bir aramada motora en çok kaç eser gider (indirme yükünün üst sınırı; adayları ön elendiği için çoğu tek indirme). */
const EN_FAZLA_ESER = 30;
const AJAN = "ArvoLab/1.0 (dogrulanmis-arama)";

const isle = ucNoktaKur({
  ayniKoken: (istek) => ayniKokenMi({ secFetchSite: istek.headers.get("sec-fetch-site"), origin: istek.headers.get("origin"), host: istek.headers.get("host") }),
  oturum: async () => {
    const ctx = await getAuthContext();
    return ctx ? { kullanici: ctx.user.id, baglam: ctx } : null;
  },
  abonelikEngelli: () => isSubscriptionBlocked(),
  aramaHakki: (kullanici) => literaturAramaHakki(adminIstemcisiVarsa(), kullanici),
  saatlikHak: LITERATUR_SAATLIK_HAK,
  depoHazir: () => geciciDepo() !== null,
  yeniButce: () => new SureButcesi(ARAMA_SURESI_MS, { kapanisPayiMs: KAPANIS_PAYI_MS }),
  akisKur: ({ filtre, kullanici, butce, baslangicSayfasi, gorulen }) => {
    const depo = geciciDepo()!;
    const ortam = pdfDogrulamaOrtami(kullanici);
    return dogrulanmisAra(filtre, {
      sayfaGetir: sayfaGetirici(filtre, AJAN),
      lisansGetir: lisansGetirici(AJAN),
      arsivLisansGetir: arsivLisansGetirici(),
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
      baslangicSayfasi,
      gorulen,
    });
  },
  gunlugeYaz: async ({ oturum, kullanici, sorgu, filtre, projectId, son }) => {
    // Faz 1C'deki gibi isteğin başındaki oturum istemcisi (akış bittiğinde istek kapsamı dışında cookies() okunmaz).
    const ctx = oturum.baglam as NonNullable<Awaited<ReturnType<typeof getAuthContext>>>;
    await taramayiGunlugeYaz(ctx.supabase, kullanici, {
      sorgu,
      filtreler: { ...filtre, sorgu: undefined, dogrulanmisPdf: true },
      projectId,
      ulasilamayan: son.eksikDizin,
      gosterilen: son.dogrulanan,
    });
  },
  hataGunlugu: (m) => console.error(m),
});

export function POST(istek: Request) {
  return isle(istek);
}
