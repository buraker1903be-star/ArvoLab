"use client";

import { useEffect, useState } from "react";
import { BadgeCheck, Search, X } from "lucide-react";
import Dialog from "@/app/dashboard/_components/dialog";
import { createCitationSource, getLiteratureSources, lookupDoi, type LiteratureSource } from "@/app/actions/literature";
import type { DogrulanmisSonuc } from "@/lib/dogrulanmis-arama/akis";
import { durumSatiri } from "@/lib/dogrulanmis-arama/istemci-durumu";
import { useDogrulanmisArama } from "@/app/dashboard/literature/dogrulanmis-arama-kancasi";
import LisansBildirimi from "@/app/dashboard/_components/lisans-bildirimi";
import { cumleSorgusu, kutuphanedenEslesenler } from "@/lib/cumle-kaynak";
import { showToast } from "@/app/dashboard/_components/toast-events";
import { useCeviri } from "@/app/_components/dil-saglayici";

/*
  CÜMLEYE KAYNAK BUL penceresi (03.11.2026). Kurallar lib/cumle-kaynak.ts'te.
  Önce öğrencinin kendi kütüphanesi (zaten okuduğu kaynaklar), sonra gerçek
  dizinler — Faz 1C'den beri yalnızca tam metin PDF'i doğrulanmış yayınlar
  (Kaynak bul ile AYNI akış, app/api/dogrulanmis-arama; eskiden her dizin
  kaydı listeleniyordu). Dizin kaydı "Ekle ve atıf yap" ile önce kütüphaneye girer —
  DOI'si varsa künye Crossref'ten tamamlanır (cilt, sayı, sayfa) — sonra
  editörün olağan atıf akışıyla (handleCite) imlece atıf olarak eklenir.

  "Bu kaynak cümlenizi destekliyor" DENMEZ: eşleşme başlıktaki ortak
  sözcüklerdir; pencere bunu söylüyor.
*/
export default function KaynakBulPenceresi({
  open,
  onClose,
  projectId,
  cumle,
  onCite,
}: {
  open: boolean;
  onClose: () => void;
  projectId: string;
  /** Pencere açılırken seçili metin ya da imlecin paragrafı. */
  cumle: string;
  onCite: (source: LiteratureSource) => void;
}) {
  const t = useCeviri();
  const [kutuphane, setKutuphane] = useState<LiteratureSource[] | null>(null);
  const [kutuphaneOkunamadi, setKutuphaneOkunamadi] = useState(false);
  // Pencere her cümle için yeniden kurulur (çağıranda key), ifade ilk değerden gelir.
  const [sorgu, setSorgu] = useState(() => cumleSorgusu(cumle));
  const { durum: arama, ara: akisiBaslat, iptalEt } = useDogrulanmisArama(null);
  const ariyor = arama.evre === "araniyor";
  const [ekleniyor, setEkleniyor] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let iptal = false;
    getLiteratureSources()
      .then((s) => {
        if (iptal) return;
        setKutuphaneOkunamadi(s.okunamadi);
        setKutuphane(s.okunamadi ? null : s.satirlar);
      })
      .catch(() => !iptal && setKutuphaneOkunamadi(true));
    return () => {
      iptal = true;
    };
  }, [open]);

  const eslesen = kutuphane ? kutuphanedenEslesenler(cumle, kutuphane) : [];

  const ara = () => {
    if (sorgu.trim().length < 3) return;
    void akisiBaslat({ sorgu: sorgu.trim(), yilDan: null, yilaKadar: null, projectId, gunlukDisi: true });
  };

  const doiAnahtari = (d: string | null | undefined) => (d ?? "").toLowerCase().replace(/^https?:\/\/(?:dx\.)?doi\.org\//, "");
  const kutuphanede = (k: DogrulanmisSonuc) =>
    kutuphane?.find((l) => (k.doi && doiAnahtari(l.doi_or_url) === k.doi.toLowerCase()) || l.title.trim().toLocaleLowerCase("tr-TR") === k.baslik.trim().toLocaleLowerCase("tr-TR"));

  const ekleVeAtifYap = async (kayit: DogrulanmisSonuc) => {
    /* Zaten kütüphanede: aynı kaynağı ikinci kez eklemek yerine var olana atıf. */
    const mevcut = kutuphanede(kayit);
    if (mevcut) {
      onClose();
      onCite(mevcut);
      return;
    }
    setEkleniyor(kayit.yayinKimligi);
    try {
      // DOI varsa künye Crossref'ten tam gelir; yoksa doğrulanmış aramanın künyesiyle (eksikler atıfta söylenir).
      const meta = kayit.doi ? (await lookupDoi(kayit.doi).catch(() => ({ metadata: undefined }))).metadata : undefined;
      const sonuc = await createCitationSource({
        title: meta?.title ?? kayit.baslik,
        /* DOI künyesi yoksa sağlayıcının yapılandırılmış adı; o da yoksa adlar
           "; " ile ve ters çevrilmeden (soyadı tahmin edilmez). */
        authors: meta?.authors ?? kayit.kunyeYazarlari ?? (kayit.yazarlar.length ? kayit.yazarlar.join("; ") : null),
        year: meta?.year ?? (kayit.yil ? String(kayit.yil) : null),
        sourceType: meta?.sourceType ?? kayit.tur,
        doiOrUrl: kayit.doi ? `https://doi.org/${kayit.doi}` : kayit.url,
        containerTitle: meta?.containerTitle ?? kayit.dergi,
        volume: meta?.volume ?? null,
        issue: meta?.issue ?? null,
        pages: meta?.pages ?? null,
        publisher: meta?.publisher ?? null,
        publicationPlace: meta?.publicationPlace ?? null,
        projectId,
        // DOI'siz yayının kalıcı kimliği (Faz 1C); DOI'li kayıtta sunucu yazmaz.
        openAlexId: kayit.doi ? null : kayit.openAlexId,
      });
      if (sonuc.error || !sonuc.source) {
        showToast("error", sonuc.error ?? t({ tr: "Kaynak eklenemedi.", en: "Couldn't add the source." }));
        return;
      }
      onClose();
      onCite(sonuc.source);
    } finally {
      setEkleniyor(null);
    }
  };

  const satir = durumSatiri(arama);

  return (
    <Dialog
      /* Boy içeriğe göre: arama ve sonuç listesi. */
      boy="genis"
      open={open}
      onClose={onClose}
      kicker={t({ tr: "Cümleye kaynak bul", en: "Find a source for this sentence" })}
      title={cumle.length > 140 ? `${cumle.slice(0, 137)}…` : cumle || t({ tr: "Cümle seçilmedi", en: "No sentence selected" })}
      description={t({
        tr: "Önce kütüphanenizde, sonra OpenAlex ve Crossref'te arar; dizin sonuçları yalnızca tam metin PDF'i doğrulanmış yayınlardır. Eşleşme başlıktaki ortak sözcüklere dayanır: kaynağın cümlenizi gerçekten desteklediğini okuyarak doğrulayın.",
        en: "Searches your library first, then OpenAlex and Crossref; index results are only publications with a verified full-text PDF. Matching is based on shared words in the title: confirm by reading that the source actually supports your sentence.",
      })}
    >
      <div className="stack-sm">
        <h3 className="pencere-kart-baslik">{t({ tr: "Kütüphanenizden", en: "From your library" })}</h3>
        {kutuphaneOkunamadi ? (
          <p className="muted text-sm">{t({ tr: "Kütüphaneniz okunamadı.", en: "Your library couldn't be read." })}</p>
        ) : kutuphane === null ? (
          <p className="muted text-sm">{t({ tr: "Yükleniyor…", en: "Loading…" })}</p>
        ) : eslesen.length ? (
          <ul className="bekleyen-kaynaklar">
            {eslesen.map((k) => (
              <li key={k.id}>
                <span>
                  <b>{k.title}</b>
                  <small>
                    {[k.authors, k.year].filter(Boolean).join(" · ")} — {t({ tr: "ortak:", en: "shared:" })} {k.ortak.join(", ")}
                  </small>
                </span>
                <button
                  type="button"
                  className="projects-filter-button button-compact"
                  onClick={() => {
                    onClose();
                    onCite(k);
                  }}
                >
                  {t({ tr: "Atıf ekle", en: "Cite" })}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted text-sm">{t({ tr: "Kütüphanenizde bu cümleye yakın bir kaynak yok.", en: "No source in your library is close to this sentence." })}</p>
        )}

        <h3 className="pencere-kart-baslik">{t({ tr: "Dizinlerde ara", en: "Search the indexes" })}</h3>
        <form
          className="doi-row"
          onSubmit={(e) => {
            e.preventDefault();
            ara();
          }}
        >
          <input
            className="picker-search"
            value={sorgu}
            maxLength={300}
            onChange={(e) => setSorgu(e.target.value)}
            aria-label={t({ tr: "Arama ifadesi", en: "Search query" })}
          />
          <button type="submit" className="projects-primary-button button-compact" disabled={sorgu.trim().length < 3}>
            <Search size={14} aria-hidden="true" /> {t({ tr: "Ara", en: "Search" })}
          </button>
        </form>
        <small className="muted">
          {t({
            tr: "İfade cümlenizden çıkarıldı; düzenleyebilirsiniz. Türkçe ifade İngilizce yayınları az bulur: anahtar kavramları İngilizce yazmayı deneyin.",
            en: "The query was taken from your sentence; you can edit it. Try writing the key concepts in English to reach more of the literature.",
          })}
        </small>
        {satir ? (
          <p className="tone-text text-sm" data-tone={satir.ton === "danger" ? "danger" : "neutral"} role="status" aria-live="polite">
            {t(satir.metin)}
          </p>
        ) : null}
        {ariyor ? (
          <button type="button" className="projects-filter-button button-compact" onClick={iptalEt}>
            <X size={14} aria-hidden="true" /> {t({ tr: "İptal", en: "Cancel" })}
          </button>
        ) : null}
        {arama.sonuclar.length ? (
          <ul className="bekleyen-kaynaklar">
            {arama.sonuclar.map((k) => (
              <li key={k.yayinKimligi} data-yayin-kimligi={k.yayinKimligi}>
                <span>
                  <b>{k.baslik}</b>
                  <small>{[k.yazarlar.slice(0, 3).join(", "), k.yil, k.dergi].filter(Boolean).join(" · ")}</small>
                  <small>
                    <BadgeCheck size={12} aria-hidden="true" /> {t({ tr: "PDF doğrulandı", en: "PDF verified" })}
                    {" · "}
                    {k.doi ? `DOI: ${k.doi}` : t({ tr: "DOI yok", en: "No DOI" })}
                  </small>
                  <LisansBildirimi bildirim={k.lisans} kisa />
                </span>
                <button
                  type="button"
                  className="projects-filter-button button-compact"
                  disabled={ekleniyor !== null}
                  onClick={() => void ekleVeAtifYap(k)}
                >
                  {ekleniyor === k.yayinKimligi ? t({ tr: "Ekleniyor…", en: "Adding…" }) : kutuphanede(k) ? t({ tr: "Atıf ekle", en: "Cite" }) : t({ tr: "Ekle ve atıf yap", en: "Add and cite" })}
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </Dialog>
  );
}
