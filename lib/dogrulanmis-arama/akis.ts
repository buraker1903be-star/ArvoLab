/*
  KADEMELİ DOĞRULANMIŞ ARAMA (Verified Sources, Faz 1C, 15.12.2026).
  Saf düzenleyici: ağ, depo ve motor dışarıdan verilir (testi
  tests/unit/dogrulanmis-arama.test.ts). Uç nokta
  app/api/dogrulanmis-arama/route.ts.

  Akış (ürün sahibinin 12 adımı):
    sayfa iste (OpenAlex + Crossref) → birleştir/tekilleştir → havuz
    (lisansı ve PDF adresi uygun adaylar, ilgililik sırasıyla) → en çok
    `esZamanli` eser aynı anda motora → motor: indir, bütünlük, kimlik,
    lisans+sürüm → yalnızca TAM doğrulanan dosya geçici depoya → sonuç
    olayı. Doğrulanmayan aday HİÇBİR olayla istemciye gitmez (C01, C02,
    C03, C04, C29): istemciye giden tek kayıt türü `sonuc`, o da yalnızca
    depolanmış ve hükmü yazılmış bir geçici PDF'ten kurulur.

  Kademeli (C05, C06): her doğrulanan eser bulunduğu anda yayınlanır;
  bütün havuzun bitmesi beklenmez.

  Durma koşulları (bitis nedeni istemciye ayrı ayrı söylenir, §12):
    yeterli     — hedef sayıda doğrulanmış sonuç; süren indirmeler kesilir
    havuz_bitti — dizinlerde aday kalmadı (sayfa sınırı dahil)
    butce       — süre bütçesi ya da eser sınırı doldu
    iptal       — kullanıcı iptal etti / bağlantı koptu / yeni arama başladı
  Sayfa 1'de iki dizine de ulaşılamazsa `hata: saglayici` (geçici servis
  hatası, "sonuç yok" DEĞİL — C09/C10).
*/

import type { AramaFiltresi, AramaKaydi, AramaSaglayici } from "../literatur-arama";
import type { SureButcesi } from "../pdf-dogrulama/butce";
import type { LisansBildirimi, LisansSinifi } from "../pdf-dogrulama/lisans";
import { bildirimTamMi } from "../pdf-dogrulama/lisans";
import type { DogrulamaSonucu } from "../pdf-dogrulama/motor";
import { crossrefLisanslariniUygula, havuzaEkle, lisansSorusuGerekenler, type HavuzAdayi } from "./havuz";
import type { CrossrefLisansKaydi } from "../pdf-dogrulama/adaylar";

/** İstemciye giden doğrulanmış sonuç (geçici PDF'ten kurulur). */
export type DogrulanmisSonuc = {
  geciciPdfId: string;
  yayinKimligi: string;
  baslik: string;
  yazarlar: string[];
  kunyeYazarlari: string | null;
  yil: number | null;
  dergi: string | null;
  doi: string | null;
  /** "W…" (DOI'siz yayının kimliği); DOI'li yayında da bilgi olarak taşınabilir. */
  openAlexId: string | null;
  tur: string;
  /** Bibliyografik adres (DOI çözücü ya da yayıncı sayfası); PDF adresi DEĞİL. */
  url: string;
  sayfaSayisi: number;
  lisans: LisansBildirimi;
  lisansSinifi: LisansSinifi;
  yayinSurumu: string;
  /** PDF'in özgün kaynağı (indirildiği son adres), lisans bildirimi için. */
  ozgunKaynak: string;
  sonKullanma: string;
};

export type BitisNedeni = "yeterli" | "havuz_bitti" | "butce" | "iptal";

export type AramaOlayi =
  | { tur: "durum"; incelenen: number; dogrulanan: number; havuz: number }
  | { tur: "sonuc"; sonuc: DogrulanmisSonuc }
  | { tur: "bitti"; neden: BitisNedeni; incelenen: number; dogrulanan: number; eksikDizin: AramaSaglayici[] }
  | { tur: "hata"; kod: "saglayici" | "depo" };

export type AkisOlcumu = {
  sayfa: number;
  havuzaGiren: number;
  elenen: { pdfAdayiYok: number; kunyeEksik: number; tekrar: number; yilDisi: number };
  motoraGiden: number;
  yenidenKullanilan: number;
  siniflar: Record<string, number>;
  depoHatasi: number;
  bildirimEksik: number;
  lisansSorusu: number;
  lisansSorusuHatasi: number;
};

export type AkisBagimliliklari = {
  sayfaGetir: (saglayici: AramaSaglayici, sayfa: number, sinyal: AbortSignal) => Promise<AramaKaydi[]>;
  /**
   * Sürümsüz OpenAlex lisansları için aynı DOI'lerin Crossref lisansları
   * (toplu, sayfa başına bir istek). Verilmezse ya da düşerse tamamlama
   * yapılmaz: aday düşer (güvenli yön).
   */
  lisansGetir?: (dois: string[], sinyal: AbortSignal) => Promise<Map<string, CrossrefLisansKaydi[]>>;
  /** İki dizinin sayfasını harmanlar ve tekilleştirir (kayitlariBirlestir, sınırsız). */
  birlestir: (listeler: AramaKaydi[][]) => AramaKaydi[];
  /** Kullanıcının bu yayın için hâlâ geçerli geçici PDF'i (indirme yok). */
  mevcut: (yayinKimligi: string) => Promise<DogrulanmisSonuc | null>;
  dogrula: (h: HavuzAdayi) => Promise<DogrulamaSonucu>;
  /** Doğrulanan dosyayı geçici depoya yazar; yazılamazsa null (sonuç gösterilmez). */
  kaydet: (h: HavuzAdayi, s: DogrulamaSonucu) => Promise<DogrulanmisSonuc | null>;
  butce: SureButcesi;
  hedef: number;
  esZamanli: number;
  /** Bir aramada motora gönderilecek en çok eser (indirme yükünün üst sınırı). */
  enFazlaEser: number;
  enFazlaSayfa: number;
  olcum?: AkisOlcumu;
};

export const bosOlcum = (): AkisOlcumu => ({
  sayfa: 0,
  havuzaGiren: 0,
  elenen: { pdfAdayiYok: 0, kunyeEksik: 0, tekrar: 0, yilDisi: 0 },
  motoraGiden: 0,
  yenidenKullanilan: 0,
  siniflar: {},
  depoHatasi: 0,
  lisansSorusu: 0,
  lisansSorusuHatasi: 0,
  bildirimEksik: 0,
});

const SAGLAYICILAR: AramaSaglayici[] = ["openalex", "crossref"];

export async function* dogrulanmisAra(filtre: AramaFiltresi, d: AkisBagimliliklari): AsyncGenerator<AramaOlayi> {
  const olcum = d.olcum ?? bosOlcum();
  const kuyruk: AramaOlayi[] = [];
  let uyandir: (() => void) | null = null;
  const yayinla = (o: AramaOlayi) => {
    kuyruk.push(o);
    const u = uyandir;
    uyandir = null;
    u?.();
  };

  const gorulen = new Set<string>();
  const havuz: HavuzAdayi[] = [];
  const tukenen = new Set<AramaSaglayici>();
  const eksik = new Set<AramaSaglayici>();
  let sayfa = 0;
  let incelenen = 0;
  let dogrulanan = 0;
  let baslatilan = 0;
  let isBitti = false;

  const durmali = () => dogrulanan >= d.hedef || d.butce.doldu();

  /* Bir sonraki sayfa (iki dizin birlikte). Aynı anda tek istek: işçiler aynı sözü bekler. */
  let sayfaSozu: Promise<boolean> | null = null;
  const sonrakiSayfa = (): Promise<boolean> => {
    sayfaSozu ??= (async () => {
      try {
        if (sayfa >= d.enFazlaSayfa) return false;
        const hedefler = SAGLAYICILAR.filter((s) => !tukenen.has(s) && !eksik.has(s));
        if (!hedefler.length) return false;
        sayfa++;
        olcum.sayfa = sayfa;
        const sonuclar = await Promise.allSettled(hedefler.map((s) => d.sayfaGetir(s, sayfa, d.butce.sinyal())));
        const listeler: AramaKaydi[][] = [];
        sonuclar.forEach((r, i) => {
          if (r.status === "fulfilled") {
            listeler.push(r.value);
            if (!r.value.length) tukenen.add(hedefler[i]);
          } else eksik.add(hedefler[i]);
        });
        const birlesik = d.birlestir(listeler);
        const sorulacak = d.lisansGetir ? lisansSorusuGerekenler(birlesik) : [];
        if (sorulacak.length) {
          olcum.lisansSorusu++;
          try {
            crossrefLisanslariniUygula(birlesik, await d.lisansGetir!(sorulacak, d.butce.sinyal()));
          } catch {
            olcum.lisansSorusuHatasi++;
          }
        }
        const { eklenen, elenen } = havuzaEkle(birlesik, gorulen, filtre);
        olcum.havuzaGiren += eklenen.length;
        for (const k of Object.keys(elenen) as (keyof typeof elenen)[]) olcum.elenen[k] += elenen[k];
        havuz.push(...eklenen);
        return true;
      } finally {
        sayfaSozu = null;
      }
    })();
    return sayfaSozu;
  };

  const isci = async () => {
    while (!durmali()) {
      const h = havuz.shift();
      if (!h) {
        if (!(await sonrakiSayfa())) return;
        continue;
      }
      if (baslatilan >= d.enFazlaEser) return;
      baslatilan++;
      try {
        const onceki = await d.mevcut(h.yayinKimligi).catch(() => null);
        if (onceki) {
          olcum.yenidenKullanilan++;
          if (durmali()) return;
          dogrulanan++;
          yayinla({ tur: "sonuc", sonuc: onceki });
          if (dogrulanan >= d.hedef) d.butce.iptalEt("yeterli");
          continue;
        }
        olcum.motoraGiden++;
        const s = await d.dogrula(h);
        incelenen++;
        olcum.siniflar[s.sinif] = (olcum.siniflar[s.sinif] ?? 0) + 1;
        if (s.sinif === "dogrulandi" && s.dosya) {
          // Motor "uygun" dese de bildirim kurulamıyorsa dağıtım sonucu olamaz (C32; havuz zaten eler).
          // Sürümü bilinmeyen dosya da hazır sayılmaz (gecici_pdfler_hazir_tam_check); depo hatası sayılmasın diye burada.
          if (!bildirimTamMi(s.dosya.hak) || !s.dosya.aday.surum) olcum.bildirimEksik++;
          else if (!durmali()) {
            const sonuc = await d.kaydet(h, s).catch(() => null);
            if (!sonuc) olcum.depoHatasi++;
            else if (!durmali()) {
              dogrulanan++;
              yayinla({ tur: "sonuc", sonuc });
              if (dogrulanan >= d.hedef) d.butce.iptalEt("yeterli");
            }
          }
        }
      } catch {
        // Beklenmeyen hata yalnızca bu eseri düşürür; arama sürer.
        olcum.siniflar.beklenmeyen = (olcum.siniflar.beklenmeyen ?? 0) + 1;
      }
      yayinla({ tur: "durum", incelenen, dogrulanan, havuz: havuz.length });
    }
  };

  try {
    await sonrakiSayfa();
    if (eksik.size === SAGLAYICILAR.length) {
      yield { tur: "hata", kod: "saglayici" };
      return;
    }
    yield { tur: "durum", incelenen: 0, dogrulanan: 0, havuz: havuz.length };

    const isler = Promise.all(Array.from({ length: Math.max(1, d.esZamanli) }, () => isci())).finally(() => {
      isBitti = true;
      const u = uyandir;
      uyandir = null;
      u?.();
    });
    for (;;) {
      while (kuyruk.length) yield kuyruk.shift()!;
      if (isBitti) break;
      await new Promise<void>((coz) => {
        uyandir = coz;
      });
    }
    await isler;
    while (kuyruk.length) yield kuyruk.shift()!;

    /*
      SONUÇ YOK ≠ SERVİS HATASI (§12, C09/C10). Eskiden yalnızca İLK
      sayfada iki dizin birden düşerse hata veriliyordu; OpenAlex ilk
      sayfada, Crossref sonraki sayfada düşünce sıfır sonuçlu arama
      "uygun kaynak bulunamadı" diyordu (önizlemede görüldü, 15.12.2026).
      Bir dizine ulaşılamamışken sıfır sonuç, "yok" hükmü değildir.
    */
    if (dogrulanan === 0 && eksik.size > 0 && d.butce.iptal !== "iptal") {
      yield { tur: "hata", kod: "saglayici" };
      return;
    }
    /* Doğrulanan PDF geçici depoya yazılamadıysa (depo arızası, migration
       uygulanmamış ortam) sıfır sonuç da "yok" hükmü değildir. */
    if (dogrulanan === 0 && olcum.depoHatasi > 0 && d.butce.iptal !== "iptal") {
      yield { tur: "hata", kod: "depo" };
      return;
    }
    const neden: BitisNedeni =
      dogrulanan >= d.hedef ? "yeterli"
      : d.butce.iptal === "iptal" ? "iptal"
      : d.butce.doldu() || baslatilan >= d.enFazlaEser ? "butce"
      : "havuz_bitti";
    yield { tur: "bitti", neden, incelenen, dogrulanan, eksikDizin: [...eksik] };
  } finally {
    // Tüketici erken çıktıysa (bağlantı koptu) süren indirmeler kesilsin.
    d.butce.iptalEt("iptal");
    d.butce.kapat();
  }
}
