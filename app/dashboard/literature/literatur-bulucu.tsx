"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { BadgeCheck, BookOpenCheck, Check, FileText, Loader2, Plus, Search, SlidersHorizontal, X } from "lucide-react";
import { aramaKaydiniEkle } from "@/app/actions/literatur-arama";
import type { DogrulanmisSonuc } from "@/lib/dogrulanmis-arama/akis";
import { durumSatiri, METIN } from "@/lib/dogrulanmis-arama/istemci-durumu";
import { showToast } from "../_components/toast-events";
import PanelDrawer from "../_components/panel-drawer";
import LisansBildirimi from "../_components/lisans-bildirimi";
import { useCeviri } from "@/app/_components/dil-saglayici";
import { useOturumDurumu } from "@/app/_components/oturum-durumu";
import { useDogrulanmisArama } from "./dogrulanmis-arama-kancasi";

const PdfGoruntuleyici = dynamic(() => import("../editor/[id]/write/pdf-goruntuleyici"), { ssr: false });

type Proje = { id: string; title: string };

/*
  ZORUNLU PDF'Lİ AKADEMİK KAYNAK ARAMASI (Verified Sources, Faz 1C, 15.12.2026).

  Normal arama sonucu YALNIZCA: gerçek yayın, doğrulanmış künye, erişilebilir
  ve bütünlüğü doğrulanmış tam metin PDF, doğrulanmış kimlik, uygun kullanım
  ve saklama hakkı, sunucunun verdiği hüküm ve kullanıcının güvenli
  erişebildiği PDF. Bunların hepsi SUNUCUDA sınanır
  (app/api/dogrulanmis-arama); istemci yalnızca gelen sonucu çizer, süzgeç
  yoktur. PDF'siz kaynak gösteren bir mod ya da filtre YOK (ürün kararı).
  Kaynakların elle eklenmesi ve mevcut kayıtlar bu kuraldan etkilenmez.

  Eskiden (M7, 20.11.2026) her dizin sonucu gösteriliyor, PDF "PDF'yi oku"
  ile sonradan aranıyordu; öğrenci çoğu sonuçta "Açık erişim PDF
  bulunamadı" ya da "PDF'e ulaşılamadı" görüyordu. Künye rozeti
  (/api/kunye-kontrol) de bu yüzden vardı; doğrulanmış sonuçta künyeyi
  PDF'in kimlik denetimi zaten dizin kaydına karşı yapıyor.

  "PDF'i Aç" kaynağı EKLEMEZ: geçici (24 saat, yalnızca sahibine açık)
  PDF'i mevcut PDF.js görüntüleyicide açar; çalışma seçili olması
  gerekmez. "Kaynağa Ekle" mevcut güvenli yoldur (aramaKaydiniEkle);
  künye istemciden değil, kullanıcının geçici satırından okunur. PDF'in
  çalışmaya taşınması bu fazda YOK (Faz 1E).
*/
export default function LiteraturBulucu({
  projeler,
  secilenCalisma = null,
  sorgu,
  onSorguDegis,
  gomulu = false,
  aramaYaninda,
  durumAnahtari = null,
}: {
  projeler: Proje[];
  secilenCalisma?: string | null;
  /** Dışarıdan sürülüyor: asistanın kurduğu dize buraya iniyor. */
  sorgu: string;
  onSorguDegis: (sorgu: string) => void;
  /** Çalışmalarım kartının Literatür penceresinde: başlık çizilmez, çalışma sabit. */
  gomulu?: boolean;
  /** Penceredeki "Dizinlerde ara" düğmesinin yanına ("Manuel kaynak ekle"). */
  aramaYaninda?: ReactNode;
  /**
   * Verilirse süzgeçler ve sonuçlar sekme oturumunda saklanır (19.11.2026,
   * yazım ekranının sol "Makale bul" aracı): araç değiştirip dönen ya da
   * başka bir çalışma sayfasına gidip gelen öğrenci aramasını kaybetmesin.
   */
  durumAnahtari?: string | null;
}) {
  const t = useCeviri();
  const anahtar = (ek: string) => (durumAnahtari ? `${durumAnahtari}.${ek}` : null);
  const [yilDan, setYilDan] = useOturumDurumu(anahtar("yilDan"), "");
  const [yilaKadar, setYilaKadar] = useOturumDurumu(anahtar("yilaKadar"), "");
  const [projeId, setProjeId] = useState(secilenCalisma ?? "");
  const [eklenen, setEklenen] = useOturumDurumu<Record<string, true>>(anahtar("eklenen"), {});
  const [ekleniyor, eklemeyeBasla] = useTransition();
  const [eklenenKimlik, setEklenenKimlik] = useState<string | null>(null);
  const [filtreAcik, setFiltreAcik] = useState(false);
  const [acikPdf, setAcikPdf] = useState<DogrulanmisSonuc | null>(null);
  /*
    Telefonda görüntüleyici kompakt kipte (Faz 1D §9): çekmecenin iç boşluğuyla
    araç çubuğu 390 px'te iki satıra sarıyor, PDF'e kalan yükseklik azalıyordu.
    Eskiden geçici PDF hep tam araç çubuğuyla açılıyordu. Kip bir PROP olduğu
    için ölçü JS'te (Kaynaklar panelindeki desenin aynısı, kaynak-paneli.tsx);
    ikincil araçlar "Daha fazla" menüsünde ADLARIYLA kalır.
  */
  const [dar, setDar] = useState(false);
  useEffect(() => {
    const sorgu = window.matchMedia("(max-width: 600px)");
    const uygula = () => setDar(sorgu.matches);
    uygula();
    sorgu.addEventListener("change", uygula);
    return () => sorgu.removeEventListener("change", uygula);
  }, []);
  const { durum, ara: akisiBaslat, dahaFazla, iptalEt } = useDogrulanmisArama(anahtar("dogrulanmis"));
  const suruyor = durum.evre === "araniyor";

  const filtre = () => ({
    sorgu: sorgu.trim(),
    yilDan: yilDan ? Number(yilDan) : null,
    yilaKadar: yilaKadar ? Number(yilaKadar) : null,
    // Tarama günlüğü seçili çalışmaya bağlanır; danışman da görür.
    projectId: projeId || null,
  });
  const ara = () => {
    if (sorgu.trim().length < 3) return;
    void akisiBaslat(filtre());
  };

  /*
    Süzgeç değişince (arama yapılmışsa) yeniden aranır, 600 ms bekletilerek:
    yıl kutusuna "2015" yazarken dört ayrı arama başlamasın.
  */
  const ilkCizim = useRef(true);
  useEffect(() => {
    if (ilkCizim.current) {
      ilkCizim.current = false;
      return;
    }
    if (durum.evre === "bos" || sorgu.trim().length < 3) return;
    const zamanlayici = setTimeout(ara, 600);
    return () => clearTimeout(zamanlayici);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- yalnızca süzgeçler tetikler; sorgu Ara ile
  }, [yilDan, yilaKadar]);

  const ekle = (s: DogrulanmisSonuc) => {
    setEklenenKimlik(s.yayinKimligi);
    eklemeyeBasla(async () => {
      const sonuc = await aramaKaydiniEkle({
        baslik: s.baslik,
        geciciPdfId: s.geciciPdfId,
        projectId: projeId || null,
      });
      setEklenenKimlik(null);
      if (sonuc?.error) {
        showToast("error", sonuc.error);
        return;
      }
      setEklenen((o) => ({ ...o, [s.yayinKimligi]: true }));
      showToast("success", t({ tr: "Kaynak listenize eklendi.", en: "Added to your sources." }));
    });
  };

  const secilenProje = projeler.find((p) => p.id === projeId);
  const cipler: { ad: string; kaldir: () => void }[] = [
    ...(yilDan ? [{ ad: t({ tr: `${yilDan} ve sonrası`, en: `${yilDan} or later` }), kaldir: () => setYilDan("") }] : []),
    ...(yilaKadar ? [{ ad: t({ tr: `${yilaKadar} ve öncesi`, en: `${yilaKadar} or earlier` }), kaldir: () => setYilaKadar("") }] : []),
    ...(!gomulu && secilenProje ? [{ ad: secilenProje.title, kaldir: () => setProjeId("") }] : []),
  ];

  const formBlok = (
    <>
      <div className="makale-arama-satiri">
        <label className="makale-arama-alani">
          <span className="sr-only">{t({ tr: "Arama", en: "Search" })}</span>
          <input
            type="search"
            value={sorgu}
            maxLength={300}
            placeholder={t({ tr: "harmanlanmış öğrenme matematik özyeterlik", en: "blended learning mathematics self-efficacy" })}
            onChange={(e) => onSorguDegis(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                ara();
              }
            }}
          />
        </label>
        <button type="button" className="projects-primary-button" disabled={sorgu.trim().length < 3} onClick={ara}>
          <Search size={16} aria-hidden="true" />
          {t({ tr: "Ara", en: "Search" })}
        </button>
        <button type="button" className="projects-filter-button" aria-expanded={filtreAcik} aria-controls="makale-filtreler" onClick={() => setFiltreAcik((a) => !a)}>
          <SlidersHorizontal size={16} aria-hidden="true" />
          {t({ tr: "Filtreler", en: "Filters" })}
        </button>
      </div>
      {cipler.length > 0 && (
        <div className="chip-row mt-sm" aria-label={t({ tr: "Etkin filtreler", en: "Active filters" })}>
          {cipler.map((c) => (
            <span className="chip makale-cip" key={c.ad}>
              {c.ad}
              <button type="button" onClick={c.kaldir} aria-label={t({ tr: `${c.ad} filtresini kaldır`, en: `Remove filter ${c.ad}` })}>
                <X size={12} aria-hidden="true" />
              </button>
            </span>
          ))}
        </div>
      )}
      {filtreAcik && (
        <div id="makale-filtreler" className="project-form-grid mt-sm">
          <label>
            <span>{t({ tr: "Yıl (en erken)", en: "Year (earliest)" })}</span>
            <input type="number" inputMode="numeric" value={yilDan} min={1800} max={2100} onChange={(e) => setYilDan(e.target.value)} />
          </label>
          <label>
            <span>{t({ tr: "Yıl (en geç)", en: "Year (latest)" })}</span>
            <input type="number" inputMode="numeric" value={yilaKadar} min={1800} max={2100} onChange={(e) => setYilaKadar(e.target.value)} />
          </label>
          {!gomulu && projeler.length > 0 && (
            <label>
              <span>{t({ tr: "Eklenecek çalışma", en: "Add to work" })}</span>
              <select value={projeId} onChange={(e) => setProjeId(e.target.value)}>
                <option value="">{t({ tr: "Çalışmaya bağlama", en: "Don't link to a work" })}</option>
                {projeler.map((proje) => (
                  <option key={proje.id} value={proje.id}>{proje.title}</option>
                ))}
              </select>
            </label>
          )}
        </div>
      )}
      {aramaYaninda ? <div className="project-form-actions mt-sm">{aramaYaninda}</div> : null}
    </>
  );

  const satir = durumSatiri(durum);
  const eksikDizinNotu =
    durum.evre === "bitti" && durum.eksikDizin.length > 0 && durum.sonuclar.length > 0
      ? t({
          tr: "Akademik veri sağlayıcılarından biri bu aramada yanıt vermedi; liste eksik olabilir.",
          en: "One of the academic data providers didn't respond for this search; the list may be incomplete.",
        })
      : null;

  const sonucBlok = (
    <>
      {satir || suruyor ? (
        <div className="dogrulanmis-durum" role="status" aria-live="polite" data-arama-evresi={durum.evre}>
          {satir ? (
            <p className="asistan-uyari" data-tone={satir.ton}>
              {satir.surdu ? <Loader2 size={14} aria-hidden="true" className="spin" /> : null} {t(satir.metin)}
            </p>
          ) : null}
          {suruyor ? (
            <button type="button" className="projects-filter-button button-compact" onClick={iptalEt}>
              <X size={14} aria-hidden="true" /> {t({ tr: "İptal", en: "Cancel" })}
            </button>
          ) : null}
        </div>
      ) : null}
      {eksikDizinNotu ? (
        <p className="asistan-uyari" data-tone="neutral">{eksikDizinNotu}</p>
      ) : null}

      {durum.sonuclar.length > 0 && (
        <ul className="bulgu-listesi" data-dogrulanmis-sonuclar="">
          {durum.sonuclar.map((s) => (
            <SonucKarti
              key={s.yayinKimligi}
              sonuc={s}
              listede={Boolean(eklenen[s.yayinKimligi])}
              ekleniyor={ekleniyor && eklenenKimlik === s.yayinKimligi}
              onAc={() => setAcikPdf(s)}
              onEkle={() => ekle(s)}
            />
          ))}
        </ul>
      )}
      {/* Faz 1D §4: kontrollü devam — sunucu önerdiyse; her basış yeni bir arama hakkı kullanır. */}
      {durum.evre === "bitti" && durum.sonrakiSayfa != null ? (
        <div className="dogrulanmis-devam">
          <button type="button" className="projects-filter-button button-compact" data-daha-fazla="" onClick={() => void dahaFazla(filtre())}>
            <Search size={14} aria-hidden="true" /> {t(METIN.dahaFazla)}
          </button>
        </div>
      ) : null}
    </>
  );

  const onizleme = (
    <PanelDrawer
      tetiksiz
      triggerLabel={t({ tr: "PDF önizlemesi", en: "PDF preview" })}
      acik={acikPdf !== null}
      onAcikDegis={(a) => {
        if (!a) setAcikPdf(null);
      }}
      boy="tam"
      basaridaKapan={false}
      kicker={t({ tr: "PDF doğrulandı", en: "PDF verified" })}
      title={acikPdf?.baslik ?? ""}
      description={t({
        tr: "Bu PDF 24 saat boyunca yalnızca sizin için saklanır. Açmak kaynağı listenize eklemez.",
        en: "This PDF is kept for you only, for 24 hours. Opening it doesn't add the source to your list.",
      })}
    >
      {acikPdf ? (
        <div className="gecici-pdf-onizleme" data-gecici-pdf={acikPdf.geciciPdfId}>
          <PdfGoruntuleyici
            key={acikPdf.geciciPdfId}
            pdfId={acikPdf.geciciPdfId}
            kaynakAdresi={`/api/gecici-pdf/${acikPdf.geciciPdfId}`}
            onSecim={() => undefined}
            kompakt={dar}
          />
          <LisansBildirimi acilir bildirim={acikPdf.lisans} yazarlar={acikPdf.yazarlar} ozgunKaynak={acikPdf.ozgunKaynak} yayinSurumu={acikPdf.yayinSurumu} />
        </div>
      ) : null}
    </PanelDrawer>
  );

  /*
    PENCEREDE İKİ KART YAN YANA (26.10.2026, kurum sahibinin isteği):
    solda arama, sağda sonuçlar.
  */
  if (gomulu) {
    return (
      <div className="pencere-iki-kart" id="kaynak-bul">
        <section className="pencere-kart">
          <h3 className="pencere-kart-baslik">{t({ tr: "Arama", en: "Search" })}</h3>
          <p className="hint">
            {t({
              tr: "Yalnızca tam metin PDF'i doğrulanmış akademik yayınlar listelenir (OpenAlex, Crossref).",
              en: "Only academic publications with a verified full-text PDF are listed (OpenAlex, Crossref).",
            })}
          </p>
          {formBlok}
        </section>
        <section className="pencere-kart pencere-sonuc">
          <h3 className="pencere-kart-baslik">{t({ tr: "Sonuçlar", en: "Results" })}</h3>
          {durum.evre === "bos" ? <p className="gb-bos">{t({ tr: "Soldan bir arama yapın; sonuçlar burada listelenir.", en: "Run a search on the left; results will be listed here." })}</p> : sonucBlok}
        </section>
        {onizleme}
      </div>
    );
  }

  return (
    <section className="project-form-card" id="kaynak-bul">
      <div className="asistan-kart-ust">
        <h2>{t({ tr: "Kaynak bul", en: "Find sources" })}</h2>
        <p>
          {t({
            tr: "OpenAlex ve Crossref dizinlerinde aranır; yalnızca tam metin PDF'i, kimliği ve kullanım hakkı doğrulanmış yayınlar listelenir.",
            en: "Searches the OpenAlex and Crossref indexes; only publications whose full-text PDF, identity and usage rights are verified are listed.",
          })}
        </p>
      </div>
      {formBlok}
      {sonucBlok}
      {durum.evre === "bos" && (
        <p className="muted text-sm mt-sm">
          <BookOpenCheck size={14} aria-hidden="true" /> {t({ tr: "Tarama asistanının kurduğu arama dizelerini de buraya tek tıkla getirebilirsiniz.", en: "You can also bring search strings built by the search assistant here with one click." })}
        </p>
      )}
      {onizleme}
    </section>
  );
}

/*
  Sonuç kartı (§11): başlık, yazarlar, yıl, dergi, DOI (VARSA; DOI'siz
  yayın DOI'liymiş gibi gösterilmez), "PDF doğrulandı", sayfa sayısı,
  lisans, "PDF'i Aç" ve "Kaynağa Ekle". Yayıncı bağlantısı yalnızca künye
  bilgisi olarak (DOI ya da yayın sayfası); "PDF'i ara", "PDF bulunamadı"
  gibi durumlar burada yok: kart yalnızca doğrulanmış sonuç için çizilir.
*/
function SonucKarti({
  sonuc,
  listede,
  ekleniyor,
  onAc,
  onEkle,
}: {
  sonuc: DogrulanmisSonuc;
  listede: boolean;
  ekleniyor: boolean;
  onAc: () => void;
  onEkle: () => void;
}) {
  const t = useCeviri();
  const yazarlar = sonuc.yazarlar.slice(0, 3).join(", ");
  return (
    <li className="bulgu-satiri" data-yayin-kimligi={sonuc.yayinKimligi}>
      <div className="bulgu-govde">
        <strong>{sonuc.baslik}</strong>
        <p className="muted text-sm">
          {yazarlar || t({ tr: "Yazar bilgisi yok", en: "No author information" })}
          {sonuc.yazarlar.length > 3 ? t({ tr: " vd.", en: " et al." }) : ""}
          {sonuc.yil ? ` · ${sonuc.yil}` : ""}
          {sonuc.dergi ? ` · ${sonuc.dergi}` : ""}
        </p>
        <p className="muted text-sm">
          {sonuc.doi ? (
            <a href={`https://doi.org/${sonuc.doi}`} target="_blank" rel="noreferrer" className="lisans-baglanti">
              DOI: {sonuc.doi}
            </a>
          ) : (
            <>
              {t({ tr: "DOI yok", en: "No DOI" })}
              {sonuc.url ? (
                <>
                  {" · "}
                  <a href={sonuc.url} target="_blank" rel="noreferrer" className="lisans-baglanti">
                    {t({ tr: "Yayın sayfası", en: "Publication page" })}
                  </a>
                </>
              ) : null}
            </>
          )}
        </p>
        <div className="pill-row">
          <span className="status-pill" data-tone="success" data-pdf-dogrulandi="">
            <BadgeCheck size={12} aria-hidden="true" /> {t({ tr: "PDF doğrulandı", en: "PDF verified" })}
          </span>
          <span className="status-pill" data-tone="neutral">
            {t({ tr: `${sonuc.sayfaSayisi} sayfa`, en: `${sonuc.sayfaSayisi} ${sonuc.sayfaSayisi === 1 ? "page" : "pages"}` })}
          </span>
        </div>
        <LisansBildirimi bildirim={sonuc.lisans} kisa />
      </div>
      <div className="bulgu-eylemler">
        <button type="button" className="projects-primary-button button-compact" onClick={onAc}>
          <FileText size={14} aria-hidden="true" /> {t({ tr: "PDF'i Aç", en: "Open PDF" })}
        </button>
        {listede ? (
          <span className="status-pill" data-tone="info">
            <Check size={12} aria-hidden="true" /> {t({ tr: "Listenizde", en: "In your list" })}
          </span>
        ) : (
          <button type="button" className="projects-filter-button button-compact" disabled={ekleniyor} onClick={onEkle}>
            <Plus size={14} aria-hidden="true" /> {t({ tr: "Kaynağa Ekle", en: "Add to sources" })}
          </button>
        )}
      </div>
    </li>
  );
}
