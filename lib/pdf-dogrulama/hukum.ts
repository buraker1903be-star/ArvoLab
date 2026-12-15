import type { BeklenenYayin } from "./adaylar";
import { MOTOR_SURUMU, type DogrulamaSonucu } from "./motor";

/*
  DOĞRULAMA HÜKMÜ YÜKÜ (Verified Sources, Faz 1B.1, 15.12.2026; B32, B38).

  kaynak_pdfleri'nin hüküm sütunlarını (migration 20261215091025) YALNIZCA
  sunucu, service_role ile yazar; authenticated'ın bu sütunlara yazma
  yetkisi yok. Bu modül saf: motor sonucundan yazılacak satırı kurar,
  istemciden gelen hiçbir değeri okumaz (künye, DOI, adres hepsi motorun
  kendi indirdiği ve denetlediği şeyden).

  baslik_eslesti tek başına kanıt sayılmaz: kanıt; SHA-256, yayın kimliği
  (DOI ya da OpenAlex kimliği), sınıf, aday denemelerinin özeti, lisans
  kararı ve yayın sürümü, motor sürümü ve zamandır.

  "dogrulandi" yalnızca dosya (kimlik + kullanım hakkı TAM) varken verilir;
  veritabanı kısıtı (kaynak_pdfleri_dogrulandi_tam_check) aynı şeyi
  bağımsız olarak uygular.
*/

export type HukumSatiri = {
  dogrulama_sinifi: DogrulamaSonucu["sinif"];
  dogrulama_kanit: Record<string, unknown>;
  pdf_sha256: string | null;
  yayin_kimligi: string;
  lisans: string | null;
  lisans_karari: string | null;
  yayin_surumu: string | null;
  motor_surumu: string;
  dogrulandi_at: string;
};

const kisalt = (s: string | null | undefined, n: number): string | null => (s ? s.slice(0, n) : null);

/** Yayın kimliği: DOI varsa "doi:…", yoksa "openalex:W…". İkisi de yoksa hüküm yazılmaz. */
export function yayinKimligi(b: BeklenenYayin): string | null {
  if (b.doi) return kisalt(`doi:${b.doi.toLowerCase()}`, 400);
  const id = b.openAlexId?.replace(/^https?:\/\/openalex\.org\//i, "");
  return id && /^W\d+$/.test(id) ? `openalex:${id}` : null;
}

export function hukumKur(beklenen: BeklenenYayin, s: DogrulamaSonucu, simdi: Date = new Date()): HukumSatiri | null {
  const kimlik = yayinKimligi(beklenen);
  if (!kimlik) return null;
  // islem_siniri: bakılmamış künyeye hüküm yazılmaz (esleme.ts ile aynı kural).
  if (s.sinif === "islem_siniri") return null;
  const dosya = s.dosya;
  const ozet = dosya ?? s.kimlikOzeti;
  const dogrulandi = s.sinif === "dogrulandi" && !!dosya;
  const kanit = {
    surum: 1,
    sinif: s.sinif,
    beklenen: { doi: beklenen.doi, openAlexId: beklenen.openAlexId, yil: beklenen.yil, baslik: kisalt(beklenen.baslik, 300) },
    dosya: ozet
      ? {
          sha256: ozet.sha256,
          sonAdres: kisalt(ozet.sonAdres, 500),
          saglayici: ozet.aday.saglayici,
          konumTuru: ozet.aday.konumTuru,
          surum: ozet.aday.surum,
          lisansNotu: ozet.aday.lisansNotu ?? null,
          kimlik: { sinif: ozet.kimlik.sinif, neden: ozet.kimlik.neden, kanitlar: ozet.kimlik.kanitlar.slice(0, 20) },
          hak: { sinif: ozet.hak.sinif, surum: ozet.hak.surum, karar: ozet.hak.karar, uygulandigiSurum: ozet.hak.uygulandigiSurum, gerekce: kisalt(ozet.hak.gerekce, 300), bildirim: ozet.hak.bildirim },
        }
      : null,
    denemeler: s.denemeler.slice(0, 8).map((d) => ({ url: kisalt(d.url, 500), sinif: d.sinif, neden: kisalt(d.neden, 80), http: d.httpDurum ?? null, sha256: d.sha256 ?? null })),
    // Dosyası saklanmayan (lisans reddi) PDF'in özeti kanıtta kalır, sha sütununa girmez: sütundaki sha DEPODAKİ dosyanındır.
    depolandi: dogrulandi,
  };
  return {
    dogrulama_sinifi: dogrulandi ? "dogrulandi" : s.sinif === "dogrulandi" ? "gecici_hata" : s.sinif,
    dogrulama_kanit: kanit,
    pdf_sha256: dogrulandi ? dosya!.sha256 : null,
    yayin_kimligi: kimlik,
    lisans: kisalt(ozet?.aday.lisans ?? null, 400),
    lisans_karari: ozet?.hak.karar ?? null,
    yayin_surumu: ozet?.aday.surum ?? null,
    motor_surumu: MOTOR_SURUMU,
    dogrulandi_at: simdi.toISOString(),
  };
}
