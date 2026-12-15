import { guvenliIndir, IndirmeHatasi } from "../guvenli-indir";
import type { BeklenenYayin, PdfAdayi } from "./adaylar";
import { pdfAyristir, type AyristirmaSonucu, type AyristirmaSecenegi } from "./ayristirici";
import type { SureButcesi } from "./butce";
import { ayristirmaKarari, baytDenetimi, PDF_EN_FAZLA_BAYT } from "./butunluk";
import { kimlikDogrula, type KimlikSonucu } from "./kimlik";
import { kullanimHakki, type KullanimHakki } from "./lisans";
import { belgeLisansKarari } from "./belge-lisansi";
import { adresEngelAnahtari, alanAdi, retryAfterMs, SinirHatasi, type AlanSinirlayici } from "./sinir";
import { baskinSinif, type AdayDenemesi, type Kanit, type SonucSinifi } from "./sonuc";

/*
  PDF DOĞRULAMA MOTORU (Verified Sources, Faz 1B, 15.12.2026).

  Bir yayın için sıralı PDF adaylarını (lib/pdf-dogrulama/adaylar.ts)
  sırayla dener; her aday için:
    1. süre bütçesi ve kullanıcı bütçesi (bir indirme = bir birim);
    2. alan adı sınırı (süreç içi + paylaşımlı), aynı adres için tek indirme;
    3. güvenli indirme (DNS sabitli, kalan süreyle sınırlı) ve sınırlı
       yeniden deneme: 429'da Retry-After kısa ve bütçe yetiyorsa BİR kez,
       uzunsa alan adı bekletmeye alınır; 502/503/504'te bir kez; 500'de
       yeniden deneme yok (Faz 1A: AVESİS 500'leri tekrarlandıkça değişmedi);
       401/403/451 kalıcı engel: yeniden denenmez, adres bir saat
       bekletmeye alınır (B17);
    4. bayt denetimi (boyut, %PDF imzası; HTML ayrı sınıflanır);
    5. sınırlı ayrıştırma (ayrı iş parçacığı, süre/bellek/sayfa sınırı);
    6. bütünlük ve tam metin;
    7. yayın kimliği (lib/pdf-dogrulama/kimlik.ts);
    8. kullanım hakkı (lib/pdf-dogrulama/lisans.ts).
  Doğrulanan ilk adayda durur.

  İKİ ÇIKTI:
    - `sinif` + `dosya`: TAM doğrulama (kimlik + lisans). Depoya yazılabilen,
      gösterilebilen ve ZIP'e girebilen TEK sonuç budur.
    - `kimlikOzeti`: kimliği doğrulanmış ama kullanım hakkı uygun olmayan
      ilk dosyanın ÖZETİ (SHA-256, adres, kanıt, lisans kararı) — BAYTLARI
      YOK. Faz 1B'de burada baytlar da dönüyordu ve eylem
      `dosya ?? kimlikDogrulanan` ile lisansı uygun olmayan PDF'i
      öğrencinin çalışmasına yazıyordu. Ürün sahibi kararı D1
      (15.12.2026): böyle bir dosya hiçbir depoya yazılmaz, gösterilmez,
      ZIP'e girmez; doğrulama için bellekte işlenip bırakılır. Baytlar
      tipte olmadığı için depolama yoluna girmesi derleme hatasıdır.
*/

/** Doğrulama hükmünün hangi motor sürümüyle verildiği (DB'deki hükümle birlikte saklanır). */
export const MOTOR_SURUMU = "1d";

export type IndirFn = typeof guvenliIndir;
export type AyristirFn = (bayt: Uint8Array, s: AyristirmaSecenegi) => Promise<AyristirmaSonucu>;
export type BirimKarari = "izin" | "doldu" | "ariza";

export type DogrulamaGirdisi = {
  beklenen: BeklenenYayin;
  adaylar: PdfAdayi[];
  butce: SureButcesi;
  sinirlayici: AlanSinirlayici;
  /** Kullanıcı bütçesinden bir indirme birimi ister (paylaşımlı sayaç; arızada "ariza"). */
  birimAl: () => Promise<BirimKarari>;
  indir?: IndirFn;
  ayristir?: AyristirFn;
  bekle?: (ms: number) => Promise<void>;
  indirmeUstSureMs?: number;
  ayristirmaUstSureMs?: number;
};

export type DogrulanmisDosya = {
  bayt: Uint8Array;
  sha256: string;
  /** Ayrıştırıcının saydığı sayfa sayısı (Faz 1C: kart ve geçici PDF kaydı). */
  sayfaSayisi: number;
  sonAdres: string;
  aday: PdfAdayi;
  kimlik: KimlikSonucu;
  hak: KullanimHakki;
};

/** Lisansı uygun olmayan dosyanın özeti: baytlar BİLEREK yok (D1). */
export type KimlikOzeti = Omit<DogrulanmisDosya, "bayt">;

export type DogrulamaOlcumu = { disIstek: number; toplamBayt: number; indirmeMs: number[]; ayristirmaMs: number[]; birim: number };

export type DogrulamaSonucu = {
  sinif: SonucSinifi;
  denemeler: AdayDenemesi[];
  dosya: DogrulanmisDosya | null;
  kimlikOzeti: KimlikOzeti | null;
  olcum: DogrulamaOlcumu;
  /** Bizim tarafımızdaki beklenmeyen bir hata görüldü mü (log ve "beklenmeyen" sayacı için). */
  beklenmeyen: boolean;
};

const INDIRME_UST = 20_000;
const AYRISTIRMA_UST = 8_000;
const EN_AZ_AYRISTIRMA = 750;
const ALAN_BEKLETME_429 = { enAz: 30_000, enCok: 15 * 60_000 };
const ALAN_BEKLETME_5XX = 2 * 60_000;
const ADRES_ENGELI = 60 * 60_000;

type Indirilen = { bayt: Uint8Array; tur: string | null; sonAdres: string; ms: number; istek: number };

class DenemeHatasi extends Error {
  readonly sinif: SonucSinifi;
  readonly neden: string;
  readonly httpDurum?: number;
  readonly istek: number;
  constructor(sinif: SonucSinifi, neden: string, istek: number, httpDurum?: number) {
    super(neden);
    this.sinif = sinif;
    this.neden = neden;
    this.istek = istek;
    this.httpDurum = httpDurum;
  }
}

/** İndirme hatasının sınıfı (B15, B16, B17). Yeniden deneme kararından bağımsız, saf. */
export function indirmeHatasiSinifi(h: IndirmeHatasi, butceDoldu: boolean): { sinif: SonucSinifi; neden: string } {
  const d = h.httpDurum;
  if (h.neden === "guvenlik" || h.neden === "guvensiz_yonlendirme") return { sinif: "erisim_engeli", neden: h.neden };
  if (h.neden === "boyut") return { sinif: "pdf_gecersiz", neden: "boyut" };
  if (h.neden === "yonlendirme") return { sinif: "erisim_engeli", neden: "yonlendirme" };
  if (h.neden === "zaman") return butceDoldu ? { sinif: "islem_siniri", neden: "sure_butcesi" } : { sinif: "gecici_hata", neden: "zaman_asimi" };
  if (d) {
    if (d === 429 || d === 408 || d >= 500) return { sinif: "gecici_hata", neden: `http_${d}` };
    return { sinif: "erisim_engeli", neden: `http_${d}` };
  }
  return { sinif: "gecici_hata", neden: "ag" };
}

export async function pdfDogrula(g: DogrulamaGirdisi): Promise<DogrulamaSonucu> {
  const indir = g.indir ?? guvenliIndir;
  const ayristir = g.ayristir ?? pdfAyristir;
  const bekle = g.bekle ?? ((ms: number) => new Promise<void>((coz) => setTimeout(coz, ms)));
  const indirmeUst = g.indirmeUstSureMs ?? INDIRME_UST;
  const ayristirmaUst = g.ayristirmaUstSureMs ?? AYRISTIRMA_UST;
  const olcum: DogrulamaOlcumu = { disIstek: 0, toplamBayt: 0, indirmeMs: [], ayristirmaMs: [], birim: 0 };
  const denemeler: AdayDenemesi[] = [];
  let dosya: DogrulanmisDosya | null = null;
  let kimlikOzeti: KimlikOzeti | null = null;
  let beklenmeyen = false;

  /*
    KULLANICI BÜTÇESİ (Faz 1B.1): HER dış deneme bir birim — ilk deneme,
    429/5xx sonrası yeniden deneme ve aynı PDF'i başka bir kullanıcının
    süren indirmesine BİRLEŞEN istek (birleşen kullanıcı da sonucu alır;
    bütçesi doluysa almaz). Eskiden birim yalnızca ortak işi başlatan
    kullanıcıdan ve yalnızca ilk denemede düşüyordu.
  */
  const birimIste = async (): Promise<void> => {
    const birim = await g.birimAl();
    if (birim === "doldu") throw new DenemeHatasi("islem_siniri", "kullanici_butcesi", 0);
    if (birim === "ariza") throw new DenemeHatasi("islem_siniri", "sayac_arizasi", 0);
    olcum.birim++;
  };

  // Ortak iş: yalnızca ORTAK sinyali kullanır (bir kullanıcının bütçesi başkasının indirmesini kesmez).
  const indirIsi = (url: string) => async (ortakSinyal: AbortSignal): Promise<Indirilen> => {
    let istek = 0;
    for (let tur = 0; tur < 2; tur++) {
      if (tur > 0) await birimIste();
      const sure = g.butce.sinirla(indirmeUst);
      if (sure <= 0) throw new DenemeHatasi("islem_siniri", "sure_butcesi", istek);
      const bas = Date.now();
      istek++;
      try {
        const r = await indir(url, PDF_EN_FAZLA_BAYT, {
          sinyal: ortakSinyal,
          sureMs: sure,
          adimOncesi: (u) => g.sinirlayici.istekIzni(u.toString()),
        });
        return { bayt: r.bayt, tur: r.tur, sonAdres: r.sonAdres, ms: Date.now() - bas, istek };
      } catch (h) {
        if (!(h instanceof IndirmeHatasi)) throw h;
        const { sinif, neden } = indirmeHatasiSinifi(h, g.butce.doldu());
        const d = h.httpDurum ?? 0;
        // Bekletme, hatanın GELDİĞİ alan adına (yönlendirme sonrası hedef olabilir).
        const alan = `pdf-alan:${alanAdi(h.adres ?? url)}`;
        if (d === 429) {
          const ra = retryAfterMs(h.retryAfter);
          if (tur === 0 && ra !== null && ra <= 5_000 && g.butce.kalan() > ra + 3_000) {
            await bekle(ra);
            continue;
          }
          await g.sinirlayici.bekletmeIsaretle(alan, Math.min(ALAN_BEKLETME_429.enCok, Math.max(ALAN_BEKLETME_429.enAz, ra ?? 0)));
        } else if (d === 502 || d === 503 || d === 504) {
          const ra = retryAfterMs(h.retryAfter) ?? 1_000;
          if (tur === 0 && ra <= 3_000 && g.butce.kalan() > ra + 3_000) {
            await bekle(ra);
            continue;
          }
          await g.sinirlayici.bekletmeIsaretle(alan, ALAN_BEKLETME_5XX);
        } else if (d >= 500) {
          await g.sinirlayici.bekletmeIsaretle(alan, ALAN_BEKLETME_5XX);
        } else if (d === 401 || d === 403 || d === 451) {
          await g.sinirlayici.bekletmeIsaretle(adresEngelAnahtari(h.adres ?? url), ADRES_ENGELI);
        }
        throw new DenemeHatasi(sinif, neden, istek, d || undefined);
      }
    }
    throw new DenemeHatasi("gecici_hata", "yeniden_deneme_tukendi", istek);
  };

  for (const aday of g.adaylar) {
    const hak = kullanimHakki(aday.lisans, aday.lisansSurumu, aday.surum);
    // Kimlik zaten doğrulandıysa lisansı uygun olmadığı BİLİNEN aday indirilmez (gereksiz trafik).
    if (kimlikOzeti && hak.karar !== "uygun") continue;
    if (g.butce.doldu()) {
      denemeler.push({ url: aday.url, sinif: "islem_siniri", neden: "sure_butcesi", kanitlar: [] });
      break;
    }
    const kanitlar: Kanit[] = [
      { ad: "aday", sonuc: "bilgi", ayrinti: `${aday.saglayici}/${aday.konumTuru}${aday.surum ? `/${aday.surum}` : ""}` },
    ];
    let indirilen: Indirilen;
    try {
      await birimIste();
      indirilen = await g.sinirlayici.calistir(aday.url, indirIsi(aday.url), { beklemeMs: g.butce.kalan(), sinyal: g.butce.sinyal() });
    } catch (h) {
      if (h instanceof DenemeHatasi) {
        olcum.disIstek += h.istek;
        denemeler.push({ url: aday.url, sinif: h.sinif, neden: h.neden, httpDurum: h.httpDurum, kanitlar });
        if (h.neden === "kullanici_butcesi" || h.neden === "sayac_arizasi" || h.neden === "sure_butcesi") break;
        continue;
      }
      if (h instanceof SinirHatasi) {
        const sinif: SonucSinifi = h.tur === "engel" ? "erisim_engeli" : h.tur === "kuyruk" || h.tur === "iptal" ? "islem_siniri" : "gecici_hata";
        denemeler.push({ url: aday.url, sinif, neden: `sinir_${h.tur}`, kanitlar });
        if (h.tur === "iptal") break;
        continue;
      }
      beklenmeyen = true;
      denemeler.push({ url: aday.url, sinif: "gecici_hata", neden: "beklenmeyen", kanitlar: [...kanitlar, { ad: "hata", sonuc: "kaldi", ayrinti: h instanceof Error ? h.message.slice(0, 200) : String(h) }] });
      continue;
    }
    olcum.disIstek += indirilen.istek;
    olcum.toplamBayt += indirilen.bayt.length;
    olcum.indirmeMs.push(indirilen.ms);
    const ortak = { url: aday.url, bayt: indirilen.bayt.length, indirmeMs: indirilen.ms };

    const bayt = baytDenetimi(indirilen.bayt, indirilen.tur);
    if (!bayt.gecti) {
      denemeler.push({ ...ortak, sinif: bayt.sinif, neden: bayt.neden, kanitlar: [...kanitlar, ...bayt.kanitlar] });
      continue;
    }
    const sure = g.butce.sinirla(ayristirmaUst);
    if (sure < EN_AZ_AYRISTIRMA) {
      denemeler.push({ ...ortak, sha256: bayt.sha256, sinif: "islem_siniri", neden: "ayristirma_icin_sure_yok", kanitlar });
      break;
    }
    const a = await ayristir(indirilen.bayt, { zamanMs: sure, sinyal: g.butce.sinyal() });
    olcum.ayristirmaMs.push(a.ms);
    const ak = ayristirmaKarari(a);
    if (!ak.gecti) {
      denemeler.push({ ...ortak, sha256: bayt.sha256, ayristirmaMs: a.ms, sinif: ak.sinif, neden: ak.neden, kanitlar: [...kanitlar, ...ak.kanitlar] });
      continue;
    }
    if (a.tur !== "tamam") continue; // ayristirmaKarari geçtiyse "tamam"dır; tip daraltması için
    const kimlik = kimlikDogrula(g.beklenen, { ilkSayfalar: a.ilkSayfalar, sonSayfalar: a.sonSayfalar, metaveri: a.metaveri }, { adayBuYayinin: true });
    const tumKanit = [...kanitlar, ...ak.kanitlar, ...kimlik.kanitlar];
    if (kimlik.sinif !== "dogrulandi") {
      denemeler.push({ ...ortak, sha256: bayt.sha256, ayristirmaMs: a.ms, sinif: kimlik.sinif, neden: kimlik.neden, kanitlar: tumKanit });
      continue;
    }
    const hakKaniti: Kanit = { ad: "kullanim_hakki", sonuc: hak.karar === "uygun" ? "gecti" : "kaldi", ayrinti: `${hak.sinif}${hak.surum ? ` ${hak.surum}` : ""}: ${hak.karar}` };
    if (hak.karar !== "uygun") {
      // D1: yalnızca özet tutulur; baytlar bu döngü adımıyla birlikte bırakılır.
      kimlikOzeti ??= { sha256: bayt.sha256, sayfaSayisi: a.sayfaSayisi, sonAdres: indirilen.sonAdres, aday, kimlik, hak };
      denemeler.push({ ...ortak, sha256: bayt.sha256, ayristirmaMs: a.ms, sinif: "kullanim_hakki_dogrulanamadi", neden: `lisans_${hak.karar}`, kanitlar: [...tumKanit, hakKaniti] });
      continue;
    }
    // Faz 1D: PDF'in KENDİ lisans beyanı dizinin sözüyle çelişiyorsa dağıtılmaz (belge-lisansi.ts; yalnızca sıkılaştırır).
    const belge = belgeLisansKarari([...a.ilkSayfalar, ...a.sonSayfalar].map((s) => s.text), hak.sinif);
    const belgeKaniti: Kanit = { ad: "belge_lisansi", sonuc: belge.durum === "celiski" ? "kaldi" : belge.durum === "uyumlu" ? "gecti" : "bilgi", ayrinti: belge.bulunan.length ? `${belge.durum}: ${belge.bulunan.join(",")}` : "beyan yok" };
    if (belge.durum === "celiski") {
      kimlikOzeti ??= { sha256: bayt.sha256, sayfaSayisi: a.sayfaSayisi, sonAdres: indirilen.sonAdres, aday, kimlik, hak };
      denemeler.push({ ...ortak, sha256: bayt.sha256, ayristirmaMs: a.ms, sinif: "kullanim_hakki_dogrulanamadi", neden: "lisans_belge_celiskisi", kanitlar: [...tumKanit, hakKaniti, belgeKaniti] });
      continue;
    }
    dosya = { bayt: indirilen.bayt, sha256: bayt.sha256, sayfaSayisi: a.sayfaSayisi, sonAdres: indirilen.sonAdres, aday, kimlik, hak };
    kimlikOzeti ??= { sha256: bayt.sha256, sayfaSayisi: a.sayfaSayisi, sonAdres: indirilen.sonAdres, aday, kimlik, hak };
    denemeler.push({ ...ortak, sha256: bayt.sha256, ayristirmaMs: a.ms, sinif: "dogrulandi", neden: kimlik.neden, kanitlar: [...tumKanit, hakKaniti, belgeKaniti] });
    break;
  }
  return { sinif: dosya ? "dogrulandi" : baskinSinif(denemeler), denemeler, dosya, kimlikOzeti, olcum, beklenmeyen };
}
